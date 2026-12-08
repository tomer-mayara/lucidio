import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { CollectorConfig } from "./collector-config.ts";
import type { DockerCommand, DockerResult } from "./docker-command.ts";

/** What the container needs to start. */
interface ContainerOptions {
  readonly docker: DockerCommand;
  /** A new folder for the files of the container. `start()` makes it, and the parent folder must exist. */
  readonly folder: string;
  /** The test key. Only the environment of `docker create` gets it. */
  readonly key: string;
  /** The longest wait for the first answer of the Collector, in ms. */
  readonly timeoutMs: number;
  /** True when the Collector answers at the address, with any HTTP status. By default, a GET with no key, to which the Collector answers 401. */
  readonly answers?: (address: string) => Promise<boolean>;
  /** Stops the wait for the first answer. */
  readonly signal?: AbortSignal;
  /** The name of the container. By default, a new name that starts with `lucidio-collector-check-`. */
  readonly name?: string;
  /** The port of 127.0.0.1 that Docker publishes. By default, a free port that Docker selects. */
  readonly hostPort?: number;
}

/** The state of the container, as `docker inspect` gives it. */
export interface ContainerStatus {
  /** For example `running`, `paused` or `exited`. */
  readonly state: string;
  /** The time of the last start of the container. It changes when the container starts again. */
  readonly startedAt: string;
}

/**
 * The container of the OpenTelemetry Collector for the manual check (plan of
 * the policy file and the OTEL records, item 7, decision P11), and for the
 * live helper of item 8.
 *
 * - The image is pinned by its tag and the digest of its index. Docker does
 *   not pull it: the person pulls it before the check.
 * - The container gets the configuration and an empty output folder with
 *   `docker cp --archive`, not with a mount, because Colima shares only the
 *   home folder with its virtual machine. Then the user of the image owns the
 *   files in the container. The files have the modes 0600 and 0700.
 * - Docker publishes port 4318 only on 127.0.0.1: on a free port, or on the
 *   port of the live helper.
 * - The key goes only to the environment of `docker create`, never to an
 *   argument or a file.
 */
export class CollectorContainer {
  /** The image of the Collector: version 0.166.0, pinned by the digest of its index. */
  static readonly image = "otel/opentelemetry-collector-contrib:0.166.0@sha256:3e18fe04181de50bdd72e23ad4a4d6214b54351e63d496f1c58127cc4541ad7f";
  private static readonly namePrefix = "lucidio-collector-check-";
  /** The time that `docker stop` gives the Collector to write its file and stop, in seconds. */
  private static readonly stopSeconds = 30;
  /** The time between two tries of the first answer, in ms. */
  private static readonly tryIntervalMs = 200;
  /** The time limit of one try of the first answer, in ms. */
  private static readonly tryLimitMs = 2000;
  /** The log lines of the Collector that the error of a start gives. */
  private static readonly logLines = 20;

  private constructor(
    private readonly docker: DockerCommand,
    /** The name of the container. */
    readonly name: string,
    /** The address of the OTLP/HTTP logs endpoint of the Collector, on 127.0.0.1. */
    readonly logsEndpoint: string,
  ) {}

  /**
   * Makes the files in a new folder, starts the container, and waits until
   * the Collector answers. When a step fails, removes the container, and
   * rejects with the reason of docker.
   */
  static async start(options: ContainerOptions): Promise<CollectorContainer> {
    CollectorContainer.writeFiles(options.folder);
    const { docker, hostPort } = options;
    const name = options.name ?? `${CollectorContainer.namePrefix}${randomBytes(4).toString("hex")}`;
    try {
      const port = `${CollectorConfig.port}`;
      const create = ["create", "--pull", "never", "--name", name, "--publish", `127.0.0.1:${hostPort ?? ""}:${port}`, "--env", CollectorConfig.keyVariable];
      await CollectorContainer.run(docker, [...create, CollectorContainer.image, `--config=${CollectorConfig.configPath}`], { [CollectorConfig.keyVariable]: options.key });
      await CollectorContainer.run(docker, ["cp", "--archive", `${options.folder}/.`, `${name}:${CollectorConfig.folder}`]);
      await CollectorContainer.run(docker, ["start", name]);
      const published = CollectorContainer.localPort((await CollectorContainer.run(docker, ["port", name, `${port}/tcp`])).stdout);
      if (hostPort !== undefined && published !== String(hostPort)) throw new Error(`Docker published the Collector on the port ${published} of 127.0.0.1, not on the port ${hostPort}.`);
      const container = new CollectorContainer(docker, name, `http://127.0.0.1:${published}/v1/logs`);
      await container.waitForAnswer(options);
      return container;
    } catch (error) {
      await docker.run(["rm", "--force", name]).catch(() => undefined);
      throw error;
    }
  }

  /** The name of each container of the check that Docker still has, also of an earlier check that did not end. */
  static leftovers(docker: DockerCommand): Promise<string[]> {
    return CollectorContainer.names(docker, `^${CollectorContainer.namePrefix}`);
  }

  /** True when Docker has a container with this name, in any state. */
  static async exists(docker: DockerCommand, name: string): Promise<boolean> {
    return (await CollectorContainer.names(docker, `^${name}$`)).length > 0;
  }

  /** Removes the container with this name of an earlier run, also when it runs or is paused. Resolves with true when Docker had it. */
  static async removeEarlier(docker: DockerCommand, name: string): Promise<boolean> {
    if (!(await CollectorContainer.exists(docker, name))) return false;
    await CollectorContainer.run(docker, ["rm", "--force", name]);
    return true;
  }

  /** True when a server answers at the address, with any status. The Collector needs a key in each request, so it answers 401. */
  static async answers(address: string): Promise<boolean> {
    try {
      const response = await fetch(address, { signal: AbortSignal.timeout(CollectorContainer.tryLimitMs) });
      await response.arrayBuffer();
      return true;
    } catch {
      return false;
    }
  }

  /** The state of the container, and the time of its last start. Rejects when Docker does not have the container. */
  async status(): Promise<ContainerStatus> {
    const result = await CollectorContainer.run(this.docker, ["inspect", "--format", "{{.State.Status}} {{.State.StartedAt}}", this.name]);
    const [state = "", startedAt = ""] = result.stdout.trim().split(" ");
    return { state, startedAt };
  }

  /** Stops the Collector. Then it writes the records that it holds to its file. Docker also stops a paused container: it lets it run, and sends the stop signal. */
  async stop(): Promise<void> {
    await CollectorContainer.run(this.docker, ["stop", "--time", String(CollectorContainer.stopSeconds), this.name]);
  }

  /** Copies the file of the Collector to `path` on the laptop. */
  async copyOutput(path: string): Promise<void> {
    await CollectorContainer.run(this.docker, ["cp", `${this.name}:${CollectorConfig.outputPath}`, path]);
  }

  /** The log of the Collector: what it wrote to stdout and stderr. */
  async logs(): Promise<string> {
    const result = await CollectorContainer.run(this.docker, ["logs", this.name]);
    return `${result.stdout}${result.stderr}`;
  }

  /** Removes the container, also when it runs. */
  async remove(): Promise<void> {
    await CollectorContainer.run(this.docker, ["rm", "--force", this.name]);
  }

  /** Makes the folder, the configuration and the output folder. Only the owner can open them. */
  private static writeFiles(folder: string): void {
    mkdirSync(folder, { mode: 0o700 });
    writeFileSync(join(folder, CollectorConfig.configFile), CollectorConfig.text(), { flag: "wx", mode: 0o600 });
    mkdirSync(join(folder, CollectorConfig.outputFolder), { mode: 0o700 });
  }

  /** The names of the containers whose names match the pattern, in any state. */
  private static async names(docker: DockerCommand, pattern: string): Promise<string[]> {
    const result = await CollectorContainer.run(docker, ["ps", "--all", "--filter", `name=${pattern}`, "--format", "{{.Names}}"]);
    return result.stdout
      .split("\n")
      .map((name) => name.trim())
      .filter((name) => name !== "");
  }

  /** Waits until the Collector answers. After the time limit, rejects with the last log lines of the Collector. When the signal stops the wait, rejects with its reason. */
  private async waitForAnswer({ answers = (address) => CollectorContainer.answers(address), timeoutMs, signal }: ContainerOptions): Promise<void> {
    const end = Date.now() + timeoutMs;
    while (!(await answers(this.logsEndpoint))) {
      signal?.throwIfAborted();
      if (Date.now() >= end) {
        const logs = await this.docker.run(["logs", "--tail", String(CollectorContainer.logLines), this.name]);
        const lines = `${logs.stdout}${logs.stderr}`.trim() || "none";
        throw new Error(`The Collector did not answer at ${this.logsEndpoint} in ${timeoutMs / 1000} s. Its last log lines: ${lines}`);
      }
      await delay(CollectorContainer.tryIntervalMs);
    }
  }

  /** The port of the answer of `docker port`. Each address must be 127.0.0.1, so that no other computer can send to the Collector. */
  private static localPort(stdout: string): string {
    const addresses = stdout.split("\n").filter((line) => line.trim() !== "");
    const ports = addresses.map((address) => /^127\.0\.0\.1:([0-9]+)$/.exec(address.trim())?.[1]);
    const [port] = ports;
    if (port === undefined || ports.some((other) => other !== port)) {
      throw new Error(`Docker must publish the port of the Collector only on 127.0.0.1, but it gave: ${addresses.join(", ") || "no address"}.`);
    }
    return port;
  }

  /** Runs the docker command, and rejects with what docker wrote when it fails. For a missing image, the error gives the pull command. */
  private static async run(docker: DockerCommand, args: readonly string[], env?: Readonly<Record<string, string>>): Promise<DockerResult> {
    const result = await docker.run(args, env);
    if (result.exitCode === 0) return result;
    const reason = result.stderr.trim() || result.stdout.trim() || `exit code ${result.exitCode}`;
    const pull = reason.includes("No such image") ? ` Pull the image first: docker pull ${CollectorContainer.image}` : "";
    throw new Error(`docker ${args[0] ?? ""} failed: ${reason}.${pull}`);
  }
}

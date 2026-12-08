import { writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { gunzipSync } from "node:zlib";
import { LocalServer } from "../test-site/local-server.ts";
import { RequestBody } from "../test-site/request-body.ts";
import { CollectorConfig } from "./collector-config.ts";
import type { DockerCommand, DockerResult } from "./docker-command.ts";

/** Gives the line that the fake Collector writes for export `number`, from the JSON of the request. */
type ExportChange = (json: string, number: number) => string;

/**
 * The docker command line and the OpenTelemetry Collector in one fake, for a
 * test of the whole manual check of item 7, and of the live helper of item 8,
 * with no Docker. `docker start` starts an HTTP server on 127.0.0.1 in the
 * place of the container: on the port of `docker create --publish`, or on a
 * free port. The server acts as the Collector with the configuration of the
 * check:
 *
 * - It refuses each request that does not have the key of `docker create`
 *   with 401, as the extension `bearertokenauth` does.
 * - It accepts each other request with 200 and an empty partial success, and
 *   keeps the JSON of the request as one export. A test can change the
 *   exports.
 * - `docker cp` out of the container writes each export as one line, as the
 *   file exporter does.
 * - After `docker pause`, it holds each request with no answer, as a paused
 *   container does. `docker unpause` and `docker stop` answer the held
 *   requests. `docker rm` drops them.
 */
export class FakeCollector implements DockerCommand {
  private static readonly success: DockerResult = { exitCode: 0, stdout: "", stderr: "" };

  /** The key of the environment of `docker create`. */
  #key: string | undefined;
  private server: Server | undefined;
  private port = 0;
  /** The port of 127.0.0.1 of `docker create --publish`, or 0 for a free port. */
  private hostPort = 0;
  private readonly exports: string[] = [];
  /** The names of the containers that exist. */
  private readonly containers = new Set<string>();
  /** The state of the container, as `docker inspect` gives it. */
  private state = "created";
  private startedAt = "0001-01-01T00:00:00Z";
  /** The answers to the requests that the paused Collector holds. */
  private readonly held: (() => void)[] = [];

  constructor(
    /** Changes each export. By default, the fake keeps each request as it got it. */
    private readonly change: ExportChange = (json) => json,
    /** False for a Collector that does not answer: then `docker port` gives a port with no server. */
    private readonly answers = true,
  ) {}

  /** The number of containers that exist. */
  get containerCount(): number {
    return this.containers.size;
  }

  /** The number of requests that the paused Collector holds with no answer. */
  get heldRequests(): number {
    return this.held.length;
  }

  async run(args: readonly string[], env: Readonly<Record<string, string>> = {}): Promise<DockerResult> {
    const [command, first = "", second = ""] = args;
    const name = args.at(-1) ?? "";
    switch (command) {
      case "create":
        this.#key = env[CollectorConfig.keyVariable];
        this.hostPort = Number((FakeCollector.option(args, "--publish") ?? "").split(":")[1]) || 0;
        this.containers.add(FakeCollector.option(args, "--name") ?? "");
        this.state = "created";
        return { ...FakeCollector.success, stdout: "4f1c0de2b7a9\n" };
      case "start":
        if (this.answers) await this.listen();
        this.state = "running";
        this.startedAt = new Date().toISOString();
        return FakeCollector.success;
      case "port":
        return { ...FakeCollector.success, stdout: `127.0.0.1:${this.answers ? this.port : 1}\n` };
      case "inspect":
        if (!this.containers.has(name)) return { exitCode: 1, stdout: "", stderr: `Error: No such object: ${name}\n` };
        return { ...FakeCollector.success, stdout: `${this.state} ${this.startedAt}\n` };
      case "pause":
        this.state = "paused";
        return FakeCollector.success;
      case "unpause":
        this.resume();
        return FakeCollector.success;
      case "cp":
        if (first !== "--archive") writeFileSync(second, this.exports.map((line) => `${line}\n`).join(""));
        return FakeCollector.success;
      case "stop":
        this.resume();
        this.state = "exited";
        await this.close();
        return FakeCollector.success;
      case "rm":
        this.held.splice(0);
        await this.close();
        this.containers.delete(name);
        return FakeCollector.success;
      case "ps":
        return { ...FakeCollector.success, stdout: this.names(FakeCollector.option(args, "--filter")).join("") };
      default:
        return FakeCollector.success;
    }
  }

  /** The value of the option in the arguments, or undefined when the arguments do not have the option. */
  private static option(args: readonly string[], name: string): string | undefined {
    const index = args.indexOf(name);
    return index === -1 ? undefined : args[index + 1];
  }

  /** Each name that matches the filter `name=<pattern>` of `docker ps`, as one line. */
  private names(filter: string | undefined): string[] {
    const pattern = filter?.startsWith("name=") === true ? new RegExp(filter.slice("name=".length)) : undefined;
    return [...this.containers].filter((name) => pattern?.test(name) ?? true).map((name) => `${name}\n`);
  }

  private async listen(): Promise<void> {
    const server = createServer((request, response) => void this.receive(request, response));
    this.port = Number((await LocalServer.listen(server, this.hostPort)).port);
    this.server = server;
  }

  private async close(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    if (server !== undefined) await LocalServer.close(server);
  }

  /** The Collector runs again, and answers the requests that it held. */
  private resume(): void {
    this.state = "running";
    for (const answer of this.held.splice(0)) answer();
  }

  private async receive(request: IncomingMessage, response: ServerResponse): Promise<void> {
    let body: Buffer;
    try {
      body = await RequestBody.of(request);
    } catch {
      return;
    }
    const answer = (): void => this.answer(request, response, body);
    if (this.state === "paused") this.held.push(answer);
    else answer();
  }

  private answer(request: IncomingMessage, response: ServerResponse, body: Buffer): void {
    response.setHeader("Content-Type", "application/json");
    if (this.#key === undefined || request.headers.authorization !== `Bearer ${this.#key}`) {
      response.writeHead(401).end('{"code":16,"message":"provided authorization does not match expected scheme or token"}');
      return;
    }
    this.exports.push(this.change(gunzipSync(body).toString("utf8"), this.exports.length + 1));
    response.writeHead(200).end('{"partialSuccess":{}}');
  }
}

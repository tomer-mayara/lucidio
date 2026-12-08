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
 * test of the whole manual check with no Docker. `docker start` starts an
 * HTTP server on 127.0.0.1 in the place of the container. The server acts as
 * the Collector with the configuration of the check:
 *
 * - It refuses each request that does not have the key of `docker create`
 *   with 401, as the extension `bearertokenauth` does.
 * - It accepts each other request with 200 and an empty partial success, and
 *   keeps the JSON of the request as one export. A test can change the
 *   exports.
 * - `docker cp` out of the container writes each export as one line, as the
 *   file exporter does.
 */
export class FakeCollector implements DockerCommand {
  private static readonly success: DockerResult = { exitCode: 0, stdout: "", stderr: "" };

  /** The key of the environment of `docker create`. */
  #key: string | undefined;
  private server: Server | undefined;
  private port = 0;
  private readonly exports: string[] = [];
  /** The names of the containers that exist. */
  private readonly containers = new Set<string>();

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

  async run(args: readonly string[], env: Readonly<Record<string, string>> = {}): Promise<DockerResult> {
    const [command, first = "", second = ""] = args;
    switch (command) {
      case "create":
        this.#key = env[CollectorConfig.keyVariable];
        this.containers.add(args[args.indexOf("--name") + 1] ?? "");
        return { ...FakeCollector.success, stdout: "4f1c0de2b7a9\n" };
      case "start":
        if (this.answers) await this.listen();
        return FakeCollector.success;
      case "port":
        return { ...FakeCollector.success, stdout: `127.0.0.1:${this.answers ? this.port : 1}\n` };
      case "cp":
        if (first !== "--archive") writeFileSync(second, this.exports.map((line) => `${line}\n`).join(""));
        return FakeCollector.success;
      case "stop":
        await this.close();
        return FakeCollector.success;
      case "rm":
        await this.close();
        this.containers.delete(args.at(-1) ?? "");
        return FakeCollector.success;
      case "ps":
        return { ...FakeCollector.success, stdout: [...this.containers].map((name) => `${name}\n`).join("") };
      default:
        return FakeCollector.success;
    }
  }

  private async listen(): Promise<void> {
    const server = createServer((request, response) => void this.receive(request, response));
    this.port = Number((await LocalServer.listen(server)).port);
    this.server = server;
  }

  private async close(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    if (server !== undefined) await LocalServer.close(server);
  }

  private async receive(request: IncomingMessage, response: ServerResponse): Promise<void> {
    let body: Buffer;
    try {
      body = await RequestBody.of(request);
    } catch {
      return;
    }
    response.setHeader("Content-Type", "application/json");
    if (this.#key === undefined || request.headers.authorization !== `Bearer ${this.#key}`) {
      response.writeHead(401).end('{"code":16,"message":"provided authorization does not match expected scheme or token"}');
      return;
    }
    this.exports.push(this.change(gunzipSync(body).toString("utf8"), this.exports.length + 1));
    response.writeHead(200).end('{"partialSuccess":{}}');
  }
}

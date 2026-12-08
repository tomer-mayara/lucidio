import assert from "node:assert/strict";
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { CollectorFileTail } from "../fixtures/otel-collector/collector-file.ts";
import { CollectorContainer } from "../fixtures/otel-collector/collector-container.ts";
import { FakeDockerCommand } from "../fixtures/otel-collector/fake-docker-command.ts";
import { LiveCollectorSettings } from "../fixtures/otel-collector/live-collector-settings.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// The parts of the live helper of item 8 that need no Docker (plan of the policy file and the OTEL records,
// item 8): the arguments, the container with a fixed name and port, the container of an earlier run, the
// state of the container, and the read of the new records of the file of the Collector. All values here
// are fake.

const name = "lucidio-collector-live";
const key = "test-key-live-check";

/** One export of the file exporter with one record for each body, on one line with its line end. */
function exportLine(...bodies: readonly string[]): string {
  const logRecords = bodies.map((body) => ({ severityNumber: 9, severityText: "INFO", body: { stringValue: body } }));
  return `${JSON.stringify({ resourceLogs: [{ scopeLogs: [{ logRecords }] }] })}\n`;
}

/** Starts a container of the live helper with the fake docker command, on the port 4318 of 127.0.0.1. */
async function startLive(docker: FakeDockerCommand, folder: string): Promise<CollectorContainer> {
  docker.answer("port", { exitCode: 0, stdout: "127.0.0.1:4318\n", stderr: "" });
  return CollectorContainer.start({ docker, folder: join(folder, "container"), key, timeoutMs: 1000, answers: () => Promise.resolve(true), name, hostPort: 4318 });
}

test("the helper uses the port 4318 by default, and reads --port, also in the form --port=value", () => {
  assert.equal(LiveCollectorSettings.read([]).port, 4318);
  assert.equal(LiveCollectorSettings.read(["--port", "4319"]).port, 4319);
  assert.equal(LiveCollectorSettings.read(["--port=1024"]).port, 1024);
  assert.equal(LiveCollectorSettings.read(["--port", "65535"]).port, 65535);
});

test("--port must be a whole number from 1024 to 65535, and the helper knows no other option and no other argument", () => {
  for (const value of ["", "1023", "65536", "0", "-4318", "4318.5", "1e4", "0x10E1", " 4318", "port", "123456"]) {
    assert.throws(() => LiveCollectorSettings.read(["--port", value]), /--port/, `--port ${value} was not refused`);
  }
  for (const args of [["--timeout", "60"], ["-p", "4318"], ["--help"], ["--port"], ["4318"], ["--port", "4318", "--port", "4319", "extra"]]) {
    assert.throws(() => LiveCollectorSettings.read(args), /argument|option/, `[${args.join(" ")}] was not refused`);
  }
});

test("the usage names the program and its option", () => {
  assert.equal(LiveCollectorSettings.usage, "Usage: node dist/test/manual/otel-collector-live.js [--port <1024 to 65535>]");
});

test("the container of the helper has a fixed name, and Docker publishes the fixed port on 127.0.0.1 only", async (t) => {
  const docker = new FakeDockerCommand();

  const container = await startLive(docker, TemporaryFolder.create(t));

  const create = docker.calls[0]?.args ?? [];
  assert.deepEqual(create.slice(0, 7), ["create", "--pull", "never", "--name", name, "--publish", "127.0.0.1:4318:4318"]);
  assert.equal(container.name, name);
  assert.equal(container.logsEndpoint, "http://127.0.0.1:4318/v1/logs");
  assert.ok(docker.calls[0]?.env["LUCIDIO_COLLECTOR_KEY"] === key, "docker create does not give the key to the container");
  assert.ok(
    docker.calls.every((call) => call.args.every((arg) => !arg.includes(key))),
    "An argument of docker has the key",
  );
});

test("a start fails when Docker publishes the Collector on another port than the port of the helper", async (t) => {
  const docker = new FakeDockerCommand();
  docker.answer("port", { exitCode: 0, stdout: "127.0.0.1:32768\n", stderr: "" });

  await assert.rejects(
    CollectorContainer.start({ docker, folder: join(TemporaryFolder.create(t), "container"), key, timeoutMs: 1000, answers: () => Promise.resolve(true), name, hostPort: 4318 }),
    /4318/,
  );
  assert.deepEqual(docker.calls.at(-1)?.args, ["rm", "--force", name]);
});

test("the container of an earlier run goes before the start, and the helper knows that it went", async () => {
  const docker = new FakeDockerCommand();
  docker.answer("ps", { exitCode: 0, stdout: `${name}\n`, stderr: "" });

  assert.equal(await CollectorContainer.removeEarlier(docker, name), true);
  assert.deepEqual(
    docker.calls.map((call) => call.args),
    [
      ["ps", "--all", "--filter", `name=^${name}$`, "--format", "{{.Names}}"],
      ["rm", "--force", name],
    ],
  );

  const none = new FakeDockerCommand();
  assert.equal(await CollectorContainer.removeEarlier(none, name), false);
  assert.deepEqual(
    none.calls.map((call) => call.args[0]),
    ["ps"],
  );
});

test("the status of the container is its state and the time of its last start, from docker inspect", async (t) => {
  const docker = new FakeDockerCommand();
  const container = await startLive(docker, TemporaryFolder.create(t));
  docker.answer("inspect", { exitCode: 0, stdout: "paused 2026-12-08T18:31:10.584Z\n", stderr: "" });

  assert.deepEqual(await container.status(), { state: "paused", startedAt: "2026-12-08T18:31:10.584Z" });
  assert.deepEqual(docker.calls.at(-1)?.args, ["inspect", "--format", "{{.State.Status}} {{.State.StartedAt}}", name]);

  docker.answer("inspect", { exitCode: 1, stdout: "", stderr: `Error: no such object: ${name}\n` });
  await assert.rejects(container.status(), /no such object/);
});

test("the tail gives only the new complete exports of the file, and waits for the end of a line that the Collector still writes", (t) => {
  const path = join(TemporaryFolder.create(t), "records.jsonl");
  const tail = new CollectorFileTail();
  const third = exportLine("three");
  writeFileSync(path, `${exportLine("one")}${exportLine("two")}${third.slice(0, 20)}`);

  const first = tail.readNew(path);
  assert.deepEqual(
    first.records.map((record) => record.body),
    ["one", "two"],
  );
  assert.equal(first.exports, 2);
  assert.equal(tail.readNew(path).records.length, 0);

  appendFileSync(path, third.slice(20));
  const second = tail.readNew(path);
  assert.deepEqual(
    second.records.map((record) => record.body),
    ["three"],
  );
});

test("the tail numbers the exports from the start of the file, and reads a new file from its start", (t) => {
  const path = join(TemporaryFolder.create(t), "records.jsonl");
  const tail = new CollectorFileTail();
  writeFileSync(path, exportLine("one"));
  tail.readNew(path);

  appendFileSync(path, "not JSON\n");
  assert.deepEqual(tail.readNew(path).problems, ["export 2 is not JSON"]);

  // A Collector that starts again begins a new file. A shorter file is a new file.
  writeFileSync(path, exportLine("new"));
  assert.deepEqual(
    tail.readNew(path).records.map((record) => record.body),
    ["new"],
  );

  // The helper also tells the tail when the Collector started again, because the new file can be longer.
  writeFileSync(path, `${exportLine("again")}${exportLine("and again")}`);
  tail.restart();
  assert.deepEqual(
    tail.readNew(path).records.map((record) => record.body),
    ["again", "and again"],
  );
});

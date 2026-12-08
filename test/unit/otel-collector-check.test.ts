import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { CheckReport, CheckStopped } from "../fixtures/otel-collector/check-report.ts";
import { CollectorCheckSettings } from "../fixtures/otel-collector/collector-check-settings.ts";
import { CollectorConfig } from "../fixtures/otel-collector/collector-config.ts";
import { CollectorContainer } from "../fixtures/otel-collector/collector-container.ts";
import { FakeDockerCommand } from "../fixtures/otel-collector/fake-docker-command.ts";
import { RecordingLogTransport } from "../fixtures/otel-collector/recording-log-transport.ts";
import { FakeLogTransport } from "../fixtures/fake-log-transport.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// The parts of the manual check with the OpenTelemetry Collector (plan of the policy file and the
// OTEL records, item 7) that need no Docker: the arguments, the report, the configuration, and the
// Docker commands of the container, with a fake Docker command. All values here are fake.

/** A fake test key. */
const key = "fake-key-0123456789";
/** The pinned image of the Collector: the tag and the digest of the index. */
const pinnedImage = /^otel\/opentelemetry-collector-contrib:0\.166\.0@sha256:[0-9a-f]{64}$/;

/** Checks that the arguments are refused with a message that names `what`. */
function assertRefused(args: readonly string[], what: RegExp): void {
  assert.throws(
    () => CollectorCheckSettings.read(args),
    (error: unknown) => error instanceof Error && what.test(error.message),
    `The arguments [${args.join(" ")}] were not refused with a message about ${String(what)}`,
  );
}

/** A console that keeps the lines of the report. */
function reportLines(secrets: readonly string[] = []): { report: CheckReport; lines: string[] } {
  const lines: string[] = [];
  return { report: new CheckReport({ line: (text) => lines.push(text) }, secrets), lines };
}

test("the check waits 60 seconds by default, and reads --timeout in seconds, also in the form --timeout=value", () => {
  assert.equal(CollectorCheckSettings.read([]).timeoutMs, 60_000);
  assert.equal(CollectorCheckSettings.read(["--timeout", "10"]).timeoutMs, 10_000);
  assert.equal(CollectorCheckSettings.read(["--timeout=600"]).timeoutMs, 600_000);
});

test("--timeout must be a whole number of seconds from 10 to 600", () => {
  for (const value of ["", "9", "601", "-10", "1.5", "1e2", "0x20", " 60", "sixty"]) assertRefused(["--timeout", value], /--timeout/);
});

test("an unknown option, an option with no value, or an argument that is not an option is refused", () => {
  for (const args of [["--fast"], ["-t", "60"], ["--help"], ["--timeout"], ["60"], ["http://127.0.0.1:4318/v1/logs"]]) assertRefused(args, /argument|option/);
});

test("the usage names the program and its option", () => {
  assert.equal(CollectorCheckSettings.usage, "Usage: node dist/test/manual/otel-collector-check.js [--timeout <10 to 600 seconds>]");
});

test("the report numbers each check, writes PASS or FAIL with what it compared, and then the summary", async () => {
  const { report, lines } = reportLines();

  await report.step("start", () => "the Collector answers.");
  report.compare("time", "each timeUnixNano is the time of its line.", []);
  report.compare("severity", "13 WARN for error and gap lines.", ["record 3: severityText is INFO, not WARN", "record 9: severityNumber is 9, not 13"]);

  assert.equal(report.summary(), false);
  assert.deepEqual(lines, [
    "1. PASS start: the Collector answers.",
    "2. PASS time: each timeUnixNano is the time of its line.",
    "3. FAIL severity: 13 WARN for error and gap lines. 2 problems: record 3: severityText is INFO, not WARN; record 9: severityNumber is 9, not 13.",
    "Summary: 3 checks, 2 passed.",
  ]);
});

test("the report gives at most 3 problems of a check, and the summary is true when each check passed", () => {
  const { report, lines } = reportLines();
  report.compare("order", "the bodies.", ["a", "b", "c", "d"]);
  assert.equal(lines[0], "1. FAIL order: the bodies. 4 problems: a; b; c; and 1 more.");

  const passing = reportLines();
  passing.report.compare("scope", "the scope.", []);
  assert.equal(passing.report.summary(), true);
  assert.deepEqual(passing.lines, ["1. PASS scope: the scope.", "Summary: 1 check, 1 passed."]);
});

test("a step that throws writes FAIL with the reason, and stops the check", async () => {
  const { report, lines } = reportLines();

  await assert.rejects(
    report.step("send", () => Promise.reject(new Error("The send buffer still has 2 line files after 60 s."))),
    (error: unknown) => error instanceof CheckStopped,
  );

  assert.equal(report.summary(), false);
  assert.deepEqual(lines, ["1. FAIL send: The send buffer still has 2 line files after 60 s.", "Summary: 1 check, 0 passed. The check stopped after a failure."]);
});

test("an error that the check did not expect writes FAIL with its message, and the summary tells that the check stopped", () => {
  const { report, lines } = reportLines();
  report.compare("buffer", "the lines.", []);

  report.stop("error", new TypeError("Cannot read properties of undefined"));

  assert.equal(report.summary(), false);
  assert.deepEqual(lines, ["1. PASS buffer: the lines.", "2. FAIL error: Cannot read properties of undefined", "Summary: 2 checks, 1 passed. The check stopped after a failure."]);
});

test("the report never writes a secret: it writes [test key] in its place", async () => {
  const { report, lines } = reportLines([key, "fake-wrong-key"]);

  await report.step("wrong-key", () => `the header was Bearer ${key}, and then fake-wrong-key.`);
  report.compare("cleanup", "the container is gone.", [`docker said ${key}`]);

  assert.deepEqual(lines, ["1. PASS wrong-key: the header was Bearer [test key], and then [test key].", "2. FAIL cleanup: the container is gone. 1 problem: docker said [test key]."]);
});

test("the configuration has the OTLP receiver with HTTP only on 0.0.0.0:4318, the key from the environment, and the file exporter in JSON", () => {
  const text = CollectorConfig.text();

  assert.match(text, /^receivers:\n {2}otlp:\n {4}protocols:\n {6}http:\n {8}endpoint: 0\.0\.0\.0:4318\n {8}auth:\n {10}authenticator: bearertokenauth\n/m);
  assert.doesNotMatch(text, /grpc/);
  assert.match(text, /^ {4}scheme: Bearer\n {4}token: \$\{env:LUCIDIO_COLLECTOR_KEY\}\n/m);
  assert.match(text, /^ {2}file:\n {4}path: \/lucidio\/output\/records\.jsonl\n {4}format: json\n/m);
  assert.match(text, /^ {4}logs:\n {6}receivers: \[otlp\]\n {6}exporters: \[file\]\n/m);
  assert.equal(CollectorConfig.outputPath, "/lucidio/output/records.jsonl");
});

test("the container starts from the pinned image, with the port on 127.0.0.1 only, and the key only in the environment of docker create", async (t) => {
  const docker = new FakeDockerCommand();
  const folder = join(TemporaryFolder.create(t), "container");
  const asked: string[] = [];

  const container = await CollectorContainer.start({ docker, folder, key, timeoutMs: 1000, answers: (address) => Promise.resolve(asked.push(address) > 0) });

  const [create, copy, start, port, ...others] = docker.calls;
  assert.deepEqual(others, []);
  assert.deepEqual(create?.args, ["create", "--pull", "never", "--name", container.name, "--publish", "127.0.0.1::4318", "--env", "LUCIDIO_COLLECTOR_KEY", CollectorContainer.image, "--config=/lucidio/collector.yaml"]);
  assert.match(CollectorContainer.image, pinnedImage);
  assert.ok(create?.env["LUCIDIO_COLLECTOR_KEY"] === key, "docker create does not give the key to the container");
  assert.deepEqual(copy?.args, ["cp", "--archive", `${folder}/.`, `${container.name}:/lucidio`]);
  assert.deepEqual(start?.args, ["start", container.name]);
  assert.deepEqual(port?.args, ["port", container.name, "4318/tcp"]);
  assert.ok(
    docker.calls.every((call) => call.args.every((arg) => !arg.includes(key))),
    "An argument of docker has the key",
  );
  assert.ok(
    docker.calls.slice(1).every((call) => Object.keys(call.env).length === 0),
    "Another docker command than create has an environment variable",
  );
  assert.equal(container.logsEndpoint, "http://127.0.0.1:32768/v1/logs");
  assert.deepEqual(asked, ["http://127.0.0.1:32768/v1/logs"]);
  assert.match(container.name, /^lucidio-collector-check-[0-9a-f]{8}$/);
});

test("the files for the container are the configuration, with no key, and an empty folder for the output, which only the owner can open", async (t) => {
  const folder = join(TemporaryFolder.create(t), "container");

  await CollectorContainer.start({ docker: new FakeDockerCommand(), folder, key, timeoutMs: 1000, answers: () => Promise.resolve(true) });

  const config = readFileSync(join(folder, "collector.yaml"), "utf8");
  assert.equal(config, CollectorConfig.text());
  assert.equal(config.includes(key), false);
  assert.equal(statSync(join(folder, "collector.yaml")).mode & 0o777, 0o600);
  assert.equal(statSync(join(folder, "output")).mode & 0o777, 0o700);
  assert.equal(statSync(folder).mode & 0o777, 0o700);
});

test("the container stops, copies the file of the Collector out, and goes, with the commands of docker", async (t) => {
  const docker = new FakeDockerCommand();
  const container = await CollectorContainer.start({ docker, folder: join(TemporaryFolder.create(t), "container"), key, timeoutMs: 1000, answers: () => Promise.resolve(true) });
  const calls = docker.calls.length;

  await container.stop();
  await container.copyOutput("/fake/records.jsonl");
  await container.remove();

  assert.deepEqual(
    docker.calls.slice(calls).map((call) => call.args),
    [
      ["stop", "--time", "30", container.name],
      ["cp", `${container.name}:/lucidio/output/records.jsonl`, "/fake/records.jsonl"],
      ["rm", "--force", container.name],
    ],
  );
});

test("a start that fails removes the container, and names the reason of docker: for a missing image, the pull command", async (t) => {
  const docker = new FakeDockerCommand();
  docker.answer("create", { exitCode: 1, stdout: "", stderr: "Error response from daemon: No such image: otel/opentelemetry-collector-contrib:0.166.0\n" });

  await assert.rejects(
    CollectorContainer.start({ docker, folder: join(TemporaryFolder.create(t), "container"), key, timeoutMs: 1000, answers: () => Promise.resolve(true) }),
    (error: unknown) => error instanceof Error && error.message.includes("No such image") && error.message.includes(`docker pull ${CollectorContainer.image}`),
  );
  assert.deepEqual(docker.calls.at(-1)?.args.slice(0, 2), ["rm", "--force"]);
});

test("a Collector that does not answer in time fails the start, with its last log lines, and the container goes", async (t) => {
  const docker = new FakeDockerCommand();
  docker.answer("logs", { exitCode: 0, stdout: "", stderr: "Error: failed to get config\n" });

  await assert.rejects(
    CollectorContainer.start({ docker, folder: join(TemporaryFolder.create(t), "container"), key, timeoutMs: 100, answers: () => Promise.resolve(false) }),
    (error: unknown) => error instanceof Error && /did not answer .* in 0\.1 s/.test(error.message) && error.message.includes("Error: failed to get config"),
  );
  assert.deepEqual(
    docker.calls.slice(-2).map((call) => call.args[0]),
    ["logs", "rm"],
  );
});

test("a port that Docker did not publish on 127.0.0.1 fails the start", async (t) => {
  const docker = new FakeDockerCommand();
  docker.answer("port", { exitCode: 0, stdout: "0.0.0.0:32768\n[::]:32768\n", stderr: "" });

  await assert.rejects(
    CollectorContainer.start({ docker, folder: join(TemporaryFolder.create(t), "container"), key, timeoutMs: 1000, answers: () => Promise.resolve(true) }),
    /127\.0\.0\.1/,
  );
  assert.equal(docker.calls.at(-1)?.args[0], "rm");
});

test("the leftovers are the containers of the check that Docker still has, also of an earlier check", async () => {
  const docker = new FakeDockerCommand();
  assert.deepEqual(await CollectorContainer.leftovers(docker), []);

  docker.answer("ps", { exitCode: 0, stdout: "lucidio-collector-check-0a1b2c3d\nlucidio-collector-check-4e5f6a7b\n", stderr: "" });

  assert.deepEqual(await CollectorContainer.leftovers(docker), ["lucidio-collector-check-0a1b2c3d", "lucidio-collector-check-4e5f6a7b"]);
  assert.deepEqual(docker.calls[0]?.args, ["ps", "--all", "--filter", "name=^lucidio-collector-check-", "--format", "{{.Names}}"]);
});

test("the recording transport keeps the status, the body and the size of each request, and gives the answer of the transport", async () => {
  const fake = new FakeLogTransport();
  fake.answerNext(FakeLogTransport.answer(200, '{"partialSuccess":{}}'), FakeLogTransport.answer(401, '{"code":16}'), FakeLogTransport.noConnection());
  const transport = new RecordingLogTransport(fake);
  const request = { url: "http://127.0.0.1:4318/v1/logs", headers: { Authorization: `Bearer ${key}` }, body: new Uint8Array(12), signal: new AbortController().signal };

  assert.equal((await transport.send(request)).status, 200);
  assert.equal((await transport.send(request)).status, 401);
  await assert.rejects(transport.send(request));

  assert.deepEqual(transport.answers, [
    { status: 200, body: '{"partialSuccess":{}}', requestBytes: 12 },
    { status: 401, body: '{"code":16}', requestBytes: 12 },
  ]);
  assert.equal(transport.failures, 1);
  assert.equal(JSON.stringify(transport).includes(key), false);
  fake.online = false;
  assert.equal(transport.isOnline(), false);
});

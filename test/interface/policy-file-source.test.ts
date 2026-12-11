import assert from "node:assert/strict";
import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import type { Policy } from "../../src/lucidio-app/policy/policy.ts";
import { PolicyFileSource, type PathFacts, type PolicyFileSystem } from "../../src/lucidio-app/shell/policy-file-source.ts";
import { FakePolicyFileSystem } from "../fixtures/fake-policy-file-system.ts";
import { Poll } from "../fixtures/poll.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

/** A placeholder key. No console error may have it. */
const key = "Bearer test-key-5b1f0c9e2d7a";
const systemPath = PolicyFileSource.systemPath;
/** The end of a console error when the source has no policy yet, and when it has one. */
const noPolicy = "Until it has a policy, the prompt lines have no policy decision.";
const keepsPolicy = "It keeps the last policy that it read.";
/** 1 MiB: the size of the largest policy file that the source reads. */
const largestFile = 1024 * 1024;

/** The text of a policy file with the id `id`, and these other fields. */
function policyText(id: string, fields: object = {}): string {
  return JSON.stringify({ formatVersion: 1, id, otel: { logsEndpoint: "https://otel.example.com/v1/logs", headers: { Authorization: key } }, rules: [], ...fields });
}

/** The text of a policy file with the id `id` and spaces at its end, so that it has `size` bytes. JSON permits spaces after the object. */
function policyTextOfSize(id: string, size: number): string {
  const text = policyText(id);
  return text + " ".repeat(size - text.length);
}

/** Writes the file with the mode `mode`, as it is, with no change by the umask. */
function write(path: string, content: string | Uint8Array, mode = 0o644): void {
  writeFileSync(path, content);
  chmodSync(path, mode);
}

/** A path of the development setting: `policy.json` in a new folder. With `text`, the file is there. */
function developmentFile(t: TestContext, text?: string): string {
  const path = join(TemporaryFolder.create(t), "policy.json");
  if (text !== undefined) write(path, text);
  return path;
}

/** The console error of the source about the file at `path`. */
function consoleError(path: string, reason: string, end: string): string {
  return `Lucidio cannot use the policy file ${path}: ${reason}. ${end}`;
}

/**
 * A source in a test, which the test stops at its end. It keeps each console
 * error, and the id of each policy that it gave, in their order. By default,
 * the timer of the checks does not run in the test: the test calls `check()`.
 */
class SourceRun {
  readonly errors: string[] = [];
  readonly policies: string[] = [];
  readonly source: PolicyFileSource;

  constructor(t: TestContext, policyFile: string | undefined, files?: PolicyFileSystem, policyCheckMs = 3_600_000) {
    this.source = PolicyFileSource.start({ policyFile, policyCheckMs }, (message) => this.errors.push(message), files);
    t.after(() => this.source.stop());
    this.source.follow((policy) => this.policies.push(SourceRun.idOf(policy)));
  }

  /** The id of the policy: each result of check 2 has it. */
  private static idOf(policy: Policy): string {
    return policy.checkModel("chatgpt-webapp", undefined).policyId;
  }
}

test("at the start, the source reads a usable file, and gives its policy to each follower at once", (t) => {
  const run = new SourceRun(t, developmentFile(t, policyText("finance-2026-12-07")));

  assert.deepEqual(run.policies, ["finance-2026-12-07"]);
  assert.deepEqual(run.errors, []);
});

test("with no file at the start, the source writes one console error, has no policy, and takes the file when it comes", (t) => {
  const path = developmentFile(t);
  const run = new SourceRun(t, path);
  run.source.check();

  assert.deepEqual(run.errors, [consoleError(path, "the file is missing", noPolicy)]);
  assert.deepEqual(run.policies, []);

  write(path, policyText("finance-2026-12-07"));
  run.source.check();

  assert.deepEqual(run.policies, ["finance-2026-12-07"]);
  assert.equal(run.errors.length, 1);
});

test("a new usable file takes the place of the policy at the next check, and a file with the same text gives no new policy", (t) => {
  const path = developmentFile(t, policyText("finance-2026-12-07"));
  const run = new SourceRun(t, path);

  run.source.check();
  write(path, policyText("finance-2026-12-08"));
  run.source.check();
  run.source.check();

  assert.deepEqual(run.policies, ["finance-2026-12-07", "finance-2026-12-08"]);
  assert.deepEqual(run.errors, []);
});

test("a new file that the app cannot use keeps the last policy, with one console error each time that the result of the check changes", (t) => {
  const path = developmentFile(t, policyText("finance-2026-12-07"));
  const run = new SourceRun(t, path);
  const unknownField = policyText("finance-2026-12-08", { workspaces: ["ws-1"] });

  for (const text of [unknownField, unknownField, "{", "{", policyText("finance-2026-12-07"), unknownField]) {
    write(path, text);
    run.source.check();
  }

  const unknownFieldError = consoleError(path, "the file has a field that the app does not know", keepsPolicy);
  assert.deepEqual(run.errors, [unknownFieldError, consoleError(path, "the file is not JSON in UTF-8", keepsPolicy), unknownFieldError]);
  assert.deepEqual(run.policies, ["finance-2026-12-07"]);
});

test("the source refuses a file that a group or other accounts can write to, also when only the mode changed", (t) => {
  const path = developmentFile(t, policyText("finance-2026-12-07"));
  const run = new SourceRun(t, path);

  for (const mode of [0o664, 0o644, 0o646, 0o666]) {
    chmodSync(path, mode);
    run.source.check();
  }

  const error = consoleError(path, "a group or other accounts can write to the file", keepsPolicy);
  assert.deepEqual(run.errors, [error, error]);
  assert.deepEqual(run.policies, ["finance-2026-12-07"]);
});

test("the source refuses a symbolic link and a folder at the path of the file", (t) => {
  const folder = TemporaryFolder.create(t);
  const target = join(folder, "target.json");
  write(target, policyText("finance-2026-12-07"));
  const link = join(folder, "policy.json");
  symlinkSync(target, link);
  const folderPath = join(folder, "folder.json");
  mkdirSync(folderPath);

  const linkRun = new SourceRun(t, link);
  const folderRun = new SourceRun(t, folderPath);

  assert.deepEqual(linkRun.errors, [consoleError(link, "the file is a symbolic link", noPolicy)]);
  assert.deepEqual(folderRun.errors, [consoleError(folderPath, "the file is not a regular file", noPolicy)]);
  assert.deepEqual([...linkRun.policies, ...folderRun.policies], []);
});

test("the source refuses a file larger than 1 MiB, and uses a file of 1 MiB", (t) => {
  const path = developmentFile(t, policyText("finance-2026-12-07"));
  const run = new SourceRun(t, path);

  write(path, policyTextOfSize("finance-2026-12-08", largestFile + 1));
  run.source.check();
  write(path, policyTextOfSize("finance-2026-12-09", largestFile));
  run.source.check();

  assert.deepEqual(run.errors, [consoleError(path, "the file is larger than 1 MiB", keepsPolicy)]);
  assert.deepEqual(run.policies, ["finance-2026-12-07", "finance-2026-12-09"]);
});

test("a console error names the path, the field and the rule, never a value of the file", (t) => {
  const path = developmentFile(t, policyText("secret-policy-id", { otel: { logsEndpoint: "http://otel.example.com/v1/logs", headers: { Authorization: key } } }));
  const run = new SourceRun(t, path);

  // The error of JSON.parse() has a part of the text. A file that is not UTF-8 has bytes that are not text.
  for (const content of [`{"otel": {"headers": {"Authorization": "${key}"`, `${key}`, Uint8Array.from([0x7b, 0xff, 0x7d])]) {
    write(path, policyText("secret-policy-id"));
    run.source.check();
    write(path, content);
    run.source.check();
  }

  const httpError = "otel.logsEndpoint must be https, except for an address on the laptop: localhost, 127.0.0.1 or [::1]";
  assert.equal(run.errors[0], consoleError(path, httpError, noPolicy));
  assert.deepEqual(run.errors.slice(1), Array<string>(3).fill(consoleError(path, "the file is not JSON in UTF-8", keepsPolicy)));
  for (const error of run.errors) {
    for (const value of [key, "test-key", "secret-policy-id", "otel.example.com"]) assert.ok(!error.includes(value), `The console error has "${value}": ${error}`);
  }
});

test("the source checks the file again each time of its setting", async (t) => {
  const path = developmentFile(t);
  const run = new SourceRun(t, path, undefined, 10);

  write(path, policyText("finance-2026-12-07"));

  await Poll.until("policy from the timer of the source", () => run.policies[0]);
});

test("after stop(), the source reads no file and writes no console error", async (t) => {
  const path = developmentFile(t, policyText("finance-2026-12-07"));
  const run = new SourceRun(t, path, undefined, 10);

  run.source.stop();
  write(path, policyText("finance-2026-12-08"));
  run.source.check();
  chmodSync(path, 0o666);
  run.source.check();
  await delay(50);

  assert.deepEqual(run.policies, ["finance-2026-12-07"]);
  assert.deepEqual(run.errors, []);
});

test("the development check accepts a file of the employee's account or of root, refuses a file of another account, and does not check the folders", (t) => {
  const path = "/Users/alex/lucidio-test/policy.json";
  const owners: readonly [owner: number, usable: boolean][] = [
    [FakePolicyFileSystem.employee, true],
    [0, true],
    [FakePolicyFileSystem.otherAccount, false],
  ];
  for (const [owner, usable] of owners) {
    const files = FakePolicyFileSystem.withFile(path, policyText("finance-2026-12-07"));
    files.change(path, { owner });
    // The folders of a development setting can have other owners and modes, for example a temporary folder.
    for (const folder of FakePolicyFileSystem.foldersOf(path)) files.change(folder, { owner: FakePolicyFileSystem.otherAccount, mode: 0o777 });

    const run = new SourceRun(t, path, files);

    assert.deepEqual(run.policies, usable ? ["finance-2026-12-07"] : [], `owner ${owner}`);
    assert.deepEqual(run.errors, usable ? [] : [consoleError(path, "the owner of the file is not root or the account of the app", noPolicy)]);
    assert.deepEqual(files.lstatCalls, []);
  }
});

test("the full check uses the policy file of the system when the file and each folder up to / have the owner root, and no group or other account can write to them", (t) => {
  const files = FakePolicyFileSystem.withFile(systemPath, policyText("finance-2026-12-07"));

  const run = new SourceRun(t, undefined, files);

  assert.equal(systemPath, "/Library/Application Support/Lucidio/policy.json");
  assert.deepEqual(run.policies, ["finance-2026-12-07"]);
  assert.deepEqual(run.errors, []);
  assert.deepEqual(files.lstatCalls, ["/", "/Library", "/Library/Application Support", "/Library/Application Support/Lucidio"]);
});

/** Starts a source of the full check with one change of the fake file system, and checks its one console error. */
function assertRefused(t: TestContext, path: string, change: Partial<PathFacts>, reason: string): FakePolicyFileSystem {
  const files = FakePolicyFileSystem.withFile(systemPath, policyText("finance-2026-12-07"));
  files.change(path, change);

  const run = new SourceRun(t, undefined, files);

  assert.deepEqual(run.errors, [consoleError(systemPath, reason, noPolicy)], `${path}: ${JSON.stringify(change)}`);
  assert.deepEqual(run.policies, []);
  assert.equal(files.openFiles, 0);
  return files;
}

test("the full check refuses the file when a folder up to / has another owner, can be written by a group or other accounts, is a symbolic link, or is not a folder", (t) => {
  for (const folder of FakePolicyFileSystem.foldersOf(systemPath)) {
    const problems: readonly [Partial<PathFacts>, string][] = [
      [{ owner: FakePolicyFileSystem.employee }, `the owner of the folder ${folder} is not root`],
      [{ mode: 0o775 }, `a group or other accounts can write to the folder ${folder}`],
      [{ mode: 0o757 }, `a group or other accounts can write to the folder ${folder}`],
      [{ kind: "link" }, `the folder ${folder} is a symbolic link`],
      [{ kind: "file" }, `${folder} is not a folder`],
    ];
    for (const [change, reason] of problems) assert.deepEqual(assertRefused(t, folder, change, reason).openCalls, []);
  }
});

test("the full check refuses a file that root does not own, also a file of the employee, a file that a group or other accounts can write to, a symbolic link, and an item that is not a file", (t) => {
  const problems: readonly [Partial<PathFacts>, string][] = [
    [{ owner: FakePolicyFileSystem.employee }, "the owner of the file is not root"],
    [{ owner: FakePolicyFileSystem.otherAccount }, "the owner of the file is not root"],
    [{ mode: 0o664 }, "a group or other accounts can write to the file"],
    [{ mode: 0o646 }, "a group or other accounts can write to the file"],
    [{ kind: "link" }, "the file is a symbolic link"],
    [{ kind: "folder" }, "the file is not a regular file"],
    [{ kind: "other" }, "the file is not a regular file"],
  ];
  for (const [change, reason] of problems) assertRefused(t, systemPath, change, reason);
});

test("the full check refuses a file larger than 1 MiB by the size of the open file, before it reads the file", (t) => {
  const files = assertRefused(t, systemPath, { size: largestFile + 1 }, "the file is larger than 1 MiB");

  assert.deepEqual(files.openCalls, [systemPath]);
  assert.equal(files.reads, 0);
});

test("the full check finds no policy file when a folder or the file is missing", (t) => {
  const missing: readonly [string, string][] = [
    ["/Library/Application Support/Lucidio", "the folder /Library/Application Support/Lucidio is missing"],
    [systemPath, "the file is missing"],
  ];
  for (const [path, reason] of missing) {
    const files = FakePolicyFileSystem.withFile(systemPath, policyText("finance-2026-12-07"));
    files.remove(path);

    const run = new SourceRun(t, undefined, files);

    assert.deepEqual(run.errors, [consoleError(systemPath, reason, noPolicy)]);
  }
});

test("at each check, the source does all of rule 3 again, opens the file one time, checks the open file, reads it and closes it", (t) => {
  const folder = "/Library/Application Support/Lucidio";
  const files = FakePolicyFileSystem.withFile(systemPath, policyText("finance-2026-12-07"));
  const run = new SourceRun(t, undefined, files);

  // A change of a mode changes no text and no time of the file.
  files.change(folder, { mode: 0o777 });
  run.source.check();
  files.change(folder, { mode: 0o755 });
  run.source.check();

  assert.deepEqual(run.errors, [consoleError(systemPath, `a group or other accounts can write to the folder ${folder}`, keepsPolicy)]);
  assert.deepEqual(run.policies, ["finance-2026-12-07"]);
  assert.equal(files.lstatCalls.length, 12);
  assert.equal(files.lstatCalls.includes(systemPath), false, "The source used the facts of the path, not of the open file");
  assert.deepEqual(files.openCalls, [systemPath, systemPath]);
  assert.equal(files.reads, 2);
  assert.equal(files.openFiles, 0);
});

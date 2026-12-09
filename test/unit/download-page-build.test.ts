import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { DownloadPage } from "../../src/macos-release/download-page.ts";
import { DownloadPageBuild } from "../../src/macos-release/download-page-build.ts";
import { DownloadPageCheck } from "../../src/macos-release/download-page-check.ts";
import { ReleaseListCheck } from "../../src/macos-release/release-list-check.ts";
import { ExampleReleases } from "../fixtures/macos-release/example-releases.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// DownloadPageBuild does the work of `bun run download-page` (work item 6 of
// the macOS plan). It reads releases.json, makes the page and runs the page
// check (rule 21). Only when the list and the page pass each check, it writes
// index.html and releases.json to the output folder.

/** Writes the list `value` to releases.json in `folder`, in one line, as a person or a script can write it. Gives the path. */
function writeList(folder: string, value: object): string {
  const path = join(folder, "releases.json");
  writeFileSync(path, JSON.stringify(value));
  return path;
}

test("writes index.html and releases.json when the list and the page pass each check", (t) => {
  const folder = TemporaryFolder.create(t);
  const output = join(folder, "download-page");

  const results = DownloadPageBuild.make(writeList(folder, ExampleReleases.value()), output);

  assert.deepEqual(
    results.flatMap((result) => result.report()),
    [`Passed: ${ReleaseListCheck.checkName}`, `Passed: ${DownloadPageCheck.checkName}`],
  );
  assert.deepEqual(readdirSync(output).toSorted(), ["index.html", "releases.json"]);
  assert.equal(readFileSync(join(output, "index.html"), "utf8"), DownloadPage.html(ExampleReleases.list()));
  assert.equal(readFileSync(join(output, "releases.json"), "utf8"), ExampleReleases.list().text());
});

test("writes no file when releases.json breaks its contract", (t) => {
  const folder = TemporaryFolder.create(t);
  const output = join(folder, "download-page");
  const value = ExampleReleases.value();

  const results = DownloadPageBuild.make(writeList(folder, { ...value, versions: value.versions.toReversed() }), output);

  assert.deepEqual(
    results.flatMap((result) => result.report()),
    [`FAILED: ${ReleaseListCheck.checkName}`, "  versions[1].version 0.3.0 must be lower than 0.2.0 in versions[0]: the list goes from the newest to the oldest version"],
  );
  assert.equal(existsSync(output), false);
});

test("writes no file when the page fails the page check: a change with an absolute address", (t) => {
  const folder = TemporaryFolder.create(t);
  const output = join(folder, "download-page");
  const value = ExampleReleases.value();
  const [newest, ...others] = value.versions;

  const [listResult, pageResult] = DownloadPageBuild.make(
    writeList(folder, { ...value, versions: [{ ...newest, changes: ["Read the notes at https://example.com/notes."] }, ...others] }),
    output,
  );

  assert.deepEqual(listResult.report(), [`Passed: ${ReleaseListCheck.checkName}`]);
  assert.equal(pageResult.passed, false);
  assert.equal(pageResult.problems.length, 1);
  assert.match(pageResult.problems[0], /^Line \d+: the page has the absolute address https:\/\/example\.com\/notes outside a link to a package \(rule 21\)\.$/u);
  assert.equal(existsSync(output), false);
});

test("replaces the files of an earlier run", (t) => {
  const folder = TemporaryFolder.create(t);
  const output = join(folder, "download-page");
  const value = ExampleReleases.value();
  const shorter = { ...value, versions: value.versions.slice(1) };

  DownloadPageBuild.make(writeList(folder, value), output);
  DownloadPageBuild.make(writeList(folder, shorter), output);

  assert.equal(readFileSync(join(output, "index.html"), "utf8"), DownloadPage.html(ExampleReleases.list(shorter)));
  assert.equal(readFileSync(join(output, "releases.json"), "utf8"), ExampleReleases.list(shorter).text());
});

test("throws when it cannot read releases.json", (t) => {
  const folder = TemporaryFolder.create(t);

  assert.throws(() => DownloadPageBuild.make(join(folder, "missing.json"), join(folder, "download-page")), { code: "ENOENT" });
});

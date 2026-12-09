import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ReleaseList } from "../../src/macos-release/release-list.ts";
import { ExampleReleases, type ExampleVersion } from "../fixtures/macos-release/example-releases.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// ReleaseList reads and writes releases.json, the list of the signed versions
// on the download page (rules 11 and 18 of the macOS plan, decision I13). It
// checks each field of the contract, and the rules that the JSON Schema
// cannot check: each version one time, from the newest to the oldest, and the
// file name and the download address of each package. The interface test
// release-list.test.ts checks that it agrees with the JSON Schema.

/** The problems that ReleaseList finds in the JSON text `text`. Empty when it accepts the text. */
function problemsOfText(text: string): readonly string[] {
  const reading = ReleaseList.parse(text);
  return "problems" in reading ? reading.problems : [];
}

/** The problems that ReleaseList finds in the list `value`. Empty when it accepts the list. */
function problemsOf(value: unknown): readonly string[] {
  return problemsOfText(JSON.stringify(value));
}

/** The example list with only these versions. */
function listOf(...versions: ExampleVersion[]): object {
  return { formatVersion: 1, versions };
}

/** The version 0.3.0 of the example list, with the version `version` and the package of that version. */
function exampleVersion(version: string): ExampleVersion {
  const [newest] = ExampleReleases.value().versions;
  const fileName = `Lucidio-${version}.pkg`;
  return { ...newest, version, package: { ...newest.package, fileName, url: `https://github.com/example-owner/lucidio-releases/releases/download/v${version}/${fileName}` } };
}

test("reads each version of releases.json, from the newest to the oldest, with each field", () => {
  const reading = ReleaseList.parse(ExampleReleases.text());

  assert.ok("list" in reading, "ReleaseList refuses the example releases.json");
  assert.deepEqual(reading.list.versions, ExampleReleases.value().versions);
});

test("writes the list with the fields in the order of the contract, two spaces for each level and a line end at the end", (t) => {
  const reversed = ExampleReleases.value().versions.map((version) => {
    const { package: releasePackage, ...fields } = version;
    const packageFields = Object.fromEntries(Object.entries(releasePackage).reverse());
    return Object.fromEntries([["package", packageFields], ...Object.entries(fields).reverse()]);
  });
  const path = join(TemporaryFolder.create(t), "releases.json");

  ExampleReleases.list({ versions: reversed, formatVersion: 1 }).write(path);

  assert.equal(readFileSync(path, "utf8"), `${JSON.stringify(ExampleReleases.value(), null, 2)}\n`);
});

test("the text that it writes gives the same list again", () => {
  const list = ExampleReleases.list();

  assert.deepEqual(ExampleReleases.list(JSON.parse(list.text()) as object).versions, list.versions);
});

test("refuses a text that is not JSON, a value that is not a JSON object, and a list with no version", () => {
  const [notJson] = problemsOfText("{ formatVersion: 1 }");

  assert.match(notJson ?? "", /^the file is not JSON: ./);
  assert.deepEqual(problemsOf([ExampleReleases.value()]), ["the file must be a JSON object"]);
  assert.deepEqual(problemsOf({ formatVersion: 1, versions: [] }), ["versions must be a list with one version or more"]);
  assert.deepEqual(problemsOf({ formatVersion: 1 }), ["versions is missing"]);
});

test("refuses a version that is in the list more than one time", () => {
  assert.deepEqual(problemsOf(listOf(exampleVersion("0.3.0"), exampleVersion("0.2.0"), exampleVersion("0.3.0"))), [
    "versions[2].version 0.3.0 is also in versions[0]: each version is in the list one time",
  ]);
  assert.deepEqual(problemsOf(listOf(exampleVersion("0.2.0"), exampleVersion("0.2.0"))), ["versions[1].version 0.2.0 is also in versions[0]: each version is in the list one time"]);
});

test("refuses versions that do not go from the newest to the oldest, and compares each number of a version as a number", () => {
  assert.deepEqual(problemsOf(listOf(exampleVersion("0.2.0"), exampleVersion("0.3.0"))), [
    "versions[1].version 0.3.0 must be lower than 0.2.0 in versions[0]: the list goes from the newest to the oldest version",
  ]);
  assert.deepEqual(problemsOf(listOf(exampleVersion("0.9.0"), exampleVersion("0.10.0"))), [
    "versions[1].version 0.10.0 must be lower than 0.9.0 in versions[0]: the list goes from the newest to the oldest version",
  ]);
  assert.deepEqual(problemsOf(listOf(exampleVersion("1.0.0"), exampleVersion("0.10.0"), exampleVersion("0.9.12"), exampleVersion("0.9.2"))), []);
});

test("refuses a package whose file name does not have the version of its item", () => {
  const version = exampleVersion("0.3.0");
  const otherName = exampleVersion("0.2.0").package;

  assert.deepEqual(problemsOf(listOf({ ...version, package: { ...version.package, fileName: otherName.fileName, url: otherName.url } })), [
    "versions[0].package.fileName must have the version of its item: Lucidio-0.3.0.pkg",
  ]);
});

test("refuses a download address that does not end with the file name of the package", () => {
  const version = exampleVersion("0.3.0");

  assert.deepEqual(problemsOf(listOf({ ...version, package: { ...version.package, url: exampleVersion("0.2.0").package.url } })), [
    "versions[0].package.url must end with the file name of the package: Lucidio-0.3.0.pkg",
  ]);
});

test("names each field that breaks a rule of the contract, and each field that is missing or that the contract does not have", () => {
  const { teamId, ...noTeamId } = exampleVersion("0.3.0");
  const broken = {
    ...noTeamId,
    version: "0.3",
    date: "2027-02-29",
    minimumMacOS: "13",
    architectures: ["arm64", "arm64"],
    packageIdentifiers: ["Lucidio"],
    changes: [""],
    newPolicyFields: ["records.text", "records.text"],
    electronMajorVersionChanged: "no",
    package: { fileName: "Lucidio.pkg", url: "http://example.com/Lucidio.pkg", size: 0, sha256: teamId, signature: "x" },
    latest: true,
  };

  assert.deepEqual(problemsOf({ formatVersion: 2, versions: [broken], latest: "0.3.0" }), [
    'the file has the field "latest", which the contract does not have',
    "formatVersion must be 1",
    'versions[0] has the field "latest", which the contract does not have',
    "versions[0].teamId is missing",
    "versions[0].version must be three numbers with no zero in front, for example 0.2.0",
    "versions[0].date must be a day in the form YYYY-MM-DD, for example 2027-01-20",
    "versions[0].minimumMacOS must be two or three numbers with no zero in front, for example 13.0",
    "versions[0].architectures must be a list with one architecture or more, each one time: arm64",
    "versions[0].packageIdentifiers must be a list with one identifier or more, each one time, in reverse domain name form, for example ai.lucidio.app.pkg.app",
    "versions[0].changes must be a list with one change or more, each a text with one character or more",
    "versions[0].newPolicyFields must be a list of names of policy fields, each one time, for example records.text",
    "versions[0].electronMajorVersionChanged must be true or false",
    'versions[0].package has the field "signature", which the contract does not have',
    "versions[0].package.fileName must be Lucidio-<version>.pkg, for example Lucidio-0.2.0.pkg",
    "versions[0].package.url must be the download address of a package in GitHub Releases: https://github.com/<owner>/<repository>/releases/download/<tag>/Lucidio-<version>.pkg",
    "versions[0].package.size must be a whole number of bytes, 1 or more",
    "versions[0].package.sha256 must be 64 hex digits in lower case",
  ]);
});

test("accepts the last day of February only in a leap year, and refuses a day or a month that is not in the calendar", () => {
  for (const date of ["2028-02-29", "2000-02-29", "2027-12-31"]) assert.deepEqual(problemsOf(listOf({ ...exampleVersion("0.3.0"), date })), [], date);
  for (const date of ["2027-02-29", "1900-02-29", "2027-04-31", "2027-13-01", "2027-00-10", "2027-01-00", "2027-1-20"]) {
    assert.deepEqual(problemsOf(listOf({ ...exampleVersion("0.3.0"), date })), ["versions[0].date must be a day in the form YYYY-MM-DD, for example 2027-01-20"], date);
  }
});

test("throws when it cannot read the file", (t) => {
  assert.throws(() => ReleaseList.read(join(TemporaryFolder.create(t), "releases.json")), { code: "ENOENT" });
});

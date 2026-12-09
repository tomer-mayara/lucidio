import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ReleaseList } from "../../src/macos-release/release-list.ts";
import { ContractSchema } from "../fixtures/contract-schema.ts";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";
import { SpecDocument } from "../fixtures/spec-document.ts";

// The file releases.json of the download page is a boundary, because IT can
// read it with a script (macOS plan, rules 11, 18 and 21, decision I13). Its
// JSON Schema comes from contracts/macos-release/release-list.tsp. The example
// of the fixtures and each example of docs/spec/macos-install.md must match it.
// `ReleaseList`, which reads and writes the file in the release tool, must
// agree with the JSON Schema. It also refuses a list that breaks a rule that
// the schema cannot check.

const schema = ContractSchema.load("ReleaseList.json");
/** The package of one version, in the GitHub Releases of the releases repository. */
const releasePackage = {
  fileName: "Lucidio-0.2.0.pkg",
  url: "https://github.com/example-owner/lucidio-releases/releases/download/v0.2.0/Lucidio-0.2.0.pkg",
  size: 120586240,
  sha256: "d09512eaee98b3e4dc2b2adf8b12e9464bb17f5a131b404833b474fc6d161781",
};
/** One version, with each field of the contract. */
const release = {
  version: "0.2.0",
  date: "2027-01-20",
  minimumMacOS: "13.0",
  architectures: ["arm64"],
  teamId: "EXAMPLE123",
  packageIdentifiers: ["ai.lucidio.app.pkg.app", "ai.lucidio.app.pkg.policy-folder"],
  changes: ["The first signed version."],
  newPolicyFields: [],
  electronMajorVersionChanged: false,
  package: releasePackage,
};

/** A release list with only this version. */
function listOf(version: object): object {
  return { formatVersion: 1, versions: [version] };
}

/** A release list with one version that has this package. */
function listWithPackage(changes: Partial<typeof releasePackage>): object {
  return listOf({ ...release, package: { ...releasePackage, ...changes } });
}

/** The problems that `ReleaseList` finds in `list`. Empty when it accepts the list. */
function releaseListProblems(list: unknown): readonly string[] {
  const reading = ReleaseList.parse(JSON.stringify(list));
  return "problems" in reading ? reading.problems : [];
}

/** Asserts that the JSON Schema and `ReleaseList` both accept `list`. */
function assertAccepted(list: unknown, name = JSON.stringify(list)): void {
  assert.equal(schema.errors(list), undefined, `The JSON Schema refuses ${name}`);
  assert.deepEqual(releaseListProblems(list), [], `ReleaseList refuses ${name}`);
}

/** Asserts that the JSON Schema and `ReleaseList` both refuse `list`. */
function assertRefused(list: unknown, name = JSON.stringify(list)): void {
  assert.notEqual(schema.errors(list), undefined, `The JSON Schema accepts ${name}`);
  assert.notDeepEqual(releaseListProblems(list), [], `ReleaseList accepts ${name}`);
}

test("the example releases.json of the fixtures matches the JSON Schema, and ReleaseList reads it", () => {
  const list: unknown = JSON.parse(readFileSync(RepositoryFolder.path("test", "fixtures", "macos-release", "releases.json"), "utf8"));

  assertAccepted(list, "releases.json");
});

test("each JSON example of the macOS install document matches the JSON Schema, and ReleaseList reads it", () => {
  const examples = SpecDocument.jsonBlocks("macos-install.md");

  assert.ok(examples.length > 0, "The document has no JSON example");
  for (const example of examples) assertAccepted(JSON.parse(example), example);
});

test("the JSON Schema and ReleaseList refuse a field that the contract does not have, another format version, a list with no version, and a version with no package", () => {
  const { package: onePackage, ...noPackage } = release;

  assertAccepted(listOf({ ...noPackage, package: onePackage }));
  assertRefused({ ...listOf(release), latest: "0.2.0" });
  assertRefused({ ...listOf(release), formatVersion: 2 });
  assertRefused({ formatVersion: 1, versions: [] });
  assertRefused(listOf({ ...release, signature: "a second signature" }));
  assertRefused(listOf({ ...release, package: { ...onePackage, tag: "v0.2.0" } }));
  assertRefused(listOf(noPackage));
});

test("the JSON Schema and ReleaseList accept a package in the GitHub Releases of a repository, also in the release of a new signature", () => {
  for (const url of [
    releasePackage.url,
    "https://github.com/example-owner/lucidio-releases/releases/download/v0.2.0-resigned-20270210/Lucidio-0.2.0.pkg",
    "https://github.com/Example-Owner-2/lucidio.releases_2/releases/download/v0.2.0/Lucidio-0.2.0.pkg",
  ]) {
    assertAccepted(listWithPackage({ url }), url);
  }
});

test("the JSON Schema and ReleaseList refuse a download address on another host, or that is not a package in the GitHub Releases of a repository", () => {
  const path = "example-owner/lucidio-releases/releases/download/v0.2.0/Lucidio-0.2.0.pkg";

  for (const url of [
    `http://github.com/${path}`,
    `https://example.com/${path}`,
    `https://github.com.example.com/${path}`,
    `https://objects.githubusercontent.com/${path}`,
    "https://example-owner.github.io/lucidio-releases/Lucidio-0.2.0.pkg",
    `https://user@github.com/${path}`,
    `https://github.com:8443/${path}`,
    `https://github.com/${path}?download=1`,
    `https://github.com/${path}#top`,
    "https://github.com/example-owner/lucidio-releases/archive/v0.2.0/Lucidio-0.2.0.pkg",
    "https://github.com/example-owner/lucidio-releases/releases/download/v0.2.0/other/Lucidio-0.2.0.pkg",
    "https://github.com/example-owner/lucidio-releases/releases/download/../../other/Lucidio-0.2.0.pkg",
    "https://github.com/example-owner/lucidio-releases/releases/download/v0.2.0/Lucidio-0.2.0.dmg",
    "",
  ]) {
    assertRefused(listWithPackage({ url }), url);
  }
});

test("the JSON Schema and ReleaseList refuse a SHA-256 that is not 64 hex digits in lower case", () => {
  const { sha256 } = releasePackage;

  for (const value of [sha256.slice(1), `${sha256}0`, `${sha256.slice(1)}g`, sha256.toUpperCase(), ` ${sha256.slice(1)}`, `sha256:${sha256}`, ""]) {
    assertRefused(listWithPackage({ sha256: value }), JSON.stringify(value));
  }
});

test("the JSON Schema and ReleaseList refuse a version, a file name, a date or a minimum macOS that does not have its form", () => {
  for (const version of ["0.2", "0.2.0.1", "v0.2.0", "0.02.0", "0.2.0-beta", ""]) assertRefused(listOf({ ...release, version }), `version ${version}`);
  for (const fileName of ["Lucidio-0.2.pkg", "Lucidio.pkg", "Lucidio-0.2.0.dmg", "lucidio-0.2.0.pkg", "../Lucidio-0.2.0.pkg"]) {
    assertRefused(listWithPackage({ fileName }), `fileName ${fileName}`);
  }
  for (const date of ["2027-1-20", "20.01.2027", "2027-01-20T10:00:00Z", "2027-02-30"]) assertRefused(listOf({ ...release, date }), `date ${date}`);
  for (const minimumMacOS of ["13", "macOS 13.0", "13.0 or later", "013.0", "13.00", "13.01", "13.0.01", ""]) {
    assertRefused(listOf({ ...release, minimumMacOS }), `minimumMacOS ${minimumMacOS}`);
  }
});

test("the JSON Schema and ReleaseList accept a minimum macOS of two or three numbers with no zero in front", () => {
  for (const minimumMacOS of ["13.0", "13.10", "14.2.1", "26.0"]) assertAccepted(listOf({ ...release, minimumMacOS }), `minimumMacOS ${minimumMacOS}`);
});

test("the JSON Schema and ReleaseList refuse a Team ID, a size, an architecture, a package identifier, a change or a policy field that does not have its form", () => {
  for (const teamId of ["EXAMPLE12", "EXAMPLE1234", "example123", "EXAMPLE-12", ""]) assertRefused(listOf({ ...release, teamId }), `teamId ${teamId}`);
  for (const size of [0, -1, 1.5, "120586240"]) assertRefused(listWithPackage({ size: size as number }), `size ${size}`);
  for (const architectures of [[], ["x86_64"], ["arm64", "arm64"]]) assertRefused(listOf({ ...release, architectures }), `architectures ${architectures.join(",")}`);
  for (const packageIdentifiers of [[], ["Lucidio"], ["ai.lucidio.app.pkg.app", "ai.lucidio.app.pkg.app"], ["ai lucidio app"]]) {
    assertRefused(listOf({ ...release, packageIdentifiers }), `packageIdentifiers ${packageIdentifiers.join(",")}`);
  }
  for (const changes of [[], [""]]) assertRefused(listOf({ ...release, changes }), `changes ${JSON.stringify(changes)}`);
  for (const newPolicyFields of [[""], ["records text"], ["records."], ["records.text", "records.text"]]) {
    assertRefused(listOf({ ...release, newPolicyFields }), `newPolicyFields ${JSON.stringify(newPolicyFields)}`);
  }
  assertRefused(listOf({ ...release, electronMajorVersionChanged: "no" }));
});

test("ReleaseList refuses each list that breaks one rule that the JSON Schema cannot check, which the JSON Schema accepts", () => {
  const older = { ...release, version: "0.1.0", package: { ...releasePackage, fileName: "Lucidio-0.1.0.pkg", url: releasePackage.url.replace(/0\.2\.0/g, "0.1.0") } };
  const broken: ReadonlyArray<readonly [list: object, problem: string]> = [
    [{ formatVersion: 1, versions: [release, release] }, "versions[1].version 0.2.0 is also in versions[0]: each version is in the list one time"],
    [{ formatVersion: 1, versions: [older, release] }, "versions[1].version 0.2.0 must be lower than 0.1.0 in versions[0]: the list goes from the newest to the oldest version"],
    [listWithPackage({ fileName: "Lucidio-0.1.0.pkg", url: older.package.url }), "versions[0].package.fileName must have the version of its item: Lucidio-0.2.0.pkg"],
    [listWithPackage({ url: older.package.url }), "versions[0].package.url must end with the file name of the package: Lucidio-0.2.0.pkg"],
  ];

  assertAccepted({ formatVersion: 1, versions: [release, older] });
  for (const [list, problem] of broken) {
    assert.equal(schema.errors(list), undefined, `The JSON Schema refuses ${JSON.stringify(list)}`);
    assert.deepEqual(releaseListProblems(list), [problem]);
  }
});

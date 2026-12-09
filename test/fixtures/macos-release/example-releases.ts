import { readFileSync } from "node:fs";
import { ReleaseList } from "../../../src/macos-release/release-list.ts";
import { RepositoryFolder } from "../repository-folder.ts";

/** The package of a version of the example list, as a JSON value that a test can change. */
interface ExamplePackage {
  fileName: string;
  url: string;
  size: number;
  sha256: string;
}

/** A version of the example list, as a JSON value that a test can change. */
export interface ExampleVersion {
  version: string;
  date: string;
  minimumMacOS: string;
  architectures: string[];
  teamId: string;
  packageIdentifiers: string[];
  changes: string[];
  newPolicyFields: string[];
  electronMajorVersionChanged: boolean;
  package: ExamplePackage;
}

/** The example list, as a JSON value that a test can change. */
interface ExampleList {
  formatVersion: number;
  versions: ExampleVersion[];
}

/**
 * The example releases.json of the fixtures (macOS plan, rules 11 and 18):
 * Lucidio 0.3.0 and 0.2.0, from the newest to the oldest. The package of
 * 0.2.0 has a new signature, so it is in the release
 * `v0.2.0-resigned-20270210`. Each value is an example: the owner
 * `example-owner`, the Team ID `EXAMPLE123` and the SHA-256 values are not
 * real.
 */
export class ExampleReleases {
  /** The text of test/fixtures/macos-release/releases.json. */
  static text(): string {
    return readFileSync(RepositoryFolder.path("test", "fixtures", "macos-release", "releases.json"), "utf8");
  }

  /** A new copy of the example list, as a JSON value that a test can change. */
  static value(): ExampleList {
    return JSON.parse(ExampleReleases.text()) as ExampleList;
  }

  /** The release list of `value`, or of the example list. Throws when ReleaseList refuses it. */
  static list(value: object = ExampleReleases.value()): ReleaseList {
    const reading = ReleaseList.parse(JSON.stringify(value));
    if ("problems" in reading) throw new Error(`ReleaseList refuses the list: ${reading.problems.join("; ")}`);
    return reading.list;
  }
}

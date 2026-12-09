import { InstallerPackage } from "./installer-package.ts";
import { PackageAddress } from "./package-address.ts";

/** An architecture of macOS: `Architecture` in contracts/macos-release/release-list.tsp. Now only Apple silicon (decision I2). */
export type Architecture = "arm64";

/** The package of one version: `ReleasePackage` in contracts/macos-release/release-list.tsp. */
interface ReleasePackage {
  /** The file name of the package: `Lucidio-<version>.pkg`. */
  readonly fileName: string;
  /** The download address of the package in GitHub Releases. It ends with the file name. */
  readonly url: string;
  /** The size of the package, in bytes. */
  readonly size: number;
  /** The SHA-256 of the package: 64 hex digits in lower case. It finds a broken download. It does not show that the package is genuine. */
  readonly sha256: string;
}

/** One signed version of the app: `Release` in contracts/macos-release/release-list.tsp. */
export interface Release {
  /** The version of the app: three numbers, for example `0.2.0`. */
  readonly version: string;
  /** The day when Lucidio published the version, for example `2027-01-20`. */
  readonly date: string;
  /** The earliest version of macOS that the app runs on, for example `13.0`. */
  readonly minimumMacOS: string;
  /** The architectures that the app supports. */
  readonly architectures: readonly Architecture[];
  /** The Team ID of the signature of the app and of the package. */
  readonly teamId: string;
  /** The identifiers of the component packages, for example for `pkgutil --forget`. */
  readonly packageIdentifiers: readonly string[];
  /** The changes of the version, in plain text. */
  readonly changes: readonly string[];
  /** The fields of the policy file that this version knows and the version before it does not know. Can be empty. */
  readonly newPolicyFields: readonly string[];
  /** True when this version has another major version of Electron than the version before it. */
  readonly electronMajorVersionChanged: boolean;
  /** The current package of the version (rule 11). */
  readonly package: ReleasePackage;
}

/** How many items a list of texts has at least, and if each item must be there one time only. */
interface ListForm {
  readonly least: number;
  readonly unique: boolean;
}

/**
 * Checks a list of versions, the JSON value of `releases.json`, against its
 * contract, contracts/macos-release/release-list.tsp, and against the rules
 * that the JSON Schema of the contract cannot check (rules 11 and 18 of the
 * macOS plan, and the section "The exact definition" of
 * docs/spec/macos-install.md):
 *
 * - each version is in the list one time,
 * - the versions go from the newest to the oldest: each version is lower than
 *   the version before it,
 * - the file name of a package has the version of its item,
 * - the download address of a package ends with its file name.
 *
 * The release tool has no JSON Schema validator, so the check makes each rule
 * of the contract itself. An interface test checks that it agrees with the
 * JSON Schema. The size is a `safeint` in the contract: the check also
 * refuses a size over 2^53 - 1, which the JSON Schema accepts. Each problem
 * names the field and the rule. Use one check for one document.
 */
export class ReleaseListCheck {
  /** The name of the check, in the report of `bun run download-page`. */
  static readonly checkName =
    "releases.json agrees with its contract, contracts/macos-release/release-list.tsp, and has each version one time, from the newest to the oldest (rules 11 and 18)";

  /** The fields of the list, in the order of the contract. */
  private static readonly listFields = ["formatVersion", "versions"];
  /** The fields of a version, in the order of the contract. */
  private static readonly releaseFields = [
    "version",
    "date",
    "minimumMacOS",
    "architectures",
    "teamId",
    "packageIdentifiers",
    "changes",
    "newPolicyFields",
    "electronMajorVersionChanged",
    "package",
  ];
  /** The fields of a package, in the order of the contract. */
  private static readonly packageFields = ["fileName", "url", "size", "sha256"];
  /** The values of `Architecture`. */
  private static readonly architectures: readonly Architecture[] = ["arm64"];
  /** `ReleaseVersion`. */
  private static readonly version = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/u;
  /** `MacOSVersion`. */
  private static readonly macOSVersion = /^[1-9][0-9]*\.(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*))?$/u;
  /** `TeamId`. */
  private static readonly teamId = /^[A-Z0-9]{10}$/u;
  /** `PackageIdentifier`. */
  private static readonly packageIdentifier = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/u;
  /** `PolicyFieldName`. */
  private static readonly policyFieldName = /^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z][A-Za-z0-9]*)*$/u;
  /** `PackageFileName`. */
  private static readonly fileName = /^Lucidio-(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.pkg$/u;
  /** `Sha256`. */
  private static readonly sha256 = /^[0-9a-f]{64}$/u;
  /** A `plainDate`: the format `date` of JSON Schema, a year, a month and a day. */
  private static readonly day = /^(\d{4})-(\d{2})-(\d{2})$/u;

  private readonly found: string[] = [];

  /** The problems that `read()` found, in the order of the fields. */
  get problems(): readonly string[] {
    return this.found;
  }

  /** The versions of the list, or undefined when the document has a problem. */
  read(document: unknown): Release[] | undefined {
    const list = this.fields("", document, ReleaseListCheck.listFields);
    if (list === undefined) return undefined;
    if (list.has("formatVersion") && list.get("formatVersion") !== 1) this.refuse("formatVersion", "must be 1");
    if (!list.has("versions")) return undefined;
    const items = list.get("versions");
    if (!Array.isArray(items) || items.length === 0) {
      this.refuse("versions", "must be a list with one version or more");
      return undefined;
    }
    const releases = items.map((item: unknown, index) => this.release(`versions[${index}]`, item));
    this.order(items.map((item: unknown) => ReleaseListCheck.versionOf(item)));
    return this.found.length === 0 ? releases.filter((release): release is Release => release !== undefined) : undefined;
  }

  /** Adds a problem: the field, and the rule that its value breaks. The field "" is the whole file. */
  private refuse(field: string, rule: string): void {
    this.found.push(`${field === "" ? "the file" : field} ${rule}`);
  }

  /**
   * The fields of `value` when it is a JSON object. Adds a problem for each
   * field that `names` does not have, and for each name of `names` that the
   * object does not have. When `value` is not an object, adds a problem and
   * gives undefined.
   */
  private fields(field: string, value: unknown, names: readonly string[]): Map<string, unknown> | undefined {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      this.refuse(field, "must be a JSON object");
      return undefined;
    }
    const fields = new Map<string, unknown>(Object.entries(value));
    for (const name of fields.keys()) {
      if (!names.includes(name)) this.refuse(field, `has the field ${JSON.stringify(name)}, which the contract does not have`);
    }
    for (const name of names) {
      if (!fields.has(name)) this.refuse(field === "" ? name : `${field}.${name}`, "is missing");
    }
    return fields;
  }

  /** The version `value` at `field`, or undefined when it has a problem. */
  private release(field: string, value: unknown): Release | undefined {
    const fields = this.fields(field, value, ReleaseListCheck.releaseFields);
    if (fields === undefined) return undefined;
    const at = (name: string): [string, unknown] => [`${field}.${name}`, fields.get(name)];
    const version = this.text(...at("version"), ReleaseListCheck.version, "must be three numbers with no zero in front, for example 0.2.0");
    const date = this.date(...at("date"));
    const minimumMacOS = this.text(...at("minimumMacOS"), ReleaseListCheck.macOSVersion, "must be two or three numbers with no zero in front, for example 13.0");
    const architectures = this.texts(
      ...at("architectures"),
      (item) => ReleaseListCheck.isArchitecture(item),
      "must be a list with one architecture or more, each one time: arm64",
      { least: 1, unique: true },
    );
    const teamId = this.text(...at("teamId"), ReleaseListCheck.teamId, "must be 10 capital letters or digits");
    const packageIdentifiers = this.texts(
      ...at("packageIdentifiers"),
      (item) => ReleaseListCheck.packageIdentifier.test(item),
      "must be a list with one identifier or more, each one time, in reverse domain name form, for example ai.lucidio.app.pkg.app",
      { least: 1, unique: true },
    );
    const changes = this.texts(...at("changes"), (item) => item !== "", "must be a list with one change or more, each a text with one character or more", {
      least: 1,
      unique: false,
    });
    const newPolicyFields = this.texts(
      ...at("newPolicyFields"),
      (item) => ReleaseListCheck.policyFieldName.test(item),
      "must be a list of names of policy fields, each one time, for example records.text",
      { least: 0, unique: true },
    );
    const electronMajorVersionChanged = this.flag(...at("electronMajorVersionChanged"));
    const releasePackage = this.releasePackage(...at("package"), version);
    if (
      version === undefined ||
      date === undefined ||
      minimumMacOS === undefined ||
      architectures === undefined ||
      teamId === undefined ||
      packageIdentifiers === undefined ||
      changes === undefined ||
      newPolicyFields === undefined ||
      electronMajorVersionChanged === undefined ||
      releasePackage === undefined
    ) {
      return undefined;
    }
    return {
      version,
      date,
      minimumMacOS,
      architectures: architectures.filter((item): item is Architecture => ReleaseListCheck.isArchitecture(item)),
      teamId,
      packageIdentifiers,
      changes,
      newPolicyFields,
      electronMajorVersionChanged,
      package: releasePackage,
    };
  }

  /**
   * The package `value` at `field` of the version `version`, or undefined
   * when it has a problem. Its file name must have the version, and its
   * download address must end with its file name.
   */
  private releasePackage(field: string, value: unknown, version: string | undefined): ReleasePackage | undefined {
    if (value === undefined) return undefined;
    const fields = this.fields(field, value, ReleaseListCheck.packageFields);
    if (fields === undefined) return undefined;
    const fileName = this.text(`${field}.fileName`, fields.get("fileName"), ReleaseListCheck.fileName, "must be Lucidio-<version>.pkg, for example Lucidio-0.2.0.pkg");
    const url = this.address(`${field}.url`, fields.get("url"));
    const size = this.size(`${field}.size`, fields.get("size"));
    const sha256 = this.text(`${field}.sha256`, fields.get("sha256"), ReleaseListCheck.sha256, "must be 64 hex digits in lower case");
    if (version !== undefined && fileName !== undefined && fileName !== InstallerPackage.fileName(version)) {
      this.refuse(`${field}.fileName`, `must have the version of its item: ${InstallerPackage.fileName(version)}`);
    }
    if (url !== undefined && fileName !== undefined && !url.endsWith(`/${fileName}`)) this.refuse(`${field}.url`, `must end with the file name of the package: ${fileName}`);
    return fileName === undefined || url === undefined || size === undefined || sha256 === undefined ? undefined : { fileName, url, size, sha256 };
  }

  /** The text `value` at `field`, or undefined when it is absent or does not match `form`. */
  private text(field: string, value: unknown, form: RegExp, rule: string): string | undefined {
    if (value === undefined) return undefined;
    if (typeof value === "string" && form.test(value)) return value;
    this.refuse(field, rule);
    return undefined;
  }

  /**
   * The texts of the list `value` at `field`, or undefined when it is absent
   * or has a problem. The list must have at least `form.least` texts that
   * `isItem` accepts, and each text one time when `form.unique` is true.
   */
  private texts(field: string, value: unknown, isItem: (item: string) => boolean, rule: string, form: ListForm): string[] | undefined {
    if (value === undefined) return undefined;
    const items: unknown[] = Array.isArray(value) ? value : [];
    const texts = items.filter((item): item is string => typeof item === "string" && isItem(item));
    if (Array.isArray(value) && texts.length === items.length && texts.length >= form.least && (!form.unique || new Set(texts).size === texts.length)) {
      return texts;
    }
    this.refuse(field, rule);
    return undefined;
  }

  /** The day `value` at `field`, or undefined when it is absent or not a day of the calendar in the form YYYY-MM-DD. */
  private date(field: string, value: unknown): string | undefined {
    if (value === undefined) return undefined;
    if (typeof value === "string" && ReleaseListCheck.isDay(value)) return value;
    this.refuse(field, "must be a day in the form YYYY-MM-DD, for example 2027-01-20");
    return undefined;
  }

  /** The download address `value` at `field`, or undefined when it is absent or not the address of a package in GitHub Releases. */
  private address(field: string, value: unknown): string | undefined {
    if (value === undefined) return undefined;
    if (typeof value === "string" && PackageAddress.parse(value) !== undefined) return value;
    this.refuse(field, "must be the download address of a package in GitHub Releases: https://github.com/<owner>/<repository>/releases/download/<tag>/Lucidio-<version>.pkg");
    return undefined;
  }

  /** The size `value` at `field`, or undefined when it is absent or not a whole number from 1 to 2^53 - 1. */
  private size(field: string, value: unknown): number | undefined {
    if (value === undefined) return undefined;
    if (typeof value === "number" && Number.isSafeInteger(value) && value >= 1) return value;
    this.refuse(field, "must be a whole number of bytes, 1 or more");
    return undefined;
  }

  /** The boolean `value` at `field`, or undefined when it is absent or not true or false. */
  private flag(field: string, value: unknown): boolean | undefined {
    if (value === undefined || typeof value === "boolean") return value;
    this.refuse(field, "must be true or false");
    return undefined;
  }

  /**
   * Each version is in the list one time, and each version is lower than the
   * version before it. `versions` has the version of each item, or undefined
   * for an item with no correct version.
   */
  private order(versions: readonly (string | undefined)[]): void {
    const firstIndex = new Map<string, number>();
    versions.forEach((version, index) => {
      if (version === undefined) return;
      const field = `versions[${index}].version ${version}`;
      const earlier = firstIndex.get(version);
      const previous = index > 0 ? versions[index - 1] : undefined;
      if (earlier !== undefined) {
        this.refuse(field, `is also in versions[${earlier}]: each version is in the list one time`);
      } else {
        firstIndex.set(version, index);
        if (previous !== undefined && ReleaseListCheck.compare(version, previous) > 0) {
          this.refuse(field, `must be lower than ${previous} in versions[${index - 1}]: the list goes from the newest to the oldest version`);
        }
      }
    });
  }

  /** The version of the item `value`, or undefined when the item has no version of the correct form. */
  private static versionOf(value: unknown): string | undefined {
    const version: unknown = typeof value === "object" && value !== null && Object.hasOwn(value, "version") ? Reflect.get(value, "version") : undefined;
    return typeof version === "string" && ReleaseListCheck.version.test(version) ? version : undefined;
  }

  /** True when `item` is a value of `Architecture`. */
  private static isArchitecture(item: string): item is Architecture {
    return ReleaseListCheck.architectures.some((architecture) => architecture === item);
  }

  /**
   * A positive number when the version `left` is higher than `right`, a
   * negative number when it is lower, and 0 when they are the same. Each
   * version has three numbers. Each number can be larger than 2^53.
   */
  private static compare(left: string, right: string): number {
    const leftParts = left.split(".").map((part) => BigInt(part));
    const rightParts = right.split(".").map((part) => BigInt(part));
    for (const [index, leftPart] of leftParts.entries()) {
      const rightPart = rightParts[index];
      if (leftPart !== rightPart) return leftPart > rightPart ? 1 : -1;
    }
    return 0;
  }

  /** True when `text` is a day of the calendar in the form YYYY-MM-DD, as the format `date` of JSON Schema. */
  private static isDay(text: string): boolean {
    const match = ReleaseListCheck.day.exec(text);
    if (match === null) return false;
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (month < 1 || month > 12) return false;
    const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const days = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
    return day >= 1 && day <= days;
  }
}

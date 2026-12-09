import "@typespec/json-schema";

using JsonSchema;

/**
 * The list of the signed versions of the Lucidio app for macOS: the file releases.json of the download page.
 * The file is one JSON object, in UTF-8, that matches `ReleaseList`. IT can read it with a script.
 * docs/spec/macos-install.md describes it for IT. Change it when you change this file.
 * The schema checks each field. The class `ReleaseList` of the release tool writes the file, and it must also check the rules that the schema cannot check:
 * each version is in the list one time, the versions go from the newest to the oldest (each version is lower than the version before it), the file name of a package has the version of its entry,
 * and the download address of a package ends with its file name.
 */
@jsonSchema
namespace Lucidio.MacosRelease;

/** A version of the app: three numbers with no zero in front, for example "0.2.0". */
@pattern("^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$")
scalar ReleaseVersion extends string;

/** A version of macOS: two or three numbers with no zero in front, for example "13.0". */
@pattern("^[1-9][0-9]*\\.(0|[1-9][0-9]*)(\\.(0|[1-9][0-9]*))?$")
scalar MacOSVersion extends string;

/** The Team ID of an Apple Developer team: 10 capital letters or digits. */
@pattern("^[A-Z0-9]{10}$")
scalar TeamId extends string;

/** The identifier of a component package, in reverse domain name form, for example "ai.lucidio.app.pkg.app". */
@pattern("^[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)+$")
scalar PackageIdentifier extends string;

/** One change of a version, in plain text, for the release notes. */
@minLength(1)
scalar ChangeNote extends string;

/** The name of a field of the policy file, with a "." between the names of the objects, for example "records.text". */
@pattern("^[A-Za-z][A-Za-z0-9]*(\\.[A-Za-z][A-Za-z0-9]*)*$")
scalar PolicyFieldName extends string;

/** The file name of a package: "Lucidio-", the version and ".pkg", for example "Lucidio-0.2.0.pkg". */
@pattern("^Lucidio-(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.pkg$")
scalar PackageFileName extends string;

/**
 * The download address of a package: a file in the GitHub Releases of the releases repository (macOS plan, rules 19 and 21).
 * It starts with "https://github.com/<owner>/<repository>/releases/download/", then has the tag of the release and the file name.
 * It has no user name, no port, no query and no fragment.
 */
@pattern("^https://github\\.com/[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?/[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}/releases/download/[A-Za-z0-9][A-Za-z0-9._-]*/Lucidio-(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.pkg$")
scalar PackageAddress extends string;

/** A SHA-256: 64 hex digits in lower case, as `shasum -a 256` gives it. */
@pattern("^[0-9a-f]{64}$")
scalar Sha256 extends string;

/** The architectures of macOS that a version supports. Now only Apple silicon (decision I2). */
enum Architecture {
  arm64: "arm64",
}

/** The list of the signed versions of the app. */
model ReleaseList {
  ...Record<never>;

  /** The version of the file format. */
  formatVersion: 1;

  /** Each signed version, from the newest to the oldest. */
  @minItems(1)
  versions: Release[];
}

/** One signed version of the app. */
model Release {
  ...Record<never>;

  /** The version of the app: `CFBundleShortVersionString` of the app. */
  version: ReleaseVersion;

  /** The day when Lucidio published the version. */
  date: plainDate;

  /** The earliest version of macOS that the app runs on: `LSMinimumSystemVersion` of the app. */
  minimumMacOS: MacOSVersion;

  /** The architectures that the app supports. */
  @minItems(1)
  @uniqueItems
  architectures: Architecture[];

  /** The Team ID of the signature of the app and of the package. Compare it with the Team ID that Lucidio gives outside the download page. */
  teamId: TeamId;

  /** The identifiers of the component packages, for example for `pkgutil --forget`. */
  @minItems(1)
  @uniqueItems
  packageIdentifiers: PackageIdentifier[];

  /** The changes of the version, for the release notes. */
  @minItems(1)
  changes: ChangeNote[];

  /** The fields of the policy file that this version knows and the version before it does not know. Can be empty. Before IT goes back to an earlier version, IT removes these fields from the policy file. */
  @uniqueItems
  newPolicyFields: PolicyFieldName[];

  /** True when this version has another major version of Electron than the version before it. Going back over such a version can sign the person out. */
  electronMajorVersionChanged: boolean;

  /** The current package of the version. After a new signature, the package has a new download address, a new size and a new SHA-256 (macOS plan, rule 11). */
  package: ReleasePackage;
}

/** The package of one version. */
model ReleasePackage {
  ...Record<never>;

  /** The file name of the package. */
  fileName: PackageFileName;

  /** The download address of the package. */
  url: PackageAddress;

  /** The size of the package, in bytes. */
  @minValue(1)
  size: safeint;

  /** The SHA-256 of the package. It finds a broken download. It does not show that the package is genuine. */
  sha256: Sha256;
}

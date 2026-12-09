/**
 * The download address of a package in the GitHub Releases of a repository:
 * `PackageAddress` in contracts/macos-release/release-list.tsp (rules 11, 18
 * and 21 of the macOS plan). For example
 * `https://github.com/example-owner/lucidio-releases/releases/download/v0.2.0/Lucidio-0.2.0.pkg`.
 * The address has no user name, no port, no query and no fragment.
 * `ReleaseList` uses it to check `releases.json`, and `DownloadPageCheck` to
 * check the links of the page.
 */
export class PackageAddress {
  /** The pattern of the contract, with a group for the owner, the repository and the file name. */
  private static readonly form = new RegExp(
    String.raw`^https://github\.com/([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)/([A-Za-z0-9_-][A-Za-z0-9._-]{0,99})/releases/download/[A-Za-z0-9][A-Za-z0-9._-]*/(Lucidio-(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.pkg)$`,
    "u",
  );

  private constructor(
    /** The account or the organization on GitHub. */
    readonly owner: string,
    /** The name of the repository. */
    readonly repository: string,
    /** The file name of the package, for example `Lucidio-0.2.0.pkg`. */
    readonly fileName: string,
  ) {}

  /** The parts of the address `text`, or undefined when `text` does not have the form of the contract. */
  static parse(text: string): PackageAddress | undefined {
    const match = PackageAddress.form.exec(text);
    return match === null ? undefined : new PackageAddress(match[1], match[2], match[3]);
  }
}

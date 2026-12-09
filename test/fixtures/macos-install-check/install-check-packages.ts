import { basename, isAbsolute, join } from "node:path";
import { parseArgs } from "node:util";
import type { BuiltPackage } from "../../../src/macos-release/package-build.ts";
import type { CheckConsole } from "../otel-collector/check-report.ts";
import type { InstallCheckFiles } from "./install-check-files.ts";

/** Makes the app and the package, and runs the release checks: the port of `PackageBuild`. */
export interface PackageMaker {
  /** `version` takes the place of the version of package.json. */
  make(out: string, version?: string): Promise<BuiltPackage>;
}

/** What `InstallCheckPackages` uses. */
export interface InstallCheckPackagesParts {
  readonly maker: PackageMaker;
  readonly files: InstallCheckFiles;
  readonly console: CheckConsole;
  /** The version of package.json: version 1 of the check. */
  readonly version: string;
}

/**
 * The two packages of the install check (work item 5 of the macOS plan):
 * version 1 with the version of package.json, and version 2 with the next
 * patch version, from the same code. The check installs one over the other,
 * and goes back. Each build runs the release checks of rule 16, and the
 * command stops when one fails. The packages go to the folder, with the file
 * SHA256SUMS for `shasum -a 256 -c`. Each app stays in a folder with the
 * name of its version. The command never changes package.json.
 */
export class InstallCheckPackages {
  /** The short usage message, for a wrong argument. */
  static readonly usage = "Usage: node dist/test/manual/macos-install-packages.js --out <absolute path of a new or empty folder>";
  private static readonly versionText = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

  constructor(private readonly parts: InstallCheckPackagesParts) {}

  /** The folder of the option `--out` in the arguments after the path of the program. Throws when an argument is wrong. */
  static outFolder(args: readonly string[]): string {
    let out: unknown;
    try {
      out = parseArgs({ args: [...args], options: { out: { type: "string" } }, allowPositionals: false, strict: true }).values.out;
    } catch {
      out = undefined;
    }
    if (typeof out !== "string" || !isAbsolute(out)) throw new Error("Give the option --out with the absolute path of a new or empty folder.");
    return out;
  }

  /** The version after `version`: the patch number plus 1. */
  static nextVersion(version: string): string {
    const match = InstallCheckPackages.versionText.exec(version);
    if (match === null) throw new Error(`The version of package.json must have three numbers, for example 0.1.0 (rule 1). It is ${JSON.stringify(version)}.`);
    return `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
  }

  /** Builds both packages in `out`, which must be new or empty. Gives the exit code. */
  async make(out: string): Promise<number> {
    const { files, console } = this.parts;
    const facts = files.facts(out);
    if (facts !== undefined && (facts.kind !== "folder" || files.names(out).length > 0)) {
      console.line(`The folder ${out} has entries. Give a new folder.`);
      return 1;
    }
    if (facts === undefined) files.makeFolder(out);
    const versions: [string, string | undefined][] = [
      [this.parts.version, undefined],
      [InstallCheckPackages.nextVersion(this.parts.version), InstallCheckPackages.nextVersion(this.parts.version)],
    ];
    const packages: string[] = [];
    for (const [number, [version, other]] of versions.entries()) {
      console.line(`Version ${number + 1} (${version}): the build goes to ${join(out, version)}.`);
      const built = await this.parts.maker.make(join(out, version), other);
      for (const line of built.results.flatMap((result) => result.report())) console.line(line);
      if (!built.results.every((result) => result.passed)) {
        console.line(`A release check of version ${built.version} found a problem. Do not use the packages.`);
        return 1;
      }
      const path = join(out, basename(built.packagePath));
      files.rename(built.packagePath, path);
      packages.push(path);
    }
    const sums = packages.map((path) => ({ path, sha256: files.sha256(path) }));
    files.makeFile(join(out, "SHA256SUMS"), sums.map(({ path, sha256 }) => `${sha256}  ${basename(path)}\n`).join(""));
    for (const [index, { path, sha256 }] of sums.entries()) console.line(`Version ${index + 1}: ${path}, SHA-256 ${sha256}.`);
    console.line(`Each release check passed. To check the files: cd "${out}" && shasum -a 256 -c SHA256SUMS. The packages are of stage A: do not give them to a customer.`);
    return 0;
  }
}

import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The Electron package that `bun install` put in `node_modules/electron/`.
 * `AppPackager` makes the app with this version of Electron, which is also
 * the version of the tests. The file `checksums.json` of the package has the
 * SHA-256 of each ZIP file of this version. With these values,
 * `@electron/packager` checks the ZIP file in the cache, and does not
 * download the list of checksums. The file `path.txt` of the package gives
 * the path of the Electron program in the folder `dist/` of the package.
 * `bun run app` starts this program, or on a Mac a copy of its app (rule 25
 * of the macOS plan).
 */
export class InstalledElectron {
  /** A version of Electron, for example 45.5.0 or 46.0.0-beta.1. */
  private static readonly versionText = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
  /** A SHA-256 in lowercase hex digits, as `@electron/get` writes it. */
  private static readonly sha256Text = /^[0-9a-f]{64}$/;

  private constructor(
    /** The version of Electron, for example 45.5.0. */
    readonly version: string,
    /** The SHA-256 of each ZIP file of this version, by the name of the file. */
    readonly checksums: Readonly<Record<string, string>>,
    /** The path of the Electron program, for example `<repository>/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron` on macOS. */
    readonly program: string,
  ) {}

  /** Reads the Electron package in `node_modules/electron/` of the repository. Throws when a file is missing or wrong. */
  static read(repository: string): InstalledElectron {
    const folder = join(repository, "node_modules", "electron");
    const manifest: unknown = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
    const version = typeof manifest === "object" && manifest !== null ? (manifest as Record<string, unknown>).version : undefined;
    if (typeof version !== "string" || !InstalledElectron.versionText.test(version)) throw new Error("node_modules/electron/package.json has no version of Electron.");
    const checksums: unknown = JSON.parse(readFileSync(join(folder, "checksums.json"), "utf8"));
    if (!InstalledElectron.isChecksums(checksums)) throw new Error("node_modules/electron/checksums.json must give a SHA-256 in lowercase hex digits for each file.");
    // The package reads path.txt as it is, with no trim. Thus a line end is an error here too.
    const program = readFileSync(join(folder, "path.txt"), "utf8");
    if (!InstalledElectron.isProgramPath(program)) throw new Error("node_modules/electron/path.txt must give the path of the Electron program in node_modules/electron/dist/.");
    return new InstalledElectron(version, checksums, join(folder, "dist", program));
  }

  private static isChecksums(value: unknown): value is Record<string, string> {
    return (
      typeof value === "object" &&
      value !== null &&
      !Array.isArray(value) &&
      Object.values(value).every((sha256) => typeof sha256 === "string" && InstalledElectron.sha256Text.test(sha256))
    );
  }

  /** True for a relative path with `/` between its parts, with no empty part, no `.` and no `..`, and with no backslash and no control character. */
  private static isProgramPath(text: string): boolean {
    const parts = text.split("/");
    return parts.every((part) => part !== "" && part !== "." && part !== "..") && ![...text].some((character) => character < " " || character === "\u007f" || character === "\\");
  }
}

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Reads a package of macOS for the macOS tests, with the tools `xar`,
 * `lsbom` and `pkgutil`. The tests read the package with it, and not with the
 * release checks. Thus a test does not use the code that it checks. `tar` of
 * macOS cannot read the paths in a product archive: it gives
 * `app.pkg/Bomapp.pkg/Bom` for `app.pkg/Bom`.
 */
export class PackageTool {
  constructor(
    /** The path of the package, for example `Lucidio-0.3.1.pkg`. */
    private readonly path: string,
    /** An empty folder for the files that the tool takes out of the package. */
    private readonly folder: string,
  ) {}

  /** The path of each file and folder in the archive, sorted. */
  members(): string[] {
    return PackageTool.run("xar", ["-tf", this.path]).split("\n").filter((line) => line !== "").sort();
  }

  /** The text of the file `member` in the archive, for example `Distribution`. */
  text(member: string): string {
    return readFileSync(this.extract(member), "utf8");
  }

  /**
   * The payload of the component package `component`, for example
   * `app.pkg`, from its bill of materials: one item for each entry, with the
   * path, the mode in octal, and the user ID and group ID.
   */
  payload(component: string): string[] {
    return PackageTool.run("lsbom", ["-p", "fm/", this.extract(`${component}/Bom`)]).split("\n").filter((line) => line !== "");
  }

  /** The output of `pkgutil --check-signature`. Its exit code is 1 for a package with no signature. */
  signature(): string {
    return PackageTool.output("pkgutil", ["--check-signature", this.path]);
  }

  /**
   * The folder `Scripts` of the component package `component`, in a copy of
   * the package that `pkgutil --expand` opened. IT reads the script in the
   * same way (`macos-install.md`). The folder is not there when the component
   * has no scripts.
   */
  scriptsFolder(component: string): string {
    const expanded = join(this.folder, "expanded");
    if (!existsSync(expanded)) PackageTool.run("pkgutil", ["--expand", this.path, expanded]);
    return join(expanded, component, "Scripts");
  }

  /** Takes the file `member` out of the archive into the folder, and gives its path. */
  private extract(member: string): string {
    PackageTool.run("xar", ["-xf", this.path, "-C", this.folder, member]);
    return join(this.folder, member);
  }

  /** The output of the program. Throws when its exit code is not 0. */
  private static run(program: string, args: readonly string[]): string {
    const result = spawnSync(program, args, { encoding: "utf8" });
    if (result.status !== 0) throw new Error(`${program} ${args.join(" ")} stopped with the exit code ${String(result.status)}: ${result.stderr}`);
    return result.stdout;
  }

  /** The output of the program, with any exit code. */
  private static output(program: string, args: readonly string[]): string {
    return spawnSync(program, args, { encoding: "utf8" }).stdout;
  }
}

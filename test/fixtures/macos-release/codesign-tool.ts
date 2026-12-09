import { spawnSync } from "node:child_process";

/**
 * The tool `codesign` of macOS, for the macOS tests. The tests read the
 * signatures with it, and not with the release checks. Thus a test does not
 * use the code that it checks. A test can also sign a copy of an app again,
 * to make a signature that the release checks must refuse.
 */
export class CodesignTool {
  /** Runs `codesign --verify --deep --strict` on `app`. Gives the exit code and the error output. */
  static verify(app: string): { readonly status: number | null; readonly output: string } {
    const result = spawnSync("codesign", ["--verify", "--deep", "--strict", "--verbose=2", app], { encoding: "utf8" });
    return { status: result.status, output: result.stderr };
  }

  /** The data of the signature of `path` from `codesign -dv`, one item for each line. For example `Signature=adhoc`. */
  static details(path: string): string[] {
    // codesign writes the data to the error output.
    return CodesignTool.run(["-dv", path]).stderr.split("\n");
  }

  /** The flags of the signature of `path`, for example `adhoc` and `runtime`. */
  static flags(path: string): string[] {
    const line = CodesignTool.details(path).find((item) => item.startsWith("CodeDirectory "));
    return /flags=0x[0-9a-f]+\(([^)]*)\)/.exec(line ?? "")?.[1].split(",") ?? [];
  }

  /** The names of the entitlements in the signature of `path`, sorted. Empty when the signature has none. */
  static entitlements(path: string): string[] {
    return [...CodesignTool.run(["-d", "--entitlements", "-", "--xml", path]).stdout.matchAll(/<key>([^<]+)<\/key>/g)].map((match) => match[1]).sort();
  }

  /** Signs `path` again ad hoc, with the entitlements in the property list `entitlements`. An ad hoc signature needs no keychain. */
  static sign(path: string, entitlements: string): void {
    CodesignTool.run(["--sign", "-", "--force", "--entitlements", entitlements, path]);
  }

  private static run(args: readonly string[]): { stdout: string; stderr: string } {
    const result = spawnSync("codesign", args, { encoding: "utf8" });
    if (result.status !== 0) throw new Error(`codesign ${args.join(" ")} stopped with the exit code ${String(result.status)}: ${result.stderr}`);
    return result;
  }
}

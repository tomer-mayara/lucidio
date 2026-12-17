import { mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import type { MacAppIdentity } from "../../src/lucidio-app/shell/mac-app-launch.ts";
import type { MacTools } from "../../src/lucidio-app/shell/mac-app-launcher.ts";

/** What the system tools find in one test bundle. */
interface FakeBundle {
  /** The ID of the bundle, as its signed identifier and in its Info.plist. */
  readonly bundleId: string;
  /**
   * The exit code of each signature check, if not 0: 1 is invalid code and 3
   * is an unmet requirement. With 0, the check passes when the requirement
   * accepts `bundleId`.
   */
  readonly signature: number;
  /** True when no tool ends for this bundle, as after a timeout. */
  readonly stalls: boolean;
}

/**
 * Runs no process. Answers `codesign` and `open` for the bundles of a test,
 * and keeps each command. A bundle is a real, empty folder, so that the
 * launcher's folder checks see it.
 */
export class FakeMacTools implements MacTools {
  /** Each command, in its order: the program, then its arguments. */
  readonly commands: (readonly string[])[] = [];
  readonly #bundles = new Map<string, FakeBundle>();

  /** Makes `<folder>/<name>.app` for the app, by default with its first approved ID. Gives its path. */
  install(folder: string, { name, bundleIds }: Pick<MacAppIdentity, "name" | "bundleIds">, bundle: Partial<FakeBundle> = {}): string {
    const path = join(folder, name + ".app");
    mkdirSync(path);
    this.#bundles.set(path, { bundleId: bundleIds[0], signature: 0, stalls: false, ...bundle });
    return path;
  }

  /** Changes what the tools find in a bundle, for example after discovery. */
  change(path: string, bundle: Partial<FakeBundle>): void {
    const current = this.#bundles.get(path);
    if (!current) throw new Error(`The fake tools have no bundle at ${path}.`);
    this.#bundles.set(path, { ...current, ...bundle });
  }

  /** The programs of the commands, in their order. */
  programs(): string[] {
    return this.commands.map(([program]) => program);
  }

  run(program: string, args: readonly string[]): Promise<number> {
    this.commands.push([program, ...args]);
    const path = args.at(-1) ?? "";
    const bundle = this.#bundles.get(path);
    if (!bundle) return Promise.reject(new Error(`The fake tools have no bundle at ${path}.`));
    // The real runner rejects when a tool gives no exit code.
    if (bundle.stalls) return Promise.reject(new Error(`${basename(program)} gave no exit code.`));
    if (program !== "/usr/bin/codesign") return Promise.resolve(0);
    if (bundle.signature !== 0) return Promise.resolve(bundle.signature);
    return Promise.resolve(FakeMacTools.accepts(args, bundle.bundleId) ? 0 : 3);
  }

  /**
   * True when the requirement asks for `bundleId` as both the signed
   * identifier and the Info.plist ID. The fake reads no other part of the
   * requirement. The Mac tests check the whole requirement with codesign.
   */
  private static accepts(args: readonly string[], bundleId: string): boolean {
    const ids = `identifier "${bundleId}" and info[CFBundleIdentifier] = "${bundleId}"`;
    return args.some((arg) => arg.startsWith("-R=") && arg.includes(ids));
  }
}

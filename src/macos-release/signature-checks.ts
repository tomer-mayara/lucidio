import { closeSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import { BundleEntries } from "./bundle-entries.ts";
import { CheckResult } from "./check-result.ts";
import { CodeSigner } from "./code-signer.ts";
import type { Commands } from "./command-runner.ts";

/** What `codesign -dv` gives for one binary of the app. */
interface Signature {
  /** The path of the binary, relative to the app. */
  readonly path: string;
  /** The names of the flags of the code directory, for example `adhoc` and `runtime`. */
  readonly flags: readonly string[];
  /** The key of each entitlement, sorted. */
  readonly entitlements: readonly string[];
}

/** A binary whose signature `codesign -dv` cannot read, for example because it has no signature. */
interface UnreadableSignature {
  /** The path of the binary, relative to the app. */
  readonly path: string;
  /** The message of codesign. */
  readonly error: string;
}

/**
 * The checks of the signature of the app (rules 6 and 16 of the macOS plan),
 * with `codesign`. In stage A, the signature is ad hoc, with no hardened
 * runtime (decision I18). The checks read the signature of each Mach-O file
 * of the app, because osx-sign signs each one.
 */
export class SignatureChecks {
  /** The first four bytes of a Mach-O file on the disk: 64 bits, 32 bits, and the two universal forms. */
  private static readonly machOMagic = new Set(["cffaedfe", "cefaedfe", "cafebabe", "cafebabf"]);
  /** The flags of the code directory in the output of `codesign -dv`, for example `flags=0x2(adhoc)`. */
  private static readonly flags = /\bflags=0x[0-9a-f]+\(([^)]*)\)/;
  /** A key of the entitlements in the XML output of `codesign -dv --entitlements - --xml`. */
  private static readonly key = /<key>([^<]*)<\/key>/g;

  constructor(
    private readonly commands: Commands,
    /** True when each binary must have the hardened runtime. Give `CodeSigner.hardenedRuntime`. */
    private readonly hardenedRuntime: boolean,
  ) {}

  /** Runs each check on `app`. The check of the hardened runtime runs only when the setting is on. */
  async run(app: string): Promise<CheckResult[]> {
    const verify = await this.verify(app);
    const signatures = await this.signatures(app);
    const runtime = this.hardenedRuntime ? [SignatureChecks.runtime(signatures)] : [];
    return [verify, SignatureChecks.adHoc(signatures), ...runtime, SignatureChecks.entitlements(signatures)];
  }

  /** `codesign --verify --deep --strict` accepts the app: each signature, the seal of each bundle and each nested code. */
  private async verify(app: string): Promise<CheckResult> {
    const result = await this.commands.run("codesign", ["--verify", "--deep", "--strict", "--verbose=2", app]);
    const problems: string[] = [];
    if (result.exitCode !== 0) {
      problems.push(`codesign --verify --deep --strict ended with the exit code ${result.exitCode}.`);
      // codesign writes a line for each nested code that it prepared and validated. Only the other lines tell the reason.
      for (const line of [...SignatureChecks.lines(result.stdout), ...SignatureChecks.lines(result.stderr)]) {
        if (!/^--(prepared|validated):/.test(line)) problems.push(line);
      }
    }
    return new CheckResult("the app passes codesign --verify --deep --strict (rule 16)", problems);
  }

  /** Each binary has an ad hoc signature from osx-sign, not only the signature of the linker (M9). */
  private static adHoc(signatures: ReadonlyArray<Signature | UnreadableSignature>): CheckResult {
    const problems: string[] = [];
    for (const signature of signatures) {
      if ("error" in signature) problems.push(`codesign cannot read the signature of ${signature.path}: ${signature.error}`);
      else if (!signature.flags.includes("adhoc")) problems.push(`${signature.path} does not have an ad hoc signature. Its flags are ${signature.flags.join(",")}.`);
      else if (signature.flags.includes("linker-signed")) problems.push(`${signature.path} has only the signature of the linker.`);
    }
    return new CheckResult("each binary has an ad hoc signature (rules 6 and 16)", problems);
  }

  /** Each binary has the hardened runtime. Stage A does not run this check (I18). Stage B does (item 7). */
  private static runtime(signatures: ReadonlyArray<Signature | UnreadableSignature>): CheckResult {
    const problems: string[] = [];
    for (const signature of signatures) {
      if (!("error" in signature) && !signature.flags.includes("runtime")) problems.push(`${signature.path} does not have the hardened runtime. Its flags are ${signature.flags.join(",")}.`);
    }
    return new CheckResult("each binary has the hardened runtime (rules 6 and 16)", problems);
  }

  /** Each binary has the entitlements that `CodeSigner` gives it, and no other. The ad hoc check reports each signature that codesign cannot read. */
  private static entitlements(signatures: ReadonlyArray<Signature | UnreadableSignature>): CheckResult {
    const problems: string[] = [];
    for (const signature of signatures) {
      if ("error" in signature) continue;
      const expected = CodeSigner.entitlementsOf(signature.path);
      for (const key of expected) {
        if (!signature.entitlements.includes(key)) problems.push(`${signature.path} does not have ${key} of rule 6.`);
      }
      for (const key of signature.entitlements) {
        if (expected.includes(key)) continue;
        const reason = CodeSigner.forbidden.includes(key) ? "which rule 6 forbids" : "which rule 6 does not give it";
        problems.push(`${signature.path} has ${key}, ${reason}.`);
      }
    }
    return new CheckResult("each binary has the entitlements of rule 6", problems);
  }

  /** Reads the signature of each Mach-O file of the app, with one `codesign -dv` for each file. */
  private async signatures(app: string): Promise<Array<Signature | UnreadableSignature>> {
    const signatures: Array<Signature | UnreadableSignature> = [];
    for (const entry of BundleEntries.list(app)) {
      if (entry.type !== "file" || !SignatureChecks.isMachO(join(app, entry.path))) continue;
      const result = await this.commands.run("codesign", ["-dv", "--entitlements", "-", "--xml", join(app, entry.path)]);
      if (result.exitCode !== 0) {
        signatures.push({ path: entry.path, error: result.stderr.trim() });
        continue;
      }
      const flags = SignatureChecks.flags.exec(result.stderr)?.[1].split(",") ?? [];
      const entitlements = [...result.stdout.matchAll(SignatureChecks.key)].map((match) => match[1]).sort();
      signatures.push({ path: entry.path, flags, entitlements });
    }
    return signatures;
  }

  /** True when the file at `path` starts with the bytes of a Mach-O file. */
  private static isMachO(path: string): boolean {
    const start = Buffer.alloc(4);
    const file = openSync(path, "r");
    try {
      return readSync(file, start, 0, 4, 0) === 4 && SignatureChecks.machOMagic.has(start.toString("hex"));
    } finally {
      closeSync(file);
    }
  }

  /** The lines of an output that are not empty. */
  private static lines(output: string): string[] {
    return output.split("\n").filter((line) => line.trim() !== "");
  }
}

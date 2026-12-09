import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { sign } from "@electron/osx-sign";

/**
 * Signs `Lucidio.app` ad hoc (rule 6 of the macOS plan, stage A). This class
 * wraps `@electron/osx-sign`, and is the only file that imports it (decision
 * I1). It signs each binary of the app from the inside out, and then the app.
 *
 * The signature is ad hoc (`codesign --sign -`): it has no team and no
 * timestamp. Thus it needs no Apple account, no keychain, no password and no
 * key. `identityValidation: false` stops the search for the identity in the
 * keychain. `preEmbedProvisioningProfile: false` stops the search for a
 * provisioning profile, which also uses the keychain. CodeSigner gives the
 * entitlements as files, not as a list. With a list, `@electron/osx-sign`
 * makes a folder in the temporary folder for each file that it signs, and
 * does not delete it.
 */
export class CodeSigner {
  /**
   * The hardened runtime (`codesign --options runtime`). The release checks
   * read this setting too (rule 16). Decision I18: off in stage A. An ad hoc
   * signature has no Team ID. The hardened runtime turns on library
   * validation, which then refuses the Electron Framework, and the app does
   * not start (fact M11). Stage B (work item 7) turns it on, with the
   * Developer ID signature.
   */
  static readonly hardenedRuntime: boolean = false;

  /** The only entitlement of rule 6: the JavaScript engine V8 makes machine code while it runs. */
  static readonly allowJit = "com.apple.security.cs.allow-jit";

  /**
   * The entitlements that rule 6 forbids. Each one lets another program put
   * its code into the app. Then that code runs with Lucidio's signature and
   * sees the conversations.
   */
  static readonly forbidden: readonly string[] = [
    "com.apple.security.get-task-allow",
    "com.apple.security.cs.disable-library-validation",
    "com.apple.security.cs.allow-dyld-environment-variables",
  ];

  /**
   * The files that get `allow-jit`, relative to the app: the app, its
   * executable, and the Renderer, GPU and Plugin helpers and their
   * executables. The app uses no plugin, so the Plugin helper gets only
   * `allow-jit`, not the other entitlements of `@electron/osx-sign` (A10).
   */
  private static readonly jitFiles = /^(|Contents\/MacOS\/[^/]+|Contents\/Frameworks\/[^/]+ Helper \((Renderer|GPU|Plugin)\)\.app(\/Contents\/MacOS\/[^/]+)?)$/;

  /** The entitlements of rule 6 for a file of the app. `path` is relative to the app, for example `Contents/MacOS/Lucidio`. */
  static entitlementsOf(path: string): readonly string[] {
    return CodeSigner.jitFiles.test(path) ? [CodeSigner.allowJit] : [];
  }

  /**
   * Signs the app at `app`, and checks the signature with `codesign --verify
   * --deep --strict`. Throws when a step fails, for example when there is no
   * app at `app`.
   */
  async sign(app: string): Promise<void> {
    const folder = mkdtempSync(join(tmpdir(), "lucidio-entitlements-"));
    try {
      const withJit = CodeSigner.entitlementsFile(folder, "allow-jit.plist", [CodeSigner.allowJit]);
      const none = CodeSigner.entitlementsFile(folder, "none.plist", []);
      await sign({
        app,
        platform: "darwin",
        identity: "-",
        identityValidation: false,
        preEmbedProvisioningProfile: false,
        preAutoEntitlements: false,
        optionsForFile: (file) => ({
          entitlements: CodeSigner.entitlementsOf(relative(app, file)).length === 0 ? none : withJit,
          hardenedRuntime: CodeSigner.hardenedRuntime,
          timestamp: "none",
        }),
      });
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }

  /** Writes a property list with the entitlements `keys`, each with the value true. Gives the path of the file. */
  private static entitlementsFile(folder: string, name: string, keys: readonly string[]): string {
    const path = join(folder, name);
    const entries = keys.map((key) => `\t<key>${key}</key>\n\t<true/>\n`).join("");
    writeFileSync(
      path,
      `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n${entries}</dict>\n</plist>\n`,
    );
    return path;
  }
}

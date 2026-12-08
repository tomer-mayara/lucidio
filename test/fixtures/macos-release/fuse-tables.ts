import type { FuseState } from "../../../src/macos-release/app-fuses.ts";

/**
 * The fuses of Electron 45, for the tests: the values of rule 3 of the macOS
 * plan, and the defaults of Electron. Each table is in the order of the fuse
 * wire. The tests use these tables, not the table of `AppFuses`. Thus a wrong
 * value in `AppFuses` makes a test fail.
 */
export class FuseTables {
  /** The value of each fuse in rule 3 of the macOS plan (decision I4). */
  static readonly ruleThree: Readonly<Record<string, FuseState>> = {
    RunAsNode: "off",
    EnableCookieEncryption: "on",
    EnableNodeOptionsEnvironmentVariable: "off",
    EnableNodeCliInspectArguments: "off",
    EnableEmbeddedAsarIntegrityValidation: "on",
    OnlyLoadAppFromAsar: "on",
    LoadBrowserProcessSpecificV8Snapshot: "off",
    GrantFileProtocolExtraPrivileges: "off",
    WasmTrapHandlers: "on",
  };

  /** The value of each fuse in the binary of Electron 45, as Electron gives it (fact A15). */
  static readonly electronDefaults: Readonly<Record<string, FuseState>> = {
    RunAsNode: "on",
    EnableCookieEncryption: "off",
    EnableNodeOptionsEnvironmentVariable: "on",
    EnableNodeCliInspectArguments: "on",
    EnableEmbeddedAsarIntegrityValidation: "off",
    OnlyLoadAppFromAsar: "off",
    LoadBrowserProcessSpecificV8Snapshot: "off",
    GrantFileProtocolExtraPrivileges: "on",
    WasmTrapHandlers: "on",
  };
}

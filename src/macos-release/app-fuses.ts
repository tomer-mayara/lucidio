import { flipFuses, FuseState as FuseByte, FuseV1Options, FuseVersion, getCurrentFuseWire } from "@electron/fuses";

/** The state of a fuse in the Electron binary. `unknown` is a value that `@electron/fuses` does not know. */
export type FuseState = "on" | "off" | "removed" | "unknown";

/**
 * The fuses of the Electron binary of `Lucidio.app` (rule 3 of the macOS
 * plan, decision I4). A fuse is a switch in the binary. The signature covers
 * the fuses, so a program cannot change them after the signature. Thus the
 * fuses change before the signature (A15). This class wraps
 * `@electron/fuses`, and is the only file that imports it (decision I1).
 */
export class AppFuses {
  /**
   * The value of each fuse of rule 3: true is on. Asar integrity needs
   * `OnlyLoadAppFromAsar`, and the hash `ElectronAsarIntegrity` in
   * `Info.plist` (A15). `LoadBrowserProcessSpecificV8Snapshot` and
   * `WasmTrapHandlers` keep the defaults of Electron.
   */
  private static readonly settings: Record<FuseV1Options, boolean> = {
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableCookieEncryption]: true,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.LoadBrowserProcessSpecificV8Snapshot]: false,
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
    [FuseV1Options.WasmTrapHandlers]: true,
  };

  /**
   * The value of each fuse of rule 3, by the name of the fuse, in the order
   * of the fuse wire. The release checks compare the fuses of the app with it.
   */
  static readonly values: ReadonlyMap<string, "on" | "off"> = new Map(
    Object.entries(AppFuses.settings).map(([index, on]): [string, "on" | "off"] => [FuseV1Options[Number(index)], on ? "on" : "off"]),
  );

  constructor(
    /** The path of the app, for example `out/Lucidio.app`. The fuses are in the binary of its Electron Framework. */
    private readonly app: string,
  ) {}

  /**
   * Sets the fuses of rule 3 in the Electron binary of the app. Throws when
   * the binary has a fuse that rule 3 does not give a value, for example a
   * new fuse of a later Electron. Does not sign the app: the signature comes
   * after this step (work item 4).
   */
  async set(): Promise<void> {
    await flipFuses(this.app, { version: FuseVersion.V1, strictlyRequireAllFuses: true, resetAdHocDarwinSignature: false, ...AppFuses.settings });
  }

  /** Reads the fuses of the Electron binary of the app. Gives the state of each fuse by its name, in the order of the fuse wire. */
  async read(): Promise<ReadonlyMap<string, FuseState>> {
    const wire: Record<string, unknown> = await getCurrentFuseWire(this.app);
    if (wire.version !== FuseVersion.V1) throw new Error(`The fuse wire of ${this.app} has the version ${String(wire.version)}. AppFuses knows only the version ${FuseVersion.V1}.`);
    const fuses = new Map<string, FuseState>();
    for (const [key, byte] of Object.entries(wire)) {
      if (key === "version") continue;
      const index = Number(key);
      // A later Electron can have more fuses than @electron/fuses knows. Such a fuse gets its number as its name.
      fuses.set(FuseV1Options[index] ?? `number ${index}`, AppFuses.stateOf(byte));
    }
    return fuses;
  }

  /** The state of a fuse from its byte in the fuse wire. */
  private static stateOf(byte: unknown): FuseState {
    switch (byte) {
      case FuseByte.ENABLE:
        return "on";
      case FuseByte.DISABLE:
        return "off";
      case FuseByte.REMOVED:
        return "removed";
      default:
        return "unknown";
    }
  }
}

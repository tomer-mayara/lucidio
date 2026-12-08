import type { FuseState } from "../../../src/macos-release/app-fuses.ts";
import type { FuseWire } from "../../../src/macos-release/release-checks.ts";

/**
 * The fuse wire of an Electron binary, in memory, for the unit tests of the
 * release checks. It gives the fuses in the order of the object.
 */
export class FakeFuseWire implements FuseWire {
  constructor(private readonly fuses: Readonly<Record<string, FuseState>>) {}

  read(): Promise<ReadonlyMap<string, FuseState>> {
    return Promise.resolve(new Map(Object.entries(this.fuses)));
  }
}

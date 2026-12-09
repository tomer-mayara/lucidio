import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { AppMaker, PackagerOptions } from "../../../src/macos-release/app-packager.ts";

/**
 * A fake of `packager()` of `@electron/packager`, for the unit tests of
 * `AppPackager`. It keeps the options of each call. As the real function, it
 * makes the folder `<name>-<platform>-<arch>/<name>.app` in the output
 * folder, and gives the path of `<name>-<platform>-<arch>`. A test can give
 * other folders.
 */
export class RecordingPackager implements AppMaker {
  /** The options of each call, in the order of the calls. */
  readonly calls: PackagerOptions[] = [];

  constructor(
    /** The folders that `make()` gives. Undefined: the folder that the real function makes. */
    private readonly folders?: (options: PackagerOptions) => string[],
  ) {}

  make(options: PackagerOptions): Promise<string[]> {
    this.calls.push(options);
    if (this.folders !== undefined) return Promise.resolve(this.folders(options));
    const folder = join(options.out, `${options.name}-${options.platform}-${options.arch}`);
    mkdirSync(join(folder, `${options.name}.app`), { recursive: true });
    return Promise.resolve([folder]);
  }
}

import { mkdirSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";
import { TemporaryFolder } from "../temporary-folder.ts";

/**
 * A small repository in a temporary folder, for the unit tests of
 * `StagedApp`. It has the files of a build of the app, and its icons. It also
 * has files that must not go in the app. These are a shared file that the
 * app does not import, the test relay, tests, a package and the source code.
 */
export class FakeRepository {
  /** The fields of package.json. The app gets only `name`, `version`, `type` and `main`. */
  static readonly packageFields = {
    name: "lucidio",
    version: "0.3.1",
    private: true,
    type: "module",
    main: "dist/src/lucidio-app/shell/main.js",
    scripts: { app: "bun run build && electron ." },
    devDependencies: { electron: "45.5.0" },
  };

  /** The files of the app that `StagedApp` copies, sorted. `package.json` is not a copy. */
  static readonly appFiles = [
    "assets/icons/lucidio-icon-512.png",
    "assets/icons/lucidio.icns",
    "dist/src/lucidio-app/capture/reader.js",
    "dist/src/lucidio-app/shell/main.js",
    "dist/src/lucidio-app/shell/settings.js",
    "dist/src/shared/names.js",
    "dist/src/shared/socket.js",
  ];

  private constructor(
    /** The root folder of the repository. */
    readonly folder: string,
  ) {}

  /** A repository with the files of a build of the app, and files that do not go in the app. */
  static create(t: TestContext): FakeRepository {
    return new FakeRepository(TemporaryFolder.create(t))
      .withPackageFields(FakeRepository.packageFields)
      .write("dist/src/lucidio-app/shell/main.js", ['import { app } from "electron";', 'import { join } from "node:path";', 'import { Settings } from "./settings.js";', 'import { Names } from "../../shared/names.js";', "app.whenReady();"].join("\n"))
      .write("dist/src/lucidio-app/shell/settings.js", 'import { readFileSync } from "node:fs";\nexport class Settings {}')
      .write("dist/src/lucidio-app/capture/reader.js", 'export * from "../shell/settings.js";')
      .write("dist/src/shared/names.js", 'import { createHmac } from "node:crypto";\nexport { Socket } from "./socket.js";\nexport class Names {}')
      .write("dist/src/shared/socket.js", "export class Socket {}")
      .write("dist/src/shared/unused.js", "export class Unused {}")
      .write("dist/src/test-relay/relay-main.js", 'import { Names } from "../shared/names.js";')
      .write("dist/test/unit/settings.test.js", 'import { Settings } from "../../src/lucidio-app/shell/settings.js";')
      .write("node_modules/left-pad/index.js", "module.exports = {};")
      .write("src/lucidio-app/shell/main.ts", 'import { app } from "electron";')
      .write("assets/icons/lucidio.icns", new Uint8Array([105, 99, 110, 115, 0, 0, 0, 8]))
      .write("assets/icons/lucidio-icon-512.png", new Uint8Array([137, 80, 78, 71]))
      .write("assets/icons/.DS_Store", "Finder data");
  }

  /** Writes a file of the repository, and makes its folders. */
  write(path: string, content: string | Uint8Array): this {
    mkdirSync(dirname(join(this.folder, path)), { recursive: true });
    writeFileSync(join(this.folder, path), content);
    return this;
  }

  /** Writes package.json with these fields. */
  withPackageFields(fields: object): this {
    return this.write("package.json", JSON.stringify(fields, null, 2));
  }

  /** Makes a symbolic link at `path` to `target`. */
  link(path: string, target: string): this {
    symlinkSync(target, join(this.folder, path));
    return this;
  }

  /** The path of each file in `folder` and in its subfolders, sorted. */
  static filesIn(folder: string, prefix = ""): string[] {
    return readdirSync(folder, { withFileTypes: true })
      .flatMap((entry) => (entry.isDirectory() ? FakeRepository.filesIn(join(folder, entry.name), `${prefix}${entry.name}/`) : [`${prefix}${entry.name}`]))
      .sort();
  }
}

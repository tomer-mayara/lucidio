import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";
import { TemporaryFolder } from "../temporary-folder.ts";

/**
 * A small app in the form of the Electron.app of node_modules, in the folder
 * `dist/` of a new temporary folder, for the tests of `DevelopmentApp` (rule
 * 25 of the macOS plan). It has `Info.plist`, the program, and a framework
 * with relative symbolic links, as Electron.app has. Its files are not real:
 * no test starts its program. The folder goes when the test ends.
 */
export class FakeElectronApp {
  /** The relative symbolic links of the framework, by their path in the app, with their targets. */
  static readonly links: Readonly<Record<string, string>> = {
    "Contents/Frameworks/Electron Framework.framework/Versions/Current": "A",
    "Contents/Frameworks/Electron Framework.framework/Electron Framework": "Versions/Current/Electron Framework",
  };

  private constructor(
    /** The path of the app: `<temporary folder>/dist/Electron.app`. */
    readonly app: string,
  ) {}

  static create(t: TestContext): FakeElectronApp {
    const app = new FakeElectronApp(join(TemporaryFolder.create(t), "dist", "Electron.app"));
    app.write("Contents/Info.plist", "<plist><dict><key>CFBundleName</key><string>Electron</string></dict></plist>\n");
    app.write("Contents/MacOS/Electron", "The program of Electron.\n", 0o755);
    app.write("Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework", "The Electron Framework.\n");
    for (const [link, target] of Object.entries(FakeElectronApp.links)) symlinkSync(target, join(app.app, link));
    return app;
  }

  /** The path of the program: `Contents/MacOS/Electron` in the app, as the `path.txt` of the Electron package for macOS gives it. */
  get program(): string {
    return join(this.app, "Contents", "MacOS", "Electron");
  }

  private write(path: string, content: string, mode = 0o644): void {
    mkdirSync(dirname(join(this.app, path)), { recursive: true });
    writeFileSync(join(this.app, path), content, { mode });
  }
}

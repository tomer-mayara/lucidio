import { constants, copyFileSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative, resolve } from "node:path";

/** The fields of package.json that the app gets (rule 2). */
interface AppManifest {
  readonly name: string;
  readonly version: string;
  readonly type: "module";
  readonly main: string;
}

/**
 * The files of the app in a new folder, from which `AppPackager` makes
 * `Lucidio.app` (rule 2 of the macOS plan). Only the code of the app goes in:
 *
 * - `package.json`, with only `name`, `version`, `type` and `main`;
 * - the JavaScript files of `dist/src/lucidio-app/`;
 * - the files of `dist/src/shared/` that the app imports;
 * - `assets/icons/`.
 *
 * No test, fixture, package, test relay or development tool goes in. Run
 * `bun run build` before `copy()`.
 *
 * `copy()` finds the shared files from the static imports of the build. It
 * refuses an app that it cannot check. For example, the app imports a
 * package, or has a dynamic import, a link or a file that is not JavaScript.
 * `copy()` checks all of it before it writes a file.
 */
export class StagedApp {
  /** The folder of the build of the app. */
  private static readonly appFolder = "dist/src/lucidio-app";
  /** The folder of the build of the code that the app and the test relay share. */
  private static readonly sharedFolder = "dist/src/shared";
  /** The folder of the icons. */
  private static readonly iconFolder = "assets/icons";
  /** A version with three numbers, for example 0.2.0 (rule 1). */
  private static readonly versionText = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
  /**
   * The module name of a static import or export in the build, for example
   * `import { a } from "./b.js";` or `import "./c.js";`. SWC writes each
   * import and each export on one line.
   */
  private static readonly staticImport = /^\s*(?:import|export)\b(?:[^"';\n]*?\bfrom)?\s*["']([^"']+)["']/gm;
  /** A dynamic import or a require. StagedApp cannot find the files that they load. */
  private static readonly dynamicImport = /\bimport\s*\(|\brequire\s*\(/;

  private constructor(
    /** The folder of the staged app. */
    readonly folder: string,
    /** The version of the app: three numbers, for example 0.2.0 (rule 1). */
    readonly version: string,
    /** The path of each file in the folder, sorted. For example `dist/src/lucidio-app/shell/main.js`. */
    readonly files: readonly string[],
  ) {}

  /**
   * Copies the files of the app from the build in `repository` to `folder`,
   * and makes its package.json. Makes the parent folders of `folder`, but
   * throws when `folder` is there. Throws, and writes nothing, when the app
   * has a file or an import that rule 2 does not let in.
   *
   * `version` takes the place of the version of package.json. Only the
   * manual install check of work item 5 gives it, to make a second version
   * of the same code. A release always has the version of package.json
   * (rule 1).
   */
  static copy(repository: string, folder: string, version?: string): StagedApp {
    if (version !== undefined && !StagedApp.versionText.test(version)) {
      throw new Error(`The other version must have three numbers, for example 0.2.0 (rule 1). It is ${JSON.stringify(version)}.`);
    }
    const appFiles = StagedApp.appFiles(repository);
    const fromPackage = StagedApp.manifest(repository, appFiles);
    const manifest: AppManifest = { ...fromPackage, version: version ?? fromPackage.version };
    const files = [...appFiles, ...StagedApp.sharedFiles(repository, appFiles), ...StagedApp.filesIn(repository, StagedApp.iconFolder)];
    mkdirSync(dirname(folder), { recursive: true });
    mkdirSync(folder);
    for (const file of files) {
      mkdirSync(dirname(join(folder, file)), { recursive: true });
      copyFileSync(join(repository, file), join(folder, file), constants.COPYFILE_EXCL);
    }
    writeFileSync(join(folder, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx" });
    return new StagedApp(folder, manifest.version, [...files, "package.json"].sort());
  }

  /** The JavaScript files of the build of the app. Throws for another kind of file. */
  private static appFiles(repository: string): string[] {
    const files = StagedApp.filesIn(repository, StagedApp.appFolder);
    for (const file of files) {
      if (!file.endsWith(".js")) throw new Error(`${file} is not a JavaScript file. The app has only the JavaScript files of the build (rule 2).`);
    }
    return files;
  }

  /** The four fields of package.json that the app gets. Throws when a field is missing or wrong. */
  private static manifest(repository: string, appFiles: readonly string[]): AppManifest {
    const fields: unknown = JSON.parse(readFileSync(join(repository, "package.json"), "utf8"));
    if (typeof fields !== "object" || fields === null) throw new Error("package.json is not a JSON object.");
    const { name, version, type, main } = fields as Record<string, unknown>;
    if (typeof name !== "string" || name === "") throw new Error("package.json has no name.");
    if (typeof version !== "string" || !StagedApp.versionText.test(version)) {
      throw new Error(`The version in package.json must have three numbers, for example 0.2.0 (rule 1). It is ${JSON.stringify(version)}.`);
    }
    if (type !== "module") throw new Error(`The type in package.json must be "module". It is ${JSON.stringify(type)}.`);
    if (typeof main !== "string" || !appFiles.includes(posix.normalize(main))) {
      throw new Error(`The main file in package.json must be a JavaScript file of ${StagedApp.appFolder}/. It is ${JSON.stringify(main)}.`);
    }
    return { name, version, type, main };
  }

  /** The shared files that the app imports, also through other shared files. */
  private static sharedFiles(repository: string, appFiles: readonly string[]): string[] {
    const shared = new Set<string>();
    const unread = [...appFiles];
    for (let file = unread.pop(); file !== undefined; file = unread.pop()) {
      for (const imported of StagedApp.importsOf(repository, file)) {
        if (StagedApp.isIn(imported, StagedApp.sharedFolder) && !shared.has(imported)) {
          shared.add(imported);
          unread.push(imported);
        }
      }
    }
    return [...shared];
  }

  /**
   * The files of the app and of the shared code that `file` imports. Throws
   * for an import of a package, of a file in another folder or of a missing
   * file. Also throws for a dynamic import or a require.
   *
   * A module of Node must have the prefix `node:`, as in the rest of the
   * code. A name with this prefix never loads a package. Bun and Node do not
   * agree about the names with no prefix. For example, `ws` is a module of
   * Bun, but a package for Node and Electron.
   */
  private static importsOf(repository: string, file: string): string[] {
    const code = readFileSync(join(repository, file), "utf8");
    if (StagedApp.dynamicImport.test(code)) throw new Error(`${file} has a dynamic import or a require. StagedApp finds the shared files only from the static imports.`);
    const imports: string[] = [];
    for (const [, specifier] of code.matchAll(StagedApp.staticImport)) {
      if (specifier === "electron" || specifier.startsWith("node:")) continue;
      if (!specifier.startsWith(".") && !specifier.startsWith("/")) {
        throw new Error(`${file} imports ${specifier}. The app can import only Electron, the modules of Node with the prefix node: and its own files (rule 2).`);
      }
      const imported = relative(repository, resolve(repository, dirname(file), specifier));
      if (!StagedApp.isIn(imported, StagedApp.appFolder) && !StagedApp.isIn(imported, StagedApp.sharedFolder)) {
        throw new Error(`${file} imports ${specifier}, which is not in ${StagedApp.appFolder}/ or ${StagedApp.sharedFolder}/ (rule 2).`);
      }
      if (lstatSync(join(repository, imported), { throwIfNoEntry: false })?.isFile() !== true) throw new Error(`${file} imports ${specifier}, which is not a file.`);
      imports.push(imported);
    }
    return imports;
  }

  /** True when the path is in the folder or in one of its subfolders. */
  private static isIn(path: string, folder: string): boolean {
    return path.startsWith(`${folder}/`);
  }

  /**
   * The path of each file in `folder` of the repository and in its
   * subfolders. Skips each name that starts with ".", for example
   * `.DS_Store`. Throws for a link or another kind of file.
   */
  private static filesIn(repository: string, folder: string): string[] {
    return readdirSync(join(repository, folder), { withFileTypes: true }).flatMap((entry) => {
      const path = `${folder}/${entry.name}`;
      if (entry.name.startsWith(".")) return [];
      if (entry.isDirectory()) return StagedApp.filesIn(repository, path);
      if (entry.isFile()) return [path];
      throw new Error(`${path} is a link or another kind of file. StagedApp copies only files and folders.`);
    });
  }
}

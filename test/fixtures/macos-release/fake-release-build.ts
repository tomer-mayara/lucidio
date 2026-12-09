import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";
import { PolicyFolderScript } from "../../../src/macos-release/policy-folder-script.ts";
import { TemporaryFolder } from "../temporary-folder.ts";
import { FakeCommands } from "./fake-commands.ts";
import { ReleaseFiles } from "./release-files.ts";

/** A file of an expanded package: its text, or its text and its mode, for example the mode of a script. */
export type ExpandedFile = string | { readonly text: string; readonly mode: number };

/** The first bytes of a Mach-O file of 64 bits, as they are on disk. */
const machO64 = Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 0x0c, 0x00, 0x00, 0x01]);

/** The binaries of the build that get `allow-jit` (rule 6), and the name of their real outputs. */
const jitBinaries: Readonly<Record<string, string>> = {
  "Contents/MacOS/Lucidio": "app-executable",
  "Contents/Frameworks/Lucidio Helper (Renderer).app/Contents/MacOS/Lucidio Helper (Renderer)": "renderer-helper",
  "Contents/Frameworks/Lucidio Helper (GPU).app/Contents/MacOS/Lucidio Helper (GPU)": "renderer-helper",
  "Contents/Frameworks/Lucidio Helper (Plugin).app/Contents/MacOS/Lucidio Helper (Plugin)": "renderer-helper",
};

/**
 * A good build of Lucidio 0.1.0 for the unit tests of the release checks:
 * `Lucidio.app` in a new folder, and fake commands that give the real
 * outputs of the tools of macOS for it. The app has each folder, link and
 * binary of the real payload (`lsbom-app-part.txt`), and an empty file for
 * each other file. Each binary starts with the bytes of a Mach-O file. A test
 * changes one thing, and adds an answer for the tool that sees it.
 */
export class FakeReleaseBuild {
  readonly version = "0.1.0";
  readonly commands = new FakeCommands();
  /** The path of each binary in the app, relative to the app, sorted. */
  readonly binaries: string[] = [];

  private constructor(
    /** The path of `Lucidio.app`. */
    readonly app: string,
    /** The path of the package. It is not a real file: only the fake commands read it. */
    readonly packagePath: string,
  ) {}

  static make(t: TestContext): FakeReleaseBuild {
    const folder = TemporaryFolder.create(t);
    const build = new FakeReleaseBuild(join(folder, "Lucidio-darwin-arm64", "Lucidio.app"), join(folder, "Lucidio-0.1.0.pkg"));
    build.writeApp();
    build.answerAll();
    return build;
  }

  /** The real payload of the app component: one line for each entry, with the path, the mode and the owner. */
  static payload(): string[] {
    return ReleaseFiles.toolOutput("lsbom-app-part.txt").split("\n").filter((line) => line !== "");
  }

  /** Answers `codesign -dv --entitlements - --xml` for the binary `path` (relative to the app) with these outputs. */
  answerSignature(path: string, details: string, entitlements = ""): void {
    this.commands.answer((program, args) => (program === "codesign" && args[0] === "-dv" && args.at(-1) === join(this.app, path) ? { stdout: entitlements, stderr: details } : undefined));
  }

  /** Answers `lsbom` for the component `component` with these lines. */
  answerPayload(component: string, lines: readonly string[]): void {
    this.commands.answer((program, args) => (program === "lsbom" && args.at(-1)?.endsWith(`/${component}/Bom`) ? { stdout: `${lines.join("\n")}\n` } : undefined));
  }

  /** Answers `pkgutil --expand` with these files: the path of each file in the folder of the expanded package, and its text or its text and mode. */
  answerExpand(files: Readonly<Record<string, ExpandedFile>>): void {
    this.commands.answer((program, args) => {
      if (program !== "pkgutil" || args[0] !== "--expand") return undefined;
      for (const [path, file] of Object.entries(files)) {
        const target = join(args[2], path);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, typeof file === "string" ? file : file.text);
        if (typeof file !== "string") chmodSync(target, file.mode);
      }
      return {};
    });
  }

  /** The files of the expanded real package. */
  static expandedPackage(): Record<string, ExpandedFile> {
    return {
      Distribution: ReleaseFiles.toolOutput("distribution.xml"),
      "app.pkg/Bom": "",
      "app.pkg/PackageInfo": ReleaseFiles.toolOutput("package-info-app.xml"),
      "app.pkg/Payload": "",
      "policy-folder.pkg/Bom": "",
      "policy-folder.pkg/PackageInfo": ReleaseFiles.toolOutput("package-info-policy-folder.xml"),
      "policy-folder.pkg/Payload": "",
      "policy-folder.pkg/Scripts/postinstall": { text: PolicyFolderScript.text, mode: 0o755 },
      // pkgbuild puts the extended attributes of the script in this file, for example com.apple.provenance.
      "policy-folder.pkg/Scripts/._postinstall": "",
    };
  }

  /** Writes the app from the real payload. */
  private writeApp(): void {
    for (const line of FakeReleaseBuild.payload()) {
      const [entry, mode] = line.split("\t");
      if (entry === "." || /(^|\/)\._/.test(entry)) continue;
      const path = join(dirname(this.app), entry);
      if (mode.startsWith("40")) mkdirSync(path, { recursive: true });
      else if (mode.startsWith("120")) symlinkSync("A", path);
      else if (mode === "100755") {
        writeFileSync(path, machO64);
        this.binaries.push(entry.slice("./Lucidio.app/".length));
      } else writeFileSync(path, "");
    }
    this.binaries.sort();
  }

  /** Gives each tool its real output for a good build. */
  private answerAll(): void {
    const output = ReleaseFiles.toolOutput;
    this.commands.answer((program) => (program === "plutil" ? { stdout: output("plutil-info-plist.json") } : undefined));
    this.commands.answer((program, args) => (program === "codesign" && args[0] === "--verify" ? { stderr: output("codesign-verify-valid.txt") } : undefined));
    this.commands.answer((program, args) => (program === "codesign" && args[0] === "-dv" ? { stderr: output("codesign-details-libffmpeg.txt") } : undefined));
    this.answerSignature("Contents/Frameworks/Lucidio Helper.app/Contents/MacOS/Lucidio Helper", output("codesign-details-helper.txt"), output("codesign-entitlements-helper.xml"));
    for (const [path, name] of Object.entries(jitBinaries)) this.answerSignature(path, output(`codesign-details-${name}.txt`), output(`codesign-entitlements-${name}.xml`));
    this.commands.answer((program, args) => (program === "pkgutil" && args[0] === "--check-signature" ? { exitCode: 1, stdout: output("pkgutil-check-signature-none.txt") } : undefined));
    this.answerExpand(FakeReleaseBuild.expandedPackage());
    this.answerPayload("app.pkg", FakeReleaseBuild.payload());
    this.answerPayload("policy-folder.pkg", output("lsbom-policy-folder.txt").split("\n").filter((line) => line !== ""));
  }
}

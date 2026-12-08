import { AppFuses, type FuseState } from "./app-fuses.ts";
import type { AsarEntry } from "./asar-archive.ts";
import { DownloadPageAddress } from "./download-page-address.ts";

/** The files in `app.asar`: the port of `AsarArchive`. */
export interface AsarContent {
  /** Each file and each link in the archive, sorted by the path. */
  entries(): AsarEntry[];
  /** The content of the file at `path` in the archive. Throws for a link. */
  read(path: string): Uint8Array;
}

/** The fuses of the Electron binary of the app: the port of `AppFuses`. */
export interface FuseWire {
  /** The state of each fuse, by the name of the fuse. */
  read(): Promise<ReadonlyMap<string, FuseState>>;
}

/** The result of one release check. */
export interface CheckResult {
  /** What the check makes sure of. */
  readonly name: string;
  /** True when the check found no problem. */
  readonly passed: boolean;
  /** Each problem that the check found. The list is empty when the check passed. */
  readonly problems: readonly string[];
}

/**
 * The release checks of the built app (rule 16 of the macOS plan). Each check
 * gives a result that a test can read. Work item 2 has only the checks of
 * rules 2, 3 and 5. Work item 4 adds the other checks of rule 16.
 */
export class ReleaseChecks {
  constructor(
    /** The files in `app.asar` of the app. */
    private readonly archive: AsarContent,
    /** The fuses of the Electron binary of the app. */
    private readonly fuses: FuseWire,
  ) {}

  /** Runs each check. `stagedFiles` is the list of the files of the staged app. */
  async run(stagedFiles: readonly string[]): Promise<CheckResult[]> {
    return [this.asarFiles(stagedFiles), await this.fuseValues(), this.noDownloadPage()];
  }

  /**
   * Rule 2: `app.asar` has each file of the staged app, and no other file.
   * The content of each file is in `app.asar`, not in `app.asar.unpacked/`,
   * and no file is a link.
   */
  asarFiles(stagedFiles: readonly string[]): CheckResult {
    const staged = new Set(stagedFiles);
    const entries = this.archive.entries();
    const problems: string[] = [];
    for (const entry of entries) {
      if (!staged.has(entry.path)) problems.push(`app.asar has ${entry.path}, which is not a file of the staged app.`);
      else if (entry.type === "link") problems.push(`${entry.path} in app.asar is a link.`);
      else if (entry.unpacked) problems.push(`${entry.path} is not in app.asar: its content is in app.asar.unpacked/.`);
    }
    const inArchive = new Set(entries.map((entry) => entry.path));
    for (const file of stagedFiles) {
      if (!inArchive.has(file)) problems.push(`app.asar does not have ${file} of the staged app.`);
    }
    return ReleaseChecks.result("app.asar has only the files of the staged app (rule 2)", problems);
  }

  /** Rule 3: each fuse of the Electron binary has its value of rule 3, and the binary has no other fuse. */
  async fuseValues(): Promise<CheckResult> {
    const fuses = await this.fuses.read();
    const problems: string[] = [];
    for (const [name, value] of AppFuses.values) {
      const state = fuses.get(name);
      if (state === undefined) problems.push(`The Electron binary does not have the fuse ${name}.`);
      else if (state !== value) problems.push(`The fuse ${name} is ${state}. Rule 3 sets it ${value}.`);
    }
    for (const name of fuses.keys()) {
      if (!AppFuses.values.has(name)) problems.push(`The Electron binary has the fuse ${name}, which rule 3 does not set.`);
    }
    return ReleaseChecks.result("each fuse has its value of rule 3", problems);
  }

  /**
   * Rule 5: no file in `app.asar` has an address of the download page. The
   * check reads each byte as one character. Thus it also finds an address in
   * a file that is not text, for example an icon.
   */
  noDownloadPage(): CheckResult {
    const problems: string[] = [];
    for (const entry of this.archive.entries()) {
      if (entry.type !== "file") continue;
      const content = this.archive.read(entry.path);
      const text = Buffer.from(content.buffer, content.byteOffset, content.byteLength).toString("latin1");
      for (const address of DownloadPageAddress.find(text)) problems.push(`${entry.path} has the address ${address} of the download page.`);
    }
    return ReleaseChecks.result("app.asar has no address of the download page (rule 5)", problems);
  }

  private static result(name: string, problems: readonly string[]): CheckResult {
    return { name, passed: problems.length === 0, problems };
  }
}

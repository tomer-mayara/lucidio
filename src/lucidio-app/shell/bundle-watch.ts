import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** The bundle of the app that runs. */
interface RunningBundle {
  /** The path of the executable of the app, `<bundle>/Contents/MacOS/<name>`: `process.execPath`. */
  readonly executable: string;
  /** The version of the app that runs: `app.getVersion()`, the `version` of its `package.json` (macOS plan, rule 1). */
  readonly version: string;
}

/** The timers of the watch. A unit test gives a fake clock. */
interface WatchClock {
  /** Calls `callback` once after `ms` ms. Gives a function that cancels the call. */
  after(ms: number, callback: () => void): () => void;
}

/** The part of the file system that the watch uses. A unit test gives a fake file. */
export interface BundleFiles {
  /**
   * The bytes of the file at `path`. Throws an error of the file system, for
   * example with the code `ENOENT` when the file is missing.
   */
  read(path: string): Uint8Array;
}

/** The options of the watch. Each option has a default. */
interface WatchOptions {
  readonly clock?: WatchClock;
  readonly files?: BundleFiles;
}

/** The timers of Node. A timer does not keep the process open. */
class NodeTimers implements WatchClock {
  after(ms: number, callback: () => void): () => void {
    const timer = setTimeout(callback, ms).unref();
    return () => clearTimeout(timer);
  }
}

/** The file system of Node. */
class NodeBundleFiles implements BundleFiles {
  read(path: string): Uint8Array {
    return readFileSync(path);
  }
}

/**
 * Reads one string in the top `<dict>` of a property list in the XML form,
 * the form of `Info.plist` that `@electron/packager` writes. It does not read
 * the binary form. It keeps only the text of each key of the top dict, and
 * the text of the string of the key that it looks for. It does not change
 * the entities of XML, for example `&amp;`, because a version has none.
 */
class XmlPropertyList {
  /**
   * One part of the text: a comment, the XML declaration or the DOCTYPE, a
   * tag, or the text between two tags. The groups of a tag are the "/" of an
   * end tag, the name, and the "/" of an empty tag, for example `<true/>`.
   */
  private static readonly part = /<!--[\s\S]*?-->|<[?!][^>]*>|<(\/?)([A-Za-z]+)(?:\s[^>]*?)?(\/?)>|[^<]+/y;

  /** The names of the open elements, the outer element first. */
  private readonly open: string[] = [];
  /** The last key of the top dict, until its value starts. */
  private lastKey: string | undefined;
  /** The element whose text the reader keeps, and that text: a key of the top dict, or the string of the wanted key. */
  private kept: { readonly element: string; text: string } | undefined;
  /** The string of the wanted key, when the reader has it. */
  private found: string | undefined;
  /** True when the text is not a property list in the XML form with a top dict. */
  private invalid = false;

  private constructor(private readonly wanted: string) {}

  /**
   * The text of the `<string>` of `key` in the top `<dict>` of `text`.
   * Undefined when `text` is not a property list in the XML form with a top
   * dict, or when that dict has no such key with a string.
   */
  static stringOf(text: string, key: string): string | undefined {
    const reader = new XmlPropertyList(key);
    const part = new RegExp(XmlPropertyList.part);
    while (reader.found === undefined && !reader.invalid && part.lastIndex < text.length) {
      const match = part.exec(text);
      // No part matches at a "<" that starts no tag.
      if (match === null) return undefined;
      reader.take(match);
    }
    return reader.invalid ? undefined : reader.found;
  }

  private take([part, end, name, empty]: RegExpExecArray): void {
    if (!part.startsWith("<") || part.startsWith("<!") || part.startsWith("<?")) {
      this.text(part);
    } else if (end === "/") {
      this.close(name);
    } else {
      this.start(name);
      if (empty === "/") this.close(name);
    }
  }

  /** Text, a comment, the XML declaration or the DOCTYPE. In a key or a string that the reader keeps, only text can come. */
  private text(part: string): void {
    if (this.kept === undefined) return;
    if (part.startsWith("<")) this.invalid = true;
    else this.kept.text += part;
  }

  private start(name: string): void {
    const depth = this.open.length;
    // The root is a plist with a dict. In a key or a string that the reader keeps, no element can come.
    if ((depth === 0 && name !== "plist") || (depth === 1 && name !== "dict") || this.kept !== undefined) {
      this.invalid = true;
      return;
    }
    this.open.push(name);
    if (depth !== 2) return;
    // An element of the top dict: a key, or the value of the last key.
    if (name === "key") this.kept = { element: name, text: "" };
    else if (this.lastKey === this.wanted && name === "string") this.kept = { element: name, text: "" };
    this.lastKey = undefined;
  }

  private close(name: string): void {
    if (this.open.pop() !== name) {
      this.invalid = true;
      return;
    }
    if (this.kept === undefined) return;
    if (this.kept.element === "string") this.found = this.kept.text;
    else this.lastKey = this.kept.text;
    this.kept = undefined;
  }
}

/**
 * Watches the version of the bundle of the app on the disk (macOS plan, rule
 * 8, decision I7). IT can install a new version while the app runs. The app
 * then starts new helper processes from the new files, and they do not agree
 * with it. Thus the app starts the new version.
 *
 * - **When.** The watch reads `Contents/Info.plist` of its own bundle each 30
 *   seconds, and compares its `CFBundleShortVersionString` with the version
 *   of the app. When the two versions are different, it reads the file again
 *   10 seconds later. It acts only when that read gives the same new version.
 *   Thus it does not act in the middle of an install. After each other read,
 *   it reads again 30 seconds later.
 * - **Errors.** When the file is missing, or the watch cannot read it or find
 *   the version in it, the watch ignores that read. The next read is 30
 *   seconds later. The watch never stops or starts the app because of such
 *   an error. For example, an install is not complete, or IT removed the app.
 * - **The action.** The watch stops, and gives the new version to
 *   `newVersion`, once. main.ts then starts the new version.
 *
 * Use it only in a packaged app. Stop it when the app quits.
 */
export class BundleWatch {
  /** The time between two reads, in ms. */
  private static readonly readMs = 30_000;
  /** The wait before the read that must confirm a new version, in ms. */
  private static readonly confirmMs = 10_000;

  /** Cancels the next read. */
  private cancelRead: (() => void) | undefined;
  private stopped = false;

  private constructor(
    /** The path of `Contents/Info.plist` in the bundle. */
    private readonly infoPlist: string,
    /** The version of the app that runs. */
    private readonly ownVersion: string,
    /** Gets the new version, once, when the watch acts. */
    private readonly newVersion: (version: string) => void,
    private readonly clock: WatchClock,
    private readonly files: BundleFiles,
  ) {}

  /** Starts the watch of the bundle of `bundle.executable`. The first read is 30 seconds later. */
  static start(bundle: RunningBundle, newVersion: (version: string) => void, options: WatchOptions = {}): BundleWatch {
    // The executable is <bundle>/Contents/MacOS/<name>. The file is <bundle>/Contents/Info.plist.
    const infoPlist = join(dirname(dirname(bundle.executable)), "Info.plist");
    const watch = new BundleWatch(infoPlist, bundle.version, newVersion, options.clock ?? new NodeTimers(), options.files ?? new NodeBundleFiles());
    watch.readAfter(BundleWatch.readMs, undefined);
    return watch;
  }

  /** Stops the watch. After this call, it reads no file, and does not act. */
  stop(): void {
    this.stopped = true;
    this.cancelRead?.();
    this.cancelRead = undefined;
  }

  /** Reads the file after `ms` ms. `candidate` is the new version of the last read, which this read must confirm. */
  private readAfter(ms: number, candidate: string | undefined): void {
    this.cancelRead = this.clock.after(ms, () => this.check(candidate));
  }

  private check(candidate: string | undefined): void {
    if (this.stopped) return;
    const version = this.readVersion();
    if (version === undefined || version === this.ownVersion || (candidate !== undefined && version !== candidate)) {
      // No version, the version of the app, or a version that changed again: the next read is 30 seconds later.
      this.readAfter(BundleWatch.readMs, undefined);
    } else if (candidate === undefined) {
      // A new version: the next read, 10 seconds later, must give the same version.
      this.readAfter(BundleWatch.confirmMs, version);
    } else {
      // Two reads gave the same new version.
      this.stop();
      this.newVersion(version);
    }
  }

  /**
   * The version in the file. Undefined when the file is missing, or the watch
   * cannot read it, or the file has no version. An empty version is no
   * version. Never throws.
   */
  private readVersion(): string | undefined {
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(this.files.read(this.infoPlist));
    } catch {
      return undefined;
    }
    const version = XmlPropertyList.stringOf(text, "CFBundleShortVersionString");
    return version === "" ? undefined : version;
  }
}

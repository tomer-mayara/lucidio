import { createHash } from "node:crypto";
import { type DirectoryRecord, extractFile, getRawHeader, uncache } from "@electron/asar";

/** A file or a symbolic link in an ASAR archive. */
export interface AsarEntry {
  /** The path in the archive: the names of the folders and of the file, with "/" between them. For example `dist/src/lucidio-app/shell/main.js`. */
  readonly path: string;
  readonly type: "file" | "link";
  /** True when the content of the file is not in the archive, but in the folder `app.asar.unpacked/` next to it. */
  readonly unpacked: boolean;
}

/**
 * An ASAR archive, for example `Lucidio.app/Contents/Resources/app.asar`
 * (rules 2 and 5 of the macOS plan). Bun and Node cannot read in an ASAR
 * archive. Only the `fs` of Electron can. Thus this class wraps
 * `@electron/asar`, and is the only file that imports it (decision I17).
 */
export class AsarArchive {
  private constructor(
    /** The path of the archive. */
    private readonly path: string,
    /** Each file and each link in the archive, sorted by the path. */
    private readonly items: readonly AsarEntry[],
    /** The SHA-256 of the header, in hexadecimal. */
    private readonly header: string,
  ) {}

  /** Reads the list of the archive at `path`. Throws when there is no file at `path`, or when the file is not an ASAR archive. */
  static open(path: string): AsarArchive {
    // @electron/asar keeps the list of each archive that it read. Remove it, so that open() reads the file of now.
    uncache(path);
    const raw = getRawHeader(path);
    const items: AsarEntry[] = [];
    AsarArchive.collect(raw.header, "", items);
    items.sort((a, b) => (a.path < b.path ? -1 : 1));
    return new AsarArchive(path, items, createHash("sha256").update(raw.headerString).digest("hex"));
  }

  /**
   * The SHA-256 of the header of the archive, in hexadecimal. Electron
   * compares it with `ElectronAsarIntegrity` in `Info.plist` when the fuse
   * `EnableEmbeddedAsarIntegrityValidation` is on (fact A15).
   * `@electron/packager` computes it in the same way.
   */
  headerSha256(): string {
    return this.header;
  }

  /** Each file and each link in the archive, sorted by the path. The list has no folders. */
  entries(): AsarEntry[] {
    return [...this.items];
  }

  /** The content of the file at `path` in the archive. Throws for a link, a folder or a path that the archive does not have. */
  read(path: string): Uint8Array {
    return extractFile(this.path, path, false);
  }

  /** Adds each file and each link in `folder` and in its subfolders to `items`. */
  private static collect(folder: DirectoryRecord, prefix: string, items: AsarEntry[]): void {
    for (const [name, node] of Object.entries(folder.files)) {
      const path = `${prefix}${name}`;
      // @electron/asar checked the form of each entry. Its type has no links, but an archive can have them.
      if ("files" in node) AsarArchive.collect(node, `${path}/`, items);
      else items.push({ path, type: "link" in node ? "link" : "file", unpacked: node.unpacked === true });
    }
  }
}

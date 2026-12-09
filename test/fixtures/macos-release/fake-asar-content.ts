import type { AsarEntry } from "../../../src/macos-release/asar-archive.ts";
import type { AsarContent } from "../../../src/macos-release/release-checks.ts";

/**
 * An `app.asar` in memory, for the unit tests of the release checks. Each
 * file has a text or bytes. A test can also add a link, or a file whose
 * content is outside of the archive, in `app.asar.unpacked/`, and give the
 * hash of the header. As `AsarArchive`, the fake gives the items sorted by
 * their path.
 */
export class FakeAsarContent implements AsarContent {
  private readonly items = new Map<string, { readonly entry: AsarEntry; readonly content: Uint8Array }>();
  private header = "";

  /** An archive with these files: the path of each file in the archive, and its content. */
  static withFiles(files: Readonly<Record<string, string | Uint8Array>>): FakeAsarContent {
    const archive = new FakeAsarContent();
    for (const [path, content] of Object.entries(files)) archive.add({ path, type: "file", unpacked: false }, content);
    return archive;
  }

  /** Adds a symbolic link at `path`. */
  addLink(path: string): this {
    return this.add({ path, type: "link", unpacked: false }, "");
  }

  /** Adds a file whose content is not in the archive, but in `app.asar.unpacked/`. */
  addUnpackedFile(path: string, content: string): this {
    return this.add({ path, type: "file", unpacked: true }, content);
  }

  /** Gives the archive this SHA-256 of its header. */
  withHeaderSha256(hash: string): this {
    this.header = hash;
    return this;
  }

  headerSha256(): string {
    return this.header;
  }

  entries(): AsarEntry[] {
    return [...this.items.values()].map((item) => item.entry).sort((a, b) => (a.path < b.path ? -1 : 1));
  }

  read(path: string): Uint8Array {
    const item = this.items.get(path);
    if (item?.entry.type !== "file") throw new Error(`The fake archive has no file ${path}.`);
    return item.content;
  }

  private add(entry: AsarEntry, content: string | Uint8Array): this {
    this.items.set(entry.path, { entry, content: typeof content === "string" ? new TextEncoder().encode(content) : content });
    return this;
  }
}

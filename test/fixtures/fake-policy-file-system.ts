import { dirname } from "node:path";
import type { OpenedFile, PathFacts, PolicyFileSystem } from "../../src/lucidio-app/shell/policy-file-source.ts";

/** An item of the fake file system: its facts, and the text of a file. */
interface FakeItem extends Omit<PathFacts, "size"> {
  readonly text?: string;
  /** The size that the facts give. The default is the size of the text in UTF-8. */
  readonly size?: number;
}

/**
 * A file system in memory for the full check of the policy file (plan of the
 * policy file and the OTEL records, rule 3). A test cannot make a file or a
 * folder with the owner root, so it changes the facts of the items here.
 * Each method throws an error with the `code` of Node, as the file system of
 * Node does. The fake keeps each call, so that a test can see how the source
 * uses it.
 */
export class FakePolicyFileSystem implements PolicyFileSystem {
  /** The user ID of the employee's account. */
  static readonly employee = 501;
  /** The user ID of another account. */
  static readonly otherAccount = 502;

  readonly account = FakePolicyFileSystem.employee;
  /** The path of each `lstat()` call, in their order. */
  readonly lstatCalls: string[] = [];
  /** The path of each `open()` call, in their order. */
  readonly openCalls: string[] = [];
  /** The number of files that are open now. */
  openFiles = 0;
  /** The number of `read()` calls of the open files. */
  reads = 0;
  private readonly items = new Map<string, FakeItem>();

  /**
   * A file system with the file at `path`, with the text `text`. The file and
   * each folder up to `/` have the owner root, and no group or other account
   * can write to them, as the plan tells the admin.
   */
  static withFile(path: string, text: string): FakePolicyFileSystem {
    const files = new FakePolicyFileSystem();
    for (const folder of FakePolicyFileSystem.foldersOf(path)) files.items.set(folder, { kind: "folder", owner: 0, mode: 0o755 });
    files.items.set(path, { kind: "file", owner: 0, mode: 0o644, text });
    return files;
  }

  /** The folders of `path`, from `/` to the folder of the file. */
  static foldersOf(path: string): string[] {
    const folders: string[] = [];
    for (let folder = dirname(path); ; folder = dirname(folder)) {
      folders.unshift(folder);
      if (folder === dirname(folder)) return folders;
    }
  }

  /** Changes the facts or the text of the item at `path`. */
  change(path: string, change: Partial<FakeItem>): void {
    const item = this.items.get(path);
    if (item === undefined) throw new Error(`The fake file system has no ${path}.`);
    this.items.set(path, { ...item, ...change });
  }

  /** Removes the item at `path`. */
  remove(path: string): void {
    this.items.delete(path);
  }

  lstat(path: string): PathFacts {
    this.lstatCalls.push(path);
    return FakePolicyFileSystem.facts(this.item(path));
  }

  /** Opens the item, as `open(2)` with `O_NOFOLLOW`: a symbolic link gives `ELOOP`, and a folder opens. */
  open(path: string): OpenedFile {
    this.openCalls.push(path);
    const item = this.item(path);
    if (item.kind === "link") throw FakePolicyFileSystem.error("ELOOP");
    this.openFiles += 1;
    // The open file keeps its facts and its text, also when a test changes the item later.
    const facts = FakePolicyFileSystem.facts(item);
    const bytes = new TextEncoder().encode(item.text ?? "");
    let open = true;
    return {
      facts: () => facts,
      read: () => {
        this.reads += 1;
        return bytes;
      },
      close: () => {
        if (open) this.openFiles -= 1;
        open = false;
      },
    };
  }

  /** The facts of the item. */
  private static facts({ kind, owner, mode, text, size }: FakeItem): PathFacts {
    return { kind, owner, mode, size: size ?? new TextEncoder().encode(text ?? "").length };
  }

  private item(path: string): FakeItem {
    const item = this.items.get(path);
    if (item === undefined) throw FakePolicyFileSystem.error("ENOENT");
    return item;
  }

  private static error(code: string): Error {
    return Object.assign(new Error(`${code}: the fake file system refused the call`), { code });
  }
}

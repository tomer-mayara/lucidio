import { createHash } from "node:crypto";
import { dirname } from "node:path";
import type { EntryFacts, InstallCheckFiles, TextFrom } from "./install-check-files.ts";

/** An operation of `InstallCheckFiles` that a test can make the fake refuse. */
export type FakeFileOperation = "facts" | "names" | "rename" | "openForWrite" | "setMode" | "makeFile" | "makeFolder" | "removeFile" | "removeFolder" | "readText";

interface FakeEntry {
  facts: EntryFacts;
  text: string;
}

/**
 * A file system in memory, for the unit tests of the install check. It
 * starts empty. A test adds the entries, and the refusals of the system: then
 * the operation throws an error with the code, for example `EACCES`, as Node
 * does. Each change that the fake did goes to `changes`.
 */
export class FakeInstallCheckFiles implements InstallCheckFiles {
  /** Each change that the fake did, in its order, for example `rename /a -> /b`. */
  readonly changes: string[] = [];
  private readonly entries = new Map<string, FakeEntry>();
  private readonly refusals = new Map<string, string>();
  private nextInode = 100;
  private temporaryFolders = 0;

  constructor(
    /** The user ID of the account that runs the check: the owner of each entry that the fake makes. */
    private readonly user = 501,
  ) {}

  /** Adds a folder, and each missing parent. A folder has the owner root, the group wheel and the mode 755, except for the values in `facts`. */
  folder(path: string, facts: Partial<EntryFacts> = {}): this {
    this.add(path, "", { kind: "folder", mode: 0o755, ...facts });
    return this;
  }

  /** Adds a file, and each missing parent. A file has the owner root, the group wheel and the mode 644, except for the values in `facts`. */
  file(path: string, text: string, facts: Partial<EntryFacts> = {}): this {
    this.add(path, text, { kind: "file", mode: 0o644, size: Buffer.byteLength(text), ...facts });
    return this;
  }

  /**
   * The system refuses the operation on `path` with the error `code`. For a
   * rename, `path` is the path before the rename, and `to`, when it is given,
   * makes the refusal only for the rename to that path.
   */
  refuse(operation: FakeFileOperation, path: string, code: string, to?: string): this {
    this.refusals.set(FakeInstallCheckFiles.key(operation, path, to), code);
    return this;
  }

  /** The system accepts the operation on `path` again. */
  accept(operation: FakeFileOperation, path: string, to?: string): this {
    this.refusals.delete(FakeInstallCheckFiles.key(operation, path, to));
    return this;
  }

  /** The text of the file, or undefined when there is no file at the path. */
  textOf(path: string): string | undefined {
    const entry = this.entries.get(path);
    return entry?.facts.kind === "file" ? entry.text : undefined;
  }

  /** The paths of the entries, sorted. */
  paths(): string[] {
    return [...this.entries.keys()].sort();
  }

  facts(path: string): EntryFacts | undefined {
    this.check("facts", path);
    return this.entries.get(path)?.facts;
  }

  names(folder: string): string[] {
    this.check("names", folder);
    this.folderAt(folder);
    return this.children(folder).map((path) => path.slice(folder.length + 1)).sort();
  }

  rename(from: string, to: string): void {
    this.check("rename", from, to);
    this.check("rename", from);
    const entry = this.existing(from);
    this.folderAt(dirname(to));
    const target = this.entries.get(to);
    if (target !== undefined && (target.facts.kind === "folder" || entry.facts.kind === "folder")) throw FakeInstallCheckFiles.error("EEXIST", "rename", to);
    for (const [path, moved] of [...this.entries].filter(([path]) => path === from || path.startsWith(`${from}/`))) {
      this.entries.delete(path);
      this.entries.set(`${to}${path.slice(from.length)}`, moved);
    }
    this.changes.push(`rename ${from} -> ${to}`);
  }

  openForWrite(path: string): void {
    this.check("openForWrite", path);
    this.existing(path);
  }

  setMode(path: string, mode: number): void {
    this.check("setMode", path);
    const entry = this.existing(path);
    entry.facts = { ...entry.facts, mode };
    this.changes.push(`setMode ${path} ${mode.toString(8)}`);
  }

  makeFile(path: string, text: string): void {
    this.check("makeFile", path);
    this.makeNew(path, text, "file");
  }

  makeFolder(path: string): void {
    this.check("makeFolder", path);
    this.makeNew(path, "", "folder");
  }

  removeFile(path: string): void {
    this.check("removeFile", path);
    if (this.existing(path).facts.kind === "folder") throw FakeInstallCheckFiles.error("EPERM", "unlink", path);
    this.entries.delete(path);
    this.changes.push(`removeFile ${path}`);
  }

  removeFolder(path: string): void {
    this.check("removeFolder", path);
    this.folderAt(path);
    if (this.children(path).length > 0) throw FakeInstallCheckFiles.error("ENOTEMPTY", "rmdir", path);
    this.entries.delete(path);
    this.changes.push(`removeFolder ${path}`);
  }

  readText(path: string): string {
    this.check("readText", path);
    return this.existing(path).text;
  }

  sha256(path: string): string {
    return createHash("sha256").update(this.readText(path)).digest("hex");
  }

  replaceText(path: string, text: string): void {
    this.folderAt(dirname(path));
    const entry = this.entries.get(path);
    if (entry === undefined) this.makeNew(path, text, "file");
    else entry.text = text;
    this.changes.push(`replaceText ${path}`);
  }

  readFrom(path: string, offset: number): TextFrom {
    const bytes = Buffer.from(this.readText(path));
    return { text: bytes.subarray(Math.min(offset, bytes.length)).toString("utf8"), end: Math.max(offset, bytes.length) };
  }

  makeTemporaryFolder(prefix: string): string {
    this.temporaryFolders += 1;
    const path = `/private/tmp/${prefix}${this.temporaryFolders}`;
    this.add(path, "", { kind: "folder", owner: this.user, group: 20, mode: 0o700 });
    return path;
  }

  private add(path: string, text: string, facts: Partial<EntryFacts>): void {
    const parent = dirname(path);
    if (parent !== path && !this.entries.has(parent)) this.add(parent, "", { kind: "folder", mode: 0o755 });
    this.nextInode += 1;
    const defaults: EntryFacts = { kind: "folder", owner: 0, group: 0, mode: 0o755, device: 1, inode: this.nextInode, size: 0, modifiedMs: 0, changedMs: 0 };
    this.entries.set(path, { facts: { ...defaults, ...facts }, text });
  }

  private makeNew(path: string, text: string, kind: "file" | "folder"): void {
    this.folderAt(dirname(path));
    if (this.entries.has(path)) throw FakeInstallCheckFiles.error("EEXIST", kind === "file" ? "open" : "mkdir", path);
    this.add(path, text, { kind, owner: this.user, group: 20, mode: kind === "file" ? 0o600 : 0o700, size: Buffer.byteLength(text) });
    this.changes.push(`${kind === "file" ? "makeFile" : "makeFolder"} ${path}`);
  }

  private children(folder: string): string[] {
    return [...this.entries.keys()].filter((path) => path !== folder && dirname(path) === folder);
  }

  private existing(path: string): FakeEntry {
    const entry = this.entries.get(path);
    if (entry === undefined) throw FakeInstallCheckFiles.error("ENOENT", "access", path);
    return entry;
  }

  private folderAt(path: string): void {
    const entry = this.existing(path);
    if (entry.facts.kind !== "folder") throw FakeInstallCheckFiles.error("ENOTDIR", "access", path);
  }

  private check(operation: FakeFileOperation, path: string, to?: string): void {
    const code = this.refusals.get(FakeInstallCheckFiles.key(operation, path, to));
    if (code !== undefined) throw FakeInstallCheckFiles.error(code, operation, path);
  }

  private static key(operation: FakeFileOperation, path: string, to: string | undefined): string {
    return to === undefined ? `${operation} ${path}` : `${operation} ${path} -> ${to}`;
  }

  /** An error as Node gives it, with the code of the system. */
  private static error(code: string, call: string, path: string): Error {
    return Object.assign(new Error(`${code}: ${call} '${path}'`), { code });
  }
}

import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, type Stats } from "node:fs";
import { dirname } from "node:path";
import { Policy } from "../policy/policy.ts";
import type { LaunchSettings } from "./launch-settings.ts";

/** What the source knows about a file or a folder (plan of the policy file and the OTEL records, rule 3). */
export interface PathFacts {
  /** The kind of the item. `link` is a symbolic link. */
  readonly kind: "file" | "folder" | "link" | "other";
  /** The user ID of the owner. 0 is root. */
  readonly owner: number;
  /** The permission bits, for example 0o644. */
  readonly mode: number;
  /** The size in bytes. */
  readonly size: number;
}

/** A file that the source opened to read it. */
export interface OpenedFile {
  /** The facts of the open file. They do not change when another file takes the place of the file at the path. */
  facts(): PathFacts;
  /** The bytes of the open file. */
  read(): Uint8Array;
  close(): void;
}

/**
 * The part of the file system that the source uses. Each method throws an
 * error of the file system with its `code`, for example `ENOENT` when the
 * item is missing.
 */
export interface PolicyFileSystem {
  /** The user ID of the app: the employee's account. */
  readonly account: number;
  /** The facts of the item at the path. When the item is a symbolic link, the facts of the link. */
  lstat(path: string): PathFacts;
  /**
   * Opens the file at the path to read it. Throws with the code `ELOOP` when
   * the file is a symbolic link. Does not wait for a program that writes to a
   * named pipe.
   */
  open(path: string): OpenedFile;
}

/** The file system of Node. */
class NodeFileSystem implements PolicyFileSystem {
  readonly account = process.getuid?.() ?? -1;

  lstat(path: string): PathFacts {
    return NodeFileSystem.facts(lstatSync(path));
  }

  open(path: string): OpenedFile {
    const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    return {
      facts: () => NodeFileSystem.facts(fstatSync(descriptor)),
      read: () => readFileSync(descriptor),
      close: () => closeSync(descriptor),
    };
  }

  private static facts(stats: Stats): PathFacts {
    const kind = stats.isSymbolicLink() ? "link" : stats.isDirectory() ? "folder" : stats.isFile() ? "file" : "other";
    return { kind, owner: stats.uid, mode: stats.mode & 0o7777, size: stats.size };
  }
}

/** The result of one check: the text and the policy of a usable file, or the reasons why the app cannot use the file. */
type CheckResult = { readonly text: string; readonly policy: Policy } | { readonly reasons: readonly string[] };

/**
 * Reads the policy file, and gives each new policy to its followers (plan
 * of the policy file and the OTEL records, rules 3, 4, 5 and 13). It never
 * writes to the file.
 *
 * - **Only a file that the employee cannot change.** The full check: the
 *   file and each folder in its path, up to `/`, have the owner root, and no
 *   group and no other account can write to them. A symbolic link in the
 *   path is refused. The source opens the file one time, and checks the
 *   owner and the mode of the open file. Thus the file cannot change between
 *   the check and the read. With the development setting
 *   `LUCIDIO_POLICY_FILE`, the source checks only the file: its owner is the
 *   employee's account or root, and no group and no other account can write
 *   to it.
 * - **1 MiB at most.** Before it reads the open file, the source checks its
 *   size, and refuses a file larger than 1 MiB.
 * - **A check at the start, and again each time of the setting** (60
 *   seconds by default). Each check does all of the owner check again and
 *   reads the file, because a change of a mode changes no text and no time.
 *   A new usable file takes the place of the policy at once. A file that the
 *   app cannot use, also a missing file, does not change the policy: the
 *   source keeps the last policy that it read, and writes one console error
 *   each time that the result of the check changes. The error names the
 *   path, the field and the rule, never a value of the file.
 * - **No file at the start.** The source has no policy, and writes one
 *   console error (rule 5).
 *
 * Stop the source when the app quits, before the event log closes (rule 11).
 */
export class PolicyFileSource {
  /** The path of the policy file on each Mac (P3). */
  static readonly systemPath = "/Library/Application Support/Lucidio/policy.json";
  /** The size of the largest policy file that the source reads, in bytes: 1 MiB. A policy file is much smaller. */
  private static readonly largestFile = 1024 * 1024;

  private readonly followers: ((policy: Policy) => void)[] = [];
  /** The policy of the last usable file, and its text. */
  private current: { readonly text: string; readonly policy: Policy } | undefined;
  /** The reasons of the last check, or undefined when the last check found a usable file. */
  private lastProblem: string | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;
  private stopped = false;

  private constructor(
    /** The path of the policy file. */
    private readonly path: string,
    /** True for the full check of the system path. False for the check of the development setting: only the file. */
    private readonly fullCheck: boolean,
    private readonly files: PolicyFileSystem,
    /** Writes a console error. */
    private readonly reportError: (message: string) => void,
  ) {}

  /**
   * Starts the source with the settings of the app: it checks the file now,
   * and then each `policyCheckMs` ms until `stop()`. Without `policyFile`, it
   * reads the policy file of the system, with the full check.
   */
  static start(
    settings: Pick<LaunchSettings, "policyFile" | "policyCheckMs">,
    reportError: (message: string) => void,
    files: PolicyFileSystem = new NodeFileSystem(),
  ): PolicyFileSource {
    const { policyFile } = settings;
    const source = new PolicyFileSource(policyFile ?? PolicyFileSource.systemPath, policyFile === undefined, files, reportError);
    source.check();
    source.timer = setInterval(() => source.check(), settings.policyCheckMs);
    return source;
  }

  /** Gives the policy of the source to `follower` now, when the source has one, and each new policy later. */
  follow(follower: (policy: Policy) => void): void {
    this.followers.push(follower);
    if (this.current !== undefined) follower(this.current.policy);
  }

  /** Checks the file now. The timer also calls it. After `stop()`, it does nothing. */
  check(): void {
    if (this.stopped) return;
    const result = this.read();
    if ("reasons" in result) this.refuse(result.reasons);
    else this.accept(result.text, result.policy);
  }

  /** Stops the checks. After this call, the source reads no file, gives no policy and writes no console error. */
  stop(): void {
    this.stopped = true;
    clearInterval(this.timer);
  }

  /** A usable file: a file with a new text gives its policy to each follower. */
  private accept(text: string, policy: Policy): void {
    this.lastProblem = undefined;
    if (text === this.current?.text) return;
    this.current = { text, policy };
    for (const follower of this.followers) follower(policy);
  }

  /** A file that the app cannot use: one console error when the reasons are not the reasons of the last check. */
  private refuse(reasons: readonly string[]): void {
    const problem = reasons.join("; ");
    if (problem === this.lastProblem) return;
    this.lastProblem = problem;
    const result = this.current === undefined ? "Until it has a policy, the prompt lines have no policy decision." : "It keeps the last policy that it read.";
    this.reportError(`Lucidio cannot use the policy file ${this.path}: ${problem}. ${result}`);
  }

  /** Checks the folders and the file, and reads the file. Never throws. */
  private read(): CheckResult {
    const folderProblem = this.fullCheck ? this.folderProblem() : undefined;
    if (folderProblem !== undefined) return { reasons: [folderProblem] };
    let file: OpenedFile;
    try {
      file = this.files.open(this.path);
    } catch (error) {
      return { reasons: [PolicyFileSource.openProblem(error)] };
    }
    try {
      const fileProblem = this.fileProblem(file.facts());
      return fileProblem === undefined ? PolicyFileSource.parse(file.read()) : { reasons: [fileProblem] };
    } catch (error) {
      return { reasons: [`the app cannot read the file (${PolicyFileSource.code(error)})`] };
    } finally {
      PolicyFileSource.close(file);
    }
  }

  /** The first problem of the folders in the path, from `/` to the folder of the file, or undefined when each folder is correct. */
  private folderProblem(): string | undefined {
    const folders: string[] = [];
    for (let folder = dirname(this.path); !folders.includes(folder); folder = dirname(folder)) folders.unshift(folder);
    for (const folder of folders) {
      let facts: PathFacts;
      try {
        facts = this.files.lstat(folder);
      } catch (error) {
        const code = PolicyFileSource.code(error);
        return code === "ENOENT" ? `the folder ${folder} is missing` : `the app cannot read the folder ${folder} (${code})`;
      }
      if (facts.kind === "link") return `the folder ${folder} is a symbolic link`;
      if (facts.kind !== "folder") return `${folder} is not a folder`;
      if (facts.owner !== 0) return `the owner of the folder ${folder} is not root`;
      if (PolicyFileSource.othersCanWrite(facts)) return `a group or other accounts can write to the folder ${folder}`;
    }
    return undefined;
  }

  /** The problem of the open file, or undefined when the app can read it. The source checks it before it reads the file. */
  private fileProblem(facts: PathFacts): string | undefined {
    if (facts.kind !== "file") return "the file is not a regular file";
    if (this.fullCheck && facts.owner !== 0) return "the owner of the file is not root";
    if (!this.fullCheck && facts.owner !== 0 && facts.owner !== this.files.account) return "the owner of the file is not root or the account of the app";
    if (PolicyFileSource.othersCanWrite(facts)) return "a group or other accounts can write to the file";
    if (facts.size > PolicyFileSource.largestFile) return "the file is larger than 1 MiB";
    return undefined;
  }

  private static openProblem(error: unknown): string {
    const code = PolicyFileSource.code(error);
    if (code === "ENOENT") return "the file is missing";
    if (code === "ELOOP") return "the file is a symbolic link";
    return `the app cannot open the file (${code})`;
  }

  /**
   * The policy of the bytes of the file, or the reasons why the app cannot
   * use it. The error of JSON.parse() has a part of the text, so the reason
   * does not use it.
   */
  private static parse(bytes: Uint8Array): CheckResult {
    let text: string;
    let document: unknown;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      document = JSON.parse(text);
    } catch {
      return { reasons: ["the file is not JSON in UTF-8"] };
    }
    const reading = Policy.read(document);
    return "errors" in reading ? { reasons: reading.errors } : { text, policy: reading.policy };
  }

  /** True when the mode lets the group or other accounts write. */
  private static othersCanWrite(facts: PathFacts): boolean {
    return (facts.mode & 0o022) !== 0;
  }

  /** The code of an error of the file system, for example `EACCES`. It has no value of the file. */
  private static code(error: unknown): string {
    return error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : "unknown error";
  }

  /** Closes the file. The check already has its result, so an error of the close changes nothing. */
  private static close(file: OpenedFile): void {
    try {
      file.close();
    } catch {
      // The source opens the file again at the next check.
    }
  }
}

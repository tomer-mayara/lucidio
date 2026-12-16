import { spawn } from "node:child_process";

/** What a program gave when it ended. */
export interface CommandResult {
  /** The exit code of the program. 0 is a success. */
  readonly exitCode: number;
  /** The standard output, as UTF-8 text. */
  readonly stdout: string;
  /** The error output, as UTF-8 text. */
  readonly stderr: string;
}

/** Runs programs: the port of `CommandRunner`. The unit tests give a fake with the outputs of the real tools. */
export interface Commands {
  /**
   * Runs `program` with `args`, and gives its exit code and its outputs.
   * Rejects when the program does not start, or when a signal stops it.
   */
  run(program: string, args: readonly string[]): Promise<CommandResult>;
}

/**
 * Runs the tools of macOS for the release (work item 4 of the macOS plan),
 * for example `codesign`, `pkgbuild` and `lsbom`. Since rule 25, it also
 * starts the app of `bun run app` in the terminal (`runInTerminal`). It is the
 * only file of `src/macos-release/` that starts a process (the dependency
 * rules). It uses no shell. Thus each argument goes to the program as it is,
 * also a path with a space. A program that ends with an exit code that is not
 * 0 does not make an error: the caller reads the exit code.
 */
export class CommandRunner implements Commands {
  /** The signals that `runInTerminal` gives to its program: Ctrl+C in the terminal, and the stop signal of other programs. */
  private static readonly forwardedSignals = ["SIGINT", "SIGTERM"] as const;

  run(program: string, args: readonly string[]): Promise<CommandResult> {
    return new Promise((resolve, reject) => {
      const child = spawn(program, args, { stdio: ["ignore", "pipe", "pipe"] });
      const stdout: Buffer[] = [];
      const stderr: Buffer[] = [];
      child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
      child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
      child.on("error", (error) => reject(new Error(`${program} did not start. ${error.message}`, { cause: error })));
      // "close" comes after the end of the process and of its outputs. After an "error", the promise is already settled.
      child.on("close", (code, signal) => {
        if (code === null) reject(new Error(`${program} stopped with the signal ${String(signal)}.`));
        else resolve({ exitCode: code, stdout: Buffer.concat(stdout).toString("utf8"), stderr: Buffer.concat(stderr).toString("utf8") });
      });
    });
  }

  /**
   * Runs `program` with `args` in the terminal of this process, as `electron .`
   * did for `bun run app` (rule 25 of the macOS plan). The program reads the
   * same input, and writes to the same output and error output. While the
   * program runs, each `SIGINT` and `SIGTERM` that this process gets goes to
   * the program, and does not stop this process. Resolves with the exit code
   * of the program, or with 1 when a signal stopped it. Rejects when the
   * program does not start. In each case, this process then stops to listen
   * for the two signals.
   */
  runInTerminal(program: string, args: readonly string[]): Promise<number> {
    return new Promise((resolve, reject) => {
      const child = spawn(program, args, { stdio: "inherit" });
      const listeners = CommandRunner.forwardedSignals.map((signal) => ({ signal, forward: () => child.kill(signal) }));
      for (const { signal, forward } of listeners) process.on(signal, forward);
      const stopListening = (): void => {
        for (const { signal, forward } of listeners) process.off(signal, forward);
      };
      child.on("error", (error) => {
        stopListening();
        reject(new Error(`${program} did not start. ${error.message}`, { cause: error }));
      });
      // After an "error", the promise is already settled. The exit code is null only when a signal stopped the program.
      child.on("close", (code) => {
        stopListening();
        resolve(code ?? 1);
      });
    });
  }
}

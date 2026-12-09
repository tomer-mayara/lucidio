import type { CommandResult, Commands } from "../../../src/macos-release/command-runner.ts";

/**
 * An answer of the fake: the result for a program and its arguments, or
 * undefined when the answer is not for them. An answer can also act, for
 * example write the files that `pkgutil --expand` writes.
 */
export type FakeAnswer = (program: string, args: readonly string[]) => Partial<CommandResult> | undefined;

/**
 * Runs no program, for the unit tests of the release: it gives the answers
 * of the test, mostly real outputs of the tools of macOS. It keeps each call.
 * A result has the exit code 0 and empty outputs, except for the values of
 * the answer.
 */
export class FakeCommands implements Commands {
  /** Each call, in its order: the program and its arguments, with one space between them. */
  readonly calls: string[] = [];
  private readonly answers: FakeAnswer[] = [];

  /** Adds an answer. A later answer comes before an earlier one. */
  answer(answer: FakeAnswer): this {
    this.answers.unshift(answer);
    return this;
  }

  run(program: string, args: readonly string[]): Promise<CommandResult> {
    this.calls.push([program, ...args].join(" "));
    for (const answer of this.answers) {
      const result = answer(program, args);
      if (result !== undefined) return Promise.resolve({ exitCode: 0, stdout: "", stderr: "", ...result });
    }
    return Promise.reject(new Error(`The fake commands have no answer for ${[program, ...args].join(" ")}.`));
  }
}

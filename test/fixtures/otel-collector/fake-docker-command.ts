import type { DockerCommand, DockerResult } from "./docker-command.ts";

/** One call of the fake docker command. */
interface DockerCall {
  readonly args: readonly string[];
  /** The variables that the call added to the environment of docker. */
  readonly env: Readonly<Record<string, string>>;
}

/**
 * A docker command for unit tests. It keeps each call, and gives the answer
 * that the test set for the command, for example `create`. Else `create`
 * gives a container ID, `port` gives a port on 127.0.0.1, and each other
 * command gives an empty success.
 */
export class FakeDockerCommand implements DockerCommand {
  private static readonly success: DockerResult = { exitCode: 0, stdout: "", stderr: "" };

  /** Each call, in their order. */
  readonly calls: DockerCall[] = [];
  private readonly answers = new Map<string, DockerResult>([
    ["create", { exitCode: 0, stdout: "4f1c0de2b7a9\n", stderr: "" }],
    ["port", { exitCode: 0, stdout: "127.0.0.1:32768\n", stderr: "" }],
  ]);

  /** From now, the command `command`, for example `create`, gives `result`. */
  answer(command: string, result: DockerResult): void {
    this.answers.set(command, result);
  }

  run(args: readonly string[], env: Readonly<Record<string, string>> = {}): Promise<DockerResult> {
    this.calls.push({ args: [...args], env: { ...env } });
    return Promise.resolve(this.answers.get(args[0] ?? "") ?? FakeDockerCommand.success);
  }
}

import { execFile } from "node:child_process";

/** The result of one docker command. */
export interface DockerResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs the docker command line. A unit test gives a fake. */
export interface DockerCommand {
  /**
   * Runs `docker` with `args`, with `env` added to the environment of the
   * process. Resolves also when docker exits with an error code. Rejects only
   * when docker does not run, or does not end in time.
   */
  run(args: readonly string[], env?: Readonly<Record<string, string>>): Promise<DockerResult>;
}

/** The docker command line of the laptop. A command must end in 2 minutes. */
export class DockerCli implements DockerCommand {
  private static readonly timeLimitMs = 120_000;
  private static readonly mostOutputBytes = 16 * 1024 * 1024;

  run(args: readonly string[], env: Readonly<Record<string, string>> = {}): Promise<DockerResult> {
    const options = { env: { ...process.env, ...env }, timeout: DockerCli.timeLimitMs, maxBuffer: DockerCli.mostOutputBytes };
    return new Promise((resolve, reject) => {
      execFile("docker", [...args], options, (error, stdout, stderr) => {
        if (error === null) resolve({ exitCode: 0, stdout, stderr });
        else if (typeof error.code === "number") resolve({ exitCode: error.code, stdout, stderr });
        else reject(new Error(`docker ${args[0] ?? ""} did not run to its end (${error.code ?? error.signal ?? "no code"}). Docker must be on the PATH, and it must run.`));
      });
    });
  }
}

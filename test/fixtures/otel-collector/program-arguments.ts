/**
 * The arguments of a manual program: the check of item 7 and the live helper
 * of item 8 (plan of the policy file and the OTEL records).
 */
export class ProgramArguments {
  /**
   * The settings that `read` gives for the arguments after the path of the
   * program. After a wrong argument, writes the reason and the usage to
   * stderr, and gives undefined.
   */
  static read<T>(read: (args: readonly string[]) => T, usage: string): T | undefined {
    try {
      return read(process.argv.slice(2));
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      console.error(`${reason}\n${usage}`);
      return undefined;
    }
  }
}

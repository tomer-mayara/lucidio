/**
 * Reads the outputs of the tools of macOS that the install check runs (work
 * item 5 of the macOS plan). The check shows the other outputs as they are.
 */
export class ToolOutputs {
  /** A line of an ACL entry in the output of `ls -le`: a space, the number of the entry and a colon. */
  private static readonly aclLine = /^ +(\d+: .*)$/;

  /** The entries of the access control list in the output of `ls -led <path>`, for example `0: group:everyone deny delete`. */
  static aclEntries(lsOutput: string): string[] {
    return lsOutput.split("\n").flatMap((line) => {
      const match = ToolOutputs.aclLine.exec(line);
      return match?.[1] === undefined ? [] : [match[1]];
    });
  }

  /** The number of ACL entries in the output of `ls -leR <folder>`: of each entry in the folder. */
  static aclEntryCount(lsOutput: string): number {
    return ToolOutputs.aclEntries(lsOutput).length;
  }

  /**
   * The number of entries with each extended attribute, in the output of
   * `xattr -r <path>`: one line `<path>: <attribute>` for each attribute of
   * each entry. A path can have `: ` in it, so the name is after the last one.
   */
  static attributeCounts(xattrOutput: string): Map<string, number> {
    const counts = new Map<string, number>();
    for (const line of xattrOutput.split("\n")) {
      const end = line.lastIndexOf(": ");
      if (end < 0) continue;
      const name = line.slice(end + 2);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return counts;
  }
}

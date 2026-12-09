import type { EntryFacts } from "./install-check-files.ts";

/**
 * The words of the install check for the facts of an entry (work item 5 of
 * the macOS plan), for example `folder, owner root, group admin, mode 775`.
 * It gives the names of the owners and the groups of macOS from their IDs,
 * and the employee in place of the name of the account.
 */
export class EntryDescription {
  /** The users of macOS that the check tells about. */
  private static readonly users = new Map([[0, "root"]]);
  /** The groups of macOS that the check tells about. */
  private static readonly groups = new Map([
    [0, "wheel"],
    [20, "staff"],
    [80, "admin"],
  ]);

  /** The kind, the owner, the group and the mode of the entry. `employee` is the user ID of the account that runs the check. */
  static of(facts: EntryFacts, employee: number): string {
    const owner = facts.owner === employee ? `the employee (uid ${employee})` : (EntryDescription.users.get(facts.owner) ?? `uid ${facts.owner}`);
    const group = EntryDescription.groups.get(facts.group) ?? `gid ${facts.group}`;
    return `${facts.kind}, owner ${owner}, group ${group}, mode ${EntryDescription.mode(facts.mode)}`;
  }

  /** The mode in octal: three digits, or four with setuid, setgid or sticky. */
  static mode(mode: number): string {
    return mode.toString(8).padStart(3, "0");
  }
}

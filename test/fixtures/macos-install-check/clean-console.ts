import { homedir, hostname, userInfo } from "node:os";
import type { CheckConsole } from "../otel-collector/check-report.ts";

/** What the install check removes from each line: the values that tell who and which Mac. */
export interface PersonalValues {
  /** The home folder of the employee. The line gets `~` in its place. */
  readonly home: string;
  /** The short name of the account. The line gets `<account>` in its place. */
  readonly account: string;
  /** The name of the Mac, for example in the install log. The line gets `<host>` in its place. */
  readonly host: string;
}

/**
 * The console of the install check (work item 5 of the macOS plan). The
 * owner sends the output to the manager, and the manager writes it in the
 * plan. Thus no line has the home folder, the name of the account or the
 * name of the Mac: this console puts `~`, `<account>` and `<host>` in their
 * place. A name that is also the name of a user or a group of macOS, for
 * example `admin`, stays, because the lines need it.
 */
export class CleanConsole implements CheckConsole {
  /** Names that stay: users and groups of macOS that the lines tell about. */
  private static readonly systemNames = new Set(["root", "wheel", "admin", "staff", "everyone", "nobody", "localhost"]);
  private readonly replacements: [RegExp, string][];

  constructor(
    private readonly output: CheckConsole,
    values: PersonalValues,
  ) {
    const host = values.host.replace(/\.local$/, "");
    this.replacements = [
      [new RegExp(CleanConsole.escape(values.home), "g"), "~"],
      ...[values.host, host]
        .filter((name) => name.length >= 3 && !CleanConsole.systemNames.has(name))
        .map((name): [RegExp, string] => [new RegExp(`\\b${CleanConsole.escape(name)}\\b`, "gi"), "<host>"]),
      ...(values.account.length >= 3 && !CleanConsole.systemNames.has(values.account) ? [[new RegExp(`\\b${CleanConsole.escape(values.account)}\\b`, "g"), "<account>"] as [RegExp, string]] : []),
    ];
  }

  /** The console of this Mac and this account, for the output of the program. */
  static forThisMac(output: CheckConsole): CleanConsole {
    return new CleanConsole(output, { home: homedir(), account: userInfo().username, host: hostname() });
  }

  line(text: string): void {
    this.output.line(this.replacements.reduce((line, [pattern, value]) => line.replace(pattern, value), text));
  }

  private static escape(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
}

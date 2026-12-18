import { join } from "node:path";
import type { Commands } from "../../../src/macos-release/command-runner.ts";
import type { CheckConsole } from "../otel-collector/check-report.ts";
import { AppProcesses } from "./app-processes.ts";
import { EventLogRuns } from "./event-log-runs.ts";
import type { InstallCheckFiles } from "./install-check-files.ts";
import { InstallCheckPaths } from "./install-check-paths.ts";

/** What `DevelopmentSettingsStart` uses. */
export interface DevelopmentSettingsParts {
  readonly files: InstallCheckFiles;
  readonly commands: Commands;
  readonly paths: InstallCheckPaths;
  readonly console: CheckConsole;
  /** A random key of 64 hex digits for `LUCIDIO_PLACEHOLDER_KEY`. No line shows it. */
  readonly placeholderKey: string;
}

/**
 * The command `dev-settings` of the install check (work item 5 of the macOS
 * plan, scenario "The installed app does not use the development settings").
 * It makes a new folder, opens the installed app with `open -W --env`, with a
 * development value in each LUCIDIO variable, and waits until the person
 * quits the app. A packaged app ignores each variable (README). If the app
 * used one, it would make an entry in the folder, offer only Claude in the
 * place of ChatGPT and Claude, open the address of
 * `LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP`, where no server listens, open its
 * window in the background, or send its records to port 9 of the policy file
 * in the folder. After the app stops, the helper checks that the folder has only
 * that policy file, and shows the runs of the event log of the check.
 *
 * Before the app opens, the helper tells the person what to do in it. First
 * the person sends a prompt in ChatGPT: its record in the Collector shows
 * that the app used the policy of the system. A window loads only the
 * product that it shows. The app shows ChatGPT at its first start, and then
 * the last product that the person selected. Thus the person selects Claude:
 * an app that used only the address setting of Claude would send Claude to
 * port 9, and ChatGPT would still load. Then the person selects ChatGPT
 * again, so that the next start of the app shows ChatGPT.
 */
export class DevelopmentSettingsStart {
  /** The policy file of the setting `LUCIDIO_POLICY_FILE`: another ID, no rules, and an OTEL address where no Collector listens. */
  private static readonly developmentPolicy = {
    formatVersion: 1,
    id: "install-check-development-setting",
    otel: { logsEndpoint: "http://127.0.0.1:9/v1/logs" },
    rules: [],
  };
  private readonly processes: AppProcesses;

  constructor(private readonly parts: DevelopmentSettingsParts) {
    this.processes = new AppProcesses(parts.commands);
  }

  /** Opens the app, waits until it stops, and gives the exit code: 0 when the app made nothing in the folder. */
  async run(): Promise<number> {
    const { files, commands, console } = this.parts;
    const app = InstallCheckPaths.app;
    const running = await this.processes.runningReason();
    if (running !== undefined) return this.refuse(running);
    if (files.facts(app) === undefined) return this.refuse(`There is no app at ${app}.`);
    const folder = files.makeTemporaryFolder("lucidio-development-settings-");
    const policy = join(folder, "policy.json");
    files.makeFile(policy, `${JSON.stringify(DevelopmentSettingsStart.developmentPolicy, undefined, 2)}\n`);
    const settings = this.settings(folder);
    console.line("The helper opens the app with a development value in each LUCIDIO variable. A packaged app must ignore each one:");
    for (const [name, value] of settings) console.line(`  ${name}=${name === "LUCIDIO_PLACEHOLDER_KEY" ? "<64 random hex digits>" : value}`);
    console.line('In the app, send the prompt "Hello" in ChatGPT, and wait for the answer.');
    console.line("Then open the title menu. Under Web, it must have ChatGPT with a check, and then Claude.");
    console.line("Select Claude. Its page must load from https://claude.ai, and not from http://127.0.0.1:9/. You do not need to sign in to Claude.");
    console.line("Select ChatGPT again. Then quit the app with Cmd+Q. The helper waits until the app stops.");
    const result = await commands.run("open", ["-W", ...settings.flatMap(([name, value]) => ["--env", `${name}=${value}`]), app]);
    console.line(`open -W --env ... ${app}: exit ${result.exitCode}`);
    for (const line of `${result.stdout}\n${result.stderr}`.split("\n").filter((text) => text.trim() !== "")) console.line(`  ${line}`);
    const made = files.names(folder).filter((name) => name !== "policy.json");
    if (made.length === 0) {
      files.removeFile(policy);
      files.removeFolder(folder);
      console.line("PASS: the app made nothing in the folder of the development settings.");
    } else {
      console.line(`FAIL: the app made ${made.join(", ")} in ${folder}. The helper keeps the folder. Tell the manager.`);
    }
    console.line("The runs in the event log of the data folder of the check:");
    for (const line of new EventLogRuns(files).linesOfTheCheck(this.parts.paths)) console.line(`  ${line}`);
    return made.length === 0 && result.exitCode === 0 ? 0 : 1;
  }

  /**
   * The name and the development value of each LUCIDIO variable
   * (`LaunchSettings`), with the address setting of each product of the
   * catalog. With `LUCIDIO_PRODUCTS=claude-webapp`, a development build
   * offers only Claude, at an address where no server listens. The address
   * setting of each product has port 9, so the person sees an error page
   * for a product only when the app uses its setting. The person selects
   * Claude to see the page of Claude: the window does not load it before.
   */
  private settings(folder: string): [string, string][] {
    return [
      ["LUCIDIO_PRODUCTS", "claude-webapp"],
      ["LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP", "http://127.0.0.1:9/"],
      ["LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP", "http://127.0.0.1:9/"],
      ["LUCIDIO_DATA_DIR", join(folder, "data")],
      ["LUCIDIO_EVENT_LOG", join(folder, "event-log")],
      ["LUCIDIO_CAPTURE", "on"],
      ["LUCIDIO_TRAFFIC_RECORD", join(folder, "traffic")],
      ["LUCIDIO_PLACEHOLDER_KEY", this.parts.placeholderKey],
      ["LUCIDIO_WINDOW", "background"],
      ["LUCIDIO_POLICY_FILE", join(folder, "policy.json")],
      ["LUCIDIO_POLICY_CHECK_MS", "1000"],
      ["LUCIDIO_OTEL_RETRY_MS", "1000"],
    ];
  }

  private refuse(reason: string): number {
    this.parts.console.line(reason);
    return 1;
  }
}

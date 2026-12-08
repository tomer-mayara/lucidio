import { resolve } from "node:path";
import { KeyedPlaceholderNames } from "../../shared/keyed-placeholder-names.ts";
import { WebAddress } from "./web-address.ts";

type Environment = Readonly<Record<string, string | undefined>>;

/**
 * The settings that the app reads when it starts. Only an app that is not
 * packaged reads these development settings from the environment:
 *
 * - `LUCIDIO_PRODUCT_URL`: the address of the AI product. The default is ChatGPT.
 * - `LUCIDIO_DATA_DIR`: the data folder of the app. The default is the usual
 *   folder of the app.
 * - `LUCIDIO_EVENT_LOG`: the folder of the event log, which is the send
 *   buffer. The default is `event-log/` in the data folder. The
 *   single-instance lock is on the data folder. Thus do not give one folder
 *   of the event log to two apps with different data folders.
 * - `LUCIDIO_CAPTURE`: `off` turns the capture off, and `on` keeps it on. The
 *   default is on. Another value stops the start of the app.
 * - `LUCIDIO_TRAFFIC_RECORD`: a folder. The app records the traffic of the
 *   page in a new file in this folder, in the place of the event log (plan,
 *   item 12). The default is no recording. The recorder needs the capture.
 *   Thus this setting with `LUCIDIO_CAPTURE=off` stops the start of the app.
 * - `LUCIDIO_PLACEHOLDER_KEY`: the run key of 64 hex digits. The placeholders
 *   of the traffic recording get keyed names, as in the call record of the
 *   test relay (plan of Phase 0 task 6, rule 10). The default is numbered
 *   placeholders. The key is only for the recorder. Thus the key without
 *   `LUCIDIO_TRAFFIC_RECORD` stops the start of the app, and so does a value
 *   that is not 64 hex digits. No message has the key.
 * - `LUCIDIO_WINDOW`: `background` opens the app window in the background, and
 *   `normal` opens it as usual. The default is normal. Another value stops the
 *   start of the app.
 * - `LUCIDIO_POLICY_FILE`: the policy file. Then the app checks the owner and
 *   the mode only of the file, not of its folders (plan of the policy file and
 *   the OTEL records, rule 13). The default is the policy file of the system,
 *   with the full check of rule 3.
 * - `LUCIDIO_POLICY_CHECK_MS`: the time between two checks of the policy file,
 *   in ms: a whole number from 1 to 2147483647 (rule 4). The default is 60000.
 *   Another value stops the start of the app.
 * - `LUCIDIO_OTEL_RETRY_MS`: the longest wait before the app tries again to
 *   send the records to OTEL, in ms: a whole number from 1 to 2147483647
 *   (rules 11 and 13). The default is 300000, 5 minutes. Another value stops
 *   the start of the app.
 *
 * An empty variable gives the default. A packaged app always captures, never
 * records the traffic, uses a normal window, reads the policy file of the
 * system each 60 seconds, and waits up to 5 minutes before it sends again.
 */
export class LaunchSettings {
  private static readonly chatGpt = "https://chatgpt.com/";
  /** The time between two checks of the policy file by default, in ms (rule 4). */
  private static readonly defaultPolicyCheckMs = 60_000;
  /** The longest wait before the app sends again to OTEL by default, in ms: 5 minutes (rule 11). */
  private static readonly defaultOtelRetryMs = 300_000;
  /** The longest time of a timer of Node, in ms. A timer with a longer time runs after 1 ms. */
  private static readonly longestTimer = 2_147_483_647;

  private constructor(
    /** The start page of the AI product. */
    readonly productUrl: URL,
    /** An absolute path, or undefined for the usual data folder. */
    readonly dataFolder: string | undefined,
    /** An absolute path, or undefined for the usual folder in the data folder. */
    readonly eventLogFolder: string | undefined,
    /** False when the app does not capture: no debugger, no own request and no event log (plan, rule 17). */
    readonly capture: boolean,
    /**
     * An absolute path of the folder of the traffic recordings, or undefined
     * when the app does not record the traffic (plan, item 12).
     */
    readonly trafficRecordFolder: string | undefined,
    /**
     * The keyed names of the placeholders of the traffic recording, or
     * undefined for numbered placeholders (plan of Phase 0 task 6, rule 10).
     */
    readonly placeholderNames: KeyedPlaceholderNames | undefined,
    /** True when the app opens its window in the background in development. */
    readonly backgroundWindow: boolean,
    /** True when the app is not packaged. */
    readonly development: boolean,
    /**
     * An absolute path of the policy file of the development setting, or
     * undefined for the policy file of the system (rules 3 and 13).
     */
    readonly policyFile: string | undefined,
    /** The time between two checks of the policy file, in ms (rule 4). */
    readonly policyCheckMs: number,
    /** The longest wait before the app sends again to OTEL, in ms (rules 11 and 13). */
    readonly otelRetryMs: number,
  ) {}

  static read(isPackaged: boolean, environment: Environment): LaunchSettings {
    if (isPackaged) {
      return new LaunchSettings(
        new URL(LaunchSettings.chatGpt),
        undefined,
        undefined,
        true,
        undefined,
        undefined,
        false,
        false,
        undefined,
        LaunchSettings.defaultPolicyCheckMs,
        LaunchSettings.defaultOtelRetryMs,
      );
    }
    const productUrl = LaunchSettings.productUrlFrom(LaunchSettings.value(environment, "LUCIDIO_PRODUCT_URL") ?? LaunchSettings.chatGpt);
    const capture = LaunchSettings.captureFrom(LaunchSettings.value(environment, "LUCIDIO_CAPTURE"));
    const trafficRecordFolder = LaunchSettings.trafficRecordFolderFrom(LaunchSettings.path(environment, "LUCIDIO_TRAFFIC_RECORD"), capture);
    return new LaunchSettings(
      productUrl,
      LaunchSettings.path(environment, "LUCIDIO_DATA_DIR"),
      LaunchSettings.path(environment, "LUCIDIO_EVENT_LOG"),
      capture,
      trafficRecordFolder,
      LaunchSettings.placeholderNamesFrom(environment[KeyedPlaceholderNames.variable], trafficRecordFolder),
      LaunchSettings.backgroundWindowFrom(LaunchSettings.value(environment, "LUCIDIO_WINDOW")),
      true,
      LaunchSettings.path(environment, "LUCIDIO_POLICY_FILE"),
      LaunchSettings.millisecondsFrom(environment, "LUCIDIO_POLICY_CHECK_MS", LaunchSettings.defaultPolicyCheckMs),
      LaunchSettings.millisecondsFrom(environment, "LUCIDIO_OTEL_RETRY_MS", LaunchSettings.defaultOtelRetryMs),
    );
  }

  private static value(environment: Environment, name: string): string | undefined {
    const value = environment[name];
    return value === "" ? undefined : value;
  }

  /** The setting as an absolute path. A relative path starts at the working folder. */
  private static path(environment: Environment, name: string): string | undefined {
    const value = LaunchSettings.value(environment, name);
    return value === undefined ? undefined : resolve(value);
  }

  private static productUrlFrom(address: string): URL {
    const url = WebAddress.parse(address);
    if (url === undefined) throw new Error("LUCIDIO_PRODUCT_URL must be an http or https address.");
    return url;
  }

  /** True when the app captures. Only `off` turns the capture off. */
  private static captureFrom(value: string | undefined): boolean {
    if (value === undefined || value === "on") return true;
    if (value === "off") return false;
    throw new Error("LUCIDIO_CAPTURE must be on or off.");
  }

  /** The folder of the traffic recordings. The recorder needs the capture, because it reads the events of the tap. */
  private static trafficRecordFolderFrom(folder: string | undefined, capture: boolean): string | undefined {
    if (folder !== undefined && !capture) throw new Error("LUCIDIO_TRAFFIC_RECORD needs the capture. Do not set LUCIDIO_CAPTURE=off with it.");
    return folder;
  }

  /**
   * The keyed names of the placeholders. Only the traffic recorder has
   * placeholders. Thus the key needs the folder of the traffic recordings.
   */
  private static placeholderNamesFrom(value: string | undefined, trafficRecordFolder: string | undefined): KeyedPlaceholderNames | undefined {
    const names = KeyedPlaceholderNames.fromSetting(value);
    if (names !== undefined && trafficRecordFolder === undefined) {
      throw new Error(`${KeyedPlaceholderNames.variable} needs LUCIDIO_TRAFFIC_RECORD, because the key names the placeholders of the traffic recording.`);
    }
    return names;
  }

  /** A time setting, for example the time between two checks of the policy file: a whole number of ms that a timer of Node can take. */
  private static millisecondsFrom(environment: Environment, name: string, defaultTime: number): number {
    const value = LaunchSettings.value(environment, name);
    if (value === undefined) return defaultTime;
    const time = /^[0-9]+$/.test(value) ? Number(value) : Number.NaN;
    if (!(time >= 1 && time <= LaunchSettings.longestTimer)) throw new Error(`${name} must be a whole number of milliseconds from 1 to ${LaunchSettings.longestTimer}.`);
    return time;
  }

  /** True when the window opens in the background. Only `background` turns it on. */
  private static backgroundWindowFrom(value: string | undefined): boolean {
    if (value === undefined || value === "normal") return false;
    if (value === "background") return true;
    throw new Error("LUCIDIO_WINDOW must be normal or background.");
  }
}

import { resolve } from "node:path";
import { WebAddress } from "./web-address.ts";

type Environment = Readonly<Record<string, string | undefined>>;

/**
 * The settings that the app reads when it starts. Only an app that is not
 * packaged reads these development settings from the environment:
 *
 * - `LUCIDIO_PRODUCT_URL`: the address of the AI product. The default is ChatGPT.
 * - `LUCIDIO_DATA_DIR`: the data folder of the app. The default is the usual
 *   folder of the app.
 * - `LUCIDIO_EVENT_LOG`: the file of the event log. The default is
 *   `event-log.jsonl` in the data folder.
 * - `LUCIDIO_CAPTURE`: `off` turns the capture off, and `on` keeps it on. The
 *   default is on. Another value stops the start of the app.
 * - `LUCIDIO_WINDOW`: `background` opens the app window in the background, and
 *   `normal` opens it as usual. The default is normal. Another value stops the
 *   start of the app.
 *
 * An empty variable gives the default. A packaged app always captures and uses
 * a normal window.
 */
export class LaunchSettings {
  private static readonly chatGpt = "https://chatgpt.com/";

  private constructor(
    /** The start page of the AI product. */
    readonly productUrl: URL,
    /** An absolute path, or undefined for the usual data folder. */
    readonly dataFolder: string | undefined,
    /** An absolute path, or undefined for the usual file in the data folder. */
    readonly eventLogFile: string | undefined,
    /** False when the app does not capture: no debugger, no own request and no event log (plan, rule 17). */
    readonly capture: boolean,
    /** True when the app opens its window in the background in development. */
    readonly backgroundWindow: boolean,
    /** True when the app is not packaged. */
    readonly development: boolean,
  ) {}

  static read(isPackaged: boolean, environment: Environment): LaunchSettings {
    if (isPackaged) return new LaunchSettings(new URL(LaunchSettings.chatGpt), undefined, undefined, true, false, false);
    const productUrl = LaunchSettings.value(environment, "LUCIDIO_PRODUCT_URL");
    return new LaunchSettings(
      LaunchSettings.productUrlFrom(productUrl ?? LaunchSettings.chatGpt),
      LaunchSettings.path(environment, "LUCIDIO_DATA_DIR"),
      LaunchSettings.path(environment, "LUCIDIO_EVENT_LOG"),
      LaunchSettings.captureFrom(LaunchSettings.value(environment, "LUCIDIO_CAPTURE")),
      LaunchSettings.backgroundWindowFrom(LaunchSettings.value(environment, "LUCIDIO_WINDOW")),
      true,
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

  /** True when the window opens in the background. Only `background` turns it on. */
  private static backgroundWindowFrom(value: string | undefined): boolean {
    if (value === undefined || value === "normal") return false;
    if (value === "background") return true;
    throw new Error("LUCIDIO_WINDOW must be normal or background.");
  }
}

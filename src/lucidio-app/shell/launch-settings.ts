import { resolve } from "node:path";

type Environment = Readonly<Record<string, string | undefined>>;

/**
 * The settings that the app reads when it starts. Only an app that is not
 * packaged reads these development settings from the environment:
 *
 * - `LUCIDIO_PRODUCT_URL`: the address of the AI product. The default is ChatGPT.
 * - `LUCIDIO_DATA_DIR`: the data folder of the app. The default is the usual
 *   folder of the app.
 *
 * An empty variable gives the default.
 */
export class LaunchSettings {
  private static readonly chatGpt = "https://chatgpt.com/";

  private constructor(
    /** The start page of the AI product. */
    readonly productUrl: URL,
    /** An absolute path, or undefined for the usual data folder. */
    readonly dataFolder: string | undefined,
    /** True when the app is not packaged. */
    readonly development: boolean,
  ) {}

  static read(isPackaged: boolean, environment: Environment): LaunchSettings {
    if (isPackaged) return new LaunchSettings(new URL(LaunchSettings.chatGpt), undefined, false);
    const productUrl = LaunchSettings.value(environment, "LUCIDIO_PRODUCT_URL");
    const dataFolder = LaunchSettings.value(environment, "LUCIDIO_DATA_DIR");
    return new LaunchSettings(
      LaunchSettings.productUrlFrom(productUrl ?? LaunchSettings.chatGpt),
      dataFolder === undefined ? undefined : resolve(dataFolder),
      true,
    );
  }

  private static value(environment: Environment, name: string): string | undefined {
    const value = environment[name];
    return value === "" ? undefined : value;
  }

  private static productUrlFrom(address: string): URL {
    const url = URL.canParse(address) ? new URL(address) : undefined;
    if (url?.protocol !== "https:" && url?.protocol !== "http:") {
      throw new Error("LUCIDIO_PRODUCT_URL must be an http or https address.");
    }
    return url;
  }
}

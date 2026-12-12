import { join, resolve } from "node:path";
import { KeyedPlaceholderNames } from "../../shared/keyed-placeholder-names.ts";
import type { WebProduct } from "../capture/web-product.ts";
import type { ProductCatalog } from "./product-catalog.ts";
import { WebAddress } from "./web-address.ts";

type Environment = Readonly<Record<string, string | undefined>>;

/** An AI product that the app offers, and the address that its page opens. */
export interface OfferedProduct {
  readonly product: WebProduct;
  /** The address of the development setting of the product, or else its start page. */
  readonly address: URL;
}

/** The products that the app offers, in their order. The list has at least one product. */
type OfferedProducts = readonly [OfferedProduct, ...OfferedProduct[]];

/**
 * The settings that the app reads when it starts. Only an app that is not
 * packaged reads these development settings from the environment:
 *
 * - `LUCIDIO_PRODUCTS`: the IDs of the AI products that the app offers, with
 *   commas, for example `chatgpt-webapp`, the ID of ChatGPT. The app offers
 *   these products, in this order. It can name a product of a development
 *   build, for example `claude-webapp`. The default is the released products
 *   of the catalog, in the order of the catalog (plan of more AI products,
 *   rules 3 and 10). An empty ID, an ID that the catalog does not have, or
 *   the same ID two times stops the start of the app.
 * - `LUCIDIO_PRODUCT_URL_<ID>`: another address for one AI product. The name
 *   has the ID in capital letters, with `_` for `-`: for ChatGPT,
 *   `LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP`. The default is the start page of
 *   the product. An address that is not http or https stops the start of the
 *   app, also for a product that the app does not offer. A name of this form
 *   with an ID that the catalog does not have also stops the start. Thus a
 *   wrong name does not open the real AI product in the place of a test site.
 * - `LUCIDIO_PRODUCT_URL` is gone. When it has a value, the start of the app
 *   stops, and the message names the setting of each product. Without this
 *   stop, an old command would open the real AI product, not a test site.
 * - `LUCIDIO_DATA_DIR`: the data folder of the app. The default is the folder
 *   `Lucidio Development` in the folder of the app data, not the folder
 *   `Lucidio` of the installed app (macOS plan, rule 7).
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
 *   The recorder records the page of one AI product. Thus this setting stops
 *   the start of the app when the app offers more than one product (plan of
 *   more AI products, rule 10).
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
 * An empty variable gives the default. A packaged app offers each released
 * product of the catalog at its start page, always captures, never records the
 * traffic, uses a normal window and the data folder `Lucidio`,
 * reads the policy file of the system each 60 seconds, and waits up to 5
 * minutes before it sends again.
 *
 * A packaged app accepts no command-line arguments (macOS plan, rule 4). An
 * app that is not packaged accepts arguments.
 */
export class LaunchSettings {
  /** The earlier address setting, for one product only. Its value stops the start of the app. */
  private static readonly earlierAddressSetting = "LUCIDIO_PRODUCT_URL";
  /** The start of the name of the address setting of each product. The ID of the product comes after it. */
  private static readonly addressSettingStart = "LUCIDIO_PRODUCT_URL_";
  /** The data folder of a packaged app, in the folder of the app data. */
  private static readonly packagedDataFolder = "Lucidio";
  /** The data folder of an app that is not packaged, in the folder of the app data (macOS plan, rule 7, decision I6). */
  private static readonly developmentDataFolder = "Lucidio Development";
  /**
   * The only argument that a packaged app accepts, and ignores: the process
   * serial number that LaunchServices can give when Finder starts an app
   * (macOS plan, rule 4).
   */
  private static readonly processSerialNumber = /^-psn_\d+_\d+$/;
  /** The time between two checks of the policy file by default, in ms (rule 4). */
  private static readonly defaultPolicyCheckMs = 60_000;
  /** The longest wait before the app sends again to OTEL by default, in ms: 5 minutes (rule 11). */
  private static readonly defaultOtelRetryMs = 300_000;
  /** The longest time of a timer of Node, in ms. A timer with a longer time runs after 1 ms. */
  private static readonly longestTimer = 2_147_483_647;

  private constructor(
    /**
     * The AI products that the app offers, in their order, each with the
     * address that its page opens. A packaged app offers each released
     * product of the catalog, at its start page.
     */
    readonly products: OfferedProducts,
    /** The folder of `LUCIDIO_DATA_DIR` as an absolute path, or undefined for the default data folder. Use `dataFolderIn()`. */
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

  /**
   * The settings of this start. `args` are the command-line arguments after
   * the path of the executable: `process.argv.slice(1)`. `catalog` has the AI
   * products that the settings can name. Throws an error with the reason
   * when the start must stop: a wrong development setting, or an argument of
   * a packaged app.
   */
  static read(isPackaged: boolean, environment: Environment, args: readonly string[], catalog: ProductCatalog): LaunchSettings {
    if (isPackaged) {
      LaunchSettings.refuseArguments(args);
      return new LaunchSettings(
        LaunchSettings.atLeastOne(catalog.released.map((product) => ({ product, address: new URL(product.startPage) }))),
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
    const products = LaunchSettings.productsFrom(environment, catalog);
    const capture = LaunchSettings.captureFrom(LaunchSettings.value(environment, "LUCIDIO_CAPTURE"));
    const trafficRecordFolder = LaunchSettings.trafficRecordFolderFrom(LaunchSettings.path(environment, "LUCIDIO_TRAFFIC_RECORD"), capture, products);
    return new LaunchSettings(
      products,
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

  /**
   * The data folder of the app in `appData`, the folder of the data of the
   * apps of the account: on macOS, `~/Library/Application Support`. A packaged
   * app uses the folder `Lucidio`. An app that is not packaged uses the folder
   * of `LUCIDIO_DATA_DIR`, or else the folder `Lucidio Development` (macOS
   * plan, rule 7). Thus `bun run app` does not share the sign-in, the send
   * buffer or the single-instance lock with the installed app.
   */
  dataFolderIn(appData: string): string {
    return this.dataFolder ?? join(appData, this.development ? LaunchSettings.developmentDataFolder : LaunchSettings.packagedDataFolder);
  }

  /**
   * Stops the start of a packaged app that got a command-line argument (macOS
   * plan, rule 4, decision I5). Thus no program can start the app with a
   * debug switch of Chromium, for example `--remote-debugging-port`, or with
   * `--js-flags`. The only exception is one argument of the exact form
   * `-psn_<digits>_<digits>`, which the app ignores. The message does not
   * have the arguments, because an argument can have a secret.
   */
  private static refuseArguments(args: readonly string[]): void {
    if (args.length === 0 || (args.length === 1 && LaunchSettings.processSerialNumber.test(args[0]))) return;
    throw new Error(`A packaged app accepts no command-line arguments, but this start had ${args.length}.`);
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

  /**
   * The products of the development settings, each with its address. The
   * address settings stop the start first, so that their message comes also
   * with a wrong value of another setting. The address setting of each
   * product of the catalog must be correct, also when the app does not offer
   * the product. With no `LUCIDIO_PRODUCTS`, the app offers the released
   * products.
   */
  private static productsFrom(environment: Environment, catalog: ProductCatalog): OfferedProducts {
    LaunchSettings.refuseWrongAddressSettings(environment, catalog);
    const all = catalog.products.map((product) => ({ product, address: LaunchSettings.addressFrom(environment, product) }));
    const list = LaunchSettings.value(environment, "LUCIDIO_PRODUCTS");
    const released = all.filter(({ product }) => catalog.released.includes(product));
    return LaunchSettings.atLeastOne(list === undefined ? released : LaunchSettings.listedProducts(list, all));
  }

  /**
   * Stops the start when the earlier address setting has a value, or an
   * address setting whose ID the catalog does not have, for example a name
   * with a wrong ID. Without this stop, the app would open the real AI
   * product, not the test site of the setting. The message names the
   * address setting of each product of the catalog.
   */
  private static refuseWrongAddressSettings(environment: Environment, catalog: ProductCatalog): void {
    const settings = catalog.products.map((product) => `${LaunchSettings.addressSetting(product)} for ${product.name}`).join(", ");
    if (LaunchSettings.value(environment, LaunchSettings.earlierAddressSetting) !== undefined) {
      throw new Error(`${LaunchSettings.earlierAddressSetting} is gone. Give the address of each AI product in its own setting: ${settings}.`);
    }
    const known = new Set(catalog.products.map((product) => LaunchSettings.addressSetting(product)));
    for (const name of Object.keys(environment).sort()) {
      if (name.startsWith(LaunchSettings.addressSettingStart) && !known.has(name) && LaunchSettings.value(environment, name) !== undefined) {
        throw new Error(`${name} is not the address setting of an AI product of this app. The address settings are: ${settings}.`);
      }
    }
  }

  /** The products of the IDs in `LUCIDIO_PRODUCTS`, in their order. `all` has each product of the catalog, with its address. */
  private static listedProducts(list: string, all: readonly OfferedProduct[]): OfferedProduct[] {
    const ids = list.split(",");
    const known = `The IDs of this app are: ${all.map(({ product }) => product.id).join(", ")}.`;
    return ids.map((id, index) => {
      if (id === "") throw new Error(`LUCIDIO_PRODUCTS has an empty product ID. Give the IDs with commas, and with no spaces. ${known}`);
      if (ids.indexOf(id) !== index) throw new Error(`LUCIDIO_PRODUCTS has the product ID ${JSON.stringify(id)} two times.`);
      const offered = all.find(({ product }) => product.id === id);
      if (offered === undefined) throw new Error(`LUCIDIO_PRODUCTS has the product ID ${JSON.stringify(id)}, which this app does not have. ${known}`);
      return offered;
    });
  }

  /** The address of the development setting of `product`, or else its start page. */
  private static addressFrom(environment: Environment, product: WebProduct): URL {
    const name = LaunchSettings.addressSetting(product);
    const value = LaunchSettings.value(environment, name);
    if (value === undefined) return new URL(product.startPage);
    const url = WebAddress.parse(value);
    if (url === undefined) throw new Error(`${name} must be an http or https address.`);
    return url;
  }

  /** The name of the address setting of a product: its ID in capital letters, with `_` for `-`. */
  private static addressSetting(product: WebProduct): string {
    return `${LaunchSettings.addressSettingStart}${product.id.toUpperCase().replaceAll("-", "_")}`;
  }

  /**
   * The list, with its type of a list with at least one product. The list is
   * empty only when the catalog has no released product and the settings
   * name no product. Then the start stops.
   */
  private static atLeastOne(products: readonly OfferedProduct[]): OfferedProducts {
    const [first, ...others] = products;
    if (first === undefined) throw new Error("The catalog has no released AI product.");
    return [first, ...others];
  }

  /** True when the app captures. Only `off` turns the capture off. */
  private static captureFrom(value: string | undefined): boolean {
    if (value === undefined || value === "on") return true;
    if (value === "off") return false;
    throw new Error("LUCIDIO_CAPTURE must be on or off.");
  }

  /**
   * The folder of the traffic recordings. The recorder needs the capture,
   * because it reads the events of the tap. It records the page of one AI
   * product, so the app must offer exactly one product.
   */
  private static trafficRecordFolderFrom(folder: string | undefined, capture: boolean, products: OfferedProducts): string | undefined {
    if (folder !== undefined && !capture) throw new Error("LUCIDIO_TRAFFIC_RECORD needs the capture. Do not set LUCIDIO_CAPTURE=off with it.");
    if (folder !== undefined && products.length > 1) {
      throw new Error(`LUCIDIO_TRAFFIC_RECORD records the traffic of one AI product, but the app offers ${products.length}. Give one product ID in LUCIDIO_PRODUCTS.`);
    }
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

import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { LaunchSettings } from "../../src/lucidio-app/shell/launch-settings.ts";
import { ProductCatalog } from "../../src/lucidio-app/shell/product-catalog.ts";
import { KeyedPlaceholderNames } from "../../src/shared/keyed-placeholder-names.ts";
import { TestPlaceholderKey } from "../fixtures/test-placeholder-key.ts";
import { TestWebProduct } from "../fixtures/test-web-product.ts";

/**
 * Two test products, with the IDs of the contract and start pages of their
 * own. Thus no test uses the start page of a real product. As in the catalog
 * of the app, the first product is released, and the second is a product of
 * a development build (plan of more AI products, rule 3).
 */
const chatGpt = new TestWebProduct("chatgpt-webapp", "ChatGPT", "https://chatgpt.example/");
const claude = new TestWebProduct("claude-webapp", "Claude", "https://claude.example/", "development");
/** The catalog of most tests: the two test products, in this order. */
const catalog = new ProductCatalog([chatGpt, claude]);

/** The settings of a start with the catalog `products`. */
function read(isPackaged: boolean, environment: Readonly<Record<string, string | undefined>>, args: readonly string[], products = catalog): LaunchSettings {
  return LaunchSettings.read(isPackaged, environment, args, products);
}

/** The ID and the address of each product that the app offers, in their order. */
function offered(settings: LaunchSettings): [string, string][] {
  return settings.products.map(({ product, address }) => [product.id, address.href]);
}

const developmentEnvironment = {
  LUCIDIO_PRODUCTS: "claude-webapp,chatgpt-webapp",
  LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP: "http://127.0.0.1:8080/",
  LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP: "http://127.0.0.1:8081/start",
  LUCIDIO_DATA_DIR: "/tmp/lucidio-data",
  LUCIDIO_EVENT_LOG: "/tmp/lucidio-logs/event-log",
  LUCIDIO_CAPTURE: "off",
  LUCIDIO_WINDOW: "background",
};

/** A folder for the traffic recordings (plan, item 12). */
const trafficFolder = "/tmp/lucidio-traffic";
/** A placeholder key (plan of Phase 0 task 6, rule 10), new for each run of the tests. No test writes it. */
const placeholderKey = TestPlaceholderKey.make();
const uuid = "5b1f0c9e-2d7a-4c1e-9a43-0f6d2b8e7a10";
/** The folder of the data of the apps of an account on macOS, as `app.getPath("appData")` gives it. */
const appData = "/Users/employee/Library/Application Support";
/** The message of a packaged app that got a command-line argument (macOS plan, rule 4). */
const refusedArguments = /A packaged app accepts no command-line arguments/;

/** The released products of the catalog, in its order, each at its start page. */
const defaultProducts = [["chatgpt-webapp", "https://chatgpt.example/"]];

function assertDefaultSettings(settings: LaunchSettings): void {
  assert.deepEqual(offered(settings), defaultProducts);
  assert.equal(settings.products[0].product, chatGpt);
  assert.equal(settings.dataFolder, undefined);
  assert.equal(settings.eventLogFolder, undefined);
  assert.equal(settings.capture, true);
  assert.equal(settings.trafficRecordFolder, undefined);
  assert.equal(settings.placeholderNames, undefined);
  assert.equal(settings.backgroundWindow, false);
  assert.equal(settings.policyFile, undefined);
  assert.equal(settings.policyCheckMs, 60_000);
  assert.equal(settings.otelRetryMs, 300_000);
}

test("a packaged app ignores the development settings, and always captures", () => {
  const settings = read(true, developmentEnvironment, []);

  assertDefaultSettings(settings);
  assert.equal(settings.development, false);
});

test("a packaged app does not stop on wrong development settings: it offers each released product of the catalog at its start page, captures and uses a normal window", () => {
  assertDefaultSettings(read(true, { LUCIDIO_CAPTURE: "banana", LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP: "not an address", LUCIDIO_WINDOW: "banana" }, []));
});

test("a packaged app ignores LUCIDIO_PRODUCTS, the address setting of each product, an address setting with an ID that the catalog does not have, and the earlier setting LUCIDIO_PRODUCT_URL, also with wrong values", () => {
  const environments = [
    { LUCIDIO_PRODUCTS: "claude-webapp", LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP: "http://127.0.0.1:8080/", LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP: "http://127.0.0.1:8081/" },
    { LUCIDIO_PRODUCTS: "other-webapp,,chatgpt-webapp,chatgpt-webapp", LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP: "javascript:alert(1)" },
    { LUCIDIO_PRODUCT_URL: "http://127.0.0.1:8080/" },
    { LUCIDIO_PRODUCT_URL_CHATGPT: "http://127.0.0.1:8080/", LUCIDIO_PRODUCT_URL_OTHER_WEBAPP: "not an address" },
  ];
  for (const environment of environments) assertDefaultSettings(read(true, environment, []));
});

test("a packaged app never records the traffic, and does not stop when LUCIDIO_TRAFFIC_RECORD comes with LUCIDIO_CAPTURE=off", () => {
  for (const environment of [{ LUCIDIO_TRAFFIC_RECORD: trafficFolder }, { LUCIDIO_TRAFFIC_RECORD: trafficFolder, LUCIDIO_CAPTURE: "off" }]) {
    assertDefaultSettings(read(true, environment, []));
  }
});

test("in development, the environment sets the AI products and their addresses, the data folder, the folder of the event log, the capture and the window mode", () => {
  const settings = read(false, developmentEnvironment, []);

  assert.deepEqual(offered(settings), [
    ["claude-webapp", "http://127.0.0.1:8081/start"],
    ["chatgpt-webapp", "http://127.0.0.1:8080/"],
  ]);
  assert.equal(settings.dataFolder, "/tmp/lucidio-data");
  assert.equal(settings.eventLogFolder, "/tmp/lucidio-logs/event-log");
  assert.equal(settings.capture, false);
  assert.equal(settings.backgroundWindow, true);
  assert.equal(settings.development, true);
});

test("in development, an empty or missing setting gives the default", () => {
  for (const environment of [
    {},
    {
      LUCIDIO_PRODUCTS: "",
      LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP: "",
      LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP: "",
      LUCIDIO_DATA_DIR: "",
      LUCIDIO_EVENT_LOG: "",
      LUCIDIO_CAPTURE: "",
      LUCIDIO_TRAFFIC_RECORD: "",
      LUCIDIO_PLACEHOLDER_KEY: "",
      LUCIDIO_WINDOW: "",
      LUCIDIO_POLICY_FILE: "",
      LUCIDIO_POLICY_CHECK_MS: "",
      LUCIDIO_OTEL_RETRY_MS: "",
    },
  ]) {
    assertDefaultSettings(read(false, environment, []));
  }
});

test("in development, LUCIDIO_TRAFFIC_RECORD names the folder of the traffic recordings, and the capture stays on", () => {
  for (const environment of [{ LUCIDIO_TRAFFIC_RECORD: trafficFolder }, { LUCIDIO_TRAFFIC_RECORD: trafficFolder, LUCIDIO_CAPTURE: "on" }]) {
    const settings = read(false, environment, []);

    assert.equal(settings.trafficRecordFolder, trafficFolder);
    assert.equal(settings.capture, true);
  }
});

test("the traffic recorder needs the capture: LUCIDIO_TRAFFIC_RECORD with LUCIDIO_CAPTURE=off stops the start", () => {
  assert.throws(
    () => read(false, { LUCIDIO_TRAFFIC_RECORD: trafficFolder, LUCIDIO_CAPTURE: "off" }, []),
    (error: unknown) => error instanceof Error && error.message.includes("LUCIDIO_TRAFFIC_RECORD") && error.message.includes("LUCIDIO_CAPTURE=off"),
  );
});

test("with LUCIDIO_CAPTURE=off, an empty LUCIDIO_TRAFFIC_RECORD keeps the recorder off, and does not stop the start", () => {
  const settings = read(false, { LUCIDIO_TRAFFIC_RECORD: "", LUCIDIO_CAPTURE: "off" }, []);

  assert.equal(settings.trafficRecordFolder, undefined);
  assert.equal(settings.capture, false);
});

test("in development, LUCIDIO_PLACEHOLDER_KEY with LUCIDIO_TRAFFIC_RECORD gives the keyed names of the key, in capital letters or not", () => {
  const keyed = KeyedPlaceholderNames.fromSetting(placeholderKey)?.name("uuid", uuid);
  for (const key of [placeholderKey, placeholderKey.toUpperCase()]) {
    const settings = read(false, { LUCIDIO_TRAFFIC_RECORD: trafficFolder, LUCIDIO_PLACEHOLDER_KEY: key }, []);

    assert.match(settings.placeholderNames?.name("uuid", uuid) ?? "", /^<uuid-k[0-9a-f]{12}>$/);
    assert.equal(settings.placeholderNames?.name("uuid", uuid), keyed);
  }
});

test("without LUCIDIO_PLACEHOLDER_KEY, or with an empty value, the traffic recording has numbered placeholders", () => {
  for (const environment of [{ LUCIDIO_TRAFFIC_RECORD: trafficFolder }, { LUCIDIO_TRAFFIC_RECORD: trafficFolder, LUCIDIO_PLACEHOLDER_KEY: "" }]) {
    assert.equal(read(false, environment, []).placeholderNames, undefined);
  }
});

test("the placeholder key needs LUCIDIO_TRAFFIC_RECORD: without it, the start stops, and the message does not have the key", () => {
  for (const environment of [{}, { LUCIDIO_TRAFFIC_RECORD: "" }, { LUCIDIO_CAPTURE: "off" }]) {
    TestPlaceholderKey.assertStops(
      () => read(false, { ...environment, LUCIDIO_PLACEHOLDER_KEY: placeholderKey }, []),
      `The key with ${JSON.stringify(environment)}`,
      "LUCIDIO_TRAFFIC_RECORD",
    );
  }
});

test("a placeholder key that is not 64 hex digits stops the start, and the message has no part of it", () => {
  for (const value of TestPlaceholderKey.wrongValues(placeholderKey)) {
    TestPlaceholderKey.assertStops(() => read(false, { LUCIDIO_TRAFFIC_RECORD: trafficFolder, LUCIDIO_PLACEHOLDER_KEY: value }, []), `A value of ${value.length} characters`);
  }
});

test("a packaged app ignores LUCIDIO_PLACEHOLDER_KEY, also a wrong key or a key without LUCIDIO_TRAFFIC_RECORD", () => {
  for (const value of [placeholderKey, ...TestPlaceholderKey.wrongValues(placeholderKey)]) {
    assertDefaultSettings(read(true, { LUCIDIO_TRAFFIC_RECORD: trafficFolder, LUCIDIO_PLACEHOLDER_KEY: value }, []));
    assertDefaultSettings(read(true, { LUCIDIO_PLACEHOLDER_KEY: value }, []));
  }
});

test("the settings do not show the placeholder key in JSON or on the console", () => {
  TestPlaceholderKey.assertHidden(read(false, { LUCIDIO_TRAFFIC_RECORD: trafficFolder, LUCIDIO_PLACEHOLDER_KEY: placeholderKey }, []), placeholderKey, "the settings");
});

test("in development, LUCIDIO_CAPTURE=on keeps the capture on", () => {
  assert.equal(read(false, { LUCIDIO_CAPTURE: "on" }, []).capture, true);
});

test("the capture setting must be on or off", () => {
  for (const value of ["OFF", "On", " off", "false", "0", "no"]) {
    assert.throws(() => read(false, { LUCIDIO_CAPTURE: value }, []), /LUCIDIO_CAPTURE/, `The value "${value}" did not stop the start`);
  }
});

test("in development, LUCIDIO_WINDOW=normal keeps the window normal", () => {
  assert.equal(read(false, { LUCIDIO_WINDOW: "normal" }, []).backgroundWindow, false);
});

test("the window setting must be normal or background", () => {
  for (const value of ["BACKGROUND", "Normal", "hidden", "true", "1", " background"]) {
    assert.throws(() => read(false, { LUCIDIO_WINDOW: value }, []), /LUCIDIO_WINDOW/, `The value "${value}" did not stop the start`);
  }
});

test("a relative data folder, event log folder or traffic folder starts at the working folder", () => {
  const settings = read(false, { LUCIDIO_DATA_DIR: "lucidio-data", LUCIDIO_EVENT_LOG: "logs/event-log", LUCIDIO_TRAFFIC_RECORD: "recordings" }, []);

  assert.equal(settings.dataFolder, resolve("lucidio-data"));
  assert.equal(settings.eventLogFolder, resolve("logs/event-log"));
  assert.equal(settings.trafficRecordFolder, resolve("recordings"));
});

// The development settings of the AI products (plan of more AI products, rule 10).

test("in development, the address setting of a product gives the address of that product, and of no other product", () => {
  const settings = read(false, { LUCIDIO_PRODUCTS: "chatgpt-webapp,claude-webapp", LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP: "http://127.0.0.1:8081/start?model=test" }, []);

  assert.deepEqual(offered(settings), [
    ["chatgpt-webapp", "https://chatgpt.example/"],
    ["claude-webapp", "http://127.0.0.1:8081/start?model=test"],
  ]);
});

test("the address setting of a product must be an http or https address, and the message names the setting", () => {
  for (const name of ["LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP", "LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP"]) {
    for (const address of ["not an address", "127.0.0.1:8080", "file:///etc/hosts", "javascript:alert(1)"]) {
      assert.throws(() => read(false, { [name]: address }, []), new RegExp(`^Error: ${name} must be an http or https address\\.$`), `The address "${address}" of ${name} did not stop the start`);
    }
  }
});

test("in development, LUCIDIO_PRODUCTS gives the products that the app offers, in its order", () => {
  const cases: [string, string[]][] = [
    ["claude-webapp,chatgpt-webapp", ["claude-webapp", "chatgpt-webapp"]],
    ["chatgpt-webapp,claude-webapp", ["chatgpt-webapp", "claude-webapp"]],
    ["claude-webapp", ["claude-webapp"]],
    ["chatgpt-webapp", ["chatgpt-webapp"]],
  ];
  for (const [value, ids] of cases) {
    const settings = read(false, { LUCIDIO_PRODUCTS: value }, []);

    assert.deepEqual(
      settings.products.map(({ product }) => product.id),
      ids,
      value,
    );
    for (const { product, address } of settings.products) assert.equal(address.href, product.startPage.href);
  }
});

test("the address setting of a product that the app does not offer must also be an http or https address, and a correct one does not change the products that the app offers", () => {
  assert.throws(() => read(false, { LUCIDIO_PRODUCTS: "chatgpt-webapp", LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP: "not an address" }, []), {
    message: "LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP must be an http or https address.",
  });

  const settings = read(false, { LUCIDIO_PRODUCTS: "chatgpt-webapp", LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP: "http://127.0.0.1:8081/" }, []);

  assert.deepEqual(offered(settings), [["chatgpt-webapp", "https://chatgpt.example/"]]);
});

test("an address setting with an ID that the catalog does not have stops the start, and the message names the address setting of each product of the catalog", () => {
  const settingsOfCatalog = "The address settings are: LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP for ChatGPT, LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP for Claude.";
  for (const name of ["LUCIDIO_PRODUCT_URL_CHATGPT", "LUCIDIO_PRODUCT_URL_CHATGPT_WEBAP", "LUCIDIO_PRODUCT_URL_OTHER_WEBAPP", "LUCIDIO_PRODUCT_URL_chatgpt_webapp", "LUCIDIO_PRODUCT_URL_"]) {
    assert.throws(() => read(false, { LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP: "http://127.0.0.1:8080/", [name]: "http://127.0.0.1:8080/" }, []), {
      message: `${name} is not the address setting of an AI product of this app. ${settingsOfCatalog}`,
    });
  }
  assert.throws(() => read(false, { LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP: "http://127.0.0.1:8081/" }, [], new ProductCatalog([chatGpt])), {
    message: "LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP is not the address setting of an AI product of this app. The address settings are: LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP for ChatGPT.",
  });
});

test("an empty address setting with an ID that the catalog does not have does not stop the start, because an empty setting gives the default", () => {
  assertDefaultSettings(read(false, { LUCIDIO_PRODUCT_URL_CHATGPT: "" }, []));
});

test("an ID in LUCIDIO_PRODUCTS that the catalog does not have stops the start, and the message names the setting, the ID and the IDs of the catalog", () => {
  const onlyChatGpt = new ProductCatalog([chatGpt]);
  const cases: [string, string, ProductCatalog][] = [
    ["chatgpt-webapp,other-webapp", '"other-webapp"', catalog],
    ["chatgpt", '"chatgpt"', catalog],
    ["CHATGPT-WEBAPP", '"CHATGPT-WEBAPP"', catalog],
    ["chatgpt-webapp, claude-webapp", '" claude-webapp"', catalog],
    ["claude-webapp", '"claude-webapp"', onlyChatGpt],
  ];
  for (const [value, id, products] of cases) {
    assert.throws(
      () => read(false, { LUCIDIO_PRODUCTS: value }, [], products),
      (error: unknown) =>
        error instanceof Error &&
        error.message.startsWith(`LUCIDIO_PRODUCTS has the product ID ${id}, which this app does not have.`) &&
        error.message.endsWith(`The IDs of this app are: ${products.products.map((product) => product.id).join(", ")}.`),
      `The value "${value}" did not stop the start`,
    );
  }
});

test("an empty ID in LUCIDIO_PRODUCTS stops the start, and the message names the setting", () => {
  for (const value of [",", "chatgpt-webapp,", ",chatgpt-webapp", "chatgpt-webapp,,claude-webapp"]) {
    assert.throws(() => read(false, { LUCIDIO_PRODUCTS: value }, []), /^Error: LUCIDIO_PRODUCTS has an empty product ID\./, `The value "${value}" did not stop the start`);
  }
});

test("the same ID two times in LUCIDIO_PRODUCTS stops the start, and the message names the setting and the ID", () => {
  for (const [value, id] of [
    ["chatgpt-webapp,chatgpt-webapp", "chatgpt-webapp"],
    ["claude-webapp,chatgpt-webapp,claude-webapp", "claude-webapp"],
  ]) {
    assert.throws(() => read(false, { LUCIDIO_PRODUCTS: value }, []), new RegExp(`^Error: LUCIDIO_PRODUCTS has the product ID "${id}" two times\\.$`), `The value "${value}" did not stop the start`);
  }
});

test("the earlier setting LUCIDIO_PRODUCT_URL stops the start, also with the new settings, and the message names the address setting of each product", () => {
  const message = "LUCIDIO_PRODUCT_URL is gone. Give the address of each AI product in its own setting: LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP for ChatGPT, LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP for Claude.";
  for (const environment of [
    { LUCIDIO_PRODUCT_URL: "http://127.0.0.1:8080/" },
    { LUCIDIO_PRODUCT_URL: "not an address" },
    { LUCIDIO_PRODUCT_URL: "http://127.0.0.1:8080/", LUCIDIO_PRODUCTS: "chatgpt-webapp", LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP: "http://127.0.0.1:8080/" },
  ]) {
    assert.throws(() => read(false, environment, []), { message }, JSON.stringify(environment));
  }
  assert.throws(() => read(false, { LUCIDIO_PRODUCT_URL: "http://127.0.0.1:8080/" }, [], new ProductCatalog([chatGpt])), {
    message: "LUCIDIO_PRODUCT_URL is gone. Give the address of each AI product in its own setting: LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP for ChatGPT.",
  });
});

test("an empty LUCIDIO_PRODUCT_URL does not stop the start, because an empty setting gives the default", () => {
  assertDefaultSettings(read(false, { LUCIDIO_PRODUCT_URL: "" }, []));
});

test("a catalog with no released AI product stops a packaged start, and a development start with no LUCIDIO_PRODUCTS", () => {
  for (const products of [new ProductCatalog([]), new ProductCatalog([claude])]) {
    for (const isPackaged of [true, false]) {
      assert.throws(() => read(isPackaged, {}, [], products), { message: "The catalog has no released AI product." }, `isPackaged: ${isPackaged}`);
    }
  }
});

test("in development, a product of a development build is offered only when LUCIDIO_PRODUCTS names it, and a packaged app never offers it", () => {
  assert.deepEqual(offered(read(false, {}, [])), [["chatgpt-webapp", "https://chatgpt.example/"]]);
  assert.deepEqual(offered(read(false, { LUCIDIO_PRODUCTS: "claude-webapp" }, [])), [["claude-webapp", "https://claude.example/"]]);
  assert.deepEqual(offered(read(true, { LUCIDIO_PRODUCTS: "claude-webapp" }, [])), [["chatgpt-webapp", "https://chatgpt.example/"]]);
  assert.deepEqual(offered(read(false, {}, [], new ProductCatalog([claude, chatGpt]))), [["chatgpt-webapp", "https://chatgpt.example/"]]);
});

test("the traffic recorder records one AI product: LUCIDIO_TRAFFIC_RECORD with two offered products stops the start, and the message names LUCIDIO_PRODUCTS", () => {
  for (const products of ["chatgpt-webapp,claude-webapp", "claude-webapp,chatgpt-webapp"]) {
    assert.throws(
      () => read(false, { LUCIDIO_TRAFFIC_RECORD: trafficFolder, LUCIDIO_PRODUCTS: products }, []),
      { message: "LUCIDIO_TRAFFIC_RECORD records the traffic of one AI product, but the app offers 2. Give one product ID in LUCIDIO_PRODUCTS." },
      products,
    );
  }
  for (const products of ["chatgpt-webapp", "claude-webapp"]) {
    assert.equal(read(false, { LUCIDIO_TRAFFIC_RECORD: trafficFolder, LUCIDIO_PRODUCTS: products }, []).trafficRecordFolder, trafficFolder, products);
  }
  assert.equal(read(false, { LUCIDIO_TRAFFIC_RECORD: "", LUCIDIO_PRODUCTS: "chatgpt-webapp,claude-webapp" }, []).trafficRecordFolder, undefined);
});

test("in development, LUCIDIO_POLICY_FILE names the policy file, and LUCIDIO_POLICY_CHECK_MS the time between two checks of it", () => {
  const settings = read(false, { LUCIDIO_POLICY_FILE: "/tmp/lucidio-policy/policy.json", LUCIDIO_POLICY_CHECK_MS: "250" }, []);

  assert.equal(settings.policyFile, "/tmp/lucidio-policy/policy.json");
  assert.equal(settings.policyCheckMs, 250);
});

test("a relative policy file starts at the working folder", () => {
  assert.equal(read(false, { LUCIDIO_POLICY_FILE: "policies/policy.json" }, []).policyFile, resolve("policies/policy.json"));
});

test("in development, LUCIDIO_OTEL_RETRY_MS sets the longest wait before the sender tries again to send to OTEL", () => {
  assert.equal(read(false, { LUCIDIO_OTEL_RETRY_MS: "500" }, []).otelRetryMs, 500);
});

test("the check time of the policy file and the longest wait of the sender must be a whole number of milliseconds from 1 to 2147483647", () => {
  const times = [
    ["LUCIDIO_POLICY_CHECK_MS", (settings: LaunchSettings) => settings.policyCheckMs],
    ["LUCIDIO_OTEL_RETRY_MS", (settings: LaunchSettings) => settings.otelRetryMs],
  ] as const;
  for (const [name, time] of times) {
    for (const value of ["0", "-1", "1.5", "1e3", "60s", " 100", "100 ", "0x10", "abc", "2147483648", "99999999999999999999"]) {
      assert.throws(() => read(false, { [name]: value }, []), new RegExp(name), `The value "${value}" of ${name} did not stop the start`);
    }
    for (const value of ["1", "60000", "2147483647"]) assert.equal(time(read(false, { [name]: value }, [])), Number(value), name);
  }
});

test("a packaged app ignores the policy and OTEL settings: it reads the policy file of the system each 60 seconds, and waits up to 5 minutes, also with wrong values", () => {
  for (const value of ["250", "0", "banana"]) {
    assertDefaultSettings(read(true, { LUCIDIO_POLICY_FILE: "/tmp/lucidio-policy/policy.json", LUCIDIO_POLICY_CHECK_MS: value, LUCIDIO_OTEL_RETRY_MS: value }, []));
  }
});

// The macOS plan, rule 4: a packaged app accepts no command-line arguments.
// The arguments come after the path of the executable: `process.argv.slice(1)`.

test("a packaged app with no command-line argument starts", () => {
  assertDefaultSettings(read(true, {}, []));
});

test("a packaged app stops at each command-line argument, for example a debug switch of Chromium", () => {
  for (const args of [["--remote-debugging-port=9222"], ["--js-flags=x"], ["--inspect=9229"], ["."], [""]]) {
    assert.throws(() => read(true, {}, args), refusedArguments, `The arguments ${JSON.stringify(args)} did not stop the start`);
  }
});

test("the message of a packaged app that got arguments gives their number, and no part of them, because an argument can have a secret", () => {
  assert.throws(
    () => read(true, {}, ["--remote-debugging-port=9222", "--user-data-dir=/tmp/other-data"]),
    (error: unknown) => error instanceof Error && refusedArguments.test(error.message) && error.message.includes("2") && !/9222|remote|debugging|user-data|other-data/.test(error.message),
  );
});

test("a packaged app ignores one argument of the form -psn_<digits>_<digits>, which LaunchServices can give when Finder starts an app", () => {
  for (const arg of ["-psn_0_12345", "-psn_1_2"]) assertDefaultSettings(read(true, {}, [arg]));
});

test("an argument that is almost a -psn argument stops a packaged app", () => {
  for (const arg of ["-psn_0_12x", "-psn_0_", "-psn__12345", "-psn_0", "-psn_0_1_2", "--psn_0_1", "-PSN_0_1", " -psn_0_1", "-psn_0_1 ", "-psn_0_1\n", "-psn_\u0663_1"]) {
    assert.throws(() => read(true, {}, [arg]), refusedArguments, `The argument ${JSON.stringify(arg)} did not stop the start`);
  }
});

test("two -psn arguments, or a -psn argument with another argument, stop a packaged app", () => {
  for (const args of [["-psn_0_1", "-psn_0_2"], ["-psn_0_1", "--js-flags=x"], ["--js-flags=x", "-psn_0_1"]]) {
    assert.throws(() => read(true, {}, args), refusedArguments, `The arguments ${JSON.stringify(args)} did not stop the start`);
  }
});

test("an app that is not packaged accepts arguments, for example the app folder and debug switches", () => {
  const settings = read(false, {}, [".", "--remote-debugging-port=9222", "--js-flags=x", "-psn_0_12x", "-psn_0_1", "-psn_0_2"]);

  assertDefaultSettings(settings);
  assert.equal(settings.development, true);
});

// The macOS plan, rule 7: the data folder of an app that is not packaged is not the data folder of the installed app.

test("in development, the data folder is Lucidio Development in the folder of the app data, also with an empty LUCIDIO_DATA_DIR", () => {
  for (const environment of [{}, { LUCIDIO_DATA_DIR: "" }]) {
    assert.equal(read(false, environment, []).dataFolderIn(appData), join(appData, "Lucidio Development"));
  }
});

test("in development, LUCIDIO_DATA_DIR sets another data folder, and a relative folder starts at the working folder", () => {
  assert.equal(read(false, { LUCIDIO_DATA_DIR: "/tmp/lucidio-data" }, []).dataFolderIn(appData), "/tmp/lucidio-data");
  assert.equal(read(false, { LUCIDIO_DATA_DIR: "lucidio-data" }, []).dataFolderIn(appData), resolve("lucidio-data"));
});

test("a packaged app uses the data folder Lucidio in the folder of the app data, and ignores LUCIDIO_DATA_DIR", () => {
  for (const environment of [{}, { LUCIDIO_DATA_DIR: "/tmp/lucidio-data" }]) {
    assert.equal(read(true, environment, []).dataFolderIn(appData), join(appData, "Lucidio"));
  }
});


import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { LaunchSettings } from "../../src/lucidio-app/shell/launch-settings.ts";
import { KeyedPlaceholderNames } from "../../src/shared/keyed-placeholder-names.ts";
import { TestPlaceholderKey } from "../fixtures/test-placeholder-key.ts";

const developmentEnvironment = {
  LUCIDIO_PRODUCT_URL: "http://127.0.0.1:8080/",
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

function assertDefaultSettings(settings: LaunchSettings): void {
  assert.equal(settings.productUrl.href, "https://chatgpt.com/");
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
  const settings = LaunchSettings.read(true, developmentEnvironment);

  assertDefaultSettings(settings);
  assert.equal(settings.development, false);
});

test("a packaged app does not stop on wrong development settings: it uses ChatGPT, captures and uses a normal window", () => {
  assertDefaultSettings(LaunchSettings.read(true, { LUCIDIO_CAPTURE: "banana", LUCIDIO_PRODUCT_URL: "not an address", LUCIDIO_WINDOW: "banana" }));
});

test("a packaged app never records the traffic, and does not stop when LUCIDIO_TRAFFIC_RECORD comes with LUCIDIO_CAPTURE=off", () => {
  for (const environment of [{ LUCIDIO_TRAFFIC_RECORD: trafficFolder }, { LUCIDIO_TRAFFIC_RECORD: trafficFolder, LUCIDIO_CAPTURE: "off" }]) {
    assertDefaultSettings(LaunchSettings.read(true, environment));
  }
});

test("in development, the environment sets the AI product, the data folder, the folder of the event log, the capture and the window mode", () => {
  const settings = LaunchSettings.read(false, developmentEnvironment);

  assert.equal(settings.productUrl.href, "http://127.0.0.1:8080/");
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
      LUCIDIO_PRODUCT_URL: "",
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
    assertDefaultSettings(LaunchSettings.read(false, environment));
  }
});

test("in development, LUCIDIO_TRAFFIC_RECORD names the folder of the traffic recordings, and the capture stays on", () => {
  for (const environment of [{ LUCIDIO_TRAFFIC_RECORD: trafficFolder }, { LUCIDIO_TRAFFIC_RECORD: trafficFolder, LUCIDIO_CAPTURE: "on" }]) {
    const settings = LaunchSettings.read(false, environment);

    assert.equal(settings.trafficRecordFolder, trafficFolder);
    assert.equal(settings.capture, true);
  }
});

test("the traffic recorder needs the capture: LUCIDIO_TRAFFIC_RECORD with LUCIDIO_CAPTURE=off stops the start", () => {
  assert.throws(
    () => LaunchSettings.read(false, { LUCIDIO_TRAFFIC_RECORD: trafficFolder, LUCIDIO_CAPTURE: "off" }),
    (error: unknown) => error instanceof Error && error.message.includes("LUCIDIO_TRAFFIC_RECORD") && error.message.includes("LUCIDIO_CAPTURE=off"),
  );
});

test("with LUCIDIO_CAPTURE=off, an empty LUCIDIO_TRAFFIC_RECORD keeps the recorder off, and does not stop the start", () => {
  const settings = LaunchSettings.read(false, { LUCIDIO_TRAFFIC_RECORD: "", LUCIDIO_CAPTURE: "off" });

  assert.equal(settings.trafficRecordFolder, undefined);
  assert.equal(settings.capture, false);
});

test("in development, LUCIDIO_PLACEHOLDER_KEY with LUCIDIO_TRAFFIC_RECORD gives the keyed names of the key, in capital letters or not", () => {
  const keyed = KeyedPlaceholderNames.fromSetting(placeholderKey)?.name("uuid", uuid);
  for (const key of [placeholderKey, placeholderKey.toUpperCase()]) {
    const settings = LaunchSettings.read(false, { LUCIDIO_TRAFFIC_RECORD: trafficFolder, LUCIDIO_PLACEHOLDER_KEY: key });

    assert.match(settings.placeholderNames?.name("uuid", uuid) ?? "", /^<uuid-k[0-9a-f]{12}>$/);
    assert.equal(settings.placeholderNames?.name("uuid", uuid), keyed);
  }
});

test("without LUCIDIO_PLACEHOLDER_KEY, or with an empty value, the traffic recording has numbered placeholders", () => {
  for (const environment of [{ LUCIDIO_TRAFFIC_RECORD: trafficFolder }, { LUCIDIO_TRAFFIC_RECORD: trafficFolder, LUCIDIO_PLACEHOLDER_KEY: "" }]) {
    assert.equal(LaunchSettings.read(false, environment).placeholderNames, undefined);
  }
});

test("the placeholder key needs LUCIDIO_TRAFFIC_RECORD: without it, the start stops, and the message does not have the key", () => {
  for (const environment of [{}, { LUCIDIO_TRAFFIC_RECORD: "" }, { LUCIDIO_CAPTURE: "off" }]) {
    TestPlaceholderKey.assertStops(
      () => LaunchSettings.read(false, { ...environment, LUCIDIO_PLACEHOLDER_KEY: placeholderKey }),
      `The key with ${JSON.stringify(environment)}`,
      "LUCIDIO_TRAFFIC_RECORD",
    );
  }
});

test("a placeholder key that is not 64 hex digits stops the start, and the message has no part of it", () => {
  for (const value of TestPlaceholderKey.wrongValues(placeholderKey)) {
    TestPlaceholderKey.assertStops(() => LaunchSettings.read(false, { LUCIDIO_TRAFFIC_RECORD: trafficFolder, LUCIDIO_PLACEHOLDER_KEY: value }), `A value of ${value.length} characters`);
  }
});

test("a packaged app ignores LUCIDIO_PLACEHOLDER_KEY, also a wrong key or a key without LUCIDIO_TRAFFIC_RECORD", () => {
  for (const value of [placeholderKey, ...TestPlaceholderKey.wrongValues(placeholderKey)]) {
    assertDefaultSettings(LaunchSettings.read(true, { LUCIDIO_TRAFFIC_RECORD: trafficFolder, LUCIDIO_PLACEHOLDER_KEY: value }));
    assertDefaultSettings(LaunchSettings.read(true, { LUCIDIO_PLACEHOLDER_KEY: value }));
  }
});

test("the settings do not show the placeholder key in JSON or on the console", () => {
  TestPlaceholderKey.assertHidden(LaunchSettings.read(false, { LUCIDIO_TRAFFIC_RECORD: trafficFolder, LUCIDIO_PLACEHOLDER_KEY: placeholderKey }), placeholderKey, "the settings");
});

test("in development, LUCIDIO_CAPTURE=on keeps the capture on", () => {
  assert.equal(LaunchSettings.read(false, { LUCIDIO_CAPTURE: "on" }).capture, true);
});

test("the capture setting must be on or off", () => {
  for (const value of ["OFF", "On", " off", "false", "0", "no"]) {
    assert.throws(() => LaunchSettings.read(false, { LUCIDIO_CAPTURE: value }), /LUCIDIO_CAPTURE/, `The value "${value}" did not stop the start`);
  }
});

test("in development, LUCIDIO_WINDOW=normal keeps the window normal", () => {
  assert.equal(LaunchSettings.read(false, { LUCIDIO_WINDOW: "normal" }).backgroundWindow, false);
});

test("the window setting must be normal or background", () => {
  for (const value of ["BACKGROUND", "Normal", "hidden", "true", "1", " background"]) {
    assert.throws(() => LaunchSettings.read(false, { LUCIDIO_WINDOW: value }), /LUCIDIO_WINDOW/, `The value "${value}" did not stop the start`);
  }
});

test("a relative data folder, event log folder or traffic folder starts at the working folder", () => {
  const settings = LaunchSettings.read(false, { LUCIDIO_DATA_DIR: "lucidio-data", LUCIDIO_EVENT_LOG: "logs/event-log", LUCIDIO_TRAFFIC_RECORD: "recordings" });

  assert.equal(settings.dataFolder, resolve("lucidio-data"));
  assert.equal(settings.eventLogFolder, resolve("logs/event-log"));
  assert.equal(settings.trafficRecordFolder, resolve("recordings"));
});

test("the address of the AI product must be an http or https address", () => {
  for (const address of ["not an address", "file:///etc/hosts", "javascript:alert(1)"]) {
    assert.throws(() => LaunchSettings.read(false, { LUCIDIO_PRODUCT_URL: address }), /LUCIDIO_PRODUCT_URL/);
  }
});

test("in development, LUCIDIO_POLICY_FILE names the policy file, and LUCIDIO_POLICY_CHECK_MS the time between two checks of it", () => {
  const settings = LaunchSettings.read(false, { LUCIDIO_POLICY_FILE: "/tmp/lucidio-policy/policy.json", LUCIDIO_POLICY_CHECK_MS: "250" });

  assert.equal(settings.policyFile, "/tmp/lucidio-policy/policy.json");
  assert.equal(settings.policyCheckMs, 250);
});

test("a relative policy file starts at the working folder", () => {
  assert.equal(LaunchSettings.read(false, { LUCIDIO_POLICY_FILE: "policies/policy.json" }).policyFile, resolve("policies/policy.json"));
});

test("in development, LUCIDIO_OTEL_RETRY_MS sets the longest wait before the sender tries again to send to OTEL", () => {
  assert.equal(LaunchSettings.read(false, { LUCIDIO_OTEL_RETRY_MS: "500" }).otelRetryMs, 500);
});

test("the check time of the policy file and the longest wait of the sender must be a whole number of milliseconds from 1 to 2147483647", () => {
  const times = [
    ["LUCIDIO_POLICY_CHECK_MS", (settings: LaunchSettings) => settings.policyCheckMs],
    ["LUCIDIO_OTEL_RETRY_MS", (settings: LaunchSettings) => settings.otelRetryMs],
  ] as const;
  for (const [name, time] of times) {
    for (const value of ["0", "-1", "1.5", "1e3", "60s", " 100", "100 ", "0x10", "abc", "2147483648", "99999999999999999999"]) {
      assert.throws(() => LaunchSettings.read(false, { [name]: value }), new RegExp(name), `The value "${value}" of ${name} did not stop the start`);
    }
    for (const value of ["1", "60000", "2147483647"]) assert.equal(time(LaunchSettings.read(false, { [name]: value })), Number(value), name);
  }
});

test("a packaged app ignores the policy and OTEL settings: it reads the policy file of the system each 60 seconds, and waits up to 5 minutes, also with wrong values", () => {
  for (const value of ["250", "0", "banana"]) {
    assertDefaultSettings(LaunchSettings.read(true, { LUCIDIO_POLICY_FILE: "/tmp/lucidio-policy/policy.json", LUCIDIO_POLICY_CHECK_MS: value, LUCIDIO_OTEL_RETRY_MS: value }));
  }
});

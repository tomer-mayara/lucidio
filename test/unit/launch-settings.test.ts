import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { LaunchSettings } from "../../src/lucidio-app/shell/launch-settings.ts";

const developmentEnvironment = {
  LUCIDIO_PRODUCT_URL: "http://127.0.0.1:8080/",
  LUCIDIO_DATA_DIR: "/tmp/lucidio-data",
  LUCIDIO_EVENT_LOG: "/tmp/lucidio-logs/event-log.jsonl",
  LUCIDIO_CAPTURE: "off",
  LUCIDIO_WINDOW: "background",
};

/** A folder for the traffic recordings (plan, item 12). */
const trafficFolder = "/tmp/lucidio-traffic";

function assertDefaultSettings(settings: LaunchSettings): void {
  assert.equal(settings.productUrl.href, "https://chatgpt.com/");
  assert.equal(settings.dataFolder, undefined);
  assert.equal(settings.eventLogFile, undefined);
  assert.equal(settings.capture, true);
  assert.equal(settings.trafficRecordFolder, undefined);
  assert.equal(settings.backgroundWindow, false);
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

test("in development, the environment sets the AI product, the data folder, the event log, the capture and the window mode", () => {
  const settings = LaunchSettings.read(false, developmentEnvironment);

  assert.equal(settings.productUrl.href, "http://127.0.0.1:8080/");
  assert.equal(settings.dataFolder, "/tmp/lucidio-data");
  assert.equal(settings.eventLogFile, "/tmp/lucidio-logs/event-log.jsonl");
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
      LUCIDIO_WINDOW: "",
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

test("a relative data folder, event log or traffic folder starts at the working folder", () => {
  const settings = LaunchSettings.read(false, { LUCIDIO_DATA_DIR: "lucidio-data", LUCIDIO_EVENT_LOG: "logs/events.jsonl", LUCIDIO_TRAFFIC_RECORD: "recordings" });

  assert.equal(settings.dataFolder, resolve("lucidio-data"));
  assert.equal(settings.eventLogFile, resolve("logs/events.jsonl"));
  assert.equal(settings.trafficRecordFolder, resolve("recordings"));
});

test("the address of the AI product must be an http or https address", () => {
  for (const address of ["not an address", "file:///etc/hosts", "javascript:alert(1)"]) {
    assert.throws(() => LaunchSettings.read(false, { LUCIDIO_PRODUCT_URL: address }), /LUCIDIO_PRODUCT_URL/);
  }
});

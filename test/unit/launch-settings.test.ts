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

function assertDefaultSettings(settings: LaunchSettings): void {
  assert.equal(settings.productUrl.href, "https://chatgpt.com/");
  assert.equal(settings.dataFolder, undefined);
  assert.equal(settings.eventLogFile, undefined);
  assert.equal(settings.capture, true);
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
      LUCIDIO_WINDOW: "",
    },
  ]) {
    assertDefaultSettings(LaunchSettings.read(false, environment));
  }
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

test("a relative data folder or event log starts at the working folder", () => {
  const settings = LaunchSettings.read(false, { LUCIDIO_DATA_DIR: "lucidio-data", LUCIDIO_EVENT_LOG: "logs/events.jsonl" });

  assert.equal(settings.dataFolder, resolve("lucidio-data"));
  assert.equal(settings.eventLogFile, resolve("logs/events.jsonl"));
});

test("the address of the AI product must be an http or https address", () => {
  for (const address of ["not an address", "file:///etc/hosts", "javascript:alert(1)"]) {
    assert.throws(() => LaunchSettings.read(false, { LUCIDIO_PRODUCT_URL: address }), /LUCIDIO_PRODUCT_URL/);
  }
});

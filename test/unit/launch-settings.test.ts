import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { LaunchSettings } from "../../src/lucidio-app/shell/launch-settings.ts";

const developmentEnvironment = {
  LUCIDIO_PRODUCT_URL: "http://127.0.0.1:8080/",
  LUCIDIO_DATA_DIR: "/tmp/lucidio-data",
};

test("a packaged app ignores the development settings", () => {
  const settings = LaunchSettings.read(true, developmentEnvironment);

  assert.equal(settings.productUrl.href, "https://chatgpt.com/");
  assert.equal(settings.dataFolder, undefined);
  assert.equal(settings.development, false);
});

test("in development, the environment sets the AI product and the data folder", () => {
  const settings = LaunchSettings.read(false, developmentEnvironment);

  assert.equal(settings.productUrl.href, "http://127.0.0.1:8080/");
  assert.equal(settings.dataFolder, "/tmp/lucidio-data");
  assert.equal(settings.development, true);
});

test("in development, an empty or missing setting gives the default", () => {
  for (const environment of [{}, { LUCIDIO_PRODUCT_URL: "", LUCIDIO_DATA_DIR: "" }]) {
    const settings = LaunchSettings.read(false, environment);

    assert.equal(settings.productUrl.href, "https://chatgpt.com/");
    assert.equal(settings.dataFolder, undefined);
  }
});

test("a relative data folder starts at the working folder", () => {
  const settings = LaunchSettings.read(false, { LUCIDIO_DATA_DIR: "lucidio-data" });

  assert.equal(settings.dataFolder, resolve("lucidio-data"));
});

test("the address of the AI product must be an http or https address", () => {
  for (const address of ["not an address", "file:///etc/hosts", "javascript:alert(1)"]) {
    assert.throws(() => LaunchSettings.read(false, { LUCIDIO_PRODUCT_URL: address }), /LUCIDIO_PRODUCT_URL/);
  }
});

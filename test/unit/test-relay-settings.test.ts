import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { inspect } from "node:util";
import { KeyedPlaceholderNames } from "../../src/shared/keyed-placeholder-names.ts";
import { LaptopSettings } from "../../src/test-relay/laptop/laptop-settings.ts";
import { RelaySettings } from "../../src/test-relay/relay/relay-settings.ts";
import { TestPlaceholderKey } from "../fixtures/test-placeholder-key.ts";

/** A test link key with 32 characters, the shortest key that the parts accept. */
const linkKey = "test-link-key-0123456789abcdefgh";
const relayEnvironment = { PORT: "8080", TEST_RELAY_LINK_KEY: linkKey };
const laptopEnvironment = { TEST_RELAY_URL: "wss://relay.example.com", TEST_RELAY_LINK_KEY: linkKey, LUCIDIO_CALL_RECORD: "/tmp/lucidio-calls" };

/** Each way to read the settings of a part, with an environment that has all settings of that part. */
const parts = [
  { name: "relay", environment: relayEnvironment, read: (environment: Record<string, string | undefined>) => RelaySettings.read(environment) },
  { name: "laptop part", environment: laptopEnvironment, read: (environment: Record<string, string | undefined>) => LaptopSettings.read(environment) },
] as const;

/** Checks that the settings stop the start with a message that names the variable. */
function assertStops(read: () => unknown, variable: string, what: string): void {
  assert.throws(read, (error: unknown) => error instanceof Error && error.message.includes(variable), `${what} did not stop the start`);
}

test("the relay reads its port, its listen address and the link key", () => {
  const settings = RelaySettings.read({ ...relayEnvironment, HOST: "0.0.0.0" });

  assert.equal(settings.port, 8080);
  assert.equal(settings.host, "0.0.0.0");
  assert.equal(settings.linkKey.text(), linkKey);
});

test("the relay listens on 127.0.0.1 when HOST is missing or empty", () => {
  for (const environment of [relayEnvironment, { ...relayEnvironment, HOST: "" }]) assert.equal(RelaySettings.read(environment).host, "127.0.0.1");
});

test("PORT=0 gives a free port, and PORT must be a whole number from 0 to 65535", () => {
  assert.equal(RelaySettings.read({ ...relayEnvironment, PORT: "0" }).port, 0);
  assert.equal(RelaySettings.read({ ...relayEnvironment, PORT: "65535" }).port, 65_535);
  for (const port of [undefined, "", "http", "-1", "65536", "80.5", " 80", "0x50", "1e3"]) {
    assertStops(() => RelaySettings.read({ ...relayEnvironment, PORT: port }), "PORT", `PORT=${String(port)}`);
  }
});

test("HOST must be an IP address or localhost", () => {
  for (const host of ["::", "::1", "127.0.0.1", "localhost", "10.0.0.5"]) assert.equal(RelaySettings.read({ ...relayEnvironment, HOST: host }).host, host);
  for (const host of ["relay.example.com", "0.0.0.0.0", "*", " 0.0.0.0"]) {
    assertStops(() => RelaySettings.read({ ...relayEnvironment, HOST: host }), "HOST", `HOST=${host}`);
  }
});

test("the laptop part reads the address of the link, the link key and the folder of the call record", () => {
  const settings = LaptopSettings.read(laptopEnvironment);

  assert.equal(settings.linkUrl.href, "wss://relay.example.com/link");
  assert.equal(settings.linkKey.text(), linkKey);
  assert.equal(settings.callRecordFolder, "/tmp/lucidio-calls");
});

test("the laptop part links to the path /link of the relay, also when the address has another path", () => {
  for (const address of ["wss://relay.example.com/", "wss://relay.example.com/link", "wss://relay.example.com/mcp"]) {
    assert.equal(LaptopSettings.read({ ...laptopEnvironment, TEST_RELAY_URL: address }).linkUrl.href, "wss://relay.example.com/link");
  }
  assert.equal(LaptopSettings.read({ ...laptopEnvironment, TEST_RELAY_URL: "wss://relay.example.com:8443" }).linkUrl.href, "wss://relay.example.com:8443/link");
});

test("TEST_RELAY_URL must be a ws or wss address", () => {
  for (const address of [undefined, "", "relay.example.com", "https://relay.example.com", "http://127.0.0.1:8080", "ftp://relay.example.com"]) {
    assertStops(() => LaptopSettings.read({ ...laptopEnvironment, TEST_RELAY_URL: address }), "TEST_RELAY_URL", `TEST_RELAY_URL=${String(address)}`);
  }
});

test("TEST_RELAY_URL has no user, no password, no query and no fragment, because the key is never in the address", () => {
  for (const address of [
    "wss://user@relay.example.com",
    "wss://user:secret@relay.example.com",
    `wss://relay.example.com/?key=${linkKey}`,
    "wss://relay.example.com/#key",
  ]) {
    assertStops(() => LaptopSettings.read({ ...laptopEnvironment, TEST_RELAY_URL: address }), "TEST_RELAY_URL", address);
  }
});

test("an unencrypted ws address is only for a relay on this computer, because the link key goes on the link", () => {
  for (const address of ["ws://127.0.0.1:8080", "ws://localhost:8080", "ws://[::1]:8080"]) {
    assert.equal(LaptopSettings.read({ ...laptopEnvironment, TEST_RELAY_URL: address }).linkUrl.protocol, "ws:");
  }
  for (const address of ["ws://relay.example.com", "ws://10.0.0.5:8080"]) {
    assertStops(() => LaptopSettings.read({ ...laptopEnvironment, TEST_RELAY_URL: address }), "wss", address);
  }
});

test("LUCIDIO_CALL_RECORD is necessary, and a relative folder starts at the working folder", () => {
  for (const folder of [undefined, ""]) {
    assertStops(() => LaptopSettings.read({ ...laptopEnvironment, LUCIDIO_CALL_RECORD: folder }), "LUCIDIO_CALL_RECORD", `LUCIDIO_CALL_RECORD=${String(folder)}`);
  }
  assert.equal(LaptopSettings.read({ ...laptopEnvironment, LUCIDIO_CALL_RECORD: "calls" }).callRecordFolder, resolve("calls"));
});

test("the laptop part reads the optional placeholder key: with a key, the placeholders have the keyed names of the key, and else numbers", () => {
  const key = TestPlaceholderKey.make();
  const conversation = "5b1f0c9e-2d7a-4c1e-9a43-0f6d2b8e7a10";

  const names = LaptopSettings.read({ ...laptopEnvironment, LUCIDIO_PLACEHOLDER_KEY: key.toUpperCase() }).placeholderNames;

  assert.match(names?.name("uuid", conversation) ?? "", /^<uuid-k[0-9a-f]{12}>$/);
  assert.equal(names?.name("uuid", conversation), KeyedPlaceholderNames.fromSetting(key)?.name("uuid", conversation));
  for (const value of [undefined, ""]) assert.equal(LaptopSettings.read({ ...laptopEnvironment, LUCIDIO_PLACEHOLDER_KEY: value }).placeholderNames, undefined);
});

test("a placeholder key that is not 64 hex digits stops the start of the laptop part, and no message has a part of it", () => {
  for (const value of TestPlaceholderKey.wrongValues(TestPlaceholderKey.make())) {
    TestPlaceholderKey.assertStops(() => LaptopSettings.read({ ...laptopEnvironment, LUCIDIO_PLACEHOLDER_KEY: value }), `A value of ${value.length} characters`);
  }
});

test("the settings of the laptop part do not show the placeholder key in JSON or on the console", () => {
  const key = TestPlaceholderKey.make();
  TestPlaceholderKey.assertHidden(LaptopSettings.read({ ...laptopEnvironment, LUCIDIO_PLACEHOLDER_KEY: key }), key, "the settings of the laptop part");
});

test("each part needs a link key with 32 characters or more, and no message has the key", () => {
  const shortKey = linkKey.slice(1);
  for (const { name, environment, read } of parts) {
    for (const key of [undefined, "", shortKey]) {
      assert.throws(
        () => read({ ...environment, TEST_RELAY_LINK_KEY: key }),
        (error: unknown) => error instanceof Error && error.message.includes("TEST_RELAY_LINK_KEY") && (key === undefined || key === "" || !error.message.includes(key)),
        `The ${name} accepted the key ${String(key?.length)} characters long`,
      );
    }
  }
});

test("the settings do not show the link key in JSON or on the console", () => {
  for (const { name, environment, read } of parts) {
    const settings = read(environment);
    assert.ok(!JSON.stringify(settings).includes(linkKey), `The JSON of the settings of the ${name} has the key`);
    assert.ok(!inspect(settings, { depth: 10, showHidden: true }).includes(linkKey), `The console form of the settings of the ${name} has the key`);
  }
});

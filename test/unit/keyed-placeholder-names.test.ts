import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlaceholderNames } from "../../src/lucidio-app/traffic-record/redaction.ts";
import { KeyedPlaceholderNames } from "../../src/shared/keyed-placeholder-names.ts";
import { TestPlaceholderKey } from "../fixtures/test-placeholder-key.ts";

// The keyed names of the placeholders (plan of Phase 0 task 6, rule 10, decision D6). The keys here are fake.

/** A plainly fake key: 64 hex digits. */
const fakeKey = "0123456789abcdef".repeat(4);
/** Another fake key. */
const otherKey = "fedcba9876543210".repeat(4);
const conversation = "5b1f0c9e-2d7a-4c1e-9a43-0f6d2b8e7a10";

/**
 * The keyed names of a key, as the port of the redaction gets them. Thus the
 * type check also shows that the names fit the port. Fails when the key
 * gives no names.
 */
function namesOf(key: string): PlaceholderNames {
  const names = KeyedPlaceholderNames.fromSetting(key);
  assert.ok(names !== undefined, "The key gave no names");
  return names;
}

test("a name has the kind, k, and the first 12 hex digits of the HMAC-SHA-256 of the value with the key", () => {
  // printf '%s' 5b1f0c9e-2d7a-4c1e-9a43-0f6d2b8e7a10 | openssl dgst -sha256 -mac HMAC -macopt hexkey:0123…cdef gives 991cd3026886c41d…
  assert.equal(namesOf(fakeKey).name("uuid", conversation, 1), "<uuid-k991cd3026886>");
});

test("the same value and the same key give the same name, also in another instance, with another number or with the key in capital letters", () => {
  const name = namesOf(fakeKey).name("uuid", conversation, 1);

  assert.equal(namesOf(fakeKey).name("uuid", conversation, 7), name);
  assert.equal(namesOf(fakeKey.toUpperCase()).name("uuid", conversation, 1), name);
});

test("another value or another key gives another name, and the name keeps the kind", () => {
  const names = namesOf(fakeKey);

  assert.notEqual(names.name("uuid", "22222222-2222-4222-8222-222222222222", 1), names.name("uuid", conversation, 1));
  assert.notEqual(namesOf(otherKey).name("uuid", conversation, 1), names.name("uuid", conversation, 1));
  assert.match(names.name("meta-id", "test-subject-0001", 1), /^<meta-id-k[0-9a-f]{12}>$/);
});

test("a missing or empty setting gives no names", () => {
  assert.equal(KeyedPlaceholderNames.fromSetting(undefined), undefined);
  assert.equal(KeyedPlaceholderNames.fromSetting(""), undefined);
});

test("the key must have 64 hex digits, and no message has a part of the value", () => {
  for (const value of [...TestPlaceholderKey.wrongValues(fakeKey), "not a key"]) {
    TestPlaceholderKey.assertStops(() => KeyedPlaceholderNames.fromSetting(value), `The value of ${value.length} characters`);
  }
});

test("the names do not show the key in JSON or on the console", () => {
  const key = TestPlaceholderKey.make();
  TestPlaceholderKey.assertHidden(namesOf(key), key, "the names");
});

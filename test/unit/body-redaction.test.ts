import assert from "node:assert/strict";
import { test } from "node:test";
import { Redaction } from "../../src/lucidio-app/traffic-record/redaction.ts";
import { BodyRedaction } from "../../src/test-relay/call-record/body-redaction.ts";

// The data rules of the call record for each body (plan of Phase 0 task 6, rule 8). All values here are fake.

const session = "11111111-2222-4333-8444-555555555555";
const location = { city: "Lisbon", region: "Lisbon", country: "PT", timezone: "Europe/Lisbon", latitude: 38.7223, longitude: -9.1393 };
const removedLocation = { city: "<removed>", region: "<removed>", country: "<removed>", timezone: "<removed>", latitude: "<removed>", longitude: "<removed>" };

/** The data rules with a new redaction, as at the start of the laptop part. */
function newRules(): BodyRedaction {
  return new BodyRedaction(new Redaction());
}

/** The body of a `tools/call`, with these `_meta` fields. */
function toolCall(meta: object): string {
  return JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "lookup_record", arguments: { recordId: "R-1" }, _meta: meta } });
}

test("the location keeps the names of its fields, and each of its values becomes <removed>", () => {
  const body = newRules().body(toolCall({ "openai/locale": "en-US", "openai/userLocation": location }));

  assert.equal(body, toolCall({ "openai/locale": "en-US", "openai/userLocation": removedLocation }));
});

test("in the location, an object keeps the names of its fields at each depth, and each other value, also an array or null, becomes <removed>", () => {
  const nested = { area: { name: "Baixa", point: { latitude: 38.71, longitude: -9.13 } }, names: ["Lisboa", "Lisbon"], empty: {}, none: null, already: "<removed>" };

  const body = newRules().body(toolCall({ "openai/userLocation": nested }));

  const removed = { area: { name: "<removed>", point: { latitude: "<removed>", longitude: "<removed>" } }, names: "<removed>", empty: {}, none: "<removed>", already: "<removed>" };
  assert.equal(body, toolCall({ "openai/userLocation": removed }));
});

test("a location that is not an object becomes <removed>", () => {
  for (const value of ["Lisbon, PT", ["Lisbon", "PT"], 38.7223, true, null]) {
    assert.equal(newRules().body(toolCall({ "openai/userLocation": value })), toolCall({ "openai/userLocation": "<removed>" }), JSON.stringify(value));
  }
});

test("a location at another depth of the body, also in an array, keeps only the names of its fields", () => {
  const reply = (city: string) => JSON.stringify({ jsonrpc: "2.0", id: 3, result: { items: [{ name: "a" }, { "openai/userLocation": { city } }] } });

  assert.equal(newRules().body(reply("Lisbon")), reply("<removed>"));
});

test("a subject, a session or an organization in which the redaction finds an ID gets the placeholder of the redaction, the same as in each other place", () => {
  const rules = newRules();

  const first = rules.body(toolCall({ "openai/subject": "user_0123456789abcdefXYZ", "openai/session": session, "openai/organization": `org ${session}` }));
  const later = rules.body(JSON.stringify({ text: `The conversation ${session}` }));

  assert.equal(first, toolCall({ "openai/subject": "user_<id-1>", "openai/session": "<uuid-1>", "openai/organization": "org <uuid-1>" }));
  assert.equal(later, JSON.stringify({ text: "The conversation <uuid-1>" }));
});

test("an ID of 16 or more digits gets the same placeholder <hex-N> as the same digits in a string in another place of the body", () => {
  // Alone, such digits look like a JSON number to the redaction, which keeps a number. In a body, they are in a string.
  for (const digits of ["1234567890123456", "-1234567890123456"]) {
    const placeholder = digits.startsWith("-") ? "-<hex-1>" : "<hex-1>";

    const body = newRules().body(JSON.stringify({ _meta: { "openai/subject": digits }, other: digits }));

    assert.equal(body, JSON.stringify({ _meta: { "openai/subject": placeholder }, other: placeholder }), digits);
  }
});

test("an ID in which the redaction finds nothing gets <meta-id-N>: the same for the same value in each body, and numbered from 1", () => {
  const rules = newRules();

  const first = rules.body(toolCall({ "openai/subject": "test-subject-0001", "openai/organization": "test-organization-0001" }));
  const later = rules.body(toolCall({ "openai/organization": "test-organization-0001", "openai/subject": "test-subject-0002" }));

  assert.equal(first, toolCall({ "openai/subject": "<meta-id-1>", "openai/organization": "<meta-id-2>" }));
  assert.equal(later, toolCall({ "openai/organization": "<meta-id-2>", "openai/subject": "<meta-id-3>" }));
});

test("an ID at another depth of the body gets a placeholder, and an ID that is empty or that is not a string stays", () => {
  const rules = newRules();
  const kept = toolCall({ "openai/subject": "", "openai/session": 12, "openai/organization": null });

  assert.equal(rules.body(JSON.stringify([{ result: { "openai/subject": "test-subject-0001" } }])), JSON.stringify([{ result: { "openai/subject": "<meta-id-1>" } }]));
  assert.equal(rules.body(kept), kept);
});

test("a JSON body that no rule changes stays as it came, also its white space, the order of its keys, its numbers and its escapes", () => {
  const text = '{ "jsonrpc": "2.0", "id": 7, "method": "tools/list",\n  "params": { "_meta": { "openai/locale": "en-US", "2": 1.0, "1": "caf\\u00e9" } } }';

  assert.equal(newRules().body(text), text);
});

test("when a rule changes a value, the body is the JSON text of the changed value", () => {
  const text = '{ "id": 1.0, "params": { "_meta": { "2": "b", "1": "a", "openai/userLocation": "Lisbon" } } }';

  assert.equal(newRules().body(text), '{"id":1,"params":{"_meta":{"1":"a","2":"b","openai/userLocation":"<removed>"}}}');
});

test("then the redaction replaces the tokens and the IDs in the whole body, and a body that is not JSON gets only the redaction", () => {
  const rules = newRules();

  const json = rules.body(JSON.stringify({ params: { _meta: { "openai/session": session }, arguments: { token: "abc", by: "alex@example.com" } } }));
  const notJson = rules.body(`event: call\ndata: ${session} "openai/userLocation":{"city":"Lisbon"}`);

  assert.equal(json, JSON.stringify({ params: { _meta: { "openai/session": "<uuid-1>" }, arguments: { token: "<secret-1>", by: "<email-1>" } } }));
  assert.equal(notJson, 'event: call\ndata: <uuid-1> "openai/userLocation":{"city":"Lisbon"}');
  assert.equal(rules.body(""), "");
});

test("a body with 10,000 levels of objects and arrays does not fill the stack", () => {
  const deep = (city: string) => `${'{"a":['.repeat(5000)}{"openai/userLocation":{"city":"${city}"}}${"]}".repeat(5000)}`;

  assert.equal(newRules().body(deep("Lisbon")), deep("<removed>"));
});

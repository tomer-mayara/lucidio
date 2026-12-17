import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { NumberedPlaceholderNames, Redaction } from "../../src/lucidio-app/traffic-record/redaction.ts";
import { KeyedPlaceholderNames } from "../../src/shared/keyed-placeholder-names.ts";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { RecordingPlaceholderNames } from "../fixtures/recording-placeholder-names.ts";
import { RecordingRemovedParts } from "../fixtures/recording-removed-parts.ts";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";

// The values that the traffic recorder replaces before it writes a line (plan, item 12, decision 4). All values here are fake.

/** The text with each token and each ID replaced, by a new redaction. */
function redacted(text: string): string {
  return new Redaction().text(text);
}

/** The JSON text of the value, put `depth` times in a JSON string, as JSON in an event stream in a frame is. */
function nested(value: object, depth: number): string {
  let text = JSON.stringify(value);
  for (let level = 0; level < depth; level += 1) text = JSON.stringify({ text });
  return text;
}

/** Parses each data line of an event stream that is not `[DONE]`. Throws when one is not JSON. */
function parseEventStream(stream: string): void {
  for (const line of stream.split("\n")) {
    if (line.startsWith("data: ") && line !== "data: [DONE]") JSON.parse(line.slice("data: ".length));
  }
}

/** Parses a JSON text, and each event stream in its strings, for example the `encoded_item` of a frame. */
function parseJson(text: string): void {
  JSON.parse(text, (_key, value: unknown) => {
    if (typeof value === "string" && value.includes("data: ")) parseEventStream(value);
    return value;
  });
}

/** Parses a fixture by its type: an event stream, JSON lines or JSON. */
function parseFixture(name: string, text: string): void {
  if (name.endsWith(".sse")) parseEventStream(text);
  else if (name.endsWith(".jsonl")) for (const line of text.split("\n").filter((line) => line.trim() !== "")) parseJson(line);
  else parseJson(text);
}

const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.c2lnbmF0dXJlLXRleHQ";
const uuid = "11111111-1111-4111-8111-111111111111";
const otherUuid = "22222222-2222-4222-8222-222222222222";

test("the string value of each JSON key that names a secret becomes a secret placeholder, in capital letters or not, and the key stays", () => {
  const keys = ["token", "access_token", "csrfToken", "client_secret", "password", "Authorization", "cookie", "Set-Cookie", "credentials", "signature", "api_key", "X-APIKEY", "x-api-key", "accessKey", "AWS_ACCESS_KEY", "private-key"];
  for (const key of keys) {
    assert.equal(redacted(`{"${key}":"abc.def","other":"kept"}`), `{"${key}":"<secret-1>","other":"kept"}`, key);
  }
  assert.equal(redacted('{ "token" : "abc" }'), '{ "token" : "<secret-1>" }');
});

test("a key that names a secret keeps a value that is not a string or that is empty, and another key keeps its value", () => {
  const text = '{"token":null,"secret":12,"password":true,"apikey":{"name":"Alex"},"cookies":["a"],"token_type":"","type":"resume_conversation_token"}';
  assert.equal(redacted(text), text);
});

test("a secret value with escaped quotes and backslashes is replaced in full, also in JSON in a JSON string, and the JSON still parses", () => {
  for (const depth of [0, 1, 2, 3]) {
    const text = nested({ token: 'a"b\\c\\', other: 'x"y' }, depth);
    assert.equal(redacted(text), nested({ token: "<secret-1>", other: 'x"y' }, depth), `depth ${depth}`);
  }
});

test("the value after Bearer becomes a secret placeholder, also with an escaped slash, and a short word after Bearer stays", () => {
  assert.equal(redacted("Authorization: Bearer abc123.DEF_456-ghi~jk+l/mn=="), "Authorization: Bearer <secret-1>");
  assert.equal(redacted(String.raw`{"header":"bearer abc\/def123456"}`), String.raw`{"header":"bearer <secret-1>"}`);
  assert.equal(redacted("Bearer tokens are short."), "Bearer tokens are short.");
});

test("the value after Bearer in any mix of capital letters is replaced, also after an escaped backslash, and a word that ends in bearer stays", () => {
  assert.equal(redacted("BEARER abcdefgh123456 and bEaReR abcdefgh123456"), "BEARER <secret-1> and bEaReR <secret-1>");
  assert.equal(redacted(String.raw`{"v":"C:\\Bearer abcdefgh123456"}`), String.raw`{"v":"C:\\Bearer <secret-1>"}`);
  const kept = String.raw`{"v":"C:\\Nbearer abcdefgh123456 Xbearer abcdefgh123456"}`;
  assert.equal(redacted(kept), kept);
});

test("a JSON web token becomes a jwt placeholder, also after Bearer and after an escaped line feed", () => {
  assert.equal(
    redacted(String.raw`{"value":"${jwt}","header":"Bearer ${jwt}","text":"line\n${jwt}"}`),
    String.raw`{"value":"<jwt-1>","header":"Bearer <jwt-1>","text":"line\n<jwt-1>"}`,
  );
});

test("the query and the fragment of an http, https, ws or wss address become ?<query> and nothing, and the origin and the path stay", () => {
  const addresses = [
    ["https://storage.example.com/files/a/raw?se=1&sp=cw&sig=abc%2Bdef#part", "https://storage.example.com/files/a/raw?<query>"],
    ["See http://127.0.0.1:8080/a?b=1 now.", "See http://127.0.0.1:8080/a?<query> now."],
    ["wss://ws.example.com/ws/user?ticket=abc and ws://example.com/socket#top", "wss://ws.example.com/ws/user?<query> and ws://example.com/socket"],
    ["HTTPS://EXAMPLE.COM/A?B=C", "HTTPS://EXAMPLE.COM/A?<query>"],
  ];
  for (const [address, expected] of addresses) assert.equal(redacted(address), expected, address);
});

test("the query of an address in JSON form, with \\/ and \\u0026, is replaced, and the query ends before a quote", () => {
  assert.equal(
    redacted(String.raw`{"url":"https:\/\/storage.example.com\/files\/a\/raw?se=1\u0026sig=abc\/def","next":"x"}`),
    String.raw`{"url":"https:\/\/storage.example.com\/files\/a\/raw?<query>","next":"x"}`,
  );
  assert.equal(
    redacted(String.raw`{"text":"data: {\"upload_url\":\"https://storage.example.com/a?sig=abc\"}"}`),
    String.raw`{"text":"data: {\"upload_url\":\"https://storage.example.com/a?<query>\"}"}`,
  );
  assert.equal(redacted("Is it https://example.com/a? Yes."), "Is it https://example.com/a? Yes.");
});

// Ticket ER02. A placeholder starts with "<", which ends an address. Thus no rule may put a placeholder in an address before
// the rule of the query and the fragment. These private values are fake.
const privateValue = "plainprivatevalue";
const privateFragment = "fragmentprivate";

/** The private values that the text shows. */
function privateParts(text: string): string[] {
  return [privateValue, privateFragment].filter((part) => text.includes(part));
}

// The JSON escapes of "&", "?" and "#", each with one backslash.
const escapedAmpersand = "\\u0026";
const escapedQuestionMarks = ["\\u003F", "\\u003f"];
const escapedNumberSign = "\\u0023";

/** A raw JSON text, put `depth` times in a JSON string. */
function nestedText(text: string, depth: number): string {
  let nestedText = text;
  for (let level = 0; level < depth; level += 1) nestedText = JSON.stringify({ text: nestedText });
  return nestedText;
}

/** The value of the key "u" of a JSON text that is `depth` times in a JSON string. */
function innermostU(text: string, depth: number): unknown {
  let value = JSON.parse(text) as { text?: string; u?: unknown };
  for (let level = 0; level < depth; level += 1) value = JSON.parse(value.text ?? "") as { text?: string; u?: unknown };
  return value.u;
}

test("A redaction removes all of the query and the fragment of a URL inside a body: a query that starts with a JSON web token, and a path with a JSON web token", () => {
  const cases = [
    [`See https://example.test/cb?code=${jwt}&state=${privateValue}#${privateFragment} now.`, "See https://example.test/cb?<query> now."],
    [`{"u":"https://example.test/cb?code=${jwt}&state=${privateValue}#${privateFragment}"}`, '{"u":"https://example.test/cb?<query>"}'],
    [`https://example.test/${jwt}/cb?state=${privateValue}#${privateFragment}`, "https://example.test/<jwt-1>/cb?<query>"],
  ];

  for (const [text, expected] of cases) {
    const result = redacted(text);

    assert.equal(result, expected, text);
    assert.deepEqual(privateParts(result), [], text);
  }
});

test("A redaction removes all of the query and the fragment of a URL inside a body: in JSON in a JSON string at each depth, and with \\/ and \\u0026", () => {
  for (const depth of [0, 1, 2]) {
    const result = redacted(nested({ u: `https://example.test/cb?code=${jwt}&state=${privateValue}#${privateFragment}` }, depth));

    assert.equal(result, nested({ u: "https://example.test/cb?<query>" }, depth), `depth ${depth}`);
  }
  const escaped = redacted(String.raw`{"u":"https:\/\/example.test\/cb?code=${jwt}${escapedAmpersand}state=${privateValue}#${privateFragment}","next":"x"}`);
  assert.equal(escaped, String.raw`{"u":"https:\/\/example.test\/cb?<query>","next":"x"}`);
  assert.deepEqual(privateParts(escaped), []);
});

test("A redaction removes all of the query and the fragment of a URL inside a body: a URL with only a fragment that starts with a JSON web token", () => {
  for (const depth of [0, 1, 2]) {
    const result = redacted(nested({ u: `https://example.test/cb#access_token=${jwt}&state=${privateValue}` }, depth));

    assert.equal(result, nested({ u: "https://example.test/cb" }, depth), `depth ${depth}`);
  }
});

test("A redaction removes all of the query and the fragment of a URL inside a body: a value after Bearer that goes on into the scheme of the URL", () => {
  // The value after Bearer ends at ":". Before the fix, its placeholder took the scheme, so the rules found no address.
  const result = redacted(`Authorization: Bearer abcdefgh123456https://example.test/cb?state=${privateValue}#${privateFragment}`);

  assert.equal(result, "Authorization: Bearer <secret-1>://example.test/cb?<query>");
});

test("A redaction removes all of the query and the fragment of a URL inside a body: a JSON key that names a secret only in its query or its fragment loses them, and its value becomes a secret placeholder, at each depth", () => {
  // The key names a secret as the original text shows it. The rule of the query must not hide the name from the rule of the key.
  const keys: [string, string][] = [
    [`https://example.test/cb?token=${privateValue}`, "https://example.test/cb?<query>"],
    ["https://example.test/cb#password", "https://example.test/cb"],
    [`https://example.test/cb?x-api-key=${privateValue}`, "https://example.test/cb?<query>"],
  ];
  for (const [key, redactedKey] of keys) {
    for (const depth of [0, 1, 2]) {
      const result = redacted(nested({ [key]: "demo-value" }, depth));

      assert.equal(result, nested({ [redactedKey]: "<secret-1>" }, depth), `${key}, depth ${depth}`);
    }
  }
});

test("A redaction removes all of the query and the fragment of a URL inside a body: the placeholder of a value of a key that names a secret ends no address before it, after it or in it, at each depth", () => {
  const url = `https://example.test/cb?code=${jwt}&state=${privateValue}#${privateFragment}`;
  const fragmentUrl = `https://example.test/cb#${privateFragment}`;
  for (const depth of [0, 1, 2]) {
    const result = redacted(nested({ before: url, token: url, after: fragmentUrl, password: fragmentUrl, next: `${url} ${fragmentUrl}` }, depth));

    const query = "https://example.test/cb?<query>";
    assert.equal(result, nested({ before: query, token: "<secret-1>", after: "https://example.test/cb", password: "<secret-2>", next: `${query} https://example.test/cb` }, depth), `depth ${depth}`);
    assert.deepEqual(privateParts(result), [], `depth ${depth}`);
  }
});

test("A redaction removes all of the query and the fragment of a URL inside a body: a ? or a # that JSON escapes as \\u003F, \\u003f or \\u0023, at each depth and at each level of the escape", () => {
  const queryUrl = `https://h.test/cb?state=${privateValue}#${privateFragment}`;
  const fragmentUrl = `https://h.test/cb#${privateFragment}`;
  for (const depth of [0, 1, 2]) {
    // Each text, and the URL after the redaction. The escape is in the innermost JSON text, or in the outermost JSON text.
    const cases: [string, string][] = [];
    for (const question of escapedQuestionMarks) {
      const raw = `{"u":"https://h.test/cb${question}state=${privateValue}${escapedNumberSign}${privateFragment}"}`;
      cases.push([nestedText(raw, depth), "https://h.test/cb?<query>"]);
      cases.push([nested({ u: queryUrl }, depth).replace("?", question).replace("#", escapedNumberSign), "https://h.test/cb?<query>"]);
    }
    cases.push([nestedText(`{"u":"https://h.test/cb${escapedNumberSign}${privateFragment}"}`, depth), "https://h.test/cb"]);
    cases.push([nested({ u: fragmentUrl }, depth).replace("#", escapedNumberSign), "https://h.test/cb"]);

    for (const [text, expected] of cases) {
      const result = redacted(text);

      assert.equal(innermostU(result, depth), expected, text);
      assert.deepEqual(privateParts(result), [], text);
    }
  }
});

test("A redaction removes all of the query and the fragment of a URL inside a body: the port of the removed parts gets each query and each fragment, and its offset in the text, also after the values of keys that name a secret", () => {
  // The placeholder of the first value is shorter than the value, and the placeholder of the second value is longer.
  const parts = [`?state=${privateValue}#${privateFragment}`, `#${privateFragment}`, "?token=1"];
  for (const depth of [0, 1, 2]) {
    const removed = new RecordingRemovedParts();
    const value = { token: "a longer secret value", u: `https://h.test/a${parts[0]}`, password: "x", v: `https://h.test/b${parts[1]}`, [`https://h.test/c${parts[2]}`]: "y" };
    const text = nested(value, depth);

    new Redaction(new NumberedPlaceholderNames(), removed).text(text);

    let from = 0;
    const expected = parts.map((part) => {
      const offset = text.indexOf(part, from);
      from = offset + part.length;
      return { part, offset };
    });
    assert.deepEqual(removed.parts, expected, `depth ${depth}`);
  }
});

test("an email address becomes an email placeholder, and the same address in capital letters or with %40 gets the same placeholder", () => {
  assert.equal(
    redacted("alex@example.com, Alex@Example.COM, alex%40example.com and sam.lee+test@mail.example.org."),
    "<email-1>, <email-1>, <email-1> and <email-2>.",
  );
});

test("a UUID becomes a uuid placeholder, in capital letters or not, also in a path and after a prefix", () => {
  assert.equal(
    redacted(`/files/${uuid}/raw conversation-turn-${uuid} ${uuid.toUpperCase()} ${otherUuid}`),
    "/files/<uuid-1>/raw conversation-turn-<uuid-1> <uuid-1> <uuid-2>",
  );
});

test("the random part of an ID with a prefix becomes an id placeholder, the prefix stays, and words with _ or - stay", () => {
  assert.equal(
    redacted("file_00000000000040008000000000000001 g-0123456789abcdefAB user-FAKE00000000000000000001 g-p-0123456789abcdef0123"),
    "file_<id-1> g-<id-2> user-<id-3> g-p-<id-4>",
  );
  const kept = "upload_reservations claim_and_finish file_0123456789abcde is_visually_hidden_from_conversation";
  assert.equal(redacted(kept), kept);
});

test("16 or more hex digits become a hex placeholder, in capital letters or not, and 15 hex digits stay", () => {
  assert.equal(redacted("0123456789abcdef 0123456789ABCDEF fedcba98765432100 0123456789abcde"), "<hex-1> <hex-1> <hex-2> 0123456789abcde");
});

test("a JSON number with 16 or more digits stays, but the same digits in a string or a path become a hex placeholder", () => {
  const numbers = '{"a":0.30000000000000004,"b":[1234567890123456789, -1234567890123456789],"c":1.7976931348623157e+308,"d":12345678901234567.5}';
  assert.equal(redacted(numbers), numbers);
  assert.equal(
    redacted('{"id":"1234567890123456789","path":"/users/1234567890123456789/files"}'),
    '{"id":"<hex-1>","path":"/users/<hex-1>/files"}',
  );
});

test("a JSON number with 16 or more digits also stays in pretty JSON in a JSON string, where the white space is escaped", () => {
  const text = JSON.stringify({ text: JSON.stringify({ list: [1234567890123456, 9007199254740991] }, null, 2) });
  assert.equal(redacted(text), text);
});

test("a string of 32 or more letters, digits, +, /, _ or - with a letter and a digit becomes a secret placeholder, also with \\/", () => {
  assert.equal(redacted("a AbCdEfGhIjKlMnOp+QrStUv/WxYz_0123-45 b"), "a <secret-1> b");
  assert.equal(redacted(String.raw`{"blob":"AbCdEfGhIjKlMnOp\/QrStUvWxYz0123456789"}`), '{"blob":"<secret-1>"}');
  const kept = "AbCdEfGhIjKlMnOpQrStUvWxYz01234 AbCdEfGhIjKlMnOpQrStUvWxYzAbCdEfGh";
  assert.equal(redacted(kept), kept);
});

test("a path or a name with no capital letter keeps its parts between /, _ and -, and in an address each part is checked alone", () => {
  const kept = "/backend-api/connectors/v2/check_auth_status_of_links gizmo_interaction_v2_enabled_for_all_users /message/content/thoughts/0/finished";
  assert.equal(redacted(kept), kept);
  assert.equal(
    redacted("https://docs.example.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit"),
    "https://docs.example.com/document/d/<secret-1>/edit",
  );
});

test("one redaction gives the same value the same placeholder in each later text, and numbers each kind from 1", () => {
  const redaction = new Redaction();

  assert.equal(redaction.text(`{"token":"abc","id":"${uuid}","by":"alex@example.com"}`), '{"token":"<secret-1>","id":"<uuid-1>","by":"<email-1>"}');
  assert.equal(redaction.text(`${otherUuid} ${uuid} {"secret":"abc"} {"password":"xyz"}`), '<uuid-2> <uuid-1> {"secret":"<secret-1>"} {"password":"<secret-2>"}');
});

test("a placeholder matches no rule, so a text of placeholders does not change", () => {
  const placeholders = "file_<id-1> g-<id-22> <secret-12> <jwt-3> <email-4> <uuid-5> <hex-6> https://example.com/a?<query> Bearer <jwt-3>";
  assert.equal(redacted(placeholders), placeholders);
});

// The port of the placeholder names (plan of Phase 0 task 6, rule 10, decision D6). The key here is fake.

/** A plainly fake placeholder key: 64 hex digits. */
const fakeKey = "0123456789abcdef".repeat(4);
/** A UUID with letters, to show that the port gets it in small letters. */
const letterUuid = "5b1f0c9e-2d7a-4c1e-9a43-0f6d2b8e7a10";

test("the port names each placeholder from its kind, the value in the one form that the rules give it, and the number of the value in its kind", () => {
  const names = new RecordingPlaceholderNames();
  const text = JSON.stringify({ token: "a/b", by: "Alex%40Example.COM", id: letterUuid.toUpperCase(), file: "file_0123456789abcdefXYZ", hex: "0123456789ABCDEF", jwt, again: letterUuid, blob: "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789" }).replace("a/b", String.raw`a\/b`);

  const result = new Redaction(names).text(text);

  assert.equal(
    result,
    JSON.stringify({ token: "<secret-port-1>", by: "<email-port-1>", id: "<uuid-port-1>", file: "file_<id-port-1>", hex: "<hex-port-1>", jwt: "<jwt-port-1>", again: "<uuid-port-1>", blob: "<secret-port-2>" }),
  );
  assert.deepEqual(names.named, [
    { kind: "secret", value: "a/b", number: 1 },
    { kind: "jwt", value: jwt, number: 1 },
    { kind: "email", value: "alex@example.com", number: 1 },
    { kind: "uuid", value: letterUuid, number: 1 },
    { kind: "uuid", value: letterUuid, number: 1 },
    { kind: "id", value: "0123456789abcdefXYZ", number: 1 },
    { kind: "hex", value: "0123456789abcdef", number: 1 },
    { kind: "secret", value: "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789", number: 2 },
  ]);
});

// Rule 2 replaces each value of a key that names a secret, also a placeholder. Thus the text has no such key.
test("a keyed placeholder of each kind matches no rule, so a second redaction does not change the text, and the JSON still parses", () => {
  const text = nested({ jwt, header: "Bearer abcdefgh123456", by: "alex@example.com", id: uuid, file: "file_0123456789abcdefXYZ", hex: "0123456789abcdef", blob: "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789" }, 1);

  const keyed = new Redaction(KeyedPlaceholderNames.fromSetting(fakeKey)).text(text);

  for (const kind of ["secret", "jwt", "email", "uuid", "id", "hex"]) assert.match(keyed, new RegExp(`<${kind}-k[0-9a-f]{12}>`), kind);
  assert.equal(redacted(keyed), keyed);
  parseJson(keyed);
});

test("with keyed names, two redactions with the same key give a value the same placeholder, also when one of them saw other values before", () => {
  const first = new Redaction(KeyedPlaceholderNames.fromSetting(fakeKey));
  const second = new Redaction(KeyedPlaceholderNames.fromSetting(fakeKey));

  const other = first.text(otherUuid);
  const placeholder = first.text(uuid);

  assert.match(placeholder, /^<uuid-k[0-9a-f]{12}>$/);
  assert.equal(second.text(uuid), placeholder);
  assert.notEqual(other, placeholder);
});

test("the structure, the keys, short words, numbers and type values stay as they were", () => {
  const text =
    'event: delta\ndata: {"type":"resume_conversation_token","kind":"topic","weight":1.0,"create_time":1796228260.343,' +
    '"parts":["Reply with exactly: OK"],"is_visually_hidden_from_conversation":true,"model_slug":"gpt-6-pro","offset":"1796228261205-0","c":0}\n\n';
  assert.equal(redacted(text), text);
});

test("a value right after an escape such as \\n, \\t, \\\\ or \\u00e9 is replaced, and the escape stays, so the JSON still parses", () => {
  const result = redacted(String.raw`{"text":"line\n0123456789abcdef0123 caf\u00e9alex@example.com\tAbCdEfGhIjKlMnOpQrStUvWxYz012345 C:\\0123456789abcdef4567"}`);

  assert.equal(result, String.raw`{"text":"line\n<hex-1> caf\u00e9<email-1>\t<secret-1> C:\\<hex-2>"}`);
  parseJson(result);
});

test("a value that starts with u after an escaped backslash is replaced when the u does not start a \\u escape, at each depth of JSON", () => {
  for (const depth of [0, 1, 2]) {
    const result = redacted(nested({ path: String.raw`C:\user@example.com C:\user-0123456789abcdefXYZ` }, depth));

    assert.equal(result, nested({ path: String.raw`C:\<email-1> C:\user-<id-1>` }, depth), `depth ${depth}`);
  }
});

test("after an escaped backslash, a value that starts with b, f, n, r or t, or with u and four hex digits, is checked from the next character", () => {
  for (const depth of [0, 1, 2]) {
    const value = String.raw`C:\bob@example.com C:\f1111111-2222-3333-4444-555555555555 C:\u0123456789abcdef0123`;

    assert.equal(
      redacted(nested({ path: value }, depth)),
      nested({ path: String.raw`C:\b<email-1> C:\f1111111-2222-3333-4444-555555555555 C:\u0123<hex-1>` }, depth),
      `depth ${depth}`,
    );
  }
});

test("a value of 4 MiB is replaced in full: a secret under a key that names a secret, the value after Bearer, a query and a long string, also in JSON form", () => {
  const long = "x1Q".repeat(1_398_102);

  assert.equal(redacted(JSON.stringify({ token: long })), '{"token":"<secret-1>"}');
  assert.equal(redacted(JSON.stringify({ text: JSON.stringify({ token: long }) })), String.raw`{"text":"{\"token\":\"<secret-1>\"}"}`);
  assert.equal(redacted(`Bearer ${long}`), "Bearer <secret-1>");
  assert.equal(redacted(`https://example.com/a?q=${long}`), "https://example.com/a?<query>");
  assert.equal(redacted(long), "<secret-1>");
  assert.equal(redacted(`${long.slice(0, 2_000_000)}\\/${long.slice(2_000_000)}`), "<secret-1>");
});

test("a run of 6 MiB is replaced in full: hex digits, the random part of an ID, and a part of an address or of a path", () => {
  const run = "x1".repeat(3 * 1_048_576);

  assert.equal(redacted(`0a${"f".repeat(6 * 1_048_576)}`), "<hex-1>");
  assert.equal(redacted(`file_${run}`), "file_<id-1>");
  assert.equal(redacted(`https://example.com/${run}`), "https://example.com/<secret-1>");
  assert.equal(redacted(`/${run}/a_b`), "/<secret-1>/a_b");
});

test("the time to redact a text with many words that name a secret grows only with the length of the text", () => {
  const text = JSON.stringify({ text: "token secret ".repeat(20_000) });
  const start = performance.now();

  assert.equal(redacted(text), text);
  assert.ok(performance.now() - start < 1000, "The redaction took 1 second or more.");
});

test("in each fixture of ChatGPT's traffic, no UUID, no email, no signed query and no resume token stays, and each JSON still parses", () => {
  const redaction = new Redaction();
  const names = readdirSync(RepositoryFolder.path("test", "fixtures", "chatgpt")).filter((name) => /\.(?:json|jsonl|sse)$/.test(name));
  assert.ok(names.length > 20);

  for (const name of names) {
    const text = redaction.text(ChatGptFixtures.text(name));

    parseFixture(name, text);
    assert.doesNotMatch(text, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i, name);
    assert.doesNotMatch(text, /[\w.+-]+@[\w-]+\.[a-z]/i, name);
    assert.doesNotMatch(text, /sig=|FAKE\.RESUME\.TOKEN/, name);
  }
});

test("in the answer, the frames and the upload of a hand-off, the resume token gets one placeholder, the type values stay, and the upload address keeps its path", () => {
  const redaction = new Redaction();

  const stream = redaction.text(ChatGptFixtures.text("conversation-handoff.response.sse"));
  const frames = ChatGptFixtures.frames("conversation-handoff.frames.json").map((frame) => redaction.text(frame));
  const created = redaction.text(ChatGptFixtures.text("files-create.response.json"));
  const account = redaction.text(ChatGptFixtures.text("me.response.json"));

  assert.match(stream, /"type":"resume_conversation_token","kind":"topic","token":"<secret-1>","conversation_id":"<uuid-1>"/);
  assert.ok(frames.some((frame) => frame.includes(String.raw`\"type\":\"resume_conversation_token\",\"kind\":\"topic\",\"token\":\"<secret-1>\",\"conversation_id\":\"<uuid-1>\"`)));
  assert.match(created, /"upload_url": "https:\/\/sdmntprcentralus\.oaiusercontent\.com\/files\/<uuid-\d+>\/raw\?<query>",\n {2}"file_id": "file_<id-\d+>"/);
  assert.match(account, /"id": "user-<id-\d+>",\n {2}"name": "Alex Example",\n {2}"email": "<email-1>"/);
});

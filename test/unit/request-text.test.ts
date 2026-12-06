import assert from "node:assert/strict";
import { test } from "node:test";
import { RequestText } from "../fixtures/request-text.ts";
import type { ReceivedRequest } from "../fixtures/test-site/received-requests.ts";

// The text that the scenario of item 8 compares (plan, item 8): the requests and the WebSocket frames that the AI
// product received in a run, with a placeholder for each value that the page or the browser makes again in each run.

/** A header of a request: its name and its value. */
type Header = readonly [name: string, value: string];

/** Fake UUIDs, in the form that the page makes. */
const firstUuid = "11111111-1111-4111-8111-111111111111";
const secondUuid = "22222222-2222-4222-8222-222222222222";
/** A key in the form of RFC 6455: 16 bytes in base64. It is the example key of section 1.3 of RFC 6455. */
const websocketKey = "dGhlIHNhbXBsZSBub25jZQ==";

/** Requests as the test site keeps them. */
class Requests {
  static get(target: string, headers: readonly Header[] = []): ReceivedRequest {
    return { method: "GET", target, headers, body: Buffer.alloc(0) };
  }

  /** A POST with this body as UTF-8 text. */
  static post(target: string, headers: readonly Header[], body: string): ReceivedRequest {
    return { method: "POST", target, headers, body: Buffer.from(body, "utf8") };
  }

  /** The text of one request, with no frames. */
  static text(request: ReceivedRequest): string {
    return RequestText.of([request], []);
  }
}

test("the Content-Length is a placeholder only when it is the number of bytes of the body, also with characters of more than one byte", () => {
  // "Grüße" has 5 characters and 7 bytes in UTF-8.
  const cases = [
    { body: "Hello", length: "5", shown: "<length of the body>" },
    { body: "Grüße", length: "7", shown: "<length of the body>" },
    { body: "Grüße", length: "5", shown: "5" },
    { body: "Hello", length: "6", shown: "6" },
  ];
  for (const { body, length, shown } of cases) {
    assert.equal(Requests.text(Requests.post("/upload", [["Content-Length", length]], body)), `POST /upload\nContent-Length: ${shown}\n\n${body}`);
  }
});

test("the same UUID gives the same placeholder in a header and in a body, and two UUIDs give two numbers", () => {
  const body = JSON.stringify({ id: firstUuid, parent_id: secondUuid });

  const text = Requests.text(Requests.post("/backend-api/f/conversation", [["oai-device-id", firstUuid]], body));

  const expected = ["POST /backend-api/f/conversation", "oai-device-id: <uuid 1>", "", "{", '  "id": "<uuid 1>",', '  "parent_id": "<uuid 2>"', "}"];
  assert.equal(text, expected.join("\n"));
});

test("a body of compact JSON has each value on its own line, and another body stays as it is", () => {
  const cases = [
    { body: '{"a":1,"b":[true,null]}', shown: '{\n  "a": 1,\n  "b": [\n    true,\n    null\n  ]\n}' },
    // JSON with other spaces, or with a number in another form than JSON.stringify gives.
    { body: '{ "a": 1 }', shown: '{ "a": 1 }' },
    { body: '{"a":1.0}', shown: '{"a":1.0}' },
    { body: "a=1&b=2", shown: "a=1&b=2" },
  ];
  for (const { body, shown } of cases) {
    assert.equal(Requests.text(Requests.post("/form", [], body)), `POST /form\n\n${shown}`);
  }
});

test("the headers keep their order and the case of their names, also two headers with the same name", () => {
  const headers: Header[] = [["Host", "127.0.0.1:8080"], ["X-Zeta", "1"], ["x-alpha", "2"], ["X-Zeta", "3"]];

  assert.equal(Requests.text(Requests.get("/", headers)), "GET /\nHost: 127.0.0.1:8080\nX-Zeta: 1\nx-alpha: 2\nX-Zeta: 3");
});

test("only a number of seconds since 1970 in a create_time field of JSON becomes a placeholder, in a body and in a frame", () => {
  const body = JSON.stringify({ messages: [{ create_time: 1796509713.213, update_time: 1796509713 }], note: "1796509713", sent: { create_time: 1796509713213 } });
  const requests = [Requests.post("/conversation", [["X-Time", "1796509713"]], body), Requests.post("/form", [], "create_time=1796509713")];

  const text = RequestText.of(requests, [JSON.stringify([{ create_time: 1796509713 }])]);

  const conversation = [
    "POST /conversation",
    "X-Time: 1796509713",
    "",
    "{",
    '  "messages": [',
    "    {",
    '      "create_time": "<seconds since 1970>",',
    '      "update_time": 1796509713',
    "    }",
    "  ],",
    '  "note": "1796509713",',
    '  "sent": {',
    '    "create_time": 1796509713213',
    "  }",
    "}",
  ];
  const frame = ["WebSocket frame from the page", "[", "  {", '    "create_time": "<seconds since 1970>"', "  }", "]"];
  assert.equal(text, [conversation.join("\n"), "POST /form\n\ncreate_time=1796509713", frame.join("\n")].join("\n\n"));
});

test("a Sec-WebSocket-Key in the form of RFC 6455 becomes a placeholder, and another key stays", () => {
  const cases = [
    { key: websocketKey, shown: "<websocket key>" },
    { key: "dGhlIHNhbXBsZSBub25jZQ", shown: "dGhlIHNhbXBsZSBub25jZQ" },
    { key: "not a key", shown: "not a key" },
  ];
  for (const { key, shown } of cases) {
    assert.equal(Requests.text(Requests.get("/ws", [["Sec-WebSocket-Key", key]])), `GET /ws\nSec-WebSocket-Key: ${shown}`);
  }
});

test("the requests are sorted by their request line, two requests with the same line keep their order, and the frames follow in their order", () => {
  const requests = [Requests.get("/b", [["X-N", "1"]]), Requests.get("/a"), Requests.get("/b", [["X-N", "2"]])];

  const text = RequestText.of(requests, ["first frame", '[{"id":2}]']);

  const frames = ["WebSocket frame from the page\nfirst frame", 'WebSocket frame from the page\n[\n  {\n    "id": 2\n  }\n]'];
  assert.equal(text, ["GET /a", "GET /b\nX-N: 1", "GET /b\nX-N: 2", ...frames].join("\n\n"));
});

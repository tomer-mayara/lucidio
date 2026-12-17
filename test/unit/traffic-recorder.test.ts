import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync, zstdCompressSync } from "node:zlib";
import { ClaudeProduct } from "../../src/lucidio-app/capture/claude/claude-product.ts";
import type { CaptureStop } from "../../src/lucidio-app/capture/network-event.ts";
import type { PathWithBody, RecordingRules } from "../../src/lucidio-app/capture/recording-rules.ts";
import { ZlibMessageCompression } from "../../src/lucidio-app/shell/message-compression.ts";
import { Redaction } from "../../src/lucidio-app/traffic-record/redaction.ts";
import type { MessageTree, ProtobufTree, ResponseLine, TrafficLine } from "../../src/lucidio-app/traffic-record/traffic-line.ts";
import { TrafficRecorder } from "../../src/lucidio-app/traffic-record/traffic-recorder.ts";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { ClaudeFixtures } from "../fixtures/claude/claude-fixtures.ts";
import { ConnectCompressions } from "../fixtures/connect-compressions.ts";
import { MessageTreeBytes } from "../fixtures/message-tree-bytes.ts";
import { NetworkEventFeed } from "../fixtures/network-event-feed.ts";
import { ProtobufBytes } from "../fixtures/protobuf-bytes.ts";
import { RecordingTrafficSink } from "../fixtures/recording-traffic-sink.ts";

// The traffic that the recorder reads, and the lines that it writes (plan, item 12, decisions 3 and 5). All values here are fake.

const product = new URL("https://chatgpt.com");
const localProduct = new URL("http://localhost:5173");
const signInHosts = ["auth.openai.com", "accounts.google.com", "accounts.youtube.com"];
const chatGptRules: RecordingRules = { pathsWithNoBody: ["/api/auth/session"] };
const uuid = "11111111-1111-4111-8111-111111111111";
const otherUuid = "22222222-2222-4222-8222-222222222222";
const mebibyte = 1_048_576;
const bothBodies = { requestBody: true, responseBody: true };
const noBody = { requestBody: false, responseBody: false };
const compression = new ZlibMessageCompression();

/** A recorder of the traffic of the AI product at `productUrl`, the sink of its lines, and a feed of network events to it. */
function recording(productUrl = product, redaction?: Redaction) {
  const sink = new RecordingTrafficSink();
  const recorder = new TrafficRecorder(productUrl, signInHosts, chatGptRules, sink, compression, redaction);
  return { recorder, sink, feed: new NetworkEventFeed(recorder, productUrl.origin) };
}

/**
 * Records a GET of `url` whose response has this status and media type, and these pieces of data. Returns the last
 * line, and the fields that a response line of this request has in all cases.
 */
function recordResponse(url: string, status: number, contentType: string, data: readonly string[] = []) {
  const { sink, feed } = recording();
  feed.requestTo("r1", "GET", url);
  const time = feed.response("r1", status, contentType);
  for (const piece of data) feed.data("r1", piece);
  const endTime = feed.finished("r1");
  return { line: sink.lines.at(-1), base: { kind: "response", time, endTime, id: "r1", status, contentType } };
}

/** The lines that are not request lines. */
function withoutRequests(lines: readonly TrafficLine[]): TrafficLine[] {
  return lines.filter((line) => line.kind !== "request");
}

test("the recorder reads no request and no WebSocket to a sign-in host, also when the host is a subdomain of the AI product", () => {
  const { recorder } = recording();
  for (const host of signInHosts) {
    assert.equal(recorder.reads("POST", `https://${host}/api/accounts/password/verify`), undefined, host);
    assert.equal(recorder.readsSocket(`wss://${host}/socket`), false, host);
  }

  const sink = new RecordingTrafficSink();
  const subdomain = new TrafficRecorder(new URL("https://chat.example.com"), ["auth.chat.example.com"], chatGptRules, sink, compression);
  assert.equal(subdomain.reads("POST", "https://auth.chat.example.com/log-in"), undefined);
  assert.equal(subdomain.readsSocket("wss://auth.chat.example.com/socket"), false);
});

test("a redirect to a sign-in host gives no line of the new request, and no line of its later events", () => {
  const { sink, feed } = recording();
  const sent = feed.request("r1", "GET", "/auth/login");
  const redirect = feed.redirect("r1", 302);

  feed.requestTo("r1", "POST", "https://auth.openai.com/api/accounts/password/verify", '{"password":"fake-password"}');
  feed.response("r1", 200, "application/json");
  feed.data("r1", '{"continue_url":"https://chatgpt.com/"}');
  feed.finished("r1");

  assert.deepEqual(sink.lines, [
    { kind: "request", time: sent, id: "r1", method: "GET", url: "https://chatgpt.com/auth/login" },
    { kind: "response", time: redirect, endTime: redirect, id: "r1", status: 302, contentType: "", bytes: 0 },
  ]);
});

test("the recorder reads both bodies of a request to the host of the AI product, and to each of its subdomains on any port", () => {
  const { recorder } = recording();
  for (const url of ["https://chatgpt.com/backend-api/f/conversation", "https://chatgpt.com:443/backend-api/me", "https://ab.chatgpt.com/v1/rgstr", "https://ws.chatgpt.com/"]) {
    assert.deepEqual(recorder.reads("POST", url), bothBodies, url);
  }

  const local = recording(localProduct).recorder;
  assert.deepEqual(local.reads("GET", "http://localhost:5173/backend-api/me"), bothBodies);
  assert.deepEqual(local.reads("GET", "http://files.localhost:5175/upload"), bothBodies);
});

test("the recorder reads no body of a request to another host, to the same host name on another port, or to an address that does not parse", () => {
  const { recorder } = recording();
  const others = ["https://sdmntprcentralus.oaiusercontent.com/files/x/raw", "https://cdn.oaistatic.com/assets/app.js", "https://notchatgpt.com/backend-api/me", "https://chatgpt.com.example.com/"];
  for (const url of others) assert.deepEqual(recorder.reads("PUT", url), noBody, url);
  assert.deepEqual(recorder.reads("GET", "not an address"), noBody);

  const local = recording(localProduct).recorder;
  assert.deepEqual(local.reads("PUT", "http://localhost:5174/upload/file-1"), noBody);
  assert.deepEqual(local.reads("PUT", "http://127.0.0.1:5173/upload/file-1"), noBody);
});

test("the recorder reads no body of the session request of the page, and only the request body of a static file of the AI product", () => {
  const { recorder } = recording();
  assert.deepEqual(recorder.reads("GET", "https://chatgpt.com/api/auth/session"), noBody);

  const files = ["/cdn/assets/app.js", "/a.mjs", "/a.CSS", "/a.js.map", "/f.woff", "/f.woff2", "/f.ttf", "/f.otf", "/i.png", "/i.JPG", "/i.jpeg"];
  for (const path of [...files, "/i.gif", "/i.webp", "/i.avif", "/i.svg", "/favicon.ico", "/s.mp3", "/v.mp4", "/v.webm", "/m.wasm"]) {
    assert.deepEqual(recorder.reads("GET", `https://chatgpt.com${path}`), { requestBody: true, responseBody: false }, path);
  }
  for (const path of ["/backend-api/files.json", "/assets/app.jsx", "/api/auth/session/other"]) {
    assert.deepEqual(recorder.reads("GET", `https://chatgpt.com${path}`), bothBodies, path);
  }
});

test("the recorder drops the body of each path of the recording rules, and keeps the body of /api/auth/session for a product that does not name this path", () => {
  const sink = new RecordingTrafficSink();
  const other = new URL("https://product.example");
  const recorder = new TrafficRecorder(other, signInHosts, { pathsWithNoBody: ["/a/session", "/b/token"] }, sink, compression);

  for (const path of ["/a/session", "/b/token"]) {
    assert.deepEqual(recorder.reads("POST", `https://product.example${path}`), noBody, path);
    assert.deepEqual(recorder.reads("GET", `https://api.product.example${path}`), noBody, path);
  }
  for (const path of ["/api/auth/session", "/a/session/other", "/a", "/b/token/"]) {
    assert.deepEqual(recorder.reads("POST", `https://product.example${path}`), bothBodies, path);
  }
});

test("the recorder reads a WebSocket only to the host of the AI product or to one of its subdomains", () => {
  const { recorder } = recording();
  assert.equal(recorder.readsSocket("wss://ws.chatgpt.com/ws/user"), true);
  assert.equal(recorder.readsSocket("wss://chatgpt.com/backend-api/ws"), true);
  for (const url of ["wss://ws.example.com/socket", "wss://notchatgpt.com/ws", "not an address"]) assert.equal(recorder.readsSocket(url), false, url);

  const local = recording(localProduct).recorder;
  assert.equal(local.readsSocket("ws://localhost:5173/ws"), true);
  assert.equal(local.readsSocket("ws://localhost:5174/ws"), false);
});

test("a request line comes at once, with the method, the address and the body, each with its tokens and IDs replaced", () => {
  const { sink, feed } = recording();

  const sent = feed.request("r1", "POST", `/backend-api/conversation/${uuid}`, JSON.stringify({ conversation_id: uuid, author: "alex@example.com" }));

  assert.deepEqual(sink.lines, [
    { kind: "request", time: sent, id: "r1", method: "POST", url: "https://chatgpt.com/backend-api/conversation/<uuid-1>", body: '{"conversation_id":"<uuid-1>","author":"<email-1>"}' },
  ]);
});

test("a request line has no body when the request has none, or when the recorder does not read the request body", () => {
  const { sink, feed } = recording();

  const get = feed.request("r1", "GET", "/backend-api/me");
  const put = feed.requestTo("r2", "PUT", "https://files.example.com/upload/file-1", "the text of the file");

  assert.deepEqual(sink.lines, [
    { kind: "request", time: get, id: "r1", method: "GET", url: "https://chatgpt.com/backend-api/me" },
    { kind: "request", time: put, id: "r2", method: "PUT", url: "https://files.example.com/upload/file-1" },
  ]);
});

test("at the end of the request, a response line comes with the time of the status, the end time, the media type, the size of the body in UTF-8 bytes and the body", () => {
  const { sink, feed } = recording();
  feed.request("r1", "GET", "/backend-api/me");
  const status = feed.response("r1", 200, "application/json");
  feed.data("r1", `{"id":"${uuid}",`);
  feed.data("r1", '"text":"café"}');
  assert.equal(sink.lines.length, 1);

  const end = feed.finished("r1");

  // 59 characters, and "é" has 2 bytes. The size is of the body before the redaction.
  assert.deepEqual(sink.lines[1], { kind: "response", time: status, endTime: end, id: "r1", status: 200, contentType: "application/json", bytes: 60, body: '{"id":"<uuid-1>","text":"café"}' });
});

test("the response body is kept only for JSON, a type that ends in +json, an event stream and plain text, and another media type gives only the size", () => {
  const kept = ["application/json", "application/problem+json", "text/event-stream", "text/plain", "Application/JSON"];
  for (const contentType of [...kept, "text/html", "image/png", "application/octet-stream", "application/javascript", ""]) {
    const { line, base } = recordResponse("https://chatgpt.com/backend-api/x", 200, contentType, ["body text"]);
    assert.deepEqual(line, { ...base, bytes: 9, ...(kept.includes(contentType) ? { body: "body text" } : {}) }, contentType);
  }
});

test("a response with an HTTP error status, from 400 to 599, has no size and no body, and other statuses have them", () => {
  for (const status of [400, 401, 404, 429, 500, 503, 599]) {
    const { line, base } = recordResponse("https://chatgpt.com/backend-api/me", status, "application/json");
    assert.deepEqual(line, base, String(status));
  }
  for (const status of [101, 204, 304, 399, 600]) {
    const { line, base } = recordResponse("https://chatgpt.com/backend-api/me", status, "application/json");
    assert.deepEqual(line, { ...base, bytes: 0, body: "" }, String(status));
  }
});

test("a response whose body the recorder does not read has no size and no body: another host, a static file and the session request", () => {
  const session = recordResponse("https://chatgpt.com/api/auth/session", 200, "application/json", ['{"accessToken":"fake-access-token"}']);
  assert.deepEqual(session.line, session.base);

  for (const url of ["https://files.example.com/upload/file-1", "https://chatgpt.com/cdn/assets/app.js"]) {
    const { line, base } = recordResponse(url, 200, "text/plain", ["body text"]);
    assert.deepEqual(line, base, url);
  }
});

test("a redirect gives a response line with the 3xx status and the size 0, and the request to the new address is a new request with the same ID", () => {
  const { sink, feed } = recording();
  const first = feed.request("r1", "GET", "/c/new");
  const redirect = feed.redirect("r1", 307);
  const second = feed.request("r1", "GET", "/");
  const status = feed.response("r1", 200, "text/html");
  feed.data("r1", "<html></html>");
  const end = feed.finished("r1");

  assert.deepEqual(sink.lines, [
    { kind: "request", time: first, id: "r1", method: "GET", url: "https://chatgpt.com/c/new" },
    { kind: "response", time: redirect, endTime: redirect, id: "r1", status: 307, contentType: "", bytes: 0 },
    { kind: "request", time: second, id: "r1", method: "GET", url: "https://chatgpt.com/" },
    { kind: "response", time: status, endTime: end, id: "r1", status: 200, contentType: "text/html", bytes: 13 },
  ]);
});

test("a request that fails before its status gives a failed line, and one that fails after its status gives a response line with the error text and the data so far", () => {
  const { sink, feed } = recording();
  feed.request("r1", "GET", "/backend-api/me");
  const reset = feed.failed("r1", "net::ERR_CONNECTION_RESET");
  feed.request("r2", "POST", "/backend-api/f/conversation", "{}");
  const status = feed.response("r2", 200, "text/event-stream");
  feed.data("r2", 'data: {"v":"Once upon"}\n\n');

  const aborted = feed.failed("r2", "net::ERR_ABORTED");

  assert.deepEqual(withoutRequests(sink.lines), [
    { kind: "failed", time: reset, id: "r1", errorText: "net::ERR_CONNECTION_RESET" },
    {
      kind: "response",
      time: status,
      endTime: aborted,
      id: "r2",
      status: 200,
      contentType: "text/event-stream",
      errorText: "net::ERR_ABORTED",
      bytes: 25,
      body: 'data: {"v":"Once upon"}\n\n',
    },
  ]);
});

test("a lost body gives a lost line at once, and the response line of a lost response body has no size and no body", () => {
  const { sink, feed } = recording();
  feed.request("r1", "POST", "/backend-api/f/conversation");
  const lostRequest = feed.lost("r1", "request");
  const answered = feed.response("r1", 200, "application/json");
  feed.data("r1", "{}");
  const answerEnd = feed.finished("r1");
  feed.request("r2", "GET", "/backend-api/me");
  const status = feed.response("r2", 200, "application/json");

  const lostResponse = feed.lost("r2", "response");
  const end = feed.finished("r2");

  assert.deepEqual(withoutRequests(sink.lines), [
    { kind: "lost", time: lostRequest, id: "r1", body: "request" },
    { kind: "response", time: answered, endTime: answerEnd, id: "r1", status: 200, contentType: "application/json", bytes: 2, body: "{}" },
    { kind: "lost", time: lostResponse, id: "r2", body: "response" },
    { kind: "response", time: status, endTime: end, id: "r2", status: 200, contentType: "application/json" },
  ]);
});

test("a frame line comes at once, with the ID of the WebSocket and the text of the frame with its tokens and IDs replaced", () => {
  const { sink, feed } = recording();

  const received = feed.frame("s1", JSON.stringify({ type: "conversation-turn-stream", conversation_id: uuid, token: "fake-resume-token" }));

  assert.deepEqual(sink.lines, [{ kind: "frame", time: received, id: "s1", data: '{"type":"conversation-turn-stream","conversation_id":"<uuid-1>","token":"<secret-1>"}' }]);
});

test("a token or an ID in two pieces of the response body is replaced as one value", () => {
  const pieces = [`{"id":"${uuid.slice(0, 20)}`, `${uuid.slice(20)}","token":"fake-`, 'token-value"}'];

  const { line, base } = recordResponse("https://chatgpt.com/backend-api/me", 200, "application/json", pieces);

  assert.deepEqual(line, { ...base, bytes: pieces.join("").length, body: '{"id":"<uuid-1>","token":"<secret-1>"}' });
});

test("a response body of more than 1 MiB is cut at 1 MiB before a character that does not fit, and the size is of the whole body", () => {
  const cases = [
    { body: `a${"é".repeat(mebibyte / 2)}`, bytes: mebibyte + 1, kept: `a${"é".repeat(mebibyte / 2 - 1)}` },
    { body: `ab${"😀".repeat(mebibyte / 4)}`, bytes: mebibyte + 2, kept: `ab${"😀".repeat(mebibyte / 4 - 1)}` },
  ];
  for (const { body, bytes, kept } of cases) {
    const { line, base } = recordResponse("https://chatgpt.com/backend-api/x", 200, "text/plain", [body]);
    assert.deepEqual(line, { ...base, bytes, truncated: true, body: kept });
  }

  const exact = recordResponse("https://chatgpt.com/backend-api/x", 200, "text/plain", ["x".repeat(mebibyte)]);
  assert.deepEqual(exact.line, { ...exact.base, bytes: mebibyte, body: "x".repeat(mebibyte) });
});

test("the recorder replaces the values before the cut, so a long secret does not make the body too long, and a UUID at the cut leaves no part of it", () => {
  const secret = recordResponse("https://chatgpt.com/backend-api/x", 200, "application/json", [JSON.stringify({ token: "t".repeat(mebibyte) })]);
  assert.deepEqual(secret.line, { ...secret.base, bytes: mebibyte + 12, body: '{"token":"<secret-1>"}' });

  const atCut = recordResponse("https://chatgpt.com/backend-api/x", 200, "text/plain", [`${"x".repeat(mebibyte - 4)} ${uuid}`]);
  assert.deepEqual(atCut.line, { ...atCut.base, bytes: mebibyte + 33, truncated: true, body: `${"x".repeat(mebibyte - 4)} <uu` });
});

test("a request body and a frame of more than 1 MiB are also cut at 1 MiB", () => {
  const { sink, feed } = recording();

  const sent = feed.request("r1", "POST", "/backend-api/f/conversation", "y".repeat(mebibyte + 1));
  const received = feed.frame("s1", "z".repeat(mebibyte + 1));

  assert.deepEqual(sink.lines, [
    { kind: "request", time: sent, id: "r1", method: "POST", url: "https://chatgpt.com/backend-api/f/conversation", truncated: true, body: "y".repeat(mebibyte) },
    { kind: "frame", time: received, id: "s1", truncated: true, data: "z".repeat(mebibyte) },
  ]);
});

test("at a stop for each cause, each open request whose status came gives its response line with the data so far, the stop time and the error text capture stopped, and then a capture-stopped line comes", () => {
  const causes: CaptureStop[] = ["crash", "detach", "enable", "quit"];
  for (const cause of causes) {
    const { sink, feed } = recording();
    feed.request("r1", "POST", "/backend-api/f/conversation", "{}");
    const status = feed.response("r1", 200, "text/event-stream");
    feed.data("r1", 'data: {"v":"Once"}\n\n');
    feed.request("r2", "GET", "/backend-api/me");

    const stop = feed.captureStopped(cause);

    assert.deepEqual(
      withoutRequests(sink.lines),
      [
        { kind: "response", time: status, endTime: stop, id: "r1", status: 200, contentType: "text/event-stream", errorText: "capture stopped", bytes: 20, body: 'data: {"v":"Once"}\n\n' },
        { kind: "capture-stopped", time: stop, cause },
      ],
      cause,
    );
  }
});

test("a stop forgets the open requests, so their later events give no line, and a request after the stop is recorded as usual", () => {
  const { sink, feed } = recording();
  feed.request("r1", "POST", "/backend-api/f/conversation", "{}");
  feed.response("r1", 200, "text/event-stream");
  feed.request("r2", "GET", "/backend-api/me");
  feed.captureStopped("detach");
  const linesAtStop = sink.lines.length;

  feed.data("r1", 'data: {"v":" upon"}\n\n');
  feed.finished("r1");
  feed.response("r2", 200, "application/json");
  feed.failed("r2", "net::ERR_ABORTED");
  const sent = feed.request("r3", "GET", "/backend-api/me");

  assert.deepEqual(sink.lines.slice(linesAtStop), [{ kind: "request", time: sent, id: "r3", method: "GET", url: "https://chatgpt.com/backend-api/me" }]);
});

test("an event of a request that the recorder does not know gives no line, and a request that ends with no status gives no line at its end", () => {
  const { sink, feed } = recording();
  feed.response("r9", 200, "application/json");
  feed.data("r9", "{}");
  feed.lost("r9", "response");
  feed.finished("r9");
  feed.failed("r8", "net::ERR_FAILED");

  const sent = feed.request("r1", "GET", "/backend-api/me");
  feed.finished("r1");

  assert.deepEqual(sink.lines, [{ kind: "request", time: sent, id: "r1", method: "GET", url: "https://chatgpt.com/backend-api/me" }]);
});

test("one recorder gives a value the same placeholder in the addresses, the bodies and the frames, and continues the numbers of the redaction that it gets", () => {
  const redaction = new Redaction();
  assert.equal(redaction.text(otherUuid), "<uuid-1>");
  const { sink, feed } = recording(product, redaction);

  feed.request("r1", "GET", `/backend-api/conversation/${uuid}`);
  feed.response("r1", 200, "application/json");
  feed.data("r1", JSON.stringify({ id: uuid, parent: otherUuid }));
  feed.finished("r1");
  feed.frame("s1", JSON.stringify({ conversation_id: uuid }));

  const texts = sink.lines.map((line) => (line.kind === "request" ? line.url : line.kind === "response" ? line.body : line.kind === "frame" ? line.data : undefined));
  assert.deepEqual(texts, ["https://chatgpt.com/backend-api/conversation/<uuid-2>", '{"id":"<uuid-2>","parent":"<uuid-1>"}', '{"conversation_id":"<uuid-2>"}']);
});

test("an answer through a hand-off, from the fixtures, gives lines with no UUID and no resume token, and the resume token has one placeholder in the answer and in the frames", () => {
  const { sink, feed } = recording();
  const frames = ChatGptFixtures.frames("conversation-handoff.frames.json");

  feed.request("r1", "POST", "/backend-api/f/conversation", ChatGptFixtures.text("conversation-new-chat.request.json"));
  feed.response("r1", 200, "text/event-stream");
  for (const event of ChatGptFixtures.events("conversation-handoff.response.sse")) feed.data("r1", event);
  feed.finished("r1");
  for (const frame of frames) feed.frame("s1", frame);

  assert.deepEqual(
    sink.lines.map((line) => line.kind),
    ["request", "response", ...frames.map(() => "frame")],
  );
  const recorded = JSON.stringify(sink.lines);
  assert.doesNotMatch(recorded, /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|FAKE\.RESUME\.TOKEN/i);
  const answer = sink.lines[1];
  assert.ok(answer?.kind === "response");
  assert.match(answer.body ?? "", /"type":"resume_conversation_token","kind":"topic","token":"<secret-1>"/);
  assert.ok(sink.lines.some((line) => line.kind === "frame" && line.data?.includes(String.raw`\"token\":\"<secret-1>\"`)));
});

test("A redaction removes all of the query and the fragment of a URL inside a body: a JSON key that names a secret only in its query or its fragment loses them, and its value becomes a secret placeholder, in a request, a response and a frame at each depth", () => {
  // The key names a secret only in its query or its fragment. These values are fake.
  const keys: [string, string][] = [
    ["https://example.test/cb?token=privatequery", "https://example.test/cb?<query>"],
    ["https://example.test/cb#password", "https://example.test/cb"],
    ["https://example.test/cb?x-api-key=privatequery", "https://example.test/cb?<query>"],
  ];
  for (const [key, redactedKey] of keys) {
    for (const depth of [0, 1, 2]) {
      let body = JSON.stringify({ [key]: "demo-value" });
      let expected = JSON.stringify({ [redactedKey]: "<secret-1>" });
      for (let level = 0; level < depth; level += 1) [body, expected] = [JSON.stringify({ text: body }), JSON.stringify({ text: expected })];
      const { sink, feed } = recording();

      feed.request("r1", "POST", "/backend-api/x", body);
      feed.response("r1", 200, "application/json");
      feed.data("r1", body);
      feed.finished("r1");
      feed.frame("s1", body);

      const texts = sink.lines.map((line) => (line.kind === "request" || line.kind === "response" ? line.body : line.kind === "frame" ? line.data : undefined));
      assert.deepEqual(texts, [expected, expected, expected], `${key}, depth ${depth}`);
      assert.doesNotMatch(JSON.stringify(sink.lines), /privatequery|password|demo-value/, `${key}, depth ${depth}`);
    }
  }
});

// A product that lists its paths with a body (plan of more AI products, rule 15, ticket T28). All values here are fake.

const listedProduct = new URL("https://product.example");
// The rules of a product that lists "/rpc/Send" with protobuf bodies, and "/api/*/upload" with only the response body, as text.
const listedRules: RecordingRules = {
  pathsWithNoBody: [],
  pathsWithBody: [
    { path: "/rpc/Send", requestBody: "protobuf", responseBody: "protobuf" },
    { path: "/api/*/upload", responseBody: "text" },
  ],
};

/** A recorder of the traffic of a product with these recording rules, the sink of its lines, and a feed of network events to it. */
function listedRecording(rules: RecordingRules = listedRules, redaction?: Redaction) {
  const sink = new RecordingTrafficSink();
  const recorder = new TrafficRecorder(listedProduct, signInHosts, rules, sink, compression, redaction);
  return { recorder, sink, feed: new NetworkEventFeed(recorder, listedProduct.origin) };
}

test("A recording has a body only for the listed paths of the product: the lines of /rpc/Send have the request body and the response body, the lines of /api/org-1/upload have the response body and no request body, and the lines of /api/org-1/account have no body", () => {
  // Given a product that lists the path "/rpc/Send" with protobuf bodies
  // And the product lists the path "/api/*/upload" with only the response body, as text
  const { sink, feed } = listedRecording();

  // When the page sends a request to "/rpc/Send", to "/api/org-1/upload" and to "/api/org-1/account"
  const sent = feed.requestBytes("r1", "POST", "/rpc/Send", ProtobufBytes.message(ProtobufBytes.text(1, "Hello")));
  const answered = feed.response("r1", 200, "application/proto");
  feed.bytes("r1", ProtobufBytes.message(ProtobufBytes.varint(1, 7)));
  const answerEnd = feed.finished("r1");
  const uploaded = feed.request("r2", "POST", "/api/org-1/upload", "the text of the file");
  const uploadAnswered = feed.response("r2", 200, "application/json");
  feed.data("r2", '{"file_name":"notes.txt"}');
  const uploadEnd = feed.finished("r2");
  const account = feed.request("r3", "GET", "/api/org-1/account");
  const accountAnswered = feed.response("r3", 200, "application/json");
  feed.data("r3", '{"name":"Alex"}');
  const accountEnd = feed.finished("r3");

  // Then the lines of "/rpc/Send" have the request body and the response body
  // And the lines of "/api/org-1/upload" have the response body, and no request body
  // And the lines of "/api/org-1/account" have no body
  assert.deepEqual(sink.lines, [
    { kind: "request", time: sent, id: "r1", method: "POST", url: "https://product.example/rpc/Send", bytes: 7, protobuf: { "1": "Hello" } },
    { kind: "response", time: answered, endTime: answerEnd, id: "r1", status: 200, contentType: "application/proto", bytes: 2, protobuf: { "1": 7 } },
    { kind: "request", time: uploaded, id: "r2", method: "POST", url: "https://product.example/api/org-1/upload" },
    { kind: "response", time: uploadAnswered, endTime: uploadEnd, id: "r2", status: 200, contentType: "application/json", bytes: 25, body: '{"file_name":"notes.txt"}' },
    { kind: "request", time: account, id: "r3", method: "GET", url: "https://product.example/api/org-1/account" },
    { kind: "response", time: accountAnswered, endTime: accountEnd, id: "r3", status: 200, contentType: "application/json" },
  ]);
});

test("A protobuf body is recorded as a tree with no token and no ID: the request line has the tree of the message, with a key for each field number, the text, the number, a placeholder in the place of the UUID, and the count 32 in the place of the bytes", () => {
  // Given a product that lists the path "/rpc/Send" with protobuf bodies
  const { sink, feed } = listedRecording();
  const conversationId = "5d1f4c8e-2b7a-4c3e-9f6d-0a1b2c3d4e5f";

  // When the page sends a message with a text, a number, a UUID, a message in a message, and 32 bytes that are not text
  const body = ProtobufBytes.message(
    ProtobufBytes.text(1, "Hello"),
    ProtobufBytes.varint(2, 42),
    ProtobufBytes.text(3, conversationId),
    ProtobufBytes.length(4, ProtobufBytes.message(ProtobufBytes.text(1, "inner"))),
    ProtobufBytes.length(5, new Uint8Array(32).fill(0xff)),
  );
  const sent = feed.requestBytes("r1", "POST", "/rpc/Send", body);

  // Then the request line has the tree of the message, with a key for each field number
  // And the tree has the text and the number
  // And the tree has a placeholder in the place of the UUID
  // And the tree has the count 32 in the place of the bytes
  assert.deepEqual(sink.lines, [
    {
      kind: "request",
      time: sent,
      id: "r1",
      method: "POST",
      url: "https://product.example/rpc/Send",
      bytes: body.length,
      protobuf: { "1": "Hello", "2": 42, "3": "<uuid-1>", "4": { "1": "inner" }, "5": { bytes: 32 } },
    },
  ]);
  assert.doesNotMatch(JSON.stringify(sink.lines), new RegExp(conversationId));
});

test("the recorder reads the bodies of a listed path, as bytes for protobuf bodies, also on a subdomain of the product, and no body of a path that the product does not list", () => {
  const { recorder } = listedRecording();

  for (const url of ["https://product.example/rpc/Send", "https://api.product.example/rpc/Send"]) {
    assert.deepEqual(recorder.reads("POST", url), { requestBody: true, responseBody: true, bytes: true }, url);
  }
  assert.deepEqual(recorder.reads("POST", "https://product.example/api/org-1/upload"), { requestBody: false, responseBody: true });
  for (const path of ["/api/org-1/account", "/rpc/Other", "/rpc/Send/", "/", "/app.js"]) {
    assert.deepEqual(recorder.reads("POST", `https://product.example${path}`), noBody, path);
  }
});

test("a * in a listed path matches one part of a path, and not two parts or an empty part", () => {
  const { recorder } = listedRecording();

  for (const id of ["org-1", "11111111-1111-4111-8111-111111111111", "*"]) {
    assert.deepEqual(recorder.reads("POST", `https://product.example/api/${id}/upload`), { requestBody: false, responseBody: true }, id);
  }
  for (const path of ["/api/a/b/upload", "/api//upload", "/api/upload", "/api/org-1/upload/", "/api/org-1/uploads", "/x/api/org-1/upload"]) {
    assert.deepEqual(recorder.reads("POST", `https://product.example${path}`), noBody, path);
  }
});

test("a listed path on another host, or on the host of the product on another port, gets no body, and a sign-in host gets no line", () => {
  const { recorder } = listedRecording();

  for (const url of ["https://other.example/rpc/Send", "https://product.example:8443/rpc/Send", "https://notproduct.example/api/org-1/upload"]) {
    assert.deepEqual(recorder.reads("POST", url), noBody, url);
  }
  assert.equal(recorder.reads("POST", "https://auth.openai.com/rpc/Send"), undefined);
});

test("a path with no body stays with no body, also when the product lists it with a body", () => {
  const { recorder } = listedRecording({ pathsWithNoBody: ["/rpc/Send"], pathsWithBody: listedRules.pathsWithBody });

  assert.deepEqual(recorder.reads("POST", "https://product.example/rpc/Send"), noBody);
});

test("a product with no list of paths with a body is read as before: each path of the product with both bodies as text, and a static file with only the request body", () => {
  const { recorder } = listedRecording({ pathsWithNoBody: [] });

  assert.deepEqual(recorder.reads("POST", "https://product.example/rpc/Send"), bothBodies);
  assert.deepEqual(recorder.reads("POST", "https://product.example/api/org-1/account"), bothBodies);
  assert.deepEqual(recorder.reads("GET", "https://product.example/app.js"), { requestBody: true, responseBody: false });
});

/** The tree that the request line of "/rpc/Send" has for this body, from a new recorder. */
function treeOf(body: Uint8Array): unknown {
  const { sink, feed } = listedRecording();
  feed.requestBytes("r1", "POST", "/rpc/Send", body);
  const [line] = sink.lines;
  assert.ok(line?.kind === "request");
  return line.protobuf;
}

/** The bytes of a message with field 1, whose value is a message with field 1, and so on, for `levels` messages. The last message has field 1 with these bytes. */
function nestedMessage(levels: number, last: Uint8Array): Uint8Array {
  let bytes = last;
  for (let level = 0; level < levels; level += 1) bytes = ProtobufBytes.message(ProtobufBytes.length(1, bytes));
  return bytes;
}

/** The tree that `nestedMessage()` gives, with the tree `last` for the bytes of the last message. */
function nestedTree(levels: number, last: unknown): unknown {
  let tree = last;
  for (let level = 0; level < levels; level += 1) tree = { "1": tree };
  return tree;
}

test("each form of a tree: a varint, a 32-bit value, a 64-bit value, a text, a message, a value with two readings, a value of 0 bytes and other bytes", () => {
  const body = ProtobufBytes.message(
    ProtobufBytes.varint(1, 150),
    ProtobufBytes.fixed32(2, Uint8Array.of(0x00, 0x00, 0x80, 0x3f)),
    ProtobufBytes.fixed64(3, Uint8Array.of(0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xf0, 0x3f)),
    ProtobufBytes.text(4, "Hello"),
    ProtobufBytes.length(5, ProtobufBytes.message(ProtobufBytes.varint(1, 1))),
    ProtobufBytes.text(6, "en-US"),
    ProtobufBytes.length(7, new Uint8Array(0)),
    ProtobufBytes.length(8, new Uint8Array(32).fill(0xff)),
  );

  assert.deepEqual(treeOf(body), {
    "1": 150,
    "2": { fixed32: "0000803f" },
    "3": { fixed64: "000000000000f03f" },
    "4": "Hello",
    "5": { "1": 1 },
    "6": { text: "en-US", message: { "12": { fixed32: "6e2d5553" } } },
    "7": { bytes: 0 },
    "8": { bytes: 32 },
  });
});

test("a field that occurs more than one time is a list of its values, in the order of the message", () => {
  const body = ProtobufBytes.message(ProtobufBytes.text(1, "first"), ProtobufBytes.varint(2, 5), ProtobufBytes.text(1, "second"), ProtobufBytes.varint(2, 6), ProtobufBytes.varint(3, 7));

  assert.deepEqual(treeOf(body), { "1": ["first", "second"], "2": [5, 6], "3": 7 });
});

test("a varint of more than Number.MAX_SAFE_INTEGER has its exact digits, and a smaller varint is a JSON number", () => {
  const body = ProtobufBytes.message(ProtobufBytes.varint(1, Number.MAX_SAFE_INTEGER), ProtobufBytes.varint(2, 2n ** 53n), ProtobufBytes.varint(3, 2n ** 64n - 1n));

  assert.deepEqual(treeOf(body), { "1": 9_007_199_254_740_991, "2": { varint: "9007199254740992" }, "3": { varint: "18446744073709551615" } });
});

test("a tree has 16 levels of messages or fewer: a message at level 17 is not read as a message", () => {
  const last = ProtobufBytes.message(ProtobufBytes.varint(1, 1));

  assert.deepEqual(treeOf(nestedMessage(15, last)), nestedTree(15, { "1": 1 }));
  // The 17th message is a value of the message at level 16. It is not text, because 08 is a control character.
  assert.deepEqual(treeOf(nestedMessage(16, last)), nestedTree(16, { bytes: 2 }));
  assert.deepEqual(treeOf(nestedMessage(16, new TextEncoder().encode("deep"))), nestedTree(16, "deep"));
});

test("a value with two readings keeps only the text when the message reading would show the bytes of an ID that the redaction finds in the text", () => {
  // These bytes are also a message: field 12 with the 64-bit value of the bytes "1f8fb24-", and more. Each 64-bit value would show 8 bytes of the UUID.
  const uuidText = "a1f8fb24-0557-4616-8893-8aa63d13bd0b";

  const tree = treeOf(ProtobufBytes.message(ProtobufBytes.text(1, uuidText)));

  assert.deepEqual(tree, { "1": "<uuid-1>" });
});

test("a value with two readings keeps only the message when the text reading would show an ID that the redaction finds only in the message", () => {
  // Field 12 of the inner message starts with 62 61: the text "ba", and then the UUID. In this text, the letter before the UUID hides it from the rule of the UUIDs.
  const rest = `${"and more text ".repeat(4)}here`;
  const inner = ProtobufBytes.message(ProtobufBytes.text(12, `5d1f4c8e-2b7a-4c3e-9f6d-0a1b2c3d4e5f ${rest}`));
  assert.deepEqual(inner.subarray(0, 2), Uint8Array.of(0x62, 0x61));

  const tree = treeOf(ProtobufBytes.message(ProtobufBytes.length(1, inner)));

  assert.deepEqual(tree, { "1": { "12": `<uuid-1> ${rest}` } });
});

test("a value with two readings keeps the two readings when the redaction finds the same values in the two", () => {
  // The bytes 0a 24 are the text "\n$". The UUID follows "$", so the redaction finds it in the text and in the message.
  const inner = ProtobufBytes.message(ProtobufBytes.text(1, "5d1f4c8e-2b7a-4c3e-9f6d-0a1b2c3d4e5f"));

  const tree = treeOf(ProtobufBytes.message(ProtobufBytes.length(1, inner)));

  assert.deepEqual(tree, { "1": { text: "\n$<uuid-1>", message: { "1": "<uuid-1>" } } });
});

// A value with two readings keeps a reading only when it shows no value that the rules find in one of the two readings, at
// each place of the value. The value is field 7 of the body. The bytes of this UUID are also a correct message: field 12 with
// the 64-bit value of the bytes "1f8fb24-", and more. So its bytes, after a field, are fields with 64-bit values.
const messageUuid = "a1f8fb24-0557-4616-8893-8aa63d13bd0b";
const messageUuidBytes = new TextEncoder().encode(messageUuid);
// 97 bytes. The tag of field 12 is the byte "b", and the length 97 is the byte "a". After "ba", the rules do not find the UUID.
const uuidAndMore = `${messageUuid} and ${"x".repeat(56)}`;

/** The tree of a body whose field 7 is a value with a length: these parts, one after the other. */
function treeOfField7(...parts: readonly Uint8Array[]): unknown {
  return treeOf(ProtobufBytes.message(ProtobufBytes.length(7, ProtobufBytes.message(...parts))));
}

test("a value with two readings keeps only the message when the text reading shows an ID after the bytes of a tag, also when the rules find the same ID before", () => {
  const tree = treeOfField7(ProtobufBytes.text(1, messageUuid), ProtobufBytes.varint(4, 32), ProtobufBytes.text(12, uuidAndMore));

  assert.deepEqual(tree, { "7": { "1": "<uuid-1>", "4": 32, "12": `<uuid-1> and ${"x".repeat(56)}` } });
});

test("a value with two readings keeps only the text when the message reading shows the bytes of an ID that the rules find in a text of the message, also in capital letters", () => {
  // The bytes 20 20 are the text "  ", and field 4 with the varint 32. The UUID in capital letters is also a correct message.
  const upperUuid = messageUuid.toUpperCase();
  const tree = treeOfField7(ProtobufBytes.text(1, messageUuid), ProtobufBytes.varint(4, 32), messageUuidBytes);
  const upperTree = treeOfField7(ProtobufBytes.text(1, upperUuid), ProtobufBytes.varint(4, 32), new TextEncoder().encode(upperUuid));

  assert.deepEqual(tree, { "7": "\n$<uuid-1>  <uuid-1>" });
  assert.deepEqual(upperTree, { "7": "\n$<uuid-1>  <uuid-1>" });
});

test("a value with two readings has only the count of its bytes when each reading shows an ID, also when the two readings show it the same number of times", () => {
  const once = treeOfField7(ProtobufBytes.text(12, uuidAndMore), ProtobufBytes.varint(4, 32), messageUuidBytes);
  const twice = treeOfField7(ProtobufBytes.text(1, messageUuid), ProtobufBytes.varint(4, 32), messageUuidBytes, ProtobufBytes.varint(4, 32), ProtobufBytes.text(12, uuidAndMore));

  assert.deepEqual(once, { "7": { bytes: 137 } });
  assert.deepEqual(twice, { "7": { bytes: 177 } });
});

test("a value with two readings keeps only the message when the text reading shows an ID before the bytes of a tag", () => {
  // The bytes 32 24 are the text "2$", and the tag and the length of field 6. The rules do not find a UUID before a digit.
  const tree = treeOfField7(ProtobufBytes.text(1, messageUuid), ProtobufBytes.text(6, messageUuid));

  assert.deepEqual(tree, { "7": { "1": "<uuid-1>", "6": "<uuid-1>" } });
});

// 40 bytes: a query with no address before it. Its length is the byte "(".
const lonelyQuery = `?k=two ${"and more words".padEnd(33, ".")}`;

test("a value with two readings keeps a reading only when the rules remove in it each query that they remove in the other reading", () => {
  // In the text reading, the address of the second query goes on across the tag "*" and the length "(" of field 5.
  const twoQueries = treeOfField7(ProtobufBytes.text(1, "https://h.test/a?k=one https://h.test/b"), ProtobufBytes.text(5, lonelyQuery));
  const oneQuery = treeOfField7(ProtobufBytes.text(1, "https://h.test/a?k=one and some words"));

  assert.deepEqual(twoQueries, { "7": `\n'https://h.test/a?<query> https://h.test/b*(?<query> ${lonelyQuery.slice(7)}` });
  assert.deepEqual(oneQuery, { "7": { text: "\n%https://h.test/a?<query> and some words", message: { "1": "https://h.test/a?<query> and some words" } } });
});

/**
 * The request line of "/rpc/Send" for a body whose field 7 is these parts, from a new recorder, as the JSON text of a
 * line of the file. The text is valid JSON, and it gives the line again.
 */
function recordedField7(...parts: readonly Uint8Array[]): string {
  return recordedBody(ProtobufBytes.message(ProtobufBytes.length(7, ProtobufBytes.message(...parts))));
}

/** The request line of "/rpc/Send" for this body, from a new recorder, as the JSON text of a line of the file. The text is valid JSON, and it gives the line again. */
function recordedBody(body: Uint8Array): string {
  const { sink, feed } = listedRecording();
  feed.requestBytes("r1", "POST", "/rpc/Send", body);
  const [line] = sink.lines;
  assert.ok(line?.kind === "request");
  const recorded = JSON.stringify(line);
  assert.deepEqual(JSON.parse(recorded), line);
  return recorded;
}

// 40 bytes: a fragment with a fake private value and no address before it. Its length is the byte "(".
const lonelyFragment = `#fragmentprivate ${"and more words".padEnd(23, ".")}`;

test("A redaction removes all of the query and the fragment of a URL inside a body: a value with two readings keeps no reading that shows a fragment that the rules remove in the other reading", () => {
  // In the text reading, the address of the fragment goes on across the tag "*" and the length "(" of field 5.
  const recorded = recordedField7(ProtobufBytes.text(1, "https://h.test/a?k=one https://h.test/b"), ProtobufBytes.text(5, lonelyFragment));

  assert.equal(recorded.includes("fragmentprivate"), false, recorded);
  assert.deepEqual((JSON.parse(recorded) as { protobuf: unknown }).protobuf, { "7": `\n'https://h.test/a?<query> https://h.test/b*(${lonelyFragment.slice(16)}` });
});

test("A redaction removes all of the query and the fragment of a URL inside a body: a value with two readings keeps no reading that shows a part of a query or a fragment that the rules remove across two fields in the other reading", () => {
  // 40 bytes, with the length "(". In the text reading, the query or the fragment of field 1 goes on across the tag "*" and
  // the length "(" of field 5, into "privatetwo". In the message reading, the rules remove only the end of field 1.
  const rest = "privatetwo and more words".padEnd(40, ".");
  for (const sign of ["#", "?"]) {
    // 37 bytes: the length "%".
    const start = `https://h.test/a/b/c/d/e/f${sign}privateone`;

    const recorded = recordedField7(ProtobufBytes.text(1, start), ProtobufBytes.text(5, rest));

    assert.deepEqual(["privateone", "privatetwo"].filter((part) => recorded.includes(part)), [], recorded);
    const query = sign === "?" ? "?<query>" : "";
    assert.deepEqual((JSON.parse(recorded) as { protobuf: unknown }).protobuf, { "7": `\n%https://h.test/a/b/c/d/e/f${query}${rest.slice(10)}` }, sign);
  }
});

test("A redaction removes all of the query and the fragment of a URL inside a body: a value with two readings keeps no reading that shows a query or a fragment that the rules remove at another place of the value", () => {
  // Field 1 has 46 bytes, with the length ".". In the text reading, the address of field 1 goes on across the tag "*" and the
  // length "(" of field 5, so the rules remove the same query or fragment two times. In the message reading, they remove it
  // only in field 1.
  for (const sign of ["?", "#"]) {
    const part = `${sign}k=privateone`;
    const rest = `${part} and more words`.padEnd(40, ".");

    const recorded = recordedField7(ProtobufBytes.text(1, `https://h.test/a${part} https://h.test/b`), ProtobufBytes.text(5, rest));

    assert.equal(recorded.includes("privateone"), false, recorded);
    const query = sign === "?" ? "?<query>" : "";
    assert.deepEqual((JSON.parse(recorded) as { protobuf: unknown }).protobuf, { "7": `\n.https://h.test/a${query} https://h.test/b*(${query}${rest.slice(part.length)}` }, sign);
  }
});

test("A redaction removes all of the query and the fragment of a URL inside a body: a value with two readings keeps no reading that does not hide each byte that the rules remove in a query or a fragment in the other reading, also when another URL has the same query or fragment", () => {
  // Field 1 has 77 bytes, with the length "M". In the text reading, the query or the fragment of its second URL goes on across
  // the tag "*" and the length "(" of field 5, into "privatetwo". The first URL has the same query or fragment, so the message
  // reading removes the same text, but at other bytes. The rest of field 5 is 40 bytes, with the length "(".
  const rest = "privatetwo and more words".padEnd(40, ".");
  for (const sign of ["?", "#"]) {
    const start = `https://h.test/a${sign}privateone*(privatetwo https://h.test/a/b/c/d/e/f${sign}privateone`;
    const message = ProtobufBytes.message(ProtobufBytes.length(7, ProtobufBytes.message(ProtobufBytes.text(1, start), ProtobufBytes.text(5, rest))));
    const query = sign === "?" ? "?<query>" : "";
    const tree = { "7": `\nMhttps://h.test/a${query} https://h.test/a/b/c/d/e/f${query}${rest.slice(10)}` };

    // The message, a frame, and a compressed frame with each compression.
    const bodies: [Uint8Array, unknown][] = [
      [message, tree],
      [ProtobufBytes.frame(0, message), tree],
      ...ConnectCompressions.all.map(({ name, compress }): [Uint8Array, unknown] => [ProtobufBytes.frame(1, compress(message)), { compressed: name, message: tree }]),
    ];

    for (const [body, expected] of bodies) {
      const recorded = recordedBody(body);

      assert.deepEqual(["privateone", "privatetwo"].filter((part) => recorded.includes(part)), [], recorded);
      assert.deepEqual((JSON.parse(recorded) as { protobuf: unknown }).protobuf, expected, sign);
    }
  }
});

test("A redaction removes all of the query and the fragment of a URL inside a body: a value with two readings keeps the two readings when they hide the same bytes, also after characters of more than one byte, a quote, a backslash and a tab", () => {
  // Field 1 has 36 bytes, with the length "$": "é" has 2 bytes, and the emoji has 4. The tag of field 4 is a quote, and field 4
  // has 44 bytes, with the length ",". The two readings remove the query of field 4 at the same bytes of the value.
  const first = 'café 😀 "quoted" and more words..';
  const second = "back\\slash\ttab https://h.test/a?k=privateone";
  const redactedSecond = "back\\slash\ttab https://h.test/a?<query>";

  const recorded = recordedField7(ProtobufBytes.text(1, first), ProtobufBytes.text(4, second));

  assert.equal(recorded.includes("privateone"), false, recorded);
  assert.deepEqual((JSON.parse(recorded) as { protobuf: unknown }).protobuf, { "7": { text: `\n$${first}",${redactedSecond}`, message: { "1": first, "4": redactedSecond } } });
});

test("a value that has only the count of its bytes hides all of its bytes, so the outer message can still stay", () => {
  // 119 bytes. The text reading shows the UUID after "b0". In it, the address goes on across the tag "*" and the length "!" of
  // field 5, so it removes a query that the message reading does not remove.
  const inner = ProtobufBytes.message(ProtobufBytes.text(12, `${messageUuid} ${"x".repeat(11)}`), ProtobufBytes.text(13, "and then https://h.test/bb/cc/dd"), ProtobufBytes.text(5, lonelyQuery.slice(0, 33)));
  assert.equal(inner.length, 119);

  const tree = treeOfField7(ProtobufBytes.length(1, inner));

  assert.deepEqual(tree, { "7": { "1": { bytes: 119 } } });
});

test("a value with two readings keeps only the message when the text reading shows an email with %40 that the rules find with @ in the message", () => {
  // The digit "2", the tag of field 6, ends the domain in the text reading, so the rules do not find the email there.
  const tree = treeOfField7(ProtobufBytes.text(1, "please contact bob%40example.com"), ProtobufBytes.text(6, lonelyQuery));

  assert.deepEqual(tree, { "7": { "1": "please contact <email-1>", "6": lonelyQuery } });
});

test("a value with two readings keeps the two readings when the rules find a secret of only a backslash, which they give as an empty value", () => {
  // The value of the key is one escaped backslash. The rules give a secret with no backslash, so they give the empty text.
  const filler = " and some more filler words here";

  const tree = treeOfField7(ProtobufBytes.text(1, String.raw`{"token":"\\"}` + filler));

  assert.deepEqual(tree, { "7": { text: `\n.{"token":"<secret-1>"}${filler}`, message: { "1": `{"token":"<secret-1>"}${filler}` } } });
});

test("a value with two readings in a value with two readings can have only the count of its bytes, and the outer message still stays", () => {
  // 86 bytes: field 12 with a text of 48 bytes, "b0" and then the UUID, and the bytes of the UUID after "x". The rules find the UUID
  // only in the text of field 12, and each reading of the inner value shows it. The text reading of the outer value shows the UUID
  // after "x" too. The outer message shows the tag and the length of field 1, and nothing of the inner value.
  const inner = ProtobufBytes.message(ProtobufBytes.text(12, `${messageUuid} ${"x".repeat(11)}`), messageUuidBytes);
  assert.equal(inner.length, 86);

  const tree = treeOfField7(ProtobufBytes.length(1, inner));

  assert.deepEqual(tree, { "7": { "1": { bytes: 86 } } });
});

test("a value with two readings keeps only the text when the rules find a long string in the text across a tag", () => {
  // The tag "Z" and the length "0" of field 11 join the end of field 1 and the start of field 11 in one string of 34 characters.
  const start = `filler words go ${"Ab3kEm5nPq7rSt9uVw2xYz4gHj"}`;
  const end = `Kw4zQ8 ${"and some more words in the filler".padEnd(41, ".")}`;
  assert.deepEqual([start.length, end.length], [42, 48]);

  const tree = treeOfField7(ProtobufBytes.text(1, start), ProtobufBytes.text(11, end));

  assert.deepEqual(tree, { "7": `\n*filler words go <secret-1> ${"and some more words in the filler".padEnd(41, ".")}` });
});

// 19 digits, as an ID can be. In a JSON string of a text body, rule 8 of the redaction gives them a placeholder.
const digits = "1234567890123456789";

test("a text of a tree with only 19 digits gets a placeholder, as in a JSON string of a text body", () => {
  assert.deepEqual(treeOf(ProtobufBytes.message(ProtobufBytes.text(1, digits))), { "1": "<hex-1>" });
});

test("a text of a tree that ends in a colon and 19 digits gets a placeholder in the place of the digits", () => {
  assert.deepEqual(treeOf(ProtobufBytes.message(ProtobufBytes.text(1, `user:${digits}`))), { "1": "user:<hex-1>" });
});

test("the same digits in a JSON string of a text body and in a tree of another request get the same placeholder", () => {
  const { sink, feed } = listedRecording({
    pathsWithNoBody: [],
    pathsWithBody: [
      { path: "/api/settings", requestBody: "text" },
      { path: "/rpc/Send", requestBody: "protobuf", responseBody: "protobuf" },
    ],
  });

  feed.request("r1", "POST", "/api/settings", JSON.stringify({ id: digits }));
  feed.requestBytes("r2", "POST", "/rpc/Send", ProtobufBytes.message(ProtobufBytes.text(1, digits)));

  assert.deepEqual(
    sink.lines.map((line) => (line.kind === "request" ? (line.body ?? line.protobuf) : line.kind)),
    ['{"id":"<hex-1>"}', { "1": "<hex-1>" }],
  );
});

test("a text of a tree keeps a quote, a backslash, a line end, a letter that is not ASCII and an emoji", () => {
  const text = 'Say "hi" \\ to\nJosé 🙂';

  assert.deepEqual(treeOf(ProtobufBytes.message(ProtobufBytes.text(1, text))), { "1": text });
});

test("a value of 18 digits that is also a message keeps only the text, with a placeholder, because the message reading would show the digits", () => {
  // The byte "1" is field 6 with a 64-bit value. Thus "123456789" two times is a message with the 64-bit values "23456789" and "23456789".
  assert.deepEqual(treeOf(ProtobufBytes.message(ProtobufBytes.text(1, "123456789123456789"))), { "1": "<hex-1>" });
});

/**
 * The response line of an event stream on "/rpc/Send", whose body comes in
 * these pieces, and the fields of that line before its body.
 */
function streamLine(pieces: readonly Uint8Array[]) {
  const { sink, feed } = listedRecording();
  feed.requestBytes("r1", "POST", "/rpc/Send");
  const time = feed.response("r1", 200, "text/event-stream");
  for (const piece of pieces) feed.bytes("r1", piece);
  const endTime = feed.finished("r1");
  return { line: sink.lines[1], head: { kind: "response", time, endTime, id: "r1", status: 200, contentType: "text/event-stream" } };
}

/** The data lines of an event stream, one event for each piece of data. */
function eventStream(...data: readonly string[]): string {
  return data.map((each) => `data: ${each}\n\n`).join("");
}

/** The bytes of the text, in pieces of at most `size` bytes, as the tap can give them. */
function piecesOf(text: string, size: number): Uint8Array[] {
  const bytes = new TextEncoder().encode(text);
  const pieces: Uint8Array[] = [];
  for (let start = 0; start < bytes.length; start += size) pieces.push(bytes.subarray(start, start + size));
  return pieces;
}

test("a request body that is a frame has the tree of the message of the frame", () => {
  const body = ProtobufBytes.frame(0, ProtobufBytes.message(ProtobufBytes.text(1, uuid), ProtobufBytes.varint(2, 3)));

  assert.deepEqual(treeOf(body), { "1": "<uuid-1>", "2": 3 });
});

test("a response of application/proto in two pieces is one message, and a response of application/proto that is a frame has the tree of its message", () => {
  const message = ProtobufBytes.message(ProtobufBytes.text(1, "Hello"), ProtobufBytes.varint(2, 300));
  for (const body of [message, ProtobufBytes.frame(0, message)]) {
    const { sink, feed } = listedRecording();
    feed.requestBytes("r1", "POST", "/rpc/Send");
    const status = feed.response("r1", 200, "application/proto");
    feed.bytes("r1", body.subarray(0, 4));
    feed.bytes("r1", body.subarray(4));
    const end = feed.finished("r1");

    assert.deepEqual(sink.lines[1], { kind: "response", time: status, endTime: end, id: "r1", status: 200, contentType: "application/proto", bytes: body.length, protobuf: { "1": "Hello", "2": 300 } });
  }
});

test("an event stream in which each data is base64 of a frame has the list of the trees, in the order of the events, and the same ID in two events has the same placeholder", () => {
  const events = [
    ProtobufBytes.message(ProtobufBytes.text(1, uuid), ProtobufBytes.text(2, "Once")),
    ProtobufBytes.message(ProtobufBytes.text(1, uuid), ProtobufBytes.text(2, " upon")),
    ProtobufBytes.message(ProtobufBytes.text(1, otherUuid), ProtobufBytes.varint(3, 1)),
  ];
  const stream = eventStream(...events.map((message) => ProtobufBytes.base64(ProtobufBytes.frame(0, message))));
  // Pieces of 7 bytes: an event, a line and a character of base64 can end in the next piece.
  const { line, head } = streamLine(piecesOf(stream, 7));

  assert.deepEqual(line, {
    ...head,
    bytes: stream.length,
    protobuf: [
      { "1": "<uuid-1>", "2": "Once" },
      { "1": "<uuid-1>", "2": " upon" },
      { "1": "<uuid-2>", "3": 1 },
    ],
  });
});

test("a response of JSON on a path with protobuf bodies is recorded as text, as before", () => {
  const { sink, feed } = listedRecording();
  feed.requestBytes("r1", "POST", "/rpc/Send");
  const status = feed.response("r1", 401, "application/json");
  const end = feed.finished("r1");
  feed.requestBytes("r2", "POST", "/rpc/Send");
  const okStatus = feed.response("r2", 200, "application/json");
  const json = `{"error":"café","conversation":"${uuid}"}`;
  for (const piece of piecesOf(json, 5)) feed.bytes("r2", piece);
  const okEnd = feed.finished("r2");

  assert.deepEqual(withoutRequests(sink.lines), [
    { kind: "response", time: status, endTime: end, id: "r1", status: 401, contentType: "application/json" },
    { kind: "response", time: okStatus, endTime: okEnd, id: "r2", status: 200, contentType: "application/json", bytes: new TextEncoder().encode(json).length, body: '{"error":"café","conversation":"<uuid-1>"}' },
  ]);
});

/** The protobuf field of the response line of an event stream with these data, on "/rpc/Send". */
function streamTrees(...data: readonly string[]): unknown {
  const { line } = streamLine([new TextEncoder().encode(eventStream(...data))]);
  assert.ok(line?.kind === "response");
  return line.protobuf;
}

test("each event of a stream that the recorder cannot read stays in its place in the list, with the cause and the count of the bytes that the recorder did not read", () => {
  const hello = ProtobufBytes.message(ProtobufBytes.text(1, "Hello"));
  const compressed = Uint8Array.of(0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00);
  const notAMessage = Uint8Array.of(0x0b, 0x01, 0x02);
  const trailers = new TextEncoder().encode("{}");
  const base64 = (bytes: Uint8Array): string => ProtobufBytes.base64(bytes);

  const trees = streamTrees(
    base64(ProtobufBytes.frame(0, hello)),
    base64(ProtobufBytes.frame(1, compressed)),
    "not base64!",
    base64(ProtobufBytes.frame(0, notAMessage)),
    base64(ProtobufBytes.frame(0, ProtobufBytes.message(ProtobufBytes.varint(2, 9)))),
    base64(Uint8Array.of(0x00, 0x00, 0x00, 0x00, 0x09, 0x08)),
    base64(ProtobufBytes.frame(2, trailers)),
  );

  assert.deepEqual(trees, [
    { "1": "Hello" },
    { unread: "compression: bytes not gzip, zstd or br", bytes: 6 },
    { unread: "not base64", bytes: 11 },
    { unread: "frame message: wire type not 0, 1, 2 or 5", bytes: 3 },
    { "2": 9 },
    { unread: "frame length not the count of its bytes", bytes: 6 },
    { unread: "frame flag 2", bytes: 2 },
  ]);
});

test("a body of one message or one frame that the recorder cannot read has the size of the body and the cause in unread, and no part of the body", () => {
  const cases: readonly { readonly name: string; readonly body: Uint8Array; readonly unread: string }[] = [
    { name: "not a message and not a frame", body: Uint8Array.of(0x0b, 0x01, 0x02), unread: "not a message (wire type not 0, 1, 2 or 5) and not a frame (frame shorter than 5 bytes)" },
    { name: "a frame with the flag 1 whose message has none of the three compressions", body: ProtobufBytes.frame(1, Uint8Array.of(0x1f, 0x8b, 0x08)), unread: "compression: bytes not gzip, zstd or br" },
    { name: "a frame whose message is not correct", body: ProtobufBytes.frame(0, Uint8Array.of(0x0b, 0x01)), unread: "frame message: wire type not 0, 1, 2 or 5" },
    { name: "a tree of more than 1 MiB", body: ProtobufBytes.message(ProtobufBytes.text(1, "x".repeat(mebibyte))), unread: "tree larger than 1 MiB" },
  ];
  for (const { name, body, unread } of cases) {
    const { sink, feed } = listedRecording();
    const sent = feed.requestBytes("r1", "POST", "/rpc/Send", body);
    const status = feed.response("r1", 200, "application/proto");
    feed.bytes("r1", body);
    const end = feed.finished("r1");

    assert.deepEqual(
      sink.lines,
      [
        { kind: "request", time: sent, id: "r1", method: "POST", url: "https://product.example/rpc/Send", bytes: body.length, unread },
        { kind: "response", time: status, endTime: end, id: "r1", status: 200, contentType: "application/proto", bytes: body.length, unread },
      ],
      name,
    );
  }
});

test("a stream of more than 1 MiB keeps the trees that fit, in their order, and has truncated", () => {
  const event = (text: string): string => ProtobufBytes.base64(ProtobufBytes.frame(0, ProtobufBytes.message(ProtobufBytes.text(1, text))));
  const half = "y".repeat(mebibyte / 2);

  const stream = eventStream(event("first"), event(half), event(half), event("last"));
  const { line, head } = streamLine([new TextEncoder().encode(stream)]);

  assert.deepEqual(line, {
    ...head,
    bytes: stream.length,
    truncated: true,
    protobuf: [{ "1": "first" }, { "1": half }],
  });
});

test("for a product that lists its paths, the line of a WebSocket frame has only the size of the frame in UTF-8 bytes, and no part of its text", () => {
  const { sink, feed } = listedRecording();
  const text = JSON.stringify({ name: "Test Person", conversation_id: otherUuid, city: "Zürich" });

  const received = feed.frame("s1", text);
  feed.requestBytes("r1", "POST", "/rpc/Send", ProtobufBytes.message(ProtobufBytes.text(1, uuid)));

  assert.deepEqual(sink.lines[0], { kind: "frame", time: received, id: "s1", bytes: new TextEncoder().encode(text).length });
  const recording = JSON.stringify(sink.lines);
  assert.deepEqual(
    ["Test Person", otherUuid, "Zürich"].filter((part) => recording.includes(part)),
    [],
  );
  // The text of the frame did not go to the redaction, so the UUID of the next line gets the first number.
  assert.deepEqual(sink.lines[1]?.kind === "request" ? sink.lines[1].protobuf : undefined, { "1": "<uuid-1>" });
});

// A compressed message of a frame (plan of more AI products, rule 15, ticket T29). The test compresses each message with
// node:zlib. All values here are fake.

// The rules of a product that lists "/rpc/Stream" with protobuf bodies.
const streamRules: RecordingRules = { pathsWithNoBody: [], pathsWithBody: [{ path: "/rpc/Stream", requestBody: "protobuf", responseBody: "protobuf" }] };

test("A compressed message of a stream is recorded as a tree: the response line has the tree of each of the two messages, in the order of the events, the tree of the second message names the compression gzip, and it has a placeholder in the place of a UUID", () => {
  // Given a product that lists the path "/rpc/Stream" with protobuf bodies
  const { sink, feed } = listedRecording(streamRules);

  // When the page gets a stream with two events: a frame with the flag 0, and a frame with the flag 1 whose message has gzip
  const first = ProtobufBytes.message(ProtobufBytes.text(1, "Once"), ProtobufBytes.varint(2, 1));
  const second = ProtobufBytes.message(ProtobufBytes.text(1, uuid), ProtobufBytes.text(2, " upon a time"));
  const stream = eventStream(ProtobufBytes.base64(ProtobufBytes.frame(0, first)), ProtobufBytes.base64(ProtobufBytes.frame(1, gzipSync(second))));
  feed.requestBytes("r1", "POST", "/rpc/Stream");
  const time = feed.response("r1", 200, "text/event-stream");
  feed.bytes("r1", new TextEncoder().encode(stream));
  const endTime = feed.finished("r1");

  // Then the response line has the tree of each of the two messages, in the order of the events
  // And the tree of the second message names the compression "gzip"
  // And the tree of the second message has a placeholder in the place of a UUID
  assert.deepEqual(sink.lines[1], {
    kind: "response",
    time,
    endTime,
    id: "r1",
    status: 200,
    contentType: "text/event-stream",
    bytes: stream.length,
    protobuf: [
      { "1": "Once", "2": 1 },
      { compressed: "gzip", message: { "1": "<uuid-1>", "2": " upon a time" } },
    ],
  });
  assert.doesNotMatch(JSON.stringify(sink.lines), new RegExp(uuid));
});

/** The data of an event: base64 of a frame with this flag and these bytes of a message. */
function eventData(flag: number, message: Uint8Array): string {
  return ProtobufBytes.base64(ProtobufBytes.frame(flag, message));
}

/** The response line of an event stream with these data, on "/rpc/Stream". */
function compressedStreamLine(...data: readonly string[]): ResponseLine {
  const { sink, feed } = listedRecording(streamRules);
  feed.requestBytes("r1", "POST", "/rpc/Stream");
  feed.response("r1", 200, "text/event-stream");
  feed.bytes("r1", new TextEncoder().encode(eventStream(...data)));
  feed.finished("r1");
  const line = sink.lines[1];
  assert.ok(line?.kind === "response");
  return line;
}

test("a compressed message of a stream is recorded as a tree with each of the three compressions, and the tree names the compression: gzip, zstd or br", () => {
  const first = ProtobufBytes.message(ProtobufBytes.text(1, "Once"));
  const second = ProtobufBytes.message(ProtobufBytes.text(1, uuid), ProtobufBytes.text(2, " upon a time"));
  for (const { name, compress } of ConnectCompressions.all) {
    const { protobuf } = compressedStreamLine(eventData(0, first), eventData(1, compress(second)));

    assert.deepEqual(protobuf, [{ "1": "Once" }, { compressed: name, message: { "1": "<uuid-1>", "2": " upon a time" } }], name);
  }
});

test("a request body and a response of application/proto that are one frame with the flag 1 have the form of a compressed message in their lines", () => {
  const message = ProtobufBytes.message(ProtobufBytes.text(1, uuid), ProtobufBytes.varint(2, 3));
  for (const { name, compress } of ConnectCompressions.all) {
    const body = ProtobufBytes.frame(1, compress(message));
    const { sink, feed } = listedRecording(streamRules);
    const sent = feed.requestBytes("r1", "POST", "/rpc/Stream", body);
    const status = feed.response("r1", 200, "application/proto");
    feed.bytes("r1", body);
    const end = feed.finished("r1");

    const tree = { compressed: name, message: { "1": "<uuid-1>", "2": 3 } };
    assert.deepEqual(
      sink.lines,
      [
        { kind: "request", time: sent, id: "r1", method: "POST", url: "https://product.example/rpc/Stream", bytes: body.length, protobuf: tree },
        { kind: "response", time: status, endTime: end, id: "r1", status: 200, contentType: "application/proto", bytes: body.length, protobuf: tree },
      ],
      name,
    );
  }
});

test("the same ID in a compressed message and in a message with no compression gets the same placeholder, in a stream and in a request body", () => {
  const { sink, feed } = listedRecording(streamRules);
  feed.requestBytes("r1", "POST", "/rpc/Stream", ProtobufBytes.frame(0, ProtobufBytes.message(ProtobufBytes.text(1, uuid))));
  feed.response("r1", 200, "text/event-stream");
  const stream = eventStream(
    eventData(0, ProtobufBytes.message(ProtobufBytes.text(1, otherUuid))),
    eventData(1, zstdCompressSync(ProtobufBytes.message(ProtobufBytes.text(1, uuid), ProtobufBytes.text(2, otherUuid)))),
  );
  feed.bytes("r1", new TextEncoder().encode(stream));
  feed.finished("r1");

  assert.deepEqual(
    sink.lines.map((line) => (line.kind === "request" || line.kind === "response" ? line.protobuf : line.kind)),
    [{ "1": "<uuid-1>" }, [{ "1": "<uuid-2>" }, { compressed: "zstd", message: { "1": "<uuid-1>", "2": "<uuid-2>" } }]],
  );
});

test("each event that the recorder still cannot read stays in its place in the list, with the cause and its size: three frames with the flag 1, and frames with the flags 2, 3 and 5", () => {
  const hello = ProtobufBytes.message(ProtobufBytes.text(1, "Hello"));
  const noCompression = Uint8Array.of(0x0a, 0x05, 0x48, 0x65, 0x6c, 0x6c, 0x6f);
  const tooLarge = gzipSync(new Uint8Array(4 * mebibyte + 1));
  const notAMessage = gzipSync(Uint8Array.of(0x0b, 0x01, 0x02));
  const trailers = new TextEncoder().encode("{}");
  const compressedTrailers = gzipSync(trailers);

  const { protobuf } = compressedStreamLine(
    eventData(1, noCompression),
    eventData(1, tooLarge),
    eventData(1, notAMessage),
    eventData(0, hello),
    eventData(5, gzipSync(hello)),
    eventData(2, trailers),
    eventData(3, compressedTrailers),
  );

  assert.deepEqual(protobuf, [
    { unread: "compression: bytes not gzip, zstd or br", bytes: noCompression.length },
    { unread: "compression: message larger than 4 MiB", bytes: tooLarge.length },
    { unread: "gzip message: wire type not 0, 1, 2 or 5", bytes: notAMessage.length },
    { "1": "Hello" },
    { unread: "frame flag 5", bytes: gzipSync(hello).length },
    { unread: "frame flag 2", bytes: 2 },
    { unread: "frame flag 3", bytes: compressedTrailers.length },
  ]);
});

test("the limits of 1 MiB apply to the tree of a compressed message: a body whose tree has more than 1 MiB, and a stream of more than 1 MiB", () => {
  const large = ProtobufBytes.frame(1, gzipSync(ProtobufBytes.message(ProtobufBytes.text(1, "x".repeat(mebibyte)))));
  const { sink, feed } = listedRecording(streamRules);
  const sent = feed.requestBytes("r1", "POST", "/rpc/Stream", large);
  assert.deepEqual(sink.lines, [{ kind: "request", time: sent, id: "r1", method: "POST", url: "https://product.example/rpc/Stream", bytes: large.length, unread: "tree larger than 1 MiB" }]);

  // The second half does not fit, so the line keeps the first two trees.
  const half = "y".repeat(mebibyte / 2);
  const events = ["first", half, half, "last"].map((text) => eventData(1, gzipSync(ProtobufBytes.message(ProtobufBytes.text(1, text)))));
  const { truncated, protobuf } = compressedStreamLine(...events);
  assert.equal(truncated, true);
  assert.deepEqual(protobuf, [
    { compressed: "gzip", message: { "1": "first" } },
    { compressed: "gzip", message: { "1": half } },
  ]);
});

// A response of the type application/connect+proto (plan of more AI products, rule 15, ticket T40): its body is the
// bytes of the frames, one after the other, with no base64 and no event. All values here are fake.

test("A response of the type application/connect+proto is recorded as a list of trees: the response line has the tree of each of the two messages, in the order of the frames, the tree of the second message names the compression gzip, and the third frame is in its place in the list, as a frame that the recorder did not read", () => {
  // Given a product that lists the path "/rpc/Stream" with protobuf bodies
  const { sink, feed } = listedRecording(streamRules);

  // When the page gets a response of the type "application/connect+proto" with three frames: a message, a message with gzip, and a frame that ends the stream
  const message = ProtobufBytes.message(ProtobufBytes.varint(1, 4), ProtobufBytes.text(2, "Hello"));
  const compressed = gzipSync(ProtobufBytes.message(ProtobufBytes.text(2, " world"), ProtobufBytes.text(3, uuid)));
  const body = ProtobufBytes.frames(ProtobufBytes.frame(0, message), ProtobufBytes.frame(1, compressed), ProtobufBytes.frame(2, new TextEncoder().encode("{}")));
  feed.requestBytes("r1", "POST", "/rpc/Stream");
  const time = feed.response("r1", 200, "application/connect+proto");
  feed.bytes("r1", body);
  const endTime = feed.finished("r1");

  // Then the response line has the tree of each of the two messages, in the order of the frames
  // And the tree of the second message names the compression "gzip"
  // And the third frame is in its place in the list, as a frame that the recorder did not read
  assert.deepEqual(sink.lines[1], {
    kind: "response",
    time,
    endTime,
    id: "r1",
    status: 200,
    contentType: "application/connect+proto",
    bytes: body.length,
    protobuf: [
      { "1": 4, "2": "Hello" },
      { compressed: "gzip", message: { "2": " world", "3": "<uuid-1>" } },
      { unread: "frame flag 2", bytes: 2 },
    ],
  });
  assert.doesNotMatch(JSON.stringify(sink.lines), new RegExp(uuid));
});

/** The response line of a response of the type application/connect+proto on "/rpc/Stream", whose body comes in these pieces. */
function connectLine(...pieces: readonly Uint8Array[]): ResponseLine {
  const { sink, feed } = listedRecording(streamRules);
  feed.requestBytes("r1", "POST", "/rpc/Stream");
  feed.response("r1", 200, "application/connect+proto");
  for (const piece of pieces) feed.bytes("r1", piece);
  feed.finished("r1");
  const line = sink.lines[1];
  assert.ok(line?.kind === "response");
  return line;
}

test("the same ID in two frames of a response of the type application/connect+proto gets the same placeholder", () => {
  const body = ProtobufBytes.frames(
    ProtobufBytes.frame(0, ProtobufBytes.message(ProtobufBytes.text(1, uuid), ProtobufBytes.text(2, "Once"))),
    ProtobufBytes.frame(0, ProtobufBytes.message(ProtobufBytes.text(1, otherUuid))),
    ProtobufBytes.frame(1, zstdCompressSync(ProtobufBytes.message(ProtobufBytes.text(1, uuid)))),
  );

  assert.deepEqual(connectLine(body).protobuf, [{ "1": "<uuid-1>", "2": "Once" }, { "1": "<uuid-2>" }, { compressed: "zstd", message: { "1": "<uuid-1>" } }]);
});

test("a response of the type application/connect+proto gives the same line with each cut of its pieces", () => {
  const body = ProtobufBytes.frames(
    ProtobufBytes.frame(0, ProtobufBytes.message(ProtobufBytes.text(1, "Once"), ProtobufBytes.varint(2, 300))),
    ProtobufBytes.frame(1, gzipSync(ProtobufBytes.message(ProtobufBytes.text(1, " upon a time")))),
    ProtobufBytes.frame(0, new Uint8Array(0)),
    ProtobufBytes.frame(2, new TextEncoder().encode("{}")),
  );
  // The body fields of the line. The end time of the line changes with the count of the pieces.
  const bodyOf = (...pieces: readonly Uint8Array[]) => {
    const { bytes, truncated, protobuf } = connectLine(...pieces);
    return { bytes, truncated, protobuf };
  };
  const whole = bodyOf(body);
  assert.deepEqual(whole, {
    bytes: body.length,
    truncated: undefined,
    protobuf: [{ "1": "Once", "2": 300 }, { compressed: "gzip", message: { "1": " upon a time" } }, {}, { unread: "frame flag 2", bytes: 2 }],
  });

  for (let at = 0; at <= body.length; at += 1) assert.deepEqual(bodyOf(body.subarray(0, at), body.subarray(at)), whole, `cut at ${at}`);
  assert.deepEqual(bodyOf(...Array.from(body, (byte) => Uint8Array.of(byte))), whole, "one byte in each piece");
});

test("each frame of a response of the type application/connect+proto that the recorder cannot read stays in its place in the list, with the cause and its size: the flags 3 and 5, the flag 1 with none of the three compressions, a message that is not correct, and bytes at the end that are not a complete frame", () => {
  const hello = ProtobufBytes.message(ProtobufBytes.text(1, "Hello"));
  const compressedTrailers = gzipSync(new TextEncoder().encode("{}"));
  const otherFlag = gzipSync(hello);
  const noCompression = Uint8Array.of(0x0a, 0x05, 0x48, 0x65, 0x6c, 0x6c, 0x6f);
  const notAMessage = Uint8Array.of(0x0b, 0x01, 0x02);
  const cutFrame = ProtobufBytes.frame(0, hello).subarray(0, 6);
  const body = ProtobufBytes.frames(
    ProtobufBytes.frame(3, compressedTrailers),
    ProtobufBytes.frame(0, hello),
    ProtobufBytes.frame(5, otherFlag),
    ProtobufBytes.frame(1, noCompression),
    ProtobufBytes.frame(0, notAMessage),
    cutFrame,
  );

  assert.deepEqual(connectLine(body).protobuf, [
    { unread: "frame flag 3", bytes: compressedTrailers.length },
    { "1": "Hello" },
    { unread: "frame flag 5", bytes: otherFlag.length },
    { unread: "compression: bytes not gzip, zstd or br", bytes: noCompression.length },
    { unread: "frame message: wire type not 0, 1, 2 or 5", bytes: notAMessage.length },
    { unread: "frame not complete", bytes: cutFrame.length },
  ]);
  assert.deepEqual(connectLine(Uint8Array.of(0x00, 0x00)).protobuf, [{ unread: "frame not complete", bytes: 2 }], "fewer than 5 bytes at the end");
});

test("a response of the type application/connect+proto that the page aborted has the trees of the frames that came, and the bytes at the end that are not a complete frame", () => {
  const { sink, feed } = listedRecording(streamRules);
  const first = ProtobufBytes.frame(0, ProtobufBytes.message(ProtobufBytes.text(1, "Once")));
  const cutFrame = ProtobufBytes.frame(0, ProtobufBytes.message(ProtobufBytes.text(1, " upon a time"))).subarray(0, 9);
  feed.requestBytes("r1", "POST", "/rpc/Stream");
  const time = feed.response("r1", 200, "application/connect+proto");
  feed.bytes("r1", ProtobufBytes.frames(first, cutFrame));
  const endTime = feed.failed("r1", "net::ERR_ABORTED");

  assert.deepEqual(sink.lines[1], {
    kind: "response",
    time,
    endTime,
    id: "r1",
    status: 200,
    contentType: "application/connect+proto",
    errorText: "net::ERR_ABORTED",
    bytes: first.length + cutFrame.length,
    protobuf: [{ "1": "Once" }, { unread: "frame not complete", bytes: 9 }],
  });
});

test("a response of the type application/connect+proto whose list is more than 1 MiB keeps the trees that fit, in their order, and has truncated", () => {
  const frame = (text: string): Uint8Array => ProtobufBytes.frame(0, ProtobufBytes.message(ProtobufBytes.text(1, text)));
  const half = "y".repeat(mebibyte / 2);

  // The second half does not fit, so the line keeps the first two trees, and no later tree: also not the bytes at the end.
  const line = connectLine(ProtobufBytes.frames(frame("first"), frame(half), frame(half), frame("last"), Uint8Array.of(0x00, 0x00)));
  assert.deepEqual({ truncated: line.truncated, protobuf: line.protobuf }, { truncated: true, protobuf: [{ "1": "first" }, { "1": half }] });

  // The list [{"1":"k…k"}] has 10 bytes and the text. The item of the bytes at the end, with its comma, has 42 bytes.
  // "k" is 0x6b: the wire type 3, so the text is not also a message.
  const fits = "k".repeat(mebibyte - 52);
  assert.deepEqual(connectLine(ProtobufBytes.frames(frame(fits), Uint8Array.of(0x00, 0x00))).protobuf, [{ "1": fits }, { unread: "frame not complete", bytes: 2 }], "the list with the item has 1 MiB");
  const tooLarge = "k".repeat(mebibyte - 51);
  const cut = connectLine(ProtobufBytes.frames(frame(tooLarge), Uint8Array.of(0x00, 0x00)));
  assert.deepEqual({ truncated: cut.truncated, protobuf: cut.protobuf }, { truncated: true, protobuf: [{ "1": tooLarge }] }, "the list with the item has 1 MiB and 1 byte");
});

test("a frame of a response of the type application/connect+proto with a length of more than 4 MiB stops the list: the line has truncated, and no later tree", () => {
  const frame = (text: string): Uint8Array => ProtobufBytes.frame(0, ProtobufBytes.message(ProtobufBytes.text(1, text)));
  const longFrame = Uint8Array.of(0x00, 0x00, 0x40, 0x00, 0x01, 0x0a, 0x05);

  const line = connectLine(ProtobufBytes.frames(frame("first"), longFrame), frame("last"));
  assert.deepEqual({ bytes: line.bytes, truncated: line.truncated, protobuf: line.protobuf }, { bytes: frame("first").length + longFrame.length + frame("last").length, truncated: true, protobuf: [{ "1": "first" }] });
});

test("a response of the type application/connect+proto of a product that lists no path has only its size, as before", () => {
  const data = "\u0000\u0000\u0000\u0000\u0002\b\u0001";
  const { line, base } = recordResponse("https://chatgpt.com/backend-api/stream", 200, "application/connect+proto", [data]);

  assert.deepEqual(line, { ...base, bytes: 7 });
});

test("a response of the type application/connect+proto on a path that the product does not list has no size and no body, and on a path listed with a text response body it has only its size", () => {
  const { sink, feed } = listedRecording();
  const body = ProtobufBytes.frame(0, ProtobufBytes.message(ProtobufBytes.text(1, "Hello")));
  feed.requestBytes("r1", "POST", "/rpc/Other");
  const status = feed.response("r1", 200, "application/connect+proto");
  feed.bytes("r1", body);
  const end = feed.finished("r1");
  feed.request("r2", "POST", "/api/org-1/upload");
  const uploadStatus = feed.response("r2", 200, "application/connect+proto");
  feed.bytes("r2", body);
  const uploadEnd = feed.finished("r2");

  assert.deepEqual(withoutRequests(sink.lines), [
    { kind: "response", time: status, endTime: end, id: "r1", status: 200, contentType: "application/connect+proto" },
    { kind: "response", time: uploadStatus, endTime: uploadEnd, id: "r2", status: 200, contentType: "application/connect+proto", bytes: body.length },
  ]);
});

// The fields of a protobuf request body that a product leaves out of a recording (ticket ER01). All values here are fake.

/** The message of a tree: the tree itself, or the message of a compressed message. */
function messageOf(tree: ProtobufTree | undefined): MessageTree {
  assert.ok(tree !== undefined);
  return "compressed" in tree ? (tree.message as MessageTree) : tree;
}

test("A Claude recording has no text of a file or of a pasted text: a prompt with the text in 2.15.4, raw or in a gzip frame, and sent two times, gives lines with only the size of 2.15.4, and with 2.15.1 to 2.15.3 and the prompt text in 2.3", () => {
  // Given the recording rules of Claude
  const claude = new ClaudeProduct(compression);
  const sink = new RecordingTrafficSink();
  const feed = new NetworkEventFeed(new TrafficRecorder(claude.startPage, claude.signInHosts, claude.recordingRules, sink, compression), claude.startPage.origin);
  const sentence = "Seven quiet herons count the blue lanterns of this fake file.";
  const text = `Line 1 of the fake text.\n${sentence}\n`;
  const size = new TextEncoder().encode(text).length;

  for (const sample of ["prompt-with-two-files.request.message.json", "prompt-pasted-text.request.message.json"]) {
    // And a prompt of the sample with a fake sentence in the text of the file in 2.15.4
    const tree = ClaudeFixtures.tree(sample);
    const prompt = tree["2"] as MessageTree;
    const file = { ...(prompt["15"] as MessageTree), "2": size, "4": text };
    const message = MessageTreeBytes.message({ ...tree, "2": { ...prompt, "15": file } });

    // When the page sends the prompt as a message and as a frame with gzip, each two times
    sink.lines.length = 0;
    for (const [index, body] of [message, ProtobufBytes.frame(1, gzipSync(message)), message, ProtobufBytes.frame(1, gzipSync(message))].entries()) {
      feed.requestBytes(`r${index}`, "POST", "/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/PerformAction", body);
    }

    // Then each line is valid JSON, and has no part of the sentence, in no reading
    // And the line has the size of the text of 2.15.4, and 2.15.1 to 2.15.3 and the prompt text in 2.3
    assert.equal(sink.lines.length, 4, sample);
    for (const line of sink.lines) {
      const recorded = JSON.stringify(line);
      assert.deepEqual(JSON.parse(recorded), line, sample);
      assert.deepEqual(
        [sentence, "herons", "lanterns"].filter((part) => recorded.includes(part)),
        [],
        sample,
      );
      assert.ok(line.kind === "request");
      const recordedPrompt = messageOf(line.protobuf)["2"] as MessageTree;
      assert.deepEqual(recordedPrompt["15"], { ...file, "4": { bytes: size } }, sample);
      assert.equal(recordedPrompt["3"], prompt["3"], sample);
    }
  }
});

/** The tree that the request line of "/rpc/Send" has for this body, from a recorder that leaves out these fields of the request body. */
function treeWithLeftOut(fields: readonly string[], body: Uint8Array): unknown {
  const sendRules: RecordingRules = { pathsWithNoBody: [], pathsWithBody: [{ path: "/rpc/Send", requestBody: "protobuf", requestFieldsLeftOut: fields }] };
  const { sink, feed } = listedRecording(sendRules);
  feed.requestBytes("r1", "POST", "/rpc/Send", body);
  const [line] = sink.lines;
  assert.ok(line?.kind === "request");
  return line.protobuf;
}

// 61 bytes of plain text: its length byte is "=", so a message with it in field 4 is also text.
const leftOutSentence = "Seven quiet herons count the blue lanterns of this fake file.";

test("a value that holds a left-out field has only its message reading, also when it is text, and each value of a field on the path leaves out the field", () => {
  const inner = ProtobufBytes.message(ProtobufBytes.text(4, leftOutSentence));
  const withSibling = ProtobufBytes.message(ProtobufBytes.text(2, "Kept words"), ProtobufBytes.text(4, leftOutSentence));
  const body = ProtobufBytes.message(ProtobufBytes.length(1, inner), ProtobufBytes.length(1, withSibling));

  assert.deepEqual(treeWithLeftOut(["1.4"], body), { "1": [{ "4": { bytes: 61 } }, { "2": "Kept words", "4": { bytes: 61 } }] });
});

test("a value on the path of a left-out field that is not a message has only the count of its bytes, and a value that is not on the path stays", () => {
  // "S" is the tag of field 10 with the wire type 3, so the sentence is text and not a message.
  const body = ProtobufBytes.message(ProtobufBytes.text(1, leftOutSentence), ProtobufBytes.text(2, leftOutSentence));

  assert.deepEqual(treeWithLeftOut(["1.4"], body), { "1": { bytes: 61 }, "2": leftOutSentence });
});

test("a recorder does not start with a field path that is not field numbers with a dot between two numbers, or with left-out fields of a request body that is not protobuf", () => {
  for (const path of ["", "2..4", "2.15.", ".2", "0.1", "2.a", " 2.15"]) {
    assert.throws(() => treeWithLeftOut([path], ProtobufBytes.message()), TypeError, JSON.stringify(path));
  }
  for (const requestBody of ["text", undefined] as const) {
    const rules: RecordingRules = { pathsWithNoBody: [], pathsWithBody: [{ path: "/rpc/Send", requestBody, responseBody: "protobuf", requestFieldsLeftOut: ["1"] }] };
    assert.throws(() => listedRecording(rules), TypeError, String(requestBody));
  }
});

/**
 * Checks that a body whose `2.15` has each of these values, raw and in a gzip frame, from a recorder that leaves out
 * `2.15.4`, has only the count of the bytes of `2.15`, and the message of `2` with it.
 */
function assertOnlySizeOf215(values: readonly Uint8Array[]): void {
  for (const value of values) {
    const body = ProtobufBytes.message(ProtobufBytes.length(2, ProtobufBytes.message(ProtobufBytes.length(15, value))));
    const tree = { "2": { "15": { bytes: value.length } } };

    const trees = [body, ProtobufBytes.frame(1, gzipSync(body))].map((each) => treeWithLeftOut(["2.15.4"], each));

    assert.deepEqual(trees, [tree, { compressed: "gzip", message: tree }], String(value.length));
  }
}

test("a value that holds a left-out field keeps its message reading only when the rules remove a query in it as many times as in the rest of the value as text, with and without the left-out field, raw and in a gzip frame", () => {
  // As in the case of two queries above. In the rest of 2.15 as text, the address of the second query goes on across the tag "*"
  // and the length "(" of field 5. The message reading would show "?k=two" in field 5. The rest has no byte of the left-out text.
  const queries = [ProtobufBytes.text(1, "https://h.test/a?k=one https://h.test/b"), ProtobufBytes.text(5, lonelyQuery)];

  assertOnlySizeOf215([ProtobufBytes.message(...queries), ProtobufBytes.message(...queries, ProtobufBytes.text(4, leftOutSentence))]);
});

test("a value that holds a left-out field keeps its message reading only when it shows no ID that the rules find in the rest of the value as text, also in 64-bit values, with and without the left-out field, raw and in a gzip frame", () => {
  // As in the case of the UUID above. Its bytes are also fields with 64-bit values, and each would show 8 bytes of the UUID.
  assertOnlySizeOf215([messageUuidBytes, ProtobufBytes.message(messageUuidBytes, ProtobufBytes.text(4, leftOutSentence))]);
});

// Fake bytes of a 64-bit value and of a 32-bit value, which a line must not show as hex digits.
const fakeFixed64 = Uint8Array.of(0xa1, 0xb2, 0xc3, 0xd4, 0xe5, 0xf6, 0x07, 0x18);
const fakeFixed32 = Uint8Array.of(0x9a, 0x8b, 0x7c, 0x6d);

test("each value of a left-out field has only the count of its bytes, with each wire type: a text, a varint, a varint of 3 bytes for 1, a 32-bit value and a 64-bit value, and the fields that are not on the path stay", () => {
  const file = ProtobufBytes.message(
    ProtobufBytes.text(1, "notes.txt"),
    ProtobufBytes.varint(2, 61),
    ProtobufBytes.text(4, leftOutSentence),
    ProtobufBytes.varint(4, 300),
    // Field 4 with the varint 1 in 3 bytes: a message can have a varint that is longer than it must be.
    Uint8Array.of(0x20, 0x81, 0x80, 0x00),
    ProtobufBytes.fixed32(4, fakeFixed32),
    ProtobufBytes.fixed64(4, fakeFixed64),
    ProtobufBytes.text(3, "text/plain"),
  );
  const body = ProtobufBytes.message(ProtobufBytes.length(2, ProtobufBytes.message(ProtobufBytes.text(3, "Summarize the file."), ProtobufBytes.length(15, file), ProtobufBytes.varint(5, 7))));

  const tree = treeWithLeftOut(["2.15.4"], body);

  assert.deepEqual(tree, {
    "2": {
      "3": "Summarize the file.",
      "15": { "1": "notes.txt", "2": 61, "4": [{ bytes: 61 }, { bytes: 2 }, { bytes: 3 }, { bytes: 4 }, { bytes: 8 }], "3": "text/plain" },
      "5": 7,
    },
  });
});

test("a value with no length on the path of a left-out field has only the count of its bytes: a varint, a 32-bit value and a 64-bit value in the place of 2.15", () => {
  const body = ProtobufBytes.message(
    ProtobufBytes.length(2, ProtobufBytes.message(ProtobufBytes.varint(15, 300), ProtobufBytes.fixed32(15, fakeFixed32), ProtobufBytes.fixed64(15, fakeFixed64), ProtobufBytes.text(1, "Kept words"))),
  );

  assert.deepEqual(treeWithLeftOut(["2.15.4"], body), { "2": { "15": [{ bytes: 2 }, { bytes: 4 }, { bytes: 8 }], "1": "Kept words" } });
});

test("a recorder starts with the field number 536870911 in a field path, and does not start with a larger field number, also when it has too many digits for a JavaScript number", () => {
  const body = ProtobufBytes.message(ProtobufBytes.length(2, ProtobufBytes.message(ProtobufBytes.text(536_870_911, leftOutSentence))));

  assert.deepEqual(treeWithLeftOut(["2.536870911"], body), { "2": { "536870911": { bytes: 61 } } });
  for (const path of ["2.536870912", "2.9007199254740993", `2.${"9".repeat(400)}`]) {
    assert.throws(() => treeWithLeftOut([path], ProtobufBytes.message()), TypeError, path);
  }
});

test("a recorder does not start with two listed paths that can match the same path and leave out other fields, in each order, and starts with the rules of Claude", () => {
  const exact: PathWithBody = { path: "/rpc/Service/Send", requestBody: "protobuf", requestFieldsLeftOut: ["2.15.4"] };
  const starts = (pathsWithBody: readonly PathWithBody[]) => () => listedRecording({ pathsWithNoBody: [], pathsWithBody });

  for (const other of [{ path: "/rpc/Service/*", requestBody: "protobuf" }, { path: "/rpc/*/Send", requestBody: "text" }, { path: "/rpc/Service/*", requestBody: "protobuf", requestFieldsLeftOut: ["2.15"] }] as const) {
    assert.throws(starts([other, exact]), TypeError, other.path);
    assert.throws(starts([exact, other]), TypeError, other.path);
  }
  for (const other of [{ path: "/rpc/Service/*", requestBody: "protobuf", requestFieldsLeftOut: ["2.15.4"] }, { path: "/rpc/Other/*" }, { path: "/rpc/Service" }, { path: "/rpc/Service/Send/*" }] as const) {
    assert.doesNotThrow(starts([other, exact]), other.path);
    assert.doesNotThrow(starts([exact, other]), other.path);
  }
  assert.doesNotThrow(starts([{ path: "/api/*/x" }, { path: "/api//x", requestBody: "protobuf", requestFieldsLeftOut: ["1"] }]), "a * matches no empty part");
  const claude = new ClaudeProduct(compression);
  assert.doesNotThrow(() => new TrafficRecorder(claude.startPage, claude.signInHosts, claude.recordingRules, new RecordingTrafficSink(), compression));
});

test("A redaction removes all of the query and the fragment of a URL inside a body: a value that holds a left-out field keeps no message reading that does not hide each byte that the rules remove in a query or a fragment in its rest, in the split cases under 2.15, with and without the left-out field, raw and in a gzip frame", () => {
  // The split cases of ticket ER02 and of its review, in the place of 2.15. The rest of 2.15 is its bytes with no byte of a
  // left-out value. In the rest as text, a query or a fragment of field 1 goes on across the tag "*" and the length "(" of
  // field 5. The left-out field 4 comes last, so it does not end the query or the fragment in the rest.
  const rest = "privatetwo and more words".padEnd(40, ".");
  const cases: Uint8Array[][] = [[ProtobufBytes.text(1, "https://h.test/a?k=one https://h.test/b"), ProtobufBytes.text(5, lonelyFragment)]];
  for (const sign of ["?", "#"]) {
    const part = `${sign}k=privateone`;
    cases.push(
      [ProtobufBytes.text(1, `https://h.test/a/b/c/d/e/f${sign}privateone`), ProtobufBytes.text(5, rest)],
      [ProtobufBytes.text(1, `https://h.test/a${sign}privateone*(privatetwo https://h.test/a/b/c/d/e/f${sign}privateone`), ProtobufBytes.text(5, rest)],
      [ProtobufBytes.text(1, `https://h.test/a${part} https://h.test/b`), ProtobufBytes.text(5, `${part} and more words`.padEnd(40, "."))],
    );
  }

  for (const fields of cases) assertOnlySizeOf215([ProtobufBytes.message(...fields), ProtobufBytes.message(...fields, ProtobufBytes.text(4, leftOutSentence))]);
});

test("A redaction removes all of the query and the fragment of a URL inside a body: a value that holds a left-out field compares the bytes of its rest at their places in the value, after a left-out value and across a left-out value", () => {
  // The rest has the tag "!" of a left-out 64-bit value, and not its 8 bytes. After it, the rest and the message reading remove
  // the query of field 1 at the same bytes of 2.15, 8 bytes after its place in the rest. Field 1 has 38 bytes, with the length "&".
  const after = ProtobufBytes.message(ProtobufBytes.fixed64(4, fakeFixed64), ProtobufBytes.text(1, "https://h.test/a?k=privateone and more"));
  // In the rest as text, the query of field 1 goes on across the tag "!" of the left-out 64-bit value, the tag "*" and the length
  // "(" of field 5. The message reading would show "privatetwo".
  const across = ProtobufBytes.message(ProtobufBytes.text(1, "https://h.test/a/b/c/d/e/f?privateone"), ProtobufBytes.fixed64(4, fakeFixed64), ProtobufBytes.text(5, "privatetwo and more words".padEnd(40, ".")));

  const trees = [after, across].map((value) => treeWithLeftOut(["2.15.4"], ProtobufBytes.message(ProtobufBytes.length(2, ProtobufBytes.message(ProtobufBytes.length(15, value))))));

  assert.deepEqual(trees, [{ "2": { "15": { "4": { bytes: 8 }, "1": "https://h.test/a?<query> and more" } } }, { "2": { "15": { bytes: across.length } } }]);
});

// The limits of memory of the recorder (ticket ER25). The recorder checks the size of a body before it makes its text or its
// tree. Above a limit, the line has only the size, in the form that the recorder uses for a body that is too large. A UUID at
// the start of a body shows if the redaction got the body: then it takes the placeholder <uuid-1>, and the UUID of a later
// line takes <uuid-2>. All values here are fake.

const fourMebibytes = 4 * mebibyte;

/** A text of this count of bytes: `uuid`, a space and "x". */
function textWithUuid(bytes: number): string {
  return `${uuid} ${"x".repeat(bytes - uuid.length - 1)}`;
}

/** The response line of a JSON body in pieces of 1 MiB, and the request line of a later request with `otherUuid` in its body. */
function textResponseAndLaterRequest(body: string) {
  const { sink, feed } = recording();
  feed.request("r1", "GET", "/backend-api/conversation/c1");
  const time = feed.response("r1", 200, "application/json");
  for (let start = 0; start < body.length; start += mebibyte) feed.data("r1", body.slice(start, start + mebibyte));
  const endTime = feed.finished("r1");
  const sent = feed.request("r2", "POST", "/backend-api/x", JSON.stringify({ id: otherUuid }));
  return {
    lines: sink.lines.slice(1),
    response: { kind: "response", time, endTime, id: "r1", status: 200, contentType: "application/json" },
    later: { kind: "request", time: sent, id: "r2", method: "POST", url: "https://chatgpt.com/backend-api/x" },
  };
}

test("The recorder has a limit of memory: a text response body of more than 4 MiB has only its size, with truncated and an empty body, and the redaction gets no part of it; a body of 4 MiB gives the line of before", () => {
  const atLimit = textResponseAndLaterRequest(textWithUuid(fourMebibytes));
  assert.deepEqual(atLimit.lines, [
    { ...atLimit.response, bytes: fourMebibytes, truncated: true, body: `<uuid-1> ${"x".repeat(mebibyte - 9)}` },
    { ...atLimit.later, body: '{"id":"<uuid-2>"}' },
  ]);

  const over = textResponseAndLaterRequest(textWithUuid(fourMebibytes + 1));
  assert.deepEqual(over.lines, [
    { ...over.response, bytes: fourMebibytes + 1, truncated: true, body: "" },
    { ...over.later, body: '{"id":"<uuid-1>"}' },
  ]);
});

test("The recorder has a limit of memory: a text request body of more than 4 MiB in UTF-8 has truncated and an empty body, and the redaction gets no part of it, also when the tap gives the body as bytes; a body of 4 MiB gives the line of before", () => {
  // `uuid` and 2,097,134 characters "é" are 4 MiB in UTF-8, and fewer than 4 Mi characters.
  const atLimit = `${uuid}${"é".repeat((fourMebibytes - uuid.length) / 2)}`;
  const cut = { truncated: true, body: `<uuid-1>${"é".repeat((mebibyte - 8) / 2)}` } as const;
  const tooLarge = { truncated: true, body: "" } as const;
  const later = ProtobufBytes.message(ProtobufBytes.text(1, otherUuid));
  // A path whose request body is text and whose response body is protobuf: the tap gives the request body as bytes.
  const textAsBytes: RecordingRules = { pathsWithNoBody: [], pathsWithBody: [{ path: "/rpc/Text", requestBody: "text", responseBody: "protobuf" }, ...(listedRules.pathsWithBody ?? [])] };

  for (const [text, body, laterUuid] of [
    [atLimit, cut, "<uuid-2>"],
    [`${atLimit}a`, tooLarge, "<uuid-1>"],
  ] as const) {
    const { sink, feed } = recording();
    const sent = feed.request("r1", "POST", "/backend-api/f/conversation", text);
    const laterSent = feed.request("r2", "POST", "/backend-api/x", JSON.stringify({ id: otherUuid }));
    assert.deepEqual(sink.lines, [
      { kind: "request", time: sent, id: "r1", method: "POST", url: "https://chatgpt.com/backend-api/f/conversation", ...body },
      { kind: "request", time: laterSent, id: "r2", method: "POST", url: "https://chatgpt.com/backend-api/x", body: `{"id":"${laterUuid}"}` },
    ]);

    const fromBytes = listedRecording(textAsBytes);
    const bytesSent = fromBytes.feed.requestBytes("r1", "POST", "/rpc/Text", new TextEncoder().encode(text));
    const laterBytesSent = fromBytes.feed.requestBytes("r2", "POST", "/rpc/Send", later);
    assert.deepEqual(fromBytes.sink.lines, [
      { kind: "request", time: bytesSent, id: "r1", method: "POST", url: "https://product.example/rpc/Text", ...body },
      { kind: "request", time: laterBytesSent, id: "r2", method: "POST", url: "https://product.example/rpc/Send", bytes: later.length, protobuf: { "1": laterUuid } },
    ]);
  }
});

test("The recorder has a limit of memory: a protobuf body of one message of more than 4 MiB has only its size and the cause body larger than 4 MiB, in the request line and in the response line, and the recorder makes no tree of it; a body of 4 MiB gives the lines of before", () => {
  // Field 1 has `uuid`. Field 2 has bytes that are not text and not a message, so the tree is small. The tag of field 2 has
  // 1 byte, and its length has 4 bytes.
  const bodyOf = (bytes: number): Uint8Array => {
    const first = ProtobufBytes.text(1, uuid);
    const body = ProtobufBytes.message(first, ProtobufBytes.length(2, new Uint8Array(bytes - first.length - 5).fill(0xff)));
    assert.equal(body.length, bytes);
    return body;
  };
  const later = ProtobufBytes.message(ProtobufBytes.text(1, otherUuid));

  for (const [body, read, laterUuid] of [
    [bodyOf(fourMebibytes), { protobuf: { "1": "<uuid-1>", "2": { bytes: fourMebibytes - 43 } } }, "<uuid-2>"],
    [bodyOf(fourMebibytes + 1), { unread: "body larger than 4 MiB" }, "<uuid-1>"],
  ] as const) {
    const { sink, feed } = listedRecording();
    const sent = feed.requestBytes("r1", "POST", "/rpc/Send", body);
    const status = feed.response("r1", 200, "application/proto");
    for (let start = 0; start < body.length; start += mebibyte) feed.bytes("r1", body.subarray(start, start + mebibyte));
    const end = feed.finished("r1");
    const laterSent = feed.requestBytes("r2", "POST", "/rpc/Send", later);

    assert.deepEqual(sink.lines, [
      { kind: "request", time: sent, id: "r1", method: "POST", url: "https://product.example/rpc/Send", bytes: body.length, ...read },
      { kind: "response", time: status, endTime: end, id: "r1", status: 200, contentType: "application/proto", bytes: body.length, ...read },
      { kind: "request", time: laterSent, id: "r2", method: "POST", url: "https://product.example/rpc/Send", bytes: later.length, protobuf: { "1": laterUuid } },
    ]);
  }
});

/** The base64 of a frame whose message has this text in field 1, as the data of an event. */
function eventWithText(text: string): string {
  return ProtobufBytes.base64(ProtobufBytes.frame(0, ProtobufBytes.message(ProtobufBytes.text(1, text))));
}

const helloEvent = eventWithText("Hello");
const laterEvent = eventWithText("later");
const helloTree = { "1": "Hello" };
const laterTree = { "1": "later" };

/** The `truncated` and `protobuf` fields of the response line of an event stream on "/rpc/Send", whose text comes in these pieces. */
function streamList(...pieces: readonly string[]) {
  const encoder = new TextEncoder();
  const { line } = streamLine(pieces.map((piece) => encoder.encode(piece)));
  assert.ok(line?.kind === "response");
  return { truncated: line.truncated, protobuf: line.protobuf };
}

/** The fields of `streamList()` for the event "Hello", these pieces of a long event, its end, and the event "later". */
function listAroundLongEvent(...longEvent: readonly string[]) {
  return streamList(`data: ${helloEvent}\n\n`, ...longEvent, "\n", `data: ${laterEvent}\n\n`);
}

test("The recorder has a limit of memory: an event whose lines have more than 4 Mi characters stops the list, as a frame of more than 4 MiB does, also when it does not end: the line has truncated and the trees before it; an event of 4 Mi characters gives the list of before", () => {
  const stopped = { truncated: true, protobuf: [helloTree] };

  // One data line: "data:" and characters that are not base64. Its line end comes in a later piece.
  const oneLine = (characters: number): string => `data:${"!".repeat(characters - 5)}`;
  assert.deepEqual(listAroundLongEvent(oneLine(fourMebibytes), "\n"), { truncated: undefined, protobuf: [helloTree, { unread: "not base64", bytes: fourMebibytes - 5 }, laterTree] });
  assert.deepEqual(listAroundLongEvent(oneLine(fourMebibytes + 1), "\n"), stopped);

  // Four data lines of 1 Mi characters, and no empty line. The line "d" after them stops the list before its line end.
  const dataLines = Array.from({ length: 4 }, () => `data:${"!".repeat(mebibyte - 5)}\n`);
  assert.deepEqual(listAroundLongEvent(...dataLines), { truncated: undefined, protobuf: [helloTree, { unread: "not base64", bytes: fourMebibytes - 17 }, laterTree] });
  assert.deepEqual(listAroundLongEvent(...dataLines, "d"), stopped);
});

test("The recorder has a limit of memory: many empty data lines of an event stop the list, because each line counts with its characters; a short event with empty data lines keeps its line breaks, as before", () => {
  // 4,227,072 lines "data:" with no text, in 129 pieces of 32,768 lines.
  const emptyLines = Array.from({ length: 129 }, () => "data:\n".repeat(32_768));
  assert.deepEqual(listAroundLongEvent(...emptyLines), { truncated: true, protobuf: [helloTree] });

  // The data of the first event is "!", three line feeds and "!". The base64 of the second event has empty data lines in it.
  const short = `data: !\ndata:\ndata:\ndata: !\n\ndata: ${helloEvent.slice(0, 8)}\ndata:\ndata: ${helloEvent.slice(8)}\n\n`;
  assert.deepEqual(streamList(short), { truncated: undefined, protobuf: [{ unread: "not base64", bytes: 5 }, helloTree] });
});

test("The recorder has a limit of memory: an event of more than 4 Mi characters stops the list before the recorder decodes it, for each cut of the pieces: the line has truncated and the trees before it, and the redaction gets no part of the event", () => {
  const encoder = new TextEncoder();
  // A frame of 4,194,315 bytes, whose base64 has 5,592,420 characters. Its message has `uuid` in field 1, and in field 2 bytes
  // that are not text and not a message, so its tree is small.
  const frame = ProtobufBytes.frame(0, ProtobufBytes.message(ProtobufBytes.text(1, uuid), ProtobufBytes.length(2, new Uint8Array(4_194_267).fill(0xff))));
  const large = ProtobufBytes.base64(frame);
  assert.equal(large.length, 5_592_420);
  const stream = `data: ${helloEvent}\n\ndata: ${large}\n\ndata: ${laterEvent}\n\n`;
  const end = stream.indexOf(`\n\ndata: ${laterEvent}`);

  for (const [cut, pieces] of [
    ["one piece", [stream]],
    ["the empty line in its own piece", [stream.slice(0, end), "\n\n", stream.slice(end + 2)]],
    ["pieces of 64 KiB", Array.from({ length: Math.ceil(stream.length / 65_536) }, (_, index) => stream.slice(index * 65_536, (index + 1) * 65_536))],
  ] as const) {
    const { sink, feed } = listedRecording();
    feed.requestBytes("r1", "POST", "/rpc/Send");
    feed.response("r1", 200, "text/event-stream");
    for (const piece of pieces) feed.bytes("r1", encoder.encode(piece));
    feed.finished("r1");
    const laterSent = feed.requestBytes("r2", "POST", "/rpc/Send", ProtobufBytes.message(ProtobufBytes.text(1, otherUuid)));

    const [, response, laterRequest] = sink.lines;
    assert.ok(response?.kind === "response", cut);
    assert.deepEqual({ truncated: response.truncated, protobuf: response.protobuf }, { truncated: true, protobuf: [helloTree] }, cut);
    assert.deepEqual(laterRequest, { kind: "request", time: laterSent, id: "r2", method: "POST", url: "https://product.example/rpc/Send", bytes: 38, protobuf: { "1": "<uuid-1>" } }, cut);
  }
});

/**
 * Calls `run`, and gives the largest storage that a `TextEncoder` used in one call: the bytes that `encode()` made, or the
 * size of the place that `encodeInto()` got.
 */
function largestEncoderStorage(run: () => void): number {
  const { encode, encodeInto } = TextEncoder.prototype;
  let largest = 0;
  TextEncoder.prototype.encode = function (this: TextEncoder, input?: string) {
    const bytes = encode.call(this, input);
    largest = Math.max(largest, bytes.byteLength);
    return bytes;
  };
  TextEncoder.prototype.encodeInto = function (this: TextEncoder, source: string, destination: Uint8Array) {
    largest = Math.max(largest, destination.byteLength);
    return encodeInto.call(this, source, destination);
  };
  try {
    run();
  } finally {
    TextEncoder.prototype.encode = encode;
    TextEncoder.prototype.encodeInto = encodeInto;
  }
  return largest;
}

test("The recorder has a limit of memory: the recorder counts the UTF-8 bytes of a text piece with at most 64 KiB of storage, and the line has the exact size: one data piece of 8 MiB, and a later multibyte piece", () => {
  const ascii = "x".repeat(8 * mebibyte);
  // Characters of 4, 2 and 3 bytes. After the first "x", each pair of UTF-16 code units of an emoji starts at an odd index.
  // At the end, a high surrogate with no low surrogate: an encoder writes it as U+FFFD, in 3 bytes.
  const multibyte = `x${"😀".repeat(mebibyte)}${"é€".repeat(mebibyte)}\ud83d`;
  const bytes = ascii.length + new TextEncoder().encode(multibyte).byteLength;
  assert.equal(bytes, 8 * mebibyte + 1 + 4 * mebibyte + 5 * mebibyte + 3);

  let lines: readonly TrafficLine[] = [];
  const storage = largestEncoderStorage(() => {
    const { sink, feed } = recording();
    feed.request("r1", "GET", "/backend-api/conversation/c1");
    feed.response("r1", 200, "application/json");
    feed.data("r1", ascii);
    feed.data("r1", multibyte);
    feed.finished("r1");
    lines = sink.lines;
  });

  const response = lines[1];
  assert.ok(response?.kind === "response");
  assert.deepEqual({ bytes: response.bytes, truncated: response.truncated, body: response.body }, { bytes, truncated: true, body: "" });
  assert.ok(storage <= 64 * 1024, `the encoder used ${storage} bytes`);
});

test("The recorder has a limit of memory: a value with two readings whose size in bytes times the count of its found values is more than 64 Mi has only the count of its bytes; at 64 Mi it keeps its two readings as before", () => {
  // Field 7 has 1,024 texts, each with its own UUID. A text starts with "k": the wire type 3, so it is not also a message.
  // Each text has 62 bytes, so field 1 has 64 bytes with its tag "\n" and its length ">", and the value has 64 KiB.
  const idOf = (index: number): string => `${index.toString(16).padStart(8, "0")}-0000-4000-8000-000000000000`;
  const padding = "x".repeat(23);
  const indexes = Array.from({ length: 1024 }, (_, index) => index);
  const atLimit = indexes.map((index) => ProtobufBytes.text(1, `k ${idOf(index)} ${padding}`));
  assert.equal(ProtobufBytes.message(...atLimit).length * indexes.length, 64 * mebibyte);

  assert.deepEqual(treeOfField7(...atLimit), {
    "7": {
      text: indexes.map((index) => `\n>k <uuid-${index + 1}> ${padding}`).join(""),
      message: { "1": indexes.map((index) => `k <uuid-${index + 1}> ${padding}`) },
    },
  });

  // One more byte in the last text: the value has 64 KiB and 1 byte.
  const over = [...atLimit.slice(0, -1), ProtobufBytes.text(1, `k ${idOf(1023)} ${padding}x`)];
  assert.deepEqual(treeOfField7(...over), { "7": { bytes: 64 * 1024 + 1 } });
});

// A WebSocket text frame of a product that lists no path (ticket ER28): above the limit of a body of ER25, the line has
// only the size of the frame, in the form of a text response body that is too large.

test("An event with no end and a long WebSocket text frame have a limit of memory: a WebSocket text frame of more than 4 MiB in UTF-8 has only its size, with truncated and empty data, and the redaction gets no part of it; a frame of 4 MiB gives the line of before", () => {
  // `uuid` and 2,097,134 characters "é" are 4 MiB in UTF-8, and fewer than 4 Mi characters.
  const twoByteText = `${uuid}${"é".repeat((fourMebibytes - uuid.length) / 2)}`;
  const cases = [
    [textWithUuid(fourMebibytes), { truncated: true, data: `<uuid-1> ${"x".repeat(mebibyte - 9)}` }, "<uuid-2>"],
    [textWithUuid(fourMebibytes + 1), { bytes: fourMebibytes + 1, truncated: true, data: "" }, "<uuid-1>"],
    [twoByteText, { truncated: true, data: `<uuid-1>${"é".repeat((mebibyte - 8) / 2)}` }, "<uuid-2>"],
    [`${twoByteText}a`, { bytes: fourMebibytes + 1, truncated: true, data: "" }, "<uuid-1>"],
  ] as const;

  for (const [text, fields, laterUuid] of cases) {
    const { sink, feed } = recording();
    const received = feed.frame("s1", text);
    const sent = feed.request("r1", "POST", "/backend-api/x", JSON.stringify({ id: otherUuid }));

    assert.deepEqual(sink.lines, [
      { kind: "frame", time: received, id: "s1", ...fields },
      { kind: "request", time: sent, id: "r1", method: "POST", url: "https://chatgpt.com/backend-api/x", body: `{"id":"${laterUuid}"}` },
    ]);
  }
});

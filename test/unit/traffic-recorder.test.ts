import assert from "node:assert/strict";
import { test } from "node:test";
import type { CaptureStop } from "../../src/lucidio-app/capture/network-event.ts";
import { Redaction } from "../../src/lucidio-app/traffic-record/redaction.ts";
import type { TrafficLine } from "../../src/lucidio-app/traffic-record/traffic-line.ts";
import { TrafficRecorder } from "../../src/lucidio-app/traffic-record/traffic-recorder.ts";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { NetworkEventFeed } from "../fixtures/network-event-feed.ts";
import { RecordingTrafficSink } from "../fixtures/recording-traffic-sink.ts";

// The traffic that the recorder reads, and the lines that it writes (plan, item 12, decisions 3 and 5). All values here are fake.

const product = new URL("https://chatgpt.com");
const localProduct = new URL("http://localhost:5173");
const signInHosts = ["auth.openai.com", "accounts.google.com", "accounts.youtube.com"];
const pathsWithNoBody = ["/api/auth/session"];
const uuid = "11111111-1111-4111-8111-111111111111";
const otherUuid = "22222222-2222-4222-8222-222222222222";
const mebibyte = 1_048_576;
const bothBodies = { requestBody: true, responseBody: true };
const noBody = { requestBody: false, responseBody: false };

/** A recorder of the traffic of the AI product at `productUrl`, the sink of its lines, and a feed of network events to it. */
function recording(productUrl = product, redaction?: Redaction) {
  const sink = new RecordingTrafficSink();
  const recorder = new TrafficRecorder(productUrl, signInHosts, pathsWithNoBody, sink, redaction);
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
  const subdomain = new TrafficRecorder(new URL("https://chat.example.com"), ["auth.chat.example.com"], pathsWithNoBody, sink);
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
  const recorder = new TrafficRecorder(other, signInHosts, ["/a/session", "/b/token"], sink);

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
  assert.ok(sink.lines.some((line) => line.kind === "frame" && line.data.includes(String.raw`\"token\":\"<secret-1>\"`)));
});

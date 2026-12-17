import assert from "node:assert/strict";
import { test } from "node:test";
import type { MessageTree } from "../../src/lucidio-app/traffic-record/traffic-line.ts";
import { ClaudeFixtures } from "../fixtures/claude/claude-fixtures.ts";
import { ClaudeReaderHarness } from "../fixtures/claude-reader-harness.ts";
import { MessageTreeBytes } from "../fixtures/message-tree-bytes.ts";
import { ProtobufBytes } from "../fixtures/protobuf-bytes.ts";

// The scenario "A line of delayed work names the user who started the work" (ticket ER07), for the reader of Claude.
// A line names the user that the reader knew when its work started: the prompt of the turn for each line of an answer,
// the upload request for the lines of an upload, and the request event of a request for its error line and its gap
// lines. Each test starts the work as alex, changes the account or signs out, and then ends the work. The work of alex
// never names another user, and the work that starts after the change names the new user. The README of the fixtures
// of Claude gives the paths and the samples.

const scenario = "A line of delayed work names the user who started the work";
/** The email of the user who starts the work, and the email of the account after the change. */
const alex = "alex@example.org";
const sam = "sam@example.org";
/** The paths of the page of Claude, with a fake organization ID. */
const appStartPath = "/edge-api/bootstrap/00000000-0000-4000-8000-0000000d0001/app_start";
const actionPath = "/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/PerformAction";
const streamPath = "/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/StreamTimeline";
const uploadPath = "/api/00000000-0000-4000-8000-0000000d0001/upload";
/** The conversation of prompt-to-stop.request.message.json, and the frame that opens its stream. */
const conversation2 = "00000000-0000-4000-8000-0000000c0002";
const openConversation2 = ProtobufBytes.frame(0, MessageTreeBytes.message({ ...ClaudeFixtures.tree("stream-open.request.frame.json"), 1: conversation2 }));
/** An event that the reader cannot read: a compressed frame whose bytes no compression knows. */
const unreadableEvent = `data: ${ProtobufBytes.base64(ProtobufBytes.frame(1, new Uint8Array([1, 2, 3])))}\n\n`;

/** A change of the user of the page: another account, or a sign-out. Gives the user that the lines name after it. */
type UserChange = (page: ClaudeTurns) => string;
const changes: readonly (readonly [string, UserChange])[] = [
  ["the account changes", (page) => page.signIn("a2", sam)],
  ["the page signs out", (page) => page.signOut("o1")],
];

/** The page of Claude, as its reader sees it. Each method sends the events of the network tap for one step of the page. */
class ClaudeTurns {
  readonly harness = new ClaudeReaderHarness();
  private readonly encoder = new TextEncoder();

  /** The account request ends with the account of `email`, in the form of app-start.response.json. Gives the email. */
  signIn(requestId: string, email: string): string {
    this.harness.feed.request(requestId, "GET", appStartPath);
    this.endAccount(requestId, email);
    return email;
  }

  /** The response of the account request `requestId`, which started before, ends with the account of `email`. */
  endAccount(requestId: string, email: string): void {
    this.endJson(requestId, JSON.stringify({ account: { uuid: "00000000-0000-4000-8000-0000000d0001", email_address: email } }));
  }

  /** The sign-out ends, with the response of logout.response.json. Gives the user after it. */
  signOut(requestId: string): string {
    this.answerJson(requestId, "POST", "/api/auth/logout", ClaudeFixtures.text("logout.response.json"));
    return "unknown";
  }

  /** The page sends the action of the sample `name`, or of these bytes, and Claude answers it. */
  act(requestId: string, body: string | Uint8Array): void {
    this.harness.feed.requestBytes(requestId, "POST", actionPath, typeof body === "string" ? ClaudeFixtures.body(body) : body);
    this.harness.feed.response(requestId, 200, "application/proto");
    this.harness.feed.finished(requestId);
  }

  /** The page opens a stream with this frame, by default the stream of the conversation of the first prompt, and the stream starts. */
  openStream(requestId: string, frame = ClaudeFixtures.body("stream-open.request.frame.json")): void {
    this.harness.feed.requestBytes(requestId, "POST", streamPath, frame);
    this.harness.feed.response(requestId, 200, "text/event-stream");
  }

  /** Claude sends these events in the stream, one piece for each event. */
  send(requestId: string, events: readonly string[]): void {
    for (const event of events) this.harness.feed.bytes(requestId, this.encoder.encode(event));
  }

  /** The user of each line of this type. */
  usersOf(type: string): string[] {
    return this.harness.sink.records.filter((record) => record.type === type).map((record) => record.user);
  }

  /** The type and the user of each line, in their order. */
  lines(): string[] {
    return this.harness.sink.records.map((record) => `${record.type} ${record.user}`);
  }

  /** The response of the request ends with this JSON body. */
  private answerJson(requestId: string, method: string, path: string, body: string): void {
    this.harness.feed.request(requestId, method, path);
    this.endJson(requestId, body);
  }

  /** The response of the request `requestId` ends with this JSON body. */
  private endJson(requestId: string, body: string): void {
    this.harness.feed.response(requestId, 200, "application/json");
    this.harness.feed.data(requestId, body);
    this.harness.feed.finished(requestId);
  }
}

/** The body of prompt-to-stop.request.message.json, with the answer message of answer-web-search.response.events.json in 2.2. */
function webSearchPrompt(): Uint8Array {
  const tree = structuredClone(ClaudeFixtures.tree("prompt-to-stop.request.message.json")) as Record<string, Record<string, unknown>>;
  tree["2"] = { ...tree["2"], 2: "00000000-0000-4000-8000-0000000b0006" };
  return MessageTreeBytes.message(tree as unknown as MessageTree);
}

/** The page of Claude after alex sent a prompt in a new conversation, and its stream gave the first `count` events of answer-complete.response.events.json. */
function alexPrompt(count: number): ClaudeTurns {
  const page = new ClaudeTurns();
  page.signIn("a1", alex);
  page.act("p1", "prompt-new-conversation.request.message.json");
  page.openStream("s1");
  page.send("s1", ClaudeFixtures.events("answer-complete.response.events.json").slice(0, count));
  return page;
}

test(`${scenario}: in Claude, each line of an answer names the user of its prompt, also when the account changes before the first event of the answer`, () => {
  for (const [name, change] of changes) {
    const page = new ClaudeTurns();
    page.signIn("a1", alex);
    page.act("p1", webSearchPrompt());
    const after = change(page);

    page.openStream("s1", openConversation2);
    page.send("s1", ClaudeFixtures.events("answer-web-search.response.events.json"));
    page.act("p2", "prompt-to-stop.request.message.json");

    assert.deepEqual(
      page.lines(),
      [`prompt ${alex}`, `thinking ${alex}`, `tool-call ${alex}`, `tool-response ${alex}`, `thinking ${alex}`, `response ${alex}`, `prompt ${after}`],
      name,
    );
  }
});

test(`${scenario}: in Claude, a thinking line names the user of the prompt when the account changes while the thinking block is open`, () => {
  for (const [name, change] of changes) {
    const page = new ClaudeTurns();
    page.signIn("a1", alex);
    page.act("p1", "prompt-to-stop.request.message.json");
    page.openStream("s1", openConversation2);
    const events = ClaudeFixtures.events("answer-stopped-with-text.response.events.json");
    // Event 4 starts the thinking block. The block is complete only at a later event.
    page.send("s1", events.slice(0, 5));

    change(page);
    page.send("s1", events.slice(5));
    page.harness.feed.finished("s1");

    assert.deepEqual(page.usersOf("thinking"), [alex], name);
    assert.deepEqual(page.usersOf("response"), [alex], name);
  }
});

test(`${scenario}: in Claude, the response line of an answer with no text yet names the user of the prompt, when the page signs out and then aborts the stream`, () => {
  // Event 14 is the answer message. The text comes only in event 15.
  const page = alexPrompt(15);

  page.signOut("o1");
  // The page goes to another address, and the browser aborts the stream.
  page.harness.feed.failed("s1", "net::ERR_ABORTED");

  assert.deepEqual(page.lines(), [`prompt ${alex}`, `response ${alex}`]);
  const [response] = page.harness.sink.records.filter((record) => record.type === "response");
  assert.equal(response?.type === "response" && response.text, "");
});

// The case of the review of PR 116 (ticket ER06), during an answer: the page asks for the account again, the sign-out
// succeeds, and then the late account response of alex comes. The sign-out applies, but the answer of alex still names
// alex.
test(`${scenario}: in Claude, after a confirmed sign-out during an answer, the lines of the answer still name the user of the prompt`, () => {
  const page = new ClaudeTurns();
  page.signIn("a1", alex);
  page.act("p1", webSearchPrompt());
  page.openStream("s1", openConversation2);
  const events = ClaudeFixtures.events("answer-web-search.response.events.json");
  const half = Math.floor(events.length / 2);
  page.send("s1", events.slice(0, half));

  page.harness.feed.request("a2", "GET", appStartPath);
  page.signOut("o1");
  page.endAccount("a2", alex);
  page.send("s1", events.slice(half));
  page.act("p2", "prompt-to-stop.request.message.json");

  assert.deepEqual(page.lines(), [
    ...["prompt", "thinking", "tool-call", "tool-response", "thinking", "response"].map((type) => `${type} ${alex}`),
    "prompt unknown",
  ]);
});

// A lost body of a sign-out after a status from 200 to 299 is a sign-out (ticket ER06, owner's decision of 17 December
// 2026). The reader writes the not-available gap line first. The gap line names the user at the sign-out request, also
// when a newer account response changed the user while the sign-out waited.
test(`${scenario}: in Claude, the gap line of a sign-out whose body is lost names the user at the sign-out request, and the sign-out then applies`, () => {
  const page = new ClaudeTurns();
  page.signIn("a1", alex);
  page.harness.feed.request("o1", "POST", "/api/auth/logout");
  page.signIn("a2", sam);

  page.harness.feed.response("o1", 200, "application/json");
  page.harness.feed.lost("o1", "response");
  page.harness.feed.finished("o1");
  page.act("p1", "prompt-new-conversation.request.message.json");

  assert.deepEqual(page.lines(), [`gap ${alex}`, "prompt unknown"]);
});

/** The ends of an upload response. Each one gives one line: the file-upload line, or a gap line. */
const uploadEnds: readonly (readonly [string, (page: ClaudeTurns) => void, string])[] = [
  [
    "a body of upload.response.json",
    (page) => {
      page.harness.feed.data("u1", ClaudeFixtures.text("upload.response.json"));
      page.harness.feed.finished("u1");
    },
    "file-upload",
  ],
  [
    "a body with no file_name",
    (page) => {
      page.harness.feed.data("u1", "{}");
      page.harness.feed.finished("u1");
    },
    "gap",
  ],
  [
    "a lost body",
    (page) => {
      page.harness.feed.lost("u1", "response");
      page.harness.feed.finished("u1");
    },
    "gap",
  ],
];

test(`${scenario}: in Claude, the file-upload line or the gap line of an upload names the user at the upload request`, () => {
  for (const [changeName, change] of changes) {
    for (const [endName, end, type] of uploadEnds) {
      const name = `${changeName}, ${endName}`;
      const page = new ClaudeTurns();
      page.signIn("a1", alex);
      page.harness.feed.request("u1", "POST", uploadPath);
      page.harness.feed.response("u1", 200, "application/json");

      const after = change(page);
      end(page);
      page.act("p1", "prompt-new-conversation.request.message.json");

      assert.deepEqual(page.lines(), [`${type} ${alex}`, `prompt ${after}`], name);
    }
  }
});

/** The requests whose failure gives an error line, and the lines before the error line. Each request has no response yet. */
const failingRequests: readonly (readonly [string, (page: ClaudeTurns) => void, readonly string[]])[] = [
  ["a prompt request", (page) => page.harness.feed.requestBytes("r1", "POST", actionPath, ClaudeFixtures.body("prompt-new-conversation.request.message.json")), ["prompt"]],
  ["an upload", (page) => page.harness.feed.request("r1", "POST", uploadPath), []],
  ["a stream request", (page) => page.harness.feed.requestBytes("r1", "POST", streamPath, ClaudeFixtures.body("stream-open.request.frame.json")), []],
];

test(`${scenario}: in Claude, the error line of a request that fails after a sign-out or a change of the account names the user at its request event`, () => {
  for (const [changeName, change] of changes) {
    for (const [requestName, send, before] of failingRequests) {
      const name = `${changeName}, ${requestName}`;
      const page = new ClaudeTurns();
      page.signIn("a1", alex);
      send(page);

      change(page);
      page.harness.feed.failed("r1", "net::ERR_CONNECTION_RESET");

      assert.deepEqual(
        page.lines(),
        [...before, "error"].map((type) => `${type} ${alex}`),
        name,
      );
    }
  }
});

// The review of PR 124: the page sends a failed prompt again with the same IDs (fact F9). The reader writes no second
// prompt line for a try that says the same, so the answer names the user of the prompt line. Each failed try names the
// user who sent it.
test(`${scenario}: in Claude, the answer of a prompt that the page sends again after a failed try and a change of the account names the user of the prompt line, and each error line names the user of its try`, () => {
  const prompt = "prompt-new-conversation.request.message.json";
  for (const [name, change] of changes) {
    const page = new ClaudeTurns();
    page.signIn("a1", alex);
    page.harness.feed.requestBytes("p1", "POST", actionPath, ClaudeFixtures.body(prompt));
    page.harness.feed.failed("p1", "net::ERR_CONNECTION_RESET");
    const after = change(page);
    page.harness.feed.requestBytes("p2", "POST", actionPath, ClaudeFixtures.body(prompt));
    page.harness.feed.failed("p2", "net::ERR_CONNECTION_RESET");

    page.act("p3", prompt);
    page.openStream("s1");
    page.send("s1", ClaudeFixtures.events("answer-complete.response.events.json"));

    assert.deepEqual(page.lines(), [`prompt ${alex}`, `error ${alex}`, `error ${after}`, `response ${alex}`], name);
  }
});

test(`${scenario}: in Claude, the gap line of an answer that no event names, at the next prompt, names the user of its own prompt`, () => {
  // The events before the answer message: the conversation, and the prompt in the stream. No event names the answer.
  const page = alexPrompt(14);

  page.signIn("a2", sam);
  page.act("p2", "prompt-next.request.message.json");

  assert.deepEqual(page.lines(), [`prompt ${alex}`, `gap ${alex}`, `prompt ${sam}`]);
});

test(`${scenario}: in Claude, the gap line of an event that the reader cannot read names the user of the prompt of the open answer, or the user at the stream request`, () => {
  const withPrompt = new ClaudeTurns();
  withPrompt.signIn("a1", alex);
  withPrompt.act("p1", "prompt-new-conversation.request.message.json");
  withPrompt.openStream("s1");
  withPrompt.signIn("a2", sam);
  withPrompt.send("s1", [unreadableEvent]);

  const withNoPrompt = new ClaudeTurns();
  withNoPrompt.signIn("a1", alex);
  withNoPrompt.openStream("s1");
  withNoPrompt.signIn("a2", sam);
  withNoPrompt.send("s1", [unreadableEvent]);

  assert.deepEqual(withPrompt.lines(), [`prompt ${alex}`, `gap ${alex}`]);
  assert.deepEqual(withNoPrompt.lines(), [`gap ${alex}`]);
});

test(`${scenario}: in Claude, the gap line of a lost response body of a stream, and of a streamed answer to an unknown request, names the user at the request event`, () => {
  const stream = new ClaudeTurns();
  stream.signIn("a1", alex);
  stream.harness.feed.requestBytes("s1", "POST", streamPath, ClaudeFixtures.body("stream-open.request.frame.json"));
  stream.signIn("a2", sam);
  stream.harness.feed.response("s1", 200, "text/event-stream");
  stream.harness.feed.lost("s1", "response");

  const unknown = new ClaudeTurns();
  unknown.signIn("a1", alex);
  unknown.harness.feed.request("x1", "POST", "/api/stream");
  unknown.signIn("a2", sam);
  unknown.harness.feed.response("x1", 200, "text/event-stream");

  assert.deepEqual(stream.lines(), [`gap ${alex}`]);
  assert.deepEqual(unknown.lines(), [`gap ${alex}`]);
});

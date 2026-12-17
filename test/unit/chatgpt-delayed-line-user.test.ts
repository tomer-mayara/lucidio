import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import type { ProductResponse } from "../../src/lucidio-app/capture/product-request.ts";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { ChatGptStreamEvents } from "../fixtures/chatgpt/chatgpt-stream-events.ts";
import { ChatGptReaderHarness } from "../fixtures/chatgpt-reader-harness.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";

// The scenario "A line of delayed work names the user who started the work" (ticket ER07), for the reader of ChatGPT.
// A line names the user that the reader knew when its work started: the prompt of the turn for each line of an answer,
// with the scratch pad, the lines of the subagents and the result of the app's own request for a subagent; the first
// PUT of an upload for its file-upload line and its gap line; and the request event of a request for its error line
// and its gap lines. A request for the result of a subagent that waits in the queue of the page when the account
// changes does not go: the shell gives `not-sent` with the reason `account-changed`, and the log has one not-available
// gap line for it. Each test starts the work as alex, changes the account or signs out, and then ends the work.

const scenario = "A line of delayed work names the user who started the work";
/** The email of the user who starts the work, and the email of the account after the change. */
const alex = "alex@example.org";
const sam = "sam@example.org";
const threadId = "11111111-1111-4111-8111-111111111111";
const followUp = "conversation-follow-up.request.json";
const { reservationFlow } = ChatGptReaderHarness;
/** The thread of the subagent of conversation-subagent.response.sse. */
const subagentThread = "66666666-6666-4666-8666-666666666601";
/** The message of the gap line of a request for the result of a subagent that the app did not send, because the account changed. */
const accountChangedMessage = "The account of the page changed before the app asked for this result.";
/** When the app's own requests end in these tests: after all events of the feed. */
const requestEnded = "2026-12-01T14:06:00.000Z";

/** A change of the user of the page: another account, or a sign-out. Gives the user that the lines name after it. */
type UserChange = (page: ChatGptTurns) => string;
const changes: readonly (readonly [string, UserChange])[] = [
  ["the account changes", (page) => page.signIn("m2", sam)],
  ["the page signs out", (page) => page.signIn("m2", "")],
];

/** The page of ChatGPT, as its reader sees it. */
class ChatGptTurns extends ChatGptReaderHarness {
  /** The response of GET /backend-api/me ends with this email. An empty email is a sign-out. Gives the user of the next lines. */
  signIn(requestId: string, email: string): string {
    this.feed.request(requestId, "GET", ChatBackend.accountPath);
    this.feed.response(requestId, 200, "application/json");
    this.feed.data(requestId, JSON.stringify({ email }));
    this.feed.finished(requestId);
    return email === "" ? "unknown" : email;
  }

  /** The type and the user of each line, in their order. */
  lines(): string[] {
    return this.sink.records.map((record) => `${record.type} ${record.user}`);
  }
}

/** The page of ChatGPT, with alex signed in. */
function alexPage(): ChatGptTurns {
  const page = new ChatGptTurns();
  page.signIn("m1", alex);
  return page;
}

test(`${scenario}: in ChatGPT, each line of an answer names the user of its prompt, also when the account changes before the first event of the answer`, () => {
  for (const [name, change] of changes) {
    const page = alexPage();
    page.sendPrompt("r1", "conversation-web-search.request.json");
    const after = change(page);

    page.feed.response("r1");
    page.stream("r1", ChatGptFixtures.events("conversation-web-search.response.sse"));
    page.sendPrompt("r2", followUp);

    const answer = ["prompt", "tool-call", "tool-response", "tool-response", "thinking", "thinking", "response"];
    assert.deepEqual(page.lines(), [...answer.map((type) => `${type} ${alex}`), `prompt ${after}`], name);
  }
});

const { delta, data } = ChatGptStreamEvents;
/** The event that adds this message to the stream of the thread `threadId`. */
const added = (message: object) => delta({ p: "", o: "add", v: { message, conversation_id: threadId } });
/** A message of the scratch pad with one thought. */
const thoughts = added({
  author: { role: "assistant" },
  recipient: "all",
  channel: null,
  status: "in_progress",
  content: { content_type: "thoughts", thoughts: [{ summary: "Reading the file", content: "Reading the file", chunks: [], finished: false }] },
});
/** The answer message, its text, and the end of the stream. */
const answerEvents = [
  added({ author: { role: "assistant" }, recipient: "all", channel: "final", status: "in_progress", content: { content_type: "text", parts: [""] } }),
  delta({ p: "/message/content/parts/0", o: "append", v: "Done." }),
  data({ type: "message_stream_complete", conversation_id: threadId }),
];

test(`${scenario}: in ChatGPT, a thinking line of the scratch pad names the user of the prompt when the account changes before its message ends`, () => {
  for (const [name, change] of changes) {
    const page = alexPage();
    page.sendPrompt("r1", followUp);
    page.feed.response("r1");
    page.stream("r1", [thoughts]);

    change(page);
    page.stream("r1", answerEvents);

    assert.deepEqual(page.lines(), [`prompt ${alex}`, `thinking ${alex}`, `response ${alex}`], name);
  }
});

/** The result of the app's request for the final response of a subagent, with the body of subagent-thread-turns.response.json. */
const turns: ProductResponse = { kind: "response", time: requestEnded, status: 200, body: ChatGptFixtures.text("subagent-thread-turns.response.json") };

test(`${scenario}: in ChatGPT, the result of the app's request for a subagent names the user of the turn, when the account changes before the request ends`, async () => {
  for (const [name, change] of changes) {
    const page = alexPage();
    page.sendAnswer("r1", followUp, "conversation-subagent.response.sse");
    assert.equal(page.requests.addresses.length, 1, name);

    change(page);
    await page.requests.end(0, turns);

    assert.deepEqual(page.sink.records.at(-1)?.type, "response", name);
    assert.ok(
      page.sink.records.every((record) => record.user === alex),
      `${name}: ${page.lines().join(", ")}`,
    );
  }
});

test(`${scenario}: in ChatGPT, a change of the account cancels the requests for a subagent that wait, and the cancelled request gives one not-available gap line with the user of its turn`, async () => {
  for (const [name, change] of changes) {
    const page = alexPage();
    // Three answers of alex, each with one subagent: three requests. The shell sends two, and the third waits.
    for (const requestId of ["r1", "r2", "r3"]) page.sendAnswer(requestId, followUp, "conversation-subagent.response.sse");
    const before = page.sink.records.length;
    const changesBefore = page.requests.accountChanges;

    change(page);
    assert.equal(page.requests.accountChanges - changesBefore, 1, `${name}: the reader asks the shell to cancel the requests that wait`);
    // The shell gives the result of a request that waited, and then one request that went ends.
    await page.requests.end(2, { kind: "not-sent", time: requestEnded, reason: "account-changed" });
    await page.requests.end(0, turns);

    const [gap, response] = page.sink.records.slice(before);
    assert.deepEqual(
      gap,
      {
        formatVersion: 2,
        time: requestEnded,
        seq: before + 1,
        product: "chatgpt-webapp",
        source: "browser",
        user: alex,
        type: "gap",
        reason: "not-available",
        message: accountChangedMessage,
        threadId: subagentThread,
        parentThreadId: threadId,
      },
      name,
    );
    assert.deepEqual([response?.type, response?.user], ["response", alex], name);
  }
});

// The owner's decision of 17 December 2026, "Not a change": the first account of a page is not a change of the account.
test(`${scenario}: in ChatGPT, the first account of the page, and the same account again, cancel no request for a subagent that waits`, () => {
  const page = new ChatGptTurns();
  // Three answers before the first account response: three requests. The shell sends two, and the third waits.
  for (const requestId of ["r1", "r2", "r3"]) page.sendAnswer(requestId, followUp, "conversation-subagent.response.sse");

  page.signIn("m1", alex);
  page.signIn("m2", alex);

  assert.deepEqual([page.requests.addresses.length, page.requests.accountChanges], [3, 0]);
});

/** The events of conversation-subagent.response.sse: the answer before its end, and the end (message_stream_complete and [DONE]). */
const subagentAnswer = ChatGptFixtures.events("conversation-subagent.response.sse");
const [beforeEnd, answerEnd] = [subagentAnswer.slice(0, -2), subagentAnswer.slice(-2)];

/** On the page, by default with alex signed in, the employee sends the prompt of a turn with one subagent, and the answer comes until its end. */
function turnBeforeEnd(page = alexPage()): ChatGptTurns {
  page.sendPrompt("r1", followUp);
  page.feed.response("r1");
  page.stream("r1", beforeEnd);
  return page;
}

/** The changes of the account during a turn of alex: also a sign-out and then a sign-in, of another account or of alex again. */
const turnChanges: readonly (readonly [string, UserChange])[] = [
  ...changes,
  ...[sam, alex].map((email): readonly [string, UserChange] => [
    `the page signs out, and ${email} signs in`,
    (page) => {
      page.signIn("m2", "");
      return page.signIn("m3", email);
    },
  ]),
];

// The owner's decision of 17 December 2026, "Do not send it": the app does not ask for the result of a subagent of a
// turn when the account of the page changed after the prompt of the turn.
test(`${scenario}: in ChatGPT, after a change of the account before the end of the answer, the app does not ask for the result of a subagent, and one not-available gap line names the user of the turn`, async () => {
  for (const [name, change] of turnChanges) {
    const page = turnBeforeEnd();
    change(page);
    const [ended] = page.stream("r1", answerEnd);
    // As the result of a request that the shell did not send, the result comes after the events.
    await nextTurn();

    assert.deepEqual(page.requests.addresses, [], name);
    const gaps = page.sink.records.flatMap((record) =>
      record.type === "gap" && record.message === accountChangedMessage ? [[record.user, record.time, record.threadId, record.parentThreadId]] : [],
    );
    assert.deepEqual(gaps, [[alex, ended, subagentThread, threadId]], name);
  }
});

test(`${scenario}: in ChatGPT, after the same account signs in again before the end of the answer, the app asks for the result of a subagent`, () => {
  const page = turnBeforeEnd();
  page.signIn("m2", alex);
  page.stream("r1", answerEnd);

  assert.equal(page.requests.addresses.length, 1);
});

test(`${scenario}: in ChatGPT, a turn before the first account of the page asks for the result of its subagent after the first account, and the result line names "unknown"`, async () => {
  const page = turnBeforeEnd(new ChatGptTurns());
  page.signIn("m1", alex);
  page.stream("r1", answerEnd);
  assert.equal(page.requests.addresses.length, 1);

  await page.requests.end(0, turns);

  assert.equal(page.lines().at(-1), "response unknown");
});

// The review of PR 124: the page can send its own requests before the reader knows the first email. A sign-out is a
// change of the account also when the user is still "unknown", and after it the first sign-in is a change too. With no
// sign-out before it, the first account of the page is not a change.
test(`${scenario}: in ChatGPT, a sign-out before the first account of the page is a change, and so is the sign-in after it, but the first account with no sign-out is not`, async () => {
  const paths: readonly (readonly [string, (page: ChatGptTurns) => void, number])[] = [
    [
      "the page signs out, and sam signs in",
      (page) => {
        page.signIn("m1", "");
        page.signIn("m2", sam);
      },
      2,
    ],
    ["sam signs in", (page) => page.signIn("m1", sam), 0],
  ];
  for (const [name, change, accountChanges] of paths) {
    // Two turns before the first account. The first turn asks for the result of its subagent. The second turn has not ended.
    const page = new ChatGptTurns();
    page.sendAnswer("r0", followUp, "conversation-subagent.response.sse");
    turnBeforeEnd(page);

    change(page);
    const [ended] = page.stream("r1", answerEnd);
    await nextTurn();

    assert.equal(page.requests.accountChanges, accountChanges, `${name}: the reader asks the shell to cancel the requests that wait at each change`);
    const notAsked = page.sink.records.flatMap((record) => (record.type === "gap" && record.message === accountChangedMessage ? [`${record.user} ${record.time}`] : []));
    assert.deepEqual([page.requests.addresses.length, notAsked], accountChanges === 0 ? [2, []] : [1, [`unknown ${ended}`]], name);
  }
});

// The review of PR 124: the shell sends none of the app's own requests while the reader checks the account of the page.
// Thus the reader ends each account check, in each way that the account request can end.
test(`${scenario}: in ChatGPT, the reader ends the account check of the shell when the account request ends in any way`, () => {
  const ends: readonly (readonly [string, (page: ChatGptTurns) => void])[] = [
    [
      "a response with an email",
      (page) => {
        page.feed.response("m2", 200, "application/json");
        page.feed.data("m2", JSON.stringify({ email: sam }));
        page.feed.finished("m2");
      },
    ],
    ["an HTTP error", (page) => page.feed.response("m2", 401, "application/json")],
    ["a failure", (page) => page.feed.failed("m2", "net::ERR_CONNECTION_RESET")],
    ["an abort by the page", (page) => page.feed.failed("m2", "net::ERR_ABORTED")],
    ["a redirect", (page) => page.feed.redirect("m2")],
    [
      "a lost body",
      (page) => {
        page.feed.response("m2", 200, "application/json");
        page.feed.lost("m2", "response");
        page.feed.finished("m2");
      },
    ],
    ["a stop of the capture", (page) => page.feed.captureStopped("detach")],
  ];
  for (const [name, end] of ends) {
    const page = alexPage();
    page.feed.request("m2", "GET", ChatBackend.accountPath);
    assert.equal(page.requests.openAccountChecks, 1, name);

    end(page);

    assert.equal(page.requests.openAccountChecks, 0, name);
  }
});

// The owner's decision of 17 December 2026: no request for a subagent that waits goes after the stop of the capture.
// The reader tells the shell before it ends the account checks, because the end of a check lets the requests go.
test(`${scenario}: in ChatGPT, at the stop of the capture the reader tells the shell before it ends an open account check`, () => {
  for (const cause of ["detach", "quit"] as const) {
    const page = alexPage();
    page.feed.request("m2", "GET", ChatBackend.accountPath);

    page.feed.captureStopped(cause);

    assert.deepEqual([page.requests.checksAtStops, page.requests.openAccountChecks], [[1], 0], cause);
  }
});

test(`${scenario}: in ChatGPT, the file-upload line at the claim names the user at the first PUT, and so does the gap line of an upload that no claim names`, () => {
  for (const [name, change] of changes) {
    const claimed = alexPage();
    claimed.sendUploadRequest("u1", reservationFlow);
    claimed.feed.finished("u1");
    claimed.sendPut("put1", reservationFlow);
    const after = change(claimed);
    claimed.sendClaim("c1");
    claimed.sendPrompt("r1", followUp);

    const notClaimed = alexPage();
    notClaimed.sendUploadRequest("u1", reservationFlow);
    notClaimed.feed.finished("u1");
    notClaimed.sendPut("put1", reservationFlow);
    change(notClaimed);
    notClaimed.feed.captureStopped("detach");

    assert.deepEqual(claimed.lines(), [`file-upload ${alex}`, `prompt ${after}`], name);
    // The second gap line is the capture-stopped gap line of the reader: its event is the stop.
    assert.deepEqual(notClaimed.lines(), [`gap ${alex}`, `gap ${after}`], name);
  }
});

test(`${scenario}: in ChatGPT, the gap line of a hand-off topic that does not come names the user of the prompt`, () => {
  for (const [name, change] of changes) {
    const page = alexPage();
    const sent = page.sendHandoff("r1");
    change(page);

    page.feed.waitUntil(new Date(Date.parse(sent) + 120_000).toISOString());
    page.receiveFrames(["[]"]);

    assert.deepEqual(page.lines(), [`prompt ${alex}`, `gap ${alex}`], name);
  }
});

/** The requests whose failure gives an error line, and the lines before the error line. Each request has no response yet. */
const failingRequests: readonly (readonly [string, (page: ChatGptTurns) => void, readonly string[]])[] = [
  ["a prompt request", (page) => page.sendPrompt("x1", followUp), ["prompt"]],
  ["an upload request", (page) => page.feed.request("x1", "POST", reservationFlow.path), []],
  [
    "the PUT of an upload",
    (page) => {
      page.sendUploadRequest("u1", reservationFlow);
      page.feed.finished("u1");
      page.startPut("x1", reservationFlow);
    },
    [],
  ],
];

test(`${scenario}: in ChatGPT, the error line of a request that fails after a sign-out or a change of the account names the user at its request event`, () => {
  for (const [changeName, change] of changes) {
    for (const [requestName, send, before] of failingRequests) {
      const name = `${changeName}, ${requestName}`;
      const page = alexPage();
      send(page);

      change(page);
      page.feed.failed("x1", "net::ERR_CONNECTION_RESET");

      assert.deepEqual(
        page.lines(),
        [...before, "error"].map((type) => `${type} ${alex}`),
        name,
      );
    }
  }
});

test(`${scenario}: in ChatGPT, the gap line of an upload response that the reader cannot read or did not get, and of a lost answer, names the user at the request event`, () => {
  const ends: readonly (readonly [string, (page: ChatGptTurns) => void, readonly string[]])[] = [
    ["an upload response with no reservation_id", (page) => page.feed.data("x1", "{}"), []],
    ["a lost upload response", (page) => page.feed.lost("x1", "response"), []],
  ];
  for (const [name, end, before] of ends) {
    const page = alexPage();
    page.feed.request("x1", "POST", reservationFlow.path);
    page.feed.response("x1", 200, "application/json");
    page.signIn("m2", sam);
    end(page);
    page.feed.finished("x1");

    assert.deepEqual(page.lines(), [...before, `gap ${alex}`], name);
  }

  const answer = alexPage();
  answer.sendPrompt("r1", followUp);
  answer.signIn("m2", sam);
  answer.feed.response("r1");
  answer.feed.lost("r1", "response");
  answer.feed.finished("r1");

  assert.deepEqual(answer.lines(), [`prompt ${alex}`, `gap ${alex}`]);
});

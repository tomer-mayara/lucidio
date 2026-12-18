import assert from "node:assert/strict";
import { test } from "node:test";
import type { LostCause } from "../../src/lucidio-app/capture/network-event.ts";
import type { MessageTree } from "../../src/lucidio-app/traffic-record/traffic-line.ts";
import { ClaudeFixtures } from "../fixtures/claude/claude-fixtures.ts";
import { ClaudeReaderHarness } from "../fixtures/claude-reader-harness.ts";
import { LostBodyMessages } from "../fixtures/lost-body-messages.ts";
import { MessageTreeBytes } from "../fixtures/message-tree-bytes.ts";
import type { NetworkEventFeed } from "../fixtures/network-event-feed.ts";
import { ProtobufBytes } from "../fixtures/protobuf-bytes.ts";
import type { RecordingRecordSink } from "../fixtures/recording-record-sink.ts";

// The reader of Claude (tickets T07, T14, T15, T16, T17, T18, T19, T23, T31, T32, T38 and T42 of the plan of more AI
// products). It reads the prompts with their files, also the files that the page sends inside a prompt, the changes of
// the model, the answers, the stops, the account and the sign-out, and writes an error line for a failed prompt
// request, for a failed change of the model in field 27, for a failed stop and for a failed stream request. A stop of
// an open answer gives a user-stopped error line.
// A request that it cannot read, and a body that the tap could not get, give a gap line. It names each other POST to
// the origin of Claude with no body, to find an answer at an address that it does not know (rule 13 of the browser
// capture plan), but not a request of the page to a connector (ticket T32). The tests give the reader a test address:
// no test opens Claude. The README of the fixtures of Claude gives the paths and the field numbers.

/** The address of Claude that the reader gets. */
const { product } = ClaudeReaderHarness;
/** A path on the origin of Claude that the reader does not know. */
const path = "/api/stream";
/** The path of each action on a conversation: a prompt, a stop, or the settings of the draft. */
const performActionPath = "/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/PerformAction";
/** The path of the PATCH of the model before a conversation, with a fake organization ID. The reader does not read it from ticket T15. */
const modelPath = "/api/organizations/00000000-0000-4000-8000-0000000d0001/model_selector_state/chat";
/** The path of the account request, with a fake organization ID. */
const appStartPath = "/edge-api/bootstrap/00000000-0000-4000-8000-0000000d0001/app_start";
/** The path of the account request that the page sent after the sign-out. */
const bootstrapPath = "/edge-api/bootstrap";
/** The path of the sign-out. */
const logoutPath = "/api/auth/logout";
/** A fake ID of a connector of the account (ticket T32). */
const connectorId = "00000000-0000-4000-8000-0000000c0001";
/** The path of a request of the page to a connector (ticket T32). */
const connectorPath = `/v1/toolbox/shttp/mcp/${connectorId}`;
/**
 * Paths near the path of a connector that the reader still names (ticket
 * T32): the path with no ID, the path with one more segment after the ID,
 * and another path under `/v1/toolbox/`.
 */
const nearConnectorPaths = [
  "/v1/toolbox/shttp/mcp",
  "/v1/toolbox/shttp/mcp/",
  `${connectorPath}/other`,
  `${connectorPath}/`,
  `/v1/toolbox/shttp/other/${connectorId}`,
] as const;
const endpoint = `POST ${product.origin}${path}`;
const unknownMessage = "The response is an event stream, but the app does not read this address.";

/** A reader of Claude that writes to a recording sink, and a feed that gives it network events. */
function claudeReader(): ClaudeReaderHarness {
  return new ClaudeReaderHarness();
}

/** The gap line of a streamed answer to a POST with this endpoint, with the product of Claude. The default is the POST to `path`. */
function unknownRequestGap(time: string, seq: number, gapEndpoint = endpoint): object {
  return { formatVersion: 2, time, seq, product: "claude-webapp", source: "browser", user: "unknown", type: "gap", reason: "unknown-request", message: unknownMessage, endpoint: gapEndpoint };
}

test("the reader of Claude names each other POST to the origin of Claude with no body, but not POST /v1/toolbox/shttp/mcp/<connector ID>", () => {
  const { reader } = claudeReader();
  const others = [path, "/", "/api/organizations/o1/chat_conversations", ...nearConnectorPaths];

  for (const address of others.map((other) => `${product.origin}${other}`)) {
    assert.deepEqual(reader.reads("POST", address), { requestBody: false, responseBody: false }, address);
  }
  assert.equal(reader.reads("POST", `${product.origin}${connectorPath}`), undefined);
});

// The tap gives no event of a request that the reader does not name. These events check that the reader still writes no
// line for them.
test("a request of the page to a connector, and its streamed response, give no line", () => {
  const { sink, feed } = claudeReader();

  feed.request("m1", "POST", connectorPath);
  feed.response("m1", 200, "text/event-stream");
  feed.data("m1", 'data: {"text":"Secret answer"}\n\n');
  feed.finished("m1");

  assert.deepEqual(sink.records, []);
});

test("a streamed answer to the path of a connector with no ID, with one more segment after the ID, or to another path under /v1/toolbox/ gives the unknown-request gap line", () => {
  for (const near of nearConnectorPaths) {
    const { sink, feed } = claudeReader();
    feed.request("m1", "POST", near);

    const answered = feed.response("m1", 200, "text/event-stream");
    feed.finished("m1");

    assert.deepEqual(sink.records, [unknownRequestGap(answered, 1, `POST ${product.origin}${near}`)], near);
  }
});

test("the reader of Claude names PerformAction with the bytes of its request body", () => {
  const { reader } = claudeReader();

  assert.deepEqual(reader.reads("POST", `${product.origin}${performActionPath}`), { requestBody: true, responseBody: false, bytes: true });
});

test("the reader of Claude names the account requests and the sign-out with their response bodies as text, and with no request body", () => {
  const { reader } = claudeReader();

  for (const [method, address] of [
    ["GET", appStartPath],
    ["GET", "/edge-api/bootstrap/o1/app_start"],
    ["GET", bootstrapPath],
    ["POST", logoutPath],
  ] as const) {
    assert.deepEqual(reader.reads(method, `${product.origin}${address}`), { requestBody: false, responseBody: true }, `${method} ${address}`);
  }
});

test("the reader of Claude does not name another method, another origin, another path of the model or of the account, or a WebSocket", () => {
  const { reader } = claudeReader();
  const others = [
    ["GET", `${product.origin}${path}`],
    ["PUT", `${product.origin}${path}`],
    ["POST", `https://other.example${path}`],
    ["POST", `https://claude.example.other${path}`],
    ["POST", `http://claude.example${path}`],
    ["GET", `${product.origin}${performActionPath}`],
    ["POST", `https://other.example${performActionPath}`],
    ["PATCH", `https://other.example${modelPath}`],
    ["PATCH", `${product.origin}/api/organizations//model_selector_state/chat`],
    ["PATCH", `${product.origin}/api/organizations/o1/o2/model_selector_state/chat`],
    ["PATCH", `${product.origin}/api/organizations/o1/model_selector_state/other`],
    ["PUT", `${product.origin}${modelPath}`],
    ["GET", `https://other.example${appStartPath}`],
    ["GET", `https://other.example${bootstrapPath}`],
    ["GET", `${product.origin}/edge-api/bootstrap//app_start`],
    ["GET", `${product.origin}/edge-api/bootstrap/o1/o2/app_start`],
    ["GET", `${product.origin}/edge-api/bootstrap/o1/other`],
    ["GET", `${product.origin}/edge-api/bootstrap/`],
    ["PUT", `${product.origin}${bootstrapPath}`],
    ["GET", `${product.origin}${logoutPath}`],
    ["POST", `https://other.example${logoutPath}`],
  ] as const;

  for (const [method, address] of others) assert.equal(reader.reads(method, address), undefined, `${method} ${address}`);
  assert.equal(reader.readsSocket("wss://claude.example/api/ws"), false);
});

test("a streamed answer with a status from 200 to 299 gives one unknown-request gap line at the time of the response, with the endpoint and no text of the body", () => {
  for (const [status, contentType] of [
    [200, "text/event-stream"],
    [299, "text/event-stream; charset=utf-8"],
  ] as const) {
    const { sink, feed } = claudeReader();
    feed.request("c1", "POST", path);

    const answered = feed.response("c1", status, contentType);
    // The tap gives no data of a request that the reader names with no body. This data checks that no line has it.
    feed.data("c1", 'data: {"text":"Secret answer"}\n\n');
    feed.finished("c1");

    assert.deepEqual(sink.records, [unknownRequestGap(answered, 1)], `${status} ${contentType}`);
  }
});

test("an answer that does not stream, a redirect, an HTTP error, a failure and an abort give no line, and the reader forgets the request at its end", () => {
  const { sink, feed } = claudeReader();
  // Each end is the last event of the request, as the tap gives it: `finished` after a response, the redirect, or `failed`.
  const ends: readonly ((requestId: string) => void)[] = [
    (requestId) => {
      feed.response(requestId, 200, "application/json");
      feed.finished(requestId);
    },
    (requestId) => {
      feed.response(requestId, 204, "");
      feed.finished(requestId);
    },
    (requestId) => feed.redirect(requestId, 303),
    (requestId) => {
      feed.response(requestId, 500, "text/event-stream");
      feed.finished(requestId);
    },
    (requestId) => feed.failed(requestId, "net::ERR_CONNECTION_RESET"),
    (requestId) => feed.failed(requestId, "net::ERR_ABORTED"),
  ];

  for (const [index, end] of ends.entries()) {
    feed.request(`c${index}`, "POST", path);
    end(`c${index}`);
    // A streamed response with the ID of a request that ended gives no line: the reader forgot the request.
    feed.response(`c${index}`);
  }

  assert.deepEqual(sink.records, []);
});

test("each streamed answer gives its own gap line, with the next seq of the counter", () => {
  const { sink, feed } = claudeReader();
  feed.request("c1", "POST", path);
  feed.request("c2", "POST", path);

  const second = feed.response("c2");
  const first = feed.response("c1");

  assert.deepEqual(sink.records, [unknownRequestGap(second, 1), unknownRequestGap(first, 2)]);
});

/** The message of the capture-stopped gap line of each cause of a stop other than a quit. */
const stopMessages = {
  crash: "The page crashed.",
  detach: "The debugger of the page detached.",
  enable: "The command Network.enable failed or did not end in 5 seconds.",
} as const;

test("a stop of the capture with the cause crash, detach or enable gives a capture-stopped gap line with the product of Claude, and a quit gives no line", () => {
  for (const cause of ["crash", "detach", "enable", "quit"] as const) {
    const { sink, feed } = claudeReader();

    const stopped = feed.captureStopped(cause);

    const lines = cause === "quit" ? [] : [{ formatVersion: 2, time: stopped, seq: 1, product: "claude-webapp", source: "browser", user: "unknown", type: "gap", reason: "capture-stopped", message: stopMessages[cause] }];
    assert.deepEqual(sink.records, lines, cause);
  }
});

test("after a stop of the capture, the reader forgets the open requests, and reads the new requests as before", () => {
  const { sink, feed } = claudeReader();
  feed.request("c1", "POST", path);
  feed.captureStopped("detach");

  feed.response("c1");
  feed.request("c2", "POST", path);
  const answered = feed.response("c2");

  assert.deepEqual(
    sink.records.map((record) => (record.type === "gap" ? `${record.reason} ${record.seq}` : record.type)),
    ["capture-stopped 1", "unknown-request 2"],
  );
  assert.equal(sink.records[1]?.time, answered);
});

/** The fields of each prompt line of the reader of Claude. */
const promptBase = { formatVersion: 2, product: "claude-webapp", source: "browser", user: "unknown", type: "prompt" } as const;

/** The page sends the request of the sample with this name to PerformAction, and Claude answers it. Returns the time of the request. */
function sendAction(feed: NetworkEventFeed, requestId: string, name: string): string {
  const time = feed.requestBytes(requestId, "POST", performActionPath, ClaudeFixtures.body(name));
  feed.response(requestId, 200, "application/proto");
  feed.finished(requestId);
  return time;
}

/** The page changes the model of `conversation1` to `model`, with the action of field 27 (ticket T31), and Claude answers it. */
function changeModel(feed: NetworkEventFeed, requestId: string, model: string): void {
  sendBody(
    feed,
    requestId,
    changedBody(modelChangeSample, (tree) => {
      tree["27"] = { 1: { 2: model } };
    }),
  );
  feed.response(requestId, 200, "application/proto");
  feed.finished(requestId);
}

test("a prompt gives a prompt line at the time of its request, with the conversation ID as the thread ID, the ID of the prompt message, the model and the text", () => {
  const { sink, feed } = claudeReader();

  const sent = sendAction(feed, "p1", "prompt-new-conversation.request.message.json");

  assert.deepEqual(sink.records, [
    {
      ...promptBase,
      time: sent,
      seq: 1,
      threadId: "00000000-0000-4000-8000-0000000c0001",
      messageId: "00000000-0000-4000-8000-0000000a0001",
      model: "claude-a",
      text: "Say hello in one short sentence.",
    },
  ]);
});

test("the settings of the draft, the stop and the action that attaches a file give no line", () => {
  const { sink, feed } = claudeReader();

  for (const [index, name] of ["draft-settings.request.message.json", "stop.request.message.json", "attach-file.request.message.json"].entries()) {
    sendAction(feed, `a${index}`, name);
  }

  assert.deepEqual(sink.records, []);
});

test("when the page named no model yet, a prompt with no model in its request gives a prompt line with no model", () => {
  const { sink, feed } = claudeReader();

  const sent = sendAction(feed, "p1", "prompt-reopened-conversation.request.message.json");

  assert.deepEqual(sink.records, [
    {
      ...promptBase,
      time: sent,
      seq: 1,
      threadId: "00000000-0000-4000-8000-0000000c0001",
      messageId: "00000000-0000-4000-8000-0000000a0009",
      text: "Name one fruit in one short sentence.",
    },
  ]);
});

/** The model of each prompt line of the sink, in the order of the lines. */
function promptModels(sink: RecordingRecordSink): (string | undefined)[] {
  return sink.records.map((record) => (record.type === "prompt" ? record.model : `${record.type} line`));
}

test("a prompt with no model in its request gets the model of an earlier prompt", () => {
  const { sink, feed } = claudeReader();

  sendAction(feed, "p1", "prompt-new-conversation.request.message.json");
  sendAction(feed, "p2", "prompt-next.request.message.json");
  sendAction(feed, "p3", "prompt-other-model.request.message.json");
  sendAction(feed, "p4", "prompt-to-stop.request.message.json");

  assert.deepEqual(promptModels(sink), ["claude-a", "claude-a", "claude-b", "claude-b"]);
});

test("after a stop of the capture, the reader keeps the last model of each conversation", () => {
  const { sink, feed } = claudeReader();

  changeModel(feed, "m1", "claude-b");
  feed.captureStopped("detach");
  sendAction(feed, "p1", "prompt-next.request.message.json");

  assert.deepEqual(promptModels(sink), ["gap line", "claude-b"]);
});

/** The email of the account in app-start.response.json. */
const email = "alex@example.org";
/** The response of the account request, as in app-start.response.json. */
const appStart = ClaudeFixtures.text("app-start.response.json");

/**
 * The page sends the request `method path`, and Claude answers with a JSON body in these pieces. With no piece, the
 * response has no body, as the tap gives an HTTP error.
 */
function answerJson(feed: NetworkEventFeed, requestId: string, method: string, path: string, pieces: readonly string[], status = 200): void {
  feed.request(requestId, method, path);
  feed.response(requestId, status, "application/json");
  for (const piece of pieces) feed.data(requestId, piece);
  feed.finished(requestId);
}

/** The user of each line of the sink, in the order of the lines. */
function users(sink: RecordingRecordSink): string[] {
  return sink.records.map((record) => record.user);
}

test("the lines after the response of the account request name the email of the account, and the lines before name the user unknown", () => {
  const { sink, feed } = claudeReader();
  feed.request("a1", "GET", appStartPath);
  feed.response("a1", 200, "application/json");

  // The response is not complete when the page sends the first prompt.
  sendAction(feed, "p1", "prompt-new-conversation.request.message.json");
  feed.data("a1", appStart.slice(0, 20));
  feed.data("a1", appStart.slice(20));
  feed.finished("a1");
  sendAction(feed, "p2", "prompt-next.request.message.json");

  assert.deepEqual(users(sink), ["unknown", email]);
});

test("the reader keeps only the email of the account: no line has another value of the response of the account request", () => {
  const { sink, feed } = claudeReader();
  const sample = JSON.parse(appStart) as { account: { uuid: string; email_address: string } };
  // The response of Claude also has the name of the account. The README gives no field for it, so the test makes up a field.
  answerJson(feed, "a1", "GET", appStartPath, [JSON.stringify({ account: { ...sample.account, full_name: "Alex Example" } })]);

  sendAction(feed, "p1", "prompt-new-conversation.request.message.json");
  feed.captureStopped("crash");

  assert.deepEqual(users(sink), [email, email]);
  assert.doesNotMatch(JSON.stringify(sink.records), new RegExp(`Alex Example|${sample.account.uuid}`));
});

test("after a sign-out, the lines name the user unknown again, until the next account response: the response of the sign-out, or an account response with no account", () => {
  for (const [method, path, name] of [
    ["POST", logoutPath, "logout.response.json"],
    ["GET", bootstrapPath, "bootstrap-signed-out.response.json"],
    ["GET", appStartPath, "bootstrap-signed-out.response.json"],
  ] as const) {
    const { sink, feed } = claudeReader();
    answerJson(feed, "a1", "GET", appStartPath, [appStart]);
    sendAction(feed, "p1", "prompt-new-conversation.request.message.json");

    answerJson(feed, "s1", method, path, [ClaudeFixtures.text(name)]);
    sendAction(feed, "p2", "prompt-next.request.message.json");
    answerJson(feed, "a2", "GET", appStartPath, [appStart]);
    sendAction(feed, "p3", "prompt-to-stop.request.message.json");

    assert.deepEqual(users(sink), [email, "unknown", email], `${method} ${path}`);
  }
});

test("an account response whose account has no email gives the user unknown", () => {
  for (const account of [{ uuid: "00000000-0000-4000-8000-0000000d0002" }, { email_address: "" }, { email_address: 7 }]) {
    const { sink, feed } = claudeReader();
    answerJson(feed, "a1", "GET", appStartPath, [appStart]);
    sendAction(feed, "p1", "prompt-new-conversation.request.message.json");

    answerJson(feed, "a2", "GET", appStartPath, [JSON.stringify({ account })]);
    sendAction(feed, "p2", "prompt-next.request.message.json");

    assert.deepEqual(users(sink), [email, "unknown"], JSON.stringify(account));
  }
});

test("an account response or a sign-out response with a body of another form does not change the user", () => {
  const { sink, feed } = claudeReader();
  answerJson(feed, "a0", "GET", appStartPath, [appStart]);
  const responses = [
    ...["not JSON", "[]", "null", "{}", '{"account":"alex@example.net"}', '{"account":["alex@example.net"]}', '{"success":true}'].map((body) => ["GET", appStartPath, body] as const),
    ...["not JSON", "{}", '{"account":"alex@example.net"}'].map((body) => ["GET", bootstrapPath, body] as const),
    ...["not JSON", "[]", "{}", '{"success":false}', '{"success":"true"}', '{"account":null}'].map((body) => ["POST", logoutPath, body] as const),
  ];

  for (const [index, [method, path, body]] of responses.entries()) answerJson(feed, `r${index}`, method, path, [body]);
  sendAction(feed, "p1", "prompt-new-conversation.request.message.json");

  assert.deepEqual(users(sink), [email]);
});

test("an account request or a sign-out with no body, an HTTP error, a redirect, a failure or an abort does not change the user, and gives no error line", () => {
  const { sink, feed } = claudeReader();
  answerJson(feed, "a0", "GET", appStartPath, [appStart]);

  for (const [index, [method, path]] of ([
    ["GET", appStartPath],
    ["GET", bootstrapPath],
    ["POST", logoutPath],
  ] as const).entries()) {
    // Each end as the tap gives it. The tap gives no body of an HTTP error.
    answerJson(feed, `r${index}-empty`, method, path, []);
    answerJson(feed, `r${index}-401`, method, path, [], 401);
    answerJson(feed, `r${index}-500`, method, path, [], 500);
    feed.request(`r${index}-redirect`, method, path);
    feed.redirect(`r${index}-redirect`, 302);
    for (const errorText of ["net::ERR_INTERNET_DISCONNECTED", "net::ERR_ABORTED"]) {
      feed.request(`r${index}-${errorText}`, method, path);
      feed.failed(`r${index}-${errorText}`, errorText);
    }
  }
  sendAction(feed, "p1", "prompt-new-conversation.request.message.json");

  assert.deepEqual(users(sink), [email]);
});

test("a redirect and an HTTP error end the account request or the sign-out: a body after them does not change the user", () => {
  const { sink, feed } = claudeReader();
  answerJson(feed, "a0", "GET", appStartPath, [appStart]);
  const signedOut = ClaudeFixtures.text("bootstrap-signed-out.response.json");
  const bodies = { [appStartPath]: signedOut, [bootstrapPath]: signedOut, [logoutPath]: ClaudeFixtures.text("logout.response.json") };

  for (const [method, path] of [
    ["GET", appStartPath],
    ["GET", bootstrapPath],
    ["POST", logoutPath],
  ] as const) {
    for (const status of [301, 302, 303, 307, 308, 400, 401, 404, 500, 599]) {
      // The tap gives no body after these statuses. This body shows that the reader ended the request.
      answerJson(feed, `${path}-${status}`, method, path, [bodies[path]], status);
    }
  }
  sendAction(feed, "p1", "prompt-new-conversation.request.message.json");

  assert.deepEqual(users(sink), [email]);
});

test("after a redirect of the account request, the reader reads the request to the new address, with the same request ID", () => {
  const { sink, feed } = claudeReader();
  feed.request("a1", "GET", bootstrapPath);
  feed.redirect("a1", 307);

  answerJson(feed, "a1", "GET", appStartPath, [appStart]);
  sendAction(feed, "p1", "prompt-new-conversation.request.message.json");

  assert.deepEqual(users(sink), [email]);
});

test("a 304 Not Modified of the account request with a body still gives the email: 304 is not a redirect and not an HTTP error", () => {
  const { sink, feed } = claudeReader();

  answerJson(feed, "a1", "GET", appStartPath, [appStart], 304);
  sendAction(feed, "p1", "prompt-new-conversation.request.message.json");

  assert.deepEqual(users(sink), [email]);
});

test("after a stop of the capture, the reader keeps the user, and forgets an account response that was not complete", () => {
  const { sink, feed } = claudeReader();
  answerJson(feed, "a1", "GET", appStartPath, [appStart]);
  feed.request("a2", "GET", bootstrapPath);
  feed.response("a2", 200, "application/json");

  feed.captureStopped("detach");
  // No event of the open request comes after the stop. These events show that the reader forgot the request.
  feed.data("a2", ClaudeFixtures.text("bootstrap-signed-out.response.json"));
  feed.finished("a2");
  sendAction(feed, "p1", "prompt-new-conversation.request.message.json");

  assert.deepEqual(users(sink), [email, email]);
});

/** The endpoint of PerformAction on the error line of a prompt request. */
const performActionEndpoint = `POST ${product.origin}${performActionPath}`;
/** The sample of the first prompt of a new conversation. */
const firstPrompt = "prompt-new-conversation.request.message.json";
/** The sample of the change of the model inside a conversation (ticket T31), with the model "claude-b" in 27.1.2. */
const modelChangeSample = "model-change.request.message.json";
/** The sample of the prompt after the change of the model. It has no model in its request. */
const promptAfterModelChange = "prompt-after-model-change.request.message.json";
/** The fields of each error line of a request of PerformAction, with this thread ID, or with no thread ID. */
function errorFields(threadId: string | undefined): object {
  return { formatVersion: 2, product: "claude-webapp", source: "browser", user: "unknown", type: "error", ...(threadId === undefined ? {} : { threadId }), endpoint: performActionEndpoint };
}
/** The fields of each error line of a request of `firstPrompt`: the thread ID is its conversation ID. */
const errorBase = errorFields("00000000-0000-4000-8000-0000000c0001");

/** The page sends a request to PerformAction with this body. Returns the time of the request. The test gives its end. */
function sendBody(feed: NetworkEventFeed, requestId: string, body: Uint8Array): string {
  return feed.requestBytes(requestId, "POST", performActionPath, body);
}

/** The body of the sample with this name, after `change` changed a copy of its tree. */
function changedBody(name: string, change: (tree: Record<string, Record<string, unknown>>) => void): Uint8Array {
  const tree = structuredClone(ClaudeFixtures.tree(name)) as Record<string, Record<string, unknown>>;
  change(tree);
  return MessageTreeBytes.message(tree as unknown as MessageTree);
}

/** The type and the time of each line of the sink, and the category of an error line, in the order of the lines. */
function typesAndTimes(sink: RecordingRecordSink): string[] {
  return sink.records.map((record) => (record.type === "error" ? `error ${record.category} ${record.time}` : `${record.type} ${record.time}`));
}

test("a prompt request with an HTTP error gives its prompt line, and then one error line at the time of the response, with the endpoint, the category and the status", () => {
  for (const [status, category] of [
    [401, "auth"],
    [500, "server"],
  ] as const) {
    const { sink, feed } = claudeReader();
    sendBody(feed, "p1", ClaudeFixtures.body(firstPrompt));

    const refused = feed.response("p1", status, "application/json");
    // The tap gives no body of an HTTP error: the end of the request comes next.
    feed.finished("p1");

    assert.deepEqual(
      sink.records.map((record) => record.type),
      ["prompt", "error"],
      `${status}`,
    );
    assert.deepEqual(sink.records[1], { ...errorBase, time: refused, seq: 2, category, httpStatus: status }, `${status}`);
  }
});

test("a prompt request whose connection closes, before or after the start of the response, gives one network error line with the browser's error text", () => {
  for (const [responseStarted, errorText] of [
    [false, "net::ERR_INTERNET_DISCONNECTED"],
    [true, "net::ERR_CONNECTION_RESET"],
  ] as const) {
    const { sink, feed } = claudeReader();
    sendBody(feed, "p1", ClaudeFixtures.body(firstPrompt));
    if (responseStarted) feed.response("p1", 200, "application/proto");

    const closed = feed.failed("p1", errorText);

    assert.deepEqual(
      sink.records.map((record) => record.type),
      ["prompt", "error"],
      errorText,
    );
    assert.deepEqual(sink.records[1], { ...errorBase, time: closed, seq: 2, category: "network", detail: errorText }, errorText);
  }
});

test("an abort of a prompt request by the page, a redirect and a complete response give no error line", () => {
  const { sink, feed } = claudeReader();

  const aborted = sendBody(feed, "p1", ClaudeFixtures.body(firstPrompt));
  feed.failed("p1", "net::ERR_ABORTED");
  const redirected = sendBody(feed, "p2", ClaudeFixtures.body("prompt-next.request.message.json"));
  feed.redirect("p2", 307);
  const answered = sendAction(feed, "p3", "prompt-other-model.request.message.json");
  // A failure with the ID of a request that ended gives no line: the reader forgot the request.
  for (const requestId of ["p1", "p2", "p3"]) feed.failed(requestId, "net::ERR_CONNECTION_RESET");

  assert.deepEqual(typesAndTimes(sink), [`prompt ${aborted}`, `prompt ${redirected}`, `prompt ${answered}`]);
});

test("the page sends a failed prompt again with the same message IDs: the reader writes the prompt line one time, and one error line for each failed try", () => {
  const { sink, feed } = claudeReader();
  const body = ClaudeFixtures.body(firstPrompt);

  // The first two tries fail as in step 9 of the README of the fixtures of Claude (the network off). The third try gets
  // an HTTP error, and the fourth try gets its response.
  const sent = sendBody(feed, "p1", body);
  const first = feed.failed("p1", "net::ERR_INTERNET_DISCONNECTED");
  sendBody(feed, "p2", body);
  const second = feed.failed("p2", "net::ERR_INTERNET_DISCONNECTED");
  sendBody(feed, "p3", body);
  const third = feed.response("p3", 401, "application/json");
  feed.finished("p3");
  sendAction(feed, "p4", firstPrompt);

  assert.deepEqual(typesAndTimes(sink), [`prompt ${sent}`, `error network ${first}`, `error network ${second}`, `error auth ${third}`]);
  assert.deepEqual(
    sink.records.map((record) => record.seq),
    [1, 2, 3, 4],
  );
});

test("after a failed prompt, a prompt with another prompt message, or with the same prompt message in another conversation, gives its own prompt line", () => {
  const otherConversation = changedBody(firstPrompt, (tree) => {
    Object.assign(tree["1"] ?? {}, { 2: "00000000-0000-4000-8000-0000000c0009" });
  });
  for (const [name, body] of [
    ["another prompt message", ClaudeFixtures.body("prompt-next.request.message.json")],
    ["another conversation", otherConversation],
  ] as const) {
    const { sink, feed } = claudeReader();
    const sent = sendBody(feed, "p1", ClaudeFixtures.body(firstPrompt));
    const failed = feed.failed("p1", "net::ERR_INTERNET_DISCONNECTED");

    const next = sendBody(feed, "p2", body);
    feed.response("p2", 200, "application/proto");
    feed.finished("p2");

    assert.deepEqual(typesAndTimes(sink), [`prompt ${sent}`, `error network ${failed}`, `prompt ${next}`], name);
  }
});

/** The text of `firstPrompt`. */
const firstText = "Say hello in one short sentence.";
/** The body of `firstPrompt` with no model in its request (no field 2.7). */
const firstPromptWithNoModel = changedBody(firstPrompt, (tree) => {
  delete tree["2"]?.["7"];
});

/** The text and the model of each prompt line of the sink, in the order of the lines. */
function textsAndModels(sink: RecordingRecordSink): string[] {
  return sink.records.flatMap((record) => (record.type === "prompt" ? [`${record.text} | ${record.model ?? "no model"}`] : []));
}

test("after a failed prompt, a prompt with the same IDs and another text or another model in its request gives a new prompt line with the new values", () => {
  for (const [name, body, line] of [
    [
      "another text",
      changedBody(firstPrompt, (tree) => {
        Object.assign(tree["2"] ?? {}, { 3: "Say hi in one short sentence." });
      }),
      "Say hi in one short sentence. | claude-a",
    ],
    [
      "another model",
      changedBody(firstPrompt, (tree) => {
        Object.assign(tree["2"] ?? {}, { 7: { 2: "claude-b" } });
      }),
      `${firstText} | claude-b`,
    ],
  ] as const) {
    const { sink, feed } = claudeReader();
    sendBody(feed, "p1", ClaudeFixtures.body(firstPrompt));
    feed.failed("p1", "net::ERR_INTERNET_DISCONNECTED");

    sendBody(feed, "p2", body);
    feed.response("p2", 200, "application/proto");
    feed.finished("p2");

    assert.deepEqual(textsAndModels(sink), [`${firstText} | claude-a`, line], name);
  }
});

test("after a failed prompt with no model in its request, a change of the model gives a new prompt line with the new model, for the same prompt", () => {
  const { sink, feed } = claudeReader();
  changeModel(feed, "m1", "claude-a");
  sendBody(feed, "p1", firstPromptWithNoModel);
  feed.failed("p1", "net::ERR_INTERNET_DISCONNECTED");

  changeModel(feed, "m2", "claude-b");
  sendBody(feed, "p2", firstPromptWithNoModel);
  feed.response("p2", 200, "application/proto");
  feed.finished("p2");

  assert.deepEqual(textsAndModels(sink), [`${firstText} | claude-a`, `${firstText} | claude-b`]);
});

test("a failed prompt with no model in its request, sent again with no change of the model, gives one prompt line, also when the page named no model", () => {
  for (const pageModel of [undefined, "claude-a"]) {
    const { sink, feed } = claudeReader();
    if (pageModel !== undefined) changeModel(feed, "m1", pageModel);

    sendBody(feed, "p1", firstPromptWithNoModel);
    feed.failed("p1", "net::ERR_INTERNET_DISCONNECTED");
    sendBody(feed, "p2", firstPromptWithNoModel);
    feed.response("p2", 200, "application/proto");
    feed.finished("p2");

    assert.deepEqual(textsAndModels(sink), [`${firstText} | ${pageModel ?? "no model"}`], pageModel ?? "no model");
  }
});

test("a prompt with no ID of the prompt message gives a prompt line each time, also when the page sends the same body again", () => {
  const { sink, feed } = claudeReader();
  const noMessageId = changedBody(firstPrompt, (tree) => {
    delete tree["2"]?.["1"];
  });

  const first = sendBody(feed, "p1", noMessageId);
  const failed = feed.failed("p1", "net::ERR_INTERNET_DISCONNECTED");
  const again = sendBody(feed, "p2", noMessageId);
  feed.response("p2", 200, "application/proto");
  feed.finished("p2");

  assert.deepEqual(typesAndTimes(sink), [`prompt ${first}`, `error network ${failed}`, `prompt ${again}`]);
  assert.deepEqual(
    sink.records.map((record) => (record.type === "prompt" ? record.messageId : "no prompt line")),
    [undefined, "no prompt line", undefined],
  );
});

test("the reader keeps the values of the last prompt line only: the same prompt after another prompt gives a new prompt line", () => {
  const { sink, feed } = claudeReader();

  const first = sendAction(feed, "p1", firstPrompt);
  const next = sendAction(feed, "p2", "prompt-next.request.message.json");
  const again = sendAction(feed, "p3", firstPrompt);

  assert.deepEqual(typesAndTimes(sink), [`prompt ${first}`, `prompt ${next}`, `prompt ${again}`]);
});

test("a failed action that is not a prompt, not a stop and not a change of the model gives no line", () => {
  const { sink, feed } = claudeReader();

  // A failed change of the model inside a conversation, the action of field 27, gives an error line (ticket T31), and a
  // failed stop gives one too (ticket T17).
  const actions = ["draft-settings.request.message.json", "attach-file.request.message.json"];
  for (const [index, name] of actions.entries()) {
    sendBody(feed, `a${index}-401`, ClaudeFixtures.body(name));
    feed.response(`a${index}-401`, 401, "application/json");
    feed.finished(`a${index}-401`);
    sendBody(feed, `a${index}-closed`, ClaudeFixtures.body(name));
    feed.failed(`a${index}-closed`, "net::ERR_INTERNET_DISCONNECTED");
  }

  assert.deepEqual(sink.records, []);
});

test("after a stop of the capture, the reader forgets an open prompt request: a later failure of it gives no error line", () => {
  const { sink, feed } = claudeReader();
  const sent = sendBody(feed, "p1", ClaudeFixtures.body(firstPrompt));

  const stopped = feed.captureStopped("detach");
  // No event of the open request comes after the stop. This event shows that the reader forgot the request.
  feed.failed("p1", "net::ERR_INTERNET_DISCONNECTED");

  assert.deepEqual(typesAndTimes(sink), [`prompt ${sent}`, `gap ${stopped}`]);
});

// Ticket T19, row 1: a request of PerformAction that the reader cannot read gives a gap line, and no prompt line. The
// message of the gap line is a fixed text with field numbers only. Its thread ID is the conversation ID in 1.2, when the
// reader can read it.

/** The conversation ID of `firstPrompt` and of prompt-next.request.message.json. */
const conversation1 = "00000000-0000-4000-8000-0000000c0001";
/** The conversation ID of stop.request.message.json. */
const conversation2 = "00000000-0000-4000-8000-0000000c0002";

/** A gap line about a request of PerformAction, with the thread ID when the reader knows it. */
function actionGap(time: string, seq: number, reason: string, message: string, threadId?: string): object {
  return {
    formatVersion: 2,
    time,
    seq,
    product: "claude-webapp",
    source: "browser",
    user: "unknown",
    type: "gap",
    reason,
    message,
    ...(threadId === undefined ? {} : { threadId }),
    endpoint: performActionEndpoint,
  };
}

/** The body of a request of PerformAction whose action is in the field `number`, with the head of stop.request.message.json. */
function actionBody(number: number, action: MessageTree, head: MessageTree | number = ClaudeFixtures.tree("stop.request.message.json")["1"] as MessageTree): Uint8Array {
  return MessageTreeBytes.message({ 1: head, [number]: action } as MessageTree);
}

/** The cases of a request of PerformAction that the reader cannot read: the body, the cause, and the thread ID of the gap line. */
const unreadable: readonly { readonly name: string; readonly body: Uint8Array; readonly cause: string; readonly threadId?: string }[] = [
  {
    name: "a prompt with no text",
    body: changedBody("prompt-next.request.message.json", (tree) => {
      delete tree["2"]?.["3"];
    }),
    cause: "The prompt has no text in field 2.3.",
    threadId: conversation1,
  },
  {
    name: "a text of the wrong type",
    body: changedBody("prompt-next.request.message.json", (tree) => {
      Object.assign(tree["2"] ?? {}, { 3: 7 });
    }),
    cause: "Field 2.3 is not a text.",
    threadId: conversation1,
  },
  {
    name: "a prompt of the wrong type",
    body: changedBody("prompt-next.request.message.json", (tree) => {
      tree["2"] = 7 as unknown as Record<string, unknown>;
    }),
    cause: "Field 2 is not a message.",
    threadId: conversation1,
  },
  {
    name: "a conversation ID of the wrong type",
    body: changedBody("prompt-next.request.message.json", (tree) => {
      Object.assign(tree["1"] ?? {}, { 2: 7 });
    }),
    cause: "Field 1.2 is not a text.",
  },
  {
    name: "a body that is not a protobuf message",
    // A frame of the Connect protocol starts with the flag 0: a tag with the field number 0.
    body: ProtobufBytes.frame(0, ClaudeFixtures.body("prompt-next.request.message.json")),
    cause: "The body is not a protobuf message: field number not from 1 to 536870911.",
  },
  {
    name: "a body with no action",
    body: MessageTreeBytes.message({ 1: ClaudeFixtures.tree("stop.request.message.json")["1"] } as MessageTree),
    cause: "The body has no action: it has only field 1.",
    threadId: conversation2,
  },
  {
    // Ticket T31: the action of field 27, a change of the model inside a conversation, with no model in 27.1.2.
    name: "a change of the model with no model",
    body: changedBody("model-change.request.message.json", (tree) => {
      tree["27"] = { 1: {} };
    }),
    cause: "The change of the model has no model in field 27.1.2.",
    threadId: conversation1,
  },
  {
    // Ticket T15, row 5: the reader keeps the last model for each conversation, so a change of the model needs one.
    name: "a change of the model with a conversation ID of the wrong type",
    body: changedBody("model-change.request.message.json", (tree) => {
      Object.assign(tree["1"] ?? {}, { 2: 7 });
    }),
    cause: "Field 1.2 is not a text.",
  },
  {
    name: "a change of the model with no conversation ID",
    body: changedBody("model-change.request.message.json", (tree) => {
      delete tree["1"]?.["2"];
    }),
    cause: "The change of the model has no conversation ID in field 1.2.",
  },
  {
    // Ticket T17: the stop names its answer message in 3.1.
    name: "a stop with no ID of the answer message",
    body: changedBody("stop.request.message.json", (tree) => {
      tree["3"] = { 2: 1 };
    }),
    cause: "The stop has no ID of the answer message in field 3.1.",
    threadId: conversation2,
  },
];

test("a request of PerformAction that the reader cannot read gives one unreadable-request gap line at the time of the request, with the cause as its message, and no prompt line", () => {
  for (const { name, body, cause, threadId } of unreadable) {
    const { sink, feed } = claudeReader();

    const sent = sendBody(feed, "p1", body);
    feed.response("p1", 200, "application/proto");
    feed.finished("p1");

    assert.deepEqual(sink.records, [actionGap(sent, 1, "unreadable-request", cause, threadId)], name);
  }
});

test("a request of PerformAction with no body, and no lost event right after it, gives the unreadable-request gap line at the time of the request, also when the next event is of another request or a stop", () => {
  const nextRequest = claudeReader();
  const sent = nextRequest.feed.requestBytes("p1", "POST", performActionPath);
  const next = sendAction(nextRequest.feed, "p2", firstPrompt);
  assert.deepEqual(typesAndTimes(nextRequest.sink), [`gap ${sent}`, `prompt ${next}`]);
  assert.deepEqual(nextRequest.sink.records[0], actionGap(sent, 1, "unreadable-request", "The request has no body."));

  for (const cause of ["quit", "detach"] as const) {
    const stop = claudeReader();
    const sentBeforeStop = stop.feed.requestBytes("p1", "POST", performActionPath);
    stop.feed.captureStopped(cause);
    assert.deepEqual(stop.sink.records[0], actionGap(sentBeforeStop, 1, "unreadable-request", "The request has no body."), cause);
  }
});

test("a later failure of a request with an unreadable-request gap line still gives its error line, with the thread ID when the reader knows it", () => {
  for (const { name, body, threadId } of unreadable) {
    const { sink, feed } = claudeReader();
    sendBody(feed, "p1", body);
    const refused = feed.response("p1", 401, "application/json");
    feed.finished("p1");
    sendBody(feed, "p2", body);
    const closed = feed.failed("p2", "net::ERR_INTERNET_DISCONNECTED");

    const base = errorFields(threadId);
    assert.deepEqual(
      sink.records.map((record) => record.type),
      ["gap", "error", "gap", "error"],
      name,
    );
    assert.deepEqual(sink.records[1], { ...base, time: refused, seq: 2, category: "auth", httpStatus: 401 }, name);
    assert.deepEqual(sink.records[3], { ...base, time: closed, seq: 4, category: "network", detail: "net::ERR_INTERNET_DISCONNECTED" }, name);
  }
});

test("an action whose field number the reader does not know gives one unknown-request gap line at the time of the request, with the number in its message, and its failure gives no error line", () => {
  const { sink, feed } = claudeReader();

  const sent = sendBody(feed, "u1", actionBody(22, { 1: "00000000-0000-4000-8000-0000000b0004" }));
  feed.response("u1", 401, "application/json");
  feed.finished("u1");
  // A head whose conversation ID the reader cannot read gives no thread ID.
  const noThread = sendBody(feed, "u2", actionBody(7, { 1: 1 }, { 2: 7 }));
  feed.failed("u2", "net::ERR_INTERNET_DISCONNECTED");

  assert.deepEqual(sink.records, [
    actionGap(sent, 1, "unknown-request", "The app does not know the action in field 22.", conversation2),
    actionGap(noThread, 2, "unknown-request", "The app does not know the action in field 7."),
  ]);
});

test("the reader knows the actions of the fields 2, 3, 9, 15 and 27: a known action next to a field that the reader does not know is still that action", () => {
  const { sink, feed } = claudeReader();

  // The README has no sample of the action of field 9: in the recording, 9.1.17 was a word for the effort of the thinking.
  sendBody(feed, "s1", actionBody(9, { 1: { 17: "high" } }));
  const stop = structuredClone(ClaudeFixtures.tree("stop.request.message.json"));
  sendBody(feed, "s2", MessageTreeBytes.message({ ...stop, 22: 1 } as MessageTree));
  const prompt = structuredClone(ClaudeFixtures.tree(firstPrompt));
  const sent = sendBody(feed, "p1", MessageTreeBytes.message({ ...prompt, 22: 1 } as MessageTree));
  // The action of field 27 changes the model of the next prompt (ticket T31).
  const change = structuredClone(ClaudeFixtures.tree(modelChangeSample));
  sendBody(feed, "m1", MessageTreeBytes.message({ ...change, 22: 1 } as MessageTree));
  const next = sendAction(feed, "p2", promptAfterModelChange);

  assert.deepEqual(typesAndTimes(sink), [`prompt ${sent}`, `prompt ${next}`]);
  assert.deepEqual(promptModels(sink), ["claude-a", "claude-b"]);
});

// Ticket T19, row 3: the tap could not get a body that the reader names (the lost event, rule 14 of the browser capture
// plan). The lost event has the cause of the loss, and the message of the gap line tells that cause (ticket ER22): the
// CDP command of the body did not end in 5 seconds, the browser refused it or gave no body, the request body has a
// content encoding that the tap cannot remove, or it is larger than 16 MiB with gzip removed. Unless a test gives
// another cause, the cause is a timeout. A lost request body comes right after its request event, which then has no
// body.

/** A not-available gap line about the request `endpoint`, with no thread ID, for a body that the tap lost for `cause`. */
function lostGap(time: string, seq: number, body: "request" | "response", endpoint: string, user = "unknown", cause: LostCause = "timeout"): object {
  return { formatVersion: 2, time, seq, product: "claude-webapp", source: "browser", user, type: "gap", reason: "not-available", message: LostBodyMessages[body][cause], endpoint };
}

test("a lost request body of PerformAction gives only one not-available gap line, at the time of the lost event, with the endpoint and no thread ID", () => {
  const { sink, feed } = claudeReader();

  feed.requestBytes("p1", "POST", performActionPath);
  const lostAction = feed.lost("p1", "request");
  feed.response("p1", 200, "application/proto");
  feed.finished("p1");

  assert.deepEqual(sink.records, [lostGap(lostAction, 1, "request", performActionEndpoint)]);
});

test("a later failure of a request of PerformAction whose body is lost still gives its error line, with no thread ID", () => {
  const { sink, feed } = claudeReader();

  feed.requestBytes("p1", "POST", performActionPath);
  feed.lost("p1", "request");
  const refused = feed.response("p1", 401, "application/json");
  feed.finished("p1");
  feed.requestBytes("p2", "POST", performActionPath);
  feed.lost("p2", "request");
  const closed = feed.failed("p2", "net::ERR_INTERNET_DISCONNECTED");

  assert.deepEqual(
    sink.records.map((record) => (record.type === "gap" ? record.reason : record.type)),
    ["not-available", "error", "not-available", "error"],
  );
  assert.deepEqual(sink.records[1], { ...errorFields(undefined), time: refused, seq: 2, category: "auth", httpStatus: 401 });
  assert.deepEqual(sink.records[3], { ...errorFields(undefined), time: closed, seq: 4, category: "network", detail: "net::ERR_INTERNET_DISCONNECTED" });
});

test("a lost response body of the account request or of the sign-out gives one not-available gap line, at the time of the lost event, with the endpoint and the user before it. Only the lost body of the sign-out changes the user: to unknown", () => {
  const { sink, feed } = claudeReader();
  answerJson(feed, "a0", "GET", appStartPath, [appStart]);
  const gaps: object[] = [];

  for (const [index, [method, path]] of ([
    ["GET", appStartPath],
    ["GET", bootstrapPath],
    ["POST", logoutPath],
  ] as const).entries()) {
    feed.request(`r${index}`, method, path);
    feed.response(`r${index}`, 200, "application/json");
    const lost = feed.lost(`r${index}`, "response");
    feed.finished(`r${index}`);
    gaps.push(lostGap(lost, index + 1, "response", `${method} ${product.origin}${path}`, email));
  }
  sendAction(feed, "p1", firstPrompt);

  assert.deepEqual(sink.records.slice(0, 3), gaps);
  assert.deepEqual(users(sink), [email, email, email, "unknown"]);
});

test("a lost event of a request that the reader does not have open, or of a request body that the request event had, gives no line", () => {
  const { sink, feed } = claudeReader();
  feed.lost("x1", "request");
  feed.lost("x1", "response");
  const sent = feed.requestBytes("p1", "POST", performActionPath, ClaudeFixtures.body(firstPrompt));
  feed.lost("p1", "request");
  changeModel(feed, "m1", "claude-b");
  feed.lost("m1", "request");

  feed.finished("p1");

  assert.deepEqual(typesAndTimes(sink), [`prompt ${sent}`]);
});

// Ticket T23: the files of a prompt are in an attachment line, as rule 5 of the browser capture plan says. The reader
// takes the files only from 2.4 of the prompt.

/** The sample of a prompt with one file in 2.4. Its request has no model. */
const fileSample = "prompt-with-file.request.message.json";
/** The ID of the prompt message of `fileSample`. */
const fileMessageId = "00000000-0000-4000-8000-0000000a0007";
/** The file of `fileSample` in the attachment line. */
const csvFile = { name: "expenses.csv", fileId: "00000000-0000-4000-8000-0000000f0001" };
/** The file of prompt-with-image.request.message.json in the attachment line. */
const imageFile = { name: "chart.png", fileId: "00000000-0000-4000-8000-0000000f0002" };

/** The body of `fileSample` with these files in 2.4, each in the form of 2.4 of a prompt. */
function withFiles(files: readonly MessageTree[]): Uint8Array {
  return changedBody(fileSample, (tree) => {
    Object.assign(tree["2"] ?? {}, { 4: files });
  });
}

/** The 2.4 of the sample with this name: one file. */
function fileOf(name: string): MessageTree {
  return (ClaudeFixtures.tree(name)["2"] as MessageTree)["4"] as MessageTree;
}

test("a prompt with files gives an attachment line right after its prompt line, with the time, the thread ID, the ID of the prompt message and the next seq, and the name and the file ID of each file", () => {
  const { sink, feed } = claudeReader();

  const sent = sendAction(feed, "p1", fileSample);

  const base = { formatVersion: 2, time: sent, product: "claude-webapp", source: "browser", user: "unknown", threadId: conversation2, messageId: fileMessageId };
  assert.deepEqual(sink.records, [
    { ...base, seq: 1, type: "prompt", text: "Summarize this file in one sentence." },
    { ...base, seq: 2, type: "attachment", files: [csvFile] },
  ]);
});

test("the attachment line lists the files in the order of the request, leaves out a file with no name, and gives no file ID when 2.4.1 is absent or empty", () => {
  const { sink, feed } = claudeReader();

  sendBody(
    feed,
    "p1",
    withFiles([fileOf("prompt-with-image.request.message.json"), { 1: "00000000-0000-4000-8000-0000000f0003", 3: 10 }, { 2: "notes.txt" }, fileOf(fileSample), { 1: "", 2: "plan.txt" }]),
  );

  assert.deepEqual(
    sink.records.map((record) => (record.type === "attachment" ? record.files : record.type)),
    ["prompt", [imageFile, { name: "notes.txt" }, csvFile, { name: "plan.txt" }]],
  );
});

test("a prompt with no file, with only files that have no name, or with no ID of the prompt message gives its prompt line and no attachment line", () => {
  for (const [name, body] of [
    ["no file", ClaudeFixtures.body("prompt-next.request.message.json")],
    ["only files with no name", withFiles([{ 1: "00000000-0000-4000-8000-0000000f0003" }, { 1: "00000000-0000-4000-8000-0000000f0004", 2: "" }])],
    [
      "no ID of the prompt message",
      changedBody(fileSample, (tree) => {
        delete tree["2"]?.["1"];
      }),
    ],
    [
      "an empty ID of the prompt message",
      changedBody(fileSample, (tree) => {
        Object.assign(tree["2"] ?? {}, { 1: "" });
      }),
    ],
  ] as const) {
    const { sink, feed } = claudeReader();

    const sent = sendBody(feed, "p1", body);
    feed.response("p1", 200, "application/proto");
    feed.finished("p1");

    assert.deepEqual(typesAndTimes(sink), [`prompt ${sent}`], name);
  }
});

/** The 2.4 of a file with this file ID and this name, in the form of 2.4 of a prompt. */
function file(fileId: string, name: string): MessageTree {
  return { 1: fileId, 2: name, 3: 10, 4: "text/plain" };
}

/** A third file, in the form of 2.4 of a prompt, and in the attachment line. */
const notesTree = file("00000000-0000-4000-8000-0000000f0003", "notes.txt");
const notesFile = { name: "notes.txt", fileId: "00000000-0000-4000-8000-0000000f0003" };

/**
 * The page sends the prompt `first`, which fails, and then the same prompt
 * again with the body `again`, which gets its response. Gives the type, the
 * seq and the files of each line of the sink.
 */
function sendAgain(first: Uint8Array, again: Uint8Array): unknown[] {
  const { sink, feed } = claudeReader();
  sendBody(feed, "p1", first);
  feed.failed("p1", "net::ERR_INTERNET_DISCONNECTED");
  sendBody(feed, "p2", again);
  feed.response("p2", 200, "application/proto");
  feed.finished("p2");
  return sink.records.map((record) => (record.type === "attachment" ? [record.seq, record.type, record.files] : [record.seq, record.type]));
}

/**
 * For each case, the page sends `first`, which fails, and then the body of
 * the case again (see `sendAgain()`). The sink must have `lines`, and then
 * the lines of the case. One comparison for all cases, so that a failure
 * shows each case that fails.
 */
function assertTries(first: Uint8Array, lines: readonly unknown[], cases: readonly (readonly [string, Uint8Array, readonly unknown[]])[]): void {
  assert.deepEqual(
    cases.map(([name, again]) => [name, sendAgain(first, again)]),
    cases.map(([name, , more]) => [name, [...lines, ...more]]),
  );
}

test("a prompt with files that the page sends again with the same five values gives no new prompt line and no new attachment line", () => {
  const csvTree = fileOf(fileSample);
  const imageTree = fileOf("prompt-with-image.request.message.json");
  // The size and the media type are not in the line, so the reader does not compare them. A file with no name is not in
  // the line either. An empty file ID is no file ID.
  const cases = [
    ["the same files", withFiles([csvTree, imageTree]), withFiles([csvTree, imageTree]), [csvFile, imageFile]],
    ["another size and another media type", withFiles([csvTree]), withFiles([{ ...csvTree, 3: 4096, 4: "text/plain" }]), [csvFile]],
    ["a file with no file ID", withFiles([{ 2: "notes.txt" }]), withFiles([{ 2: "notes.txt" }]), [{ name: "notes.txt" }]],
    ["an empty file ID and no file ID", withFiles([{ 1: "", 2: "notes.txt" }]), withFiles([{ 2: "notes.txt" }]), [{ name: "notes.txt" }]],
    ["one more file with no name", withFiles([csvTree]), withFiles([csvTree, { 1: "00000000-0000-4000-8000-0000000f0004" }]), [csvFile]],
  ] as const;

  // One comparison for all cases, so that a failure shows each case that fails.
  assert.deepEqual(
    cases.map(([name, first, again]) => [name, sendAgain(first, again)]),
    cases.map(([name, , , files]) => [name, [[1, "prompt"], [2, "attachment", files], [3, "error"]]]),
  );
});

test("a prompt that the page sends again with other files gives a new prompt line, and then its attachment line when it has a file with a name", () => {
  const csvTree = fileOf(fileSample);
  const imageTree = fileOf("prompt-with-image.request.message.json");
  const first = withFiles([csvTree, imageTree]);
  const noFile = changedBody(fileSample, (tree) => {
    delete tree["2"]?.["4"];
  });
  const cases = [
    ["another file", withFiles([csvTree, notesTree]), [csvFile, notesFile]],
    ["another order", withFiles([imageTree, csvTree]), [imageFile, csvFile]],
    ["another file ID", withFiles([csvTree, { ...imageTree, 1: notesFile.fileId }]), [csvFile, { name: "chart.png", fileId: notesFile.fileId }]],
    ["another name", withFiles([csvTree, { ...imageTree, 2: "chart-2.png" }]), [csvFile, { ...imageFile, name: "chart-2.png" }]],
    ["no file ID now", withFiles([csvTree, { 2: "chart.png" }]), [csvFile, { name: "chart.png" }]],
    ["one more file", withFiles([csvTree, imageTree, notesTree]), [csvFile, imageFile, notesFile]],
    ["one file less", withFiles([csvTree]), [csvFile]],
    ["no file now", noFile, undefined],
    ["only a file with no name now", withFiles([{ 1: notesFile.fileId }]), undefined],
  ] as const;
  const lines = [[1, "prompt"], [2, "attachment", [csvFile, imageFile]], [3, "error"], [4, "prompt"]];

  // One comparison for all cases, so that a failure shows each case that fails.
  assert.deepEqual(
    cases.map(([name, again]) => [name, sendAgain(first, again)]),
    cases.map(([name, , files]) => [name, files === undefined ? lines : [...lines, [5, "attachment", files]]]),
  );
});

test("a request with a gap line gives no attachment line: a prompt with files that the reader cannot read, an action that it does not know, and a body that the tap could not get", () => {
  const noText = changedBody(fileSample, (tree) => {
    delete tree["2"]?.["3"];
  });
  const wrongName = withFiles([{ 1: "00000000-0000-4000-8000-0000000f0001", 2: 7 }]);
  const unknownAction = actionBody(22, ClaudeFixtures.tree(fileSample)["2"] as MessageTree);
  for (const [name, body, reason] of [
    ["no text", noText, "unreadable-request"],
    ["a name of the wrong type", wrongName, "unreadable-request"],
    ["an action that the reader does not know", unknownAction, "unknown-request"],
    ["a lost body", undefined, "not-available"],
  ] as const) {
    const { sink, feed } = claudeReader();

    feed.requestBytes("p1", "POST", performActionPath, body);
    if (body === undefined) feed.lost("p1", "request");
    feed.response("p1", 200, "application/proto");
    feed.finished("p1");

    assert.deepEqual(
      sink.records.map((record) => (record.type === "gap" ? record.reason : record.type)),
      [reason],
      name,
    );
  }
});

// Ticket T31, row 3: inside a conversation, the page changes the model with the action of field 27 of PerformAction.
// The model in 27.1.2 is the last model of the conversation in 1.2 from the time of the request: from ticket T15, the
// reader keeps the last model for each conversation. The action gives no line. Its failure gives an error line, as rule 11 of
// the browser capture plan says, because the next prompt has no model in its request (the third sample of G1c): the log
// must show the failure before the prompt lines that it can make wrong. The reader keeps the model of a change that
// failed: after a closed connection, the server can have made the change.

test("the action of field 27 gives no line, and the next prompt gives a prompt line with its model", () => {
  const { sink, feed } = claudeReader();

  const first = sendAction(feed, "p1", firstPrompt);
  sendAction(feed, "m1", modelChangeSample);
  const next = sendAction(feed, "p2", promptAfterModelChange);

  assert.deepEqual(typesAndTimes(sink), [`prompt ${first}`, `prompt ${next}`]);
  assert.deepEqual(sink.records[1], {
    ...promptBase,
    time: next,
    seq: 2,
    threadId: conversation1,
    messageId: "00000000-0000-4000-8000-0000000a0010",
    model: "claude-b",
    text: "Now say it in German.",
  });
});

test("the model of the action of field 27 is the last model of its conversation from the time of its request", () => {
  const { sink, feed } = claudeReader();

  sendAction(feed, "p1", firstPrompt);
  // The next prompt comes before the end of the change of the model.
  sendBody(feed, "m1", ClaudeFixtures.body(modelChangeSample));
  sendAction(feed, "p2", promptAfterModelChange);
  feed.response("m1", 200, "application/proto");
  feed.finished("m1");
  changeModel(feed, "m2", "claude-c");
  sendAction(feed, "p3", "prompt-next.request.message.json");
  sendAction(feed, "m3", modelChangeSample);
  sendAction(feed, "p4", "prompt-reopened-conversation.request.message.json");

  assert.deepEqual(promptModels(sink), ["claude-a", "claude-b", "claude-c", "claude-b"]);
});

test("a change of the model in field 27 that the reader cannot read gives one unreadable-request gap line at the time of the request, with the cause as its message, and does not change the last model", () => {
  const cases: readonly (readonly [string, (tree: Record<string, Record<string, unknown>>) => void, string])[] = [
    ["no model", (tree) => (tree["27"] = { 1: {} }), "The change of the model has no model in field 27.1.2."],
    ["an empty model", (tree) => (tree["27"] = { 1: { 2: "" } }), "The change of the model has no model in field 27.1.2."],
    ["a model of the wrong type", (tree) => (tree["27"] = { 1: { 2: 7 } }), "Field 27.1.2 is not a text."],
  ];

  for (const [name, change, cause] of cases) {
    const { sink, feed } = claudeReader();

    sendAction(feed, "p1", firstPrompt);
    const sent = sendBody(feed, "m1", changedBody(modelChangeSample, change));
    feed.response("m1", 200, "application/proto");
    feed.finished("m1");
    sendAction(feed, "p2", promptAfterModelChange);

    assert.deepEqual(promptModels(sink), ["claude-a", "gap line", "claude-a"], name);
    assert.deepEqual(sink.records[1], actionGap(sent, 2, "unreadable-request", cause, conversation1), name);
  }
});

test("a failed action of field 27 with an HTTP error, or whose connection closes, gives one error line at the time of the failure, with the endpoint, and with the conversation ID as the thread ID", () => {
  // From ticket T15, a change of the model with no conversation ID that the reader can read gives an unreadable-request
  // gap line: see the T19 tests of the unreadable requests.
  const { sink, feed } = claudeReader();
  const body = ClaudeFixtures.body(modelChangeSample);

  sendBody(feed, "m1", body);
  const unauthorized = feed.response("m1", 401, "application/json");
  feed.finished("m1");
  sendBody(feed, "m2", body);
  const serverError = feed.response("m2", 500, "application/json");
  feed.finished("m2");
  sendBody(feed, "m3", body);
  const disconnected = feed.failed("m3", "net::ERR_INTERNET_DISCONNECTED");
  sendBody(feed, "m4", body);
  feed.response("m4", 200, "application/proto");
  const reset = feed.failed("m4", "net::ERR_CONNECTION_RESET");

  assert.deepEqual(sink.records, [
    { ...errorBase, time: unauthorized, seq: 1, category: "auth", httpStatus: 401 },
    { ...errorBase, time: serverError, seq: 2, category: "server", httpStatus: 500 },
    { ...errorBase, time: disconnected, seq: 3, category: "network", detail: "net::ERR_INTERNET_DISCONNECTED" },
    { ...errorBase, time: reset, seq: 4, category: "network", detail: "net::ERR_CONNECTION_RESET" },
  ]);
});

test("an abort of an action of field 27 by the page, a redirect and a complete response give no line, and the reader forgets the request at its end", () => {
  const { sink, feed } = claudeReader();

  sendBody(feed, "m1", ClaudeFixtures.body(modelChangeSample));
  feed.failed("m1", "net::ERR_ABORTED");
  sendBody(feed, "m2", ClaudeFixtures.body(modelChangeSample));
  feed.redirect("m2", 307);
  sendAction(feed, "m3", modelChangeSample);
  // A failure with the ID of a request that ended gives no line: the reader forgot the request.
  for (const requestId of ["m1", "m2", "m3"]) feed.failed(requestId, "net::ERR_CONNECTION_RESET");

  assert.deepEqual(sink.records, []);
});

test("after a failed action of field 27, the next prompt line has the model of the change: the reader does not put the old model back", () => {
  const failures: readonly (readonly [string, (feed: NetworkEventFeed) => void])[] = [
    [
      "401",
      (feed) => {
        feed.response("m1", 401, "application/json");
        feed.finished("m1");
      },
    ],
    [
      "500",
      (feed) => {
        feed.response("m1", 500, "application/json");
        feed.finished("m1");
      },
    ],
    ["a closed connection", (feed) => feed.failed("m1", "net::ERR_INTERNET_DISCONNECTED")],
  ];

  for (const [name, fail] of failures) {
    const { sink, feed } = claudeReader();

    sendAction(feed, "p1", firstPrompt);
    sendBody(feed, "m1", ClaudeFixtures.body(modelChangeSample));
    fail(feed);
    sendAction(feed, "p2", promptAfterModelChange);

    assert.deepEqual(promptModels(sink), ["claude-a", "error line", "claude-b"], name);
  }
});

// Ticket T15, rows 3 to 5: the answer of Claude. The page opens the stream of a conversation with
// `POST …/ConversationService/StreamTimeline`. The frame of the request has the conversation ID in field 1. The
// response is an event stream (see `ClaudeAnswerStream`). A prompt names its answer message in 2.2, and the answer is
// open from the prompt request. The reader writes the response line at the event that ends the answer (1.1.3.7 = 1),
// with all the text of the text blocks of the answer message, and the thread ID of the prompt. The line has the time
// of the first text. An answer ends with no completion when its conversation has no open stream any more, at the next
// prompt of its conversation, and when the capture stops. The reader keeps the last model for each conversation (the
// owner's decision 1 after T30).

/** The path of the answer stream of a conversation. */
const streamPath = "/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/StreamTimeline";
const streamEndpoint = `POST ${product.origin}${streamPath}`;
/** The frame that opens the stream of `conversation1`, and the frame that opens it again after a position. */
const streamOpen = ClaudeFixtures.body("stream-open.request.frame.json");
const streamResume = ClaudeFixtures.body("stream-resume.request.frame.json");
/** The frame that opens the stream of `conversation2`. */
const streamOpen2 = ProtobufBytes.frame(0, MessageTreeBytes.message({ ...ClaudeFixtures.tree("stream-open.request.frame.json"), 1: conversation2 }));
const answerComplete = "answer-complete.response.events.json";
const answerAfterModelChange = "answer-after-model-change.response.events.json";
/** The text of the answer of answer-complete.response.events.json. */
const helloText = "Hello! How can I help you today?";
/** An answer whose end event has no text block, in conversation2, and its text. */
const answerWebSearch = "answer-web-search.response.events.json";
const webSearchText =
  "The first lighthouses were fires on hills. Later, towers held oil lamps. Then came lenses that made the light strong. Today, most lights work with no keeper. Many old towers are now museums. You can visit some of them in the summer.";
const encoder = new TextEncoder();

/**
 * The events of a stream sample of the second sample, with no compressed frame that the recorder did not read. Such a
 * frame is an event that the reader cannot read, and it gives a gap line (ticket T19).
 */
function readableEvents(name: string): string[] {
  return ClaudeFixtures.eventsOf(ClaudeFixtures.eventTrees(name).filter((event) => !("unread" in event && event.unread === "frame flag 1")));
}

/** The page opens a stream with this frame, and Claude starts the event stream. Returns the time of the request. */
function openStream(feed: NetworkEventFeed, requestId: string, frame: Uint8Array = streamOpen): string {
  const sent = feed.requestBytes(requestId, "POST", streamPath, frame);
  feed.response(requestId, 200, "text/event-stream");
  return sent;
}

/** Claude sends the events of the stream sample with this name, from `start` to before `end`, one piece for each event. Returns the time of each event. */
function sendEvents(feed: NetworkEventFeed, requestId: string, name: string, start = 0, end?: number): string[] {
  return sendEventsOf(feed, requestId, ClaudeFixtures.events(name).slice(start, end));
}

/** Claude sends these events, one piece for each event. Returns the time of each event. */
function sendEventsOf(feed: NetworkEventFeed, requestId: string, events: readonly string[]): string[] {
  return events.map((event) => feed.bytes(requestId, encoder.encode(event)));
}

/** The events of answer-complete.response.events.json, for the answer message `b<number>` in place of b0001. */
function answerCompleteFor(number: string): string[] {
  const trees = JSON.stringify(ClaudeFixtures.eventTrees(answerComplete)).replaceAll("0000000b0001", `0000000b${number}`);
  return ClaudeFixtures.eventsOf(JSON.parse(trees) as ReturnType<typeof ClaudeFixtures.eventTrees>);
}

/** A response line of the reader of Claude. */
function responseLine(time: string, seq: number, threadId: string, text: string, complete: boolean): object {
  return { formatVersion: 2, time, seq, product: "claude-webapp", source: "browser", user: "unknown", type: "response", threadId, text, complete };
}

/** An error line of a failed stream request, with the thread ID when the reader knows it. */
function streamError(time: string, seq: number, threadId: string | undefined, failure: object): object {
  return { ...errorFields(threadId), endpoint: streamEndpoint, time, seq, ...failure };
}

/** The type of each line of the sink, with the text and the completion of a response line. */
function typesAndAnswers(sink: RecordingRecordSink): string[] {
  return sink.records.map((record) => (record.type === "response" ? `response ${record.complete ? "complete" : "not complete"}: ${record.text ?? ""}` : record.type));
}

/**
 * The body of a prompt in `conversation2`, with the prompt message `a<number>`, the answer message `b<number>` and this
 * text. The answers of answer-thinking-and-tool and answer-web-search have no prompt sample.
 */
function promptOfConversation2(number: string, text: string): Uint8Array {
  return changedBody("prompt-to-stop.request.message.json", (tree) => {
    Object.assign(tree["2"] ?? {}, { 1: `00000000-0000-4000-8000-0000000a${number}`, 2: `00000000-0000-4000-8000-0000000b${number}`, 3: text });
  });
}

test("the reader names the stream request by its path, with the bytes of its request body and of its response", () => {
  const { reader } = claudeReader();

  assert.deepEqual(reader.reads("POST", `${product.origin}${streamPath}`), { requestBody: true, responseBody: true, bytes: true });
  assert.equal(reader.reads("GET", `${product.origin}${streamPath}`), undefined);
  assert.equal(reader.reads("POST", `https://other.example${streamPath}`), undefined);
});

test("the stream request no longer gives an unknown-request gap line, and a stream with no answer gives no line", () => {
  const { sink, feed } = claudeReader();

  openStream(feed, "s1");
  sendEventsOf(feed, "s1", readableEvents("conversation-opened.response.events.json"));
  feed.finished("s1");

  assert.deepEqual(sink.records, []);
});

test("each complete answer of the third sample gives one response line at its end, with all its text, the thread ID of the prompt, complete, and the time of its first text", () => {
  // The seq of the response line: the tool lines of an answer with tools (ticket T20) and the thinking lines of the
  // thinking blocks that are complete before the first text (ticket T21) take a seq before it.
  const answers = [
    { stream: answerComplete, prompt: ClaudeFixtures.body(firstPrompt), frame: streamOpen, threadId: conversation1, end: 20, firstText: 15, seq: 2, text: helloText },
    {
      stream: answerAfterModelChange,
      prompt: ClaudeFixtures.body(promptAfterModelChange),
      frame: streamOpen,
      threadId: conversation1,
      end: 13,
      firstText: 10,
      seq: 2,
      text: "Guten Tag! Wie kann ich Ihnen heute helfen?",
    },
    {
      stream: "answer-thinking-and-tool.response.events.json",
      prompt: promptOfConversation2("0005", "Weather today?"),
      frame: streamOpen2,
      threadId: conversation2,
      end: 30,
      firstText: 21,
      seq: 10,
      text: "Today in Example Town, the sky is grey with some rain. The wind is light. It is 10 degrees now. In the afternoon, it stays near 10 degrees. Rain stops in the evening. Tomorrow is dry. Take a coat if you go out. The web agrees with the forecast.",
    },
    {
      stream: answerWebSearch,
      prompt: promptOfConversation2("0006", "Search the web for the history of the lighthouses."),
      frame: streamOpen2,
      threadId: conversation2,
      end: 22,
      firstText: 14,
      seq: 6,
      text: webSearchText,
    },
  ];

  for (const { stream, prompt, frame, threadId, end, firstText, seq, text } of answers) {
    const { sink, feed } = claudeReader();
    sendBody(feed, "p1", prompt);
    feed.response("p1", 200, "application/proto");
    feed.finished("p1");
    openStream(feed, "s1", frame);

    const times = sendEvents(feed, "s1", stream, 0, end);
    const responses = (): object[] => sink.records.filter((record) => record.type === "response");
    assert.deepEqual(responses(), [], `${stream}: no response line before the end`);
    sendEvents(feed, "s1", stream, end);

    assert.deepEqual(responses(), [responseLine(times[firstText] ?? "", seq, threadId, text, true)], stream);
    assert.equal(sink.records.at(-1)?.type, "response", `${stream}: the response line is the last line`);
  }
});

/**
 * The page sends the first prompt and opens the stream `s1`. Claude sends each event of answer-complete but the frame
 * that ends the stream, so the stream stays open after the answer (ticket ER12).
 */
function answerInOpenStream(feed: NetworkEventFeed): void {
  sendAction(feed, "p1", firstPrompt);
  openStream(feed, "s1");
  sendEvents(feed, "s1", answerComplete, 0, 22);
}

test("the stream stays open after the answer, and one stream gives the answer of each prompt of its conversation", () => {
  const { sink, feed } = claudeReader();

  answerInOpenStream(feed);
  sendAction(feed, "p2", promptAfterModelChange);
  sendEvents(feed, "s1", answerAfterModelChange);

  assert.deepEqual(typesAndAnswers(sink), ["prompt", `response complete: ${helloText}`, "prompt", "response complete: Guten Tag! Wie kann ich Ihnen heute helfen?"]);
});

test("a second stream of the conversation, with a position, gives the next answer", () => {
  const { sink, feed } = claudeReader();

  sendAction(feed, "p1", firstPrompt);
  openStream(feed, "s1");
  sendEvents(feed, "s1", answerComplete);
  feed.finished("s1");
  sendAction(feed, "p2", promptAfterModelChange);
  openStream(feed, "s2", streamResume);
  sendEvents(feed, "s2", answerAfterModelChange);

  assert.deepEqual(typesAndAnswers(sink), ["prompt", `response complete: ${helloText}`, "prompt", "response complete: Guten Tag! Wie kann ich Ihnen heute helfen?"]);
});

test("an answer with no text gives a response line with an empty text, at the time of the first event of its answer message", () => {
  const { sink, feed } = claudeReader();
  const trees = ClaudeFixtures.eventTrees(answerComplete);
  const end = structuredClone(trees[20]) as { message: { 1: { 1: Record<string, unknown> } } };
  delete end.message[1][1]["5"];

  sendAction(feed, "p1", firstPrompt);
  openStream(feed, "s1");
  const [answerMessage] = ClaudeFixtures.eventsOf([trees[14] ?? {}, end as unknown as MessageTree]).map((event) => feed.bytes("s1", encoder.encode(event)));

  assert.deepEqual(sink.records[1], responseLine(answerMessage ?? "", 2, conversation1, "", true));
});

test("the reader ignores a later event of an answer that ended", () => {
  const { sink, feed } = claudeReader();

  sendAction(feed, "p1", firstPrompt);
  openStream(feed, "s1");
  sendEvents(feed, "s1", answerComplete, 0, 21);
  sendEvents(feed, "s1", answerComplete, 14, 21);

  assert.deepEqual(typesAndAnswers(sink), ["prompt", `response complete: ${helloText}`]);
});

/** The page sends the first prompt, and Claude starts its answer: the stream `s1` gives answer-complete up to the second part of the text. Returns the time of the first text. */
function startAnswer(feed: NetworkEventFeed): string {
  sendAction(feed, "p1", firstPrompt);
  openStream(feed, "s1");
  return sendEvents(feed, "s1", answerComplete, 0, 18)[15] ?? "";
}

test("an answer ends with no completion when its conversation has no open stream any more: the stream ended, failed or was aborted", () => {
  const ends: readonly (readonly [string, (feed: NetworkEventFeed) => void, readonly string[]])[] = [
    ["the end of the stream", (feed) => feed.finished("s1"), ["prompt", `response not complete: ${helloText}`]],
    ["an abort by the page", (feed) => feed.failed("s1", "net::ERR_ABORTED"), ["prompt", `response not complete: ${helloText}`]],
    ["a redirect", (feed) => feed.redirect("s1"), ["prompt", `response not complete: ${helloText}`]],
    ["a closed connection", (feed) => feed.failed("s1", "net::ERR_INTERNET_DISCONNECTED"), ["prompt", `response not complete: ${helloText}`, "error"]],
  ];

  for (const [name, end, lines] of ends) {
    const { sink, feed } = claudeReader();
    const firstText = startAnswer(feed);

    end(feed);

    assert.deepEqual(typesAndAnswers(sink), lines, name);
    assert.deepEqual(sink.records[1], responseLine(firstText, 2, conversation1, helloText, false), name);
  }
});

test("an answer ends with no completion at the next prompt of its conversation, and when the capture stops", () => {
  const nextPrompt = claudeReader();
  startAnswer(nextPrompt.feed);
  sendAction(nextPrompt.feed, "p2", "prompt-next.request.message.json");
  assert.deepEqual(typesAndAnswers(nextPrompt.sink), ["prompt", `response not complete: ${helloText}`, "prompt"]);

  for (const cause of ["detach", "quit"] as const) {
    const stop = claudeReader();
    startAnswer(stop.feed);
    stop.feed.captureStopped(cause);
    // After the stop, no more events come for the stream that was open. These events show that the reader forgot it.
    sendEvents(stop.feed, "s1", answerComplete, 18);
    stop.feed.failed("s1", "net::ERR_INTERNET_DISCONNECTED");
    assert.deepEqual(typesAndAnswers(stop.sink), ["prompt", `response not complete: ${helloText}`, ...(cause === "quit" ? [] : ["gap"])], cause);
  }
});

test("a prompt of another conversation, and the end of a stream of another conversation, do not end an answer", () => {
  const { sink, feed } = claudeReader();
  startAnswer(feed);

  sendAction(feed, "p2", "prompt-other-model.request.message.json");
  openStream(feed, "s2", streamOpen2);
  feed.finished("s2");
  sendEvents(feed, "s1", answerComplete, 18);

  assert.deepEqual(typesAndAnswers(sink), ["prompt", "prompt", `response complete: ${helloText}`]);
});

test("an answer ends with no completion only when the last stream of its conversation ends", () => {
  const { sink, feed } = claudeReader();
  startAnswer(feed);
  openStream(feed, "s2", streamResume);

  feed.finished("s1");
  const linesAfterFirstEnd = typesAndAnswers(sink);
  feed.finished("s2");

  assert.deepEqual(linesAfterFirstEnd, ["prompt"]);
  assert.deepEqual(typesAndAnswers(sink), ["prompt", `response not complete: ${helloText}`]);
});

test("an answer with no event of its answer message gives no response line, and stays open when a stream ends", () => {
  const { sink, feed } = claudeReader();
  sendAction(feed, "p1", firstPrompt);
  openStream(feed, "s1");
  // The events before the answer message: the conversation, and the prompt in the stream.
  sendEvents(feed, "s1", answerComplete, 0, 14);
  feed.finished("s1");
  const linesAfterEnd = typesAndAnswers(sink);

  openStream(feed, "s2", streamResume);
  sendEvents(feed, "s2", answerComplete, 14);
  assert.deepEqual(linesAfterEnd, ["prompt"]);
  assert.deepEqual(typesAndAnswers(sink), ["prompt", `response complete: ${helloText}`]);

  for (const end of [(other: NetworkEventFeed) => sendAction(other, "p2", "prompt-next.request.message.json"), (other: NetworkEventFeed) => other.captureStopped("detach")]) {
    const other = claudeReader();
    sendAction(other.feed, "p1", firstPrompt);
    openStream(other.feed, "s1");
    sendEvents(other.feed, "s1", answerComplete, 0, 14);
    end(other.feed);
    assert.ok(!other.sink.records.some((record) => record.type === "response"));
  }
});

test("a failed prompt request ends its open answer when no event of the answer message came: it gives its error line and no response line", () => {
  const { sink, feed } = claudeReader();
  sendBody(feed, "p1", ClaudeFixtures.body(firstPrompt));
  openStream(feed, "s1");
  // The events before the answer message: the conversation, and the prompt in the stream.
  sendEvents(feed, "s1", answerComplete, 0, 14);

  feed.failed("p1", "net::ERR_INTERNET_DISCONNECTED");
  sendEvents(feed, "s1", answerComplete, 14);

  assert.deepEqual(typesAndAnswers(sink), ["prompt", "error"]);
});

test("a failed prompt request keeps an answer that started: the answer ends as each other answer, and its response line has all its text and the seq of its first text", () => {
  const { sink, feed } = claudeReader();
  sendBody(feed, "p1", ClaudeFixtures.body(firstPrompt));
  openStream(feed, "s1");
  const firstText = sendEvents(feed, "s1", answerComplete, 0, 18)[15] ?? "";

  feed.failed("p1", "net::ERR_CONNECTION_RESET");
  sendEvents(feed, "s1", answerComplete, 18);

  assert.deepEqual(typesAndAnswers(sink), ["prompt", "error", `response complete: ${helloText}`]);
  // The response line took its seq at the first text, before the error line: no seq is without a line.
  assert.deepEqual(
    sink.records.map((record) => record.seq),
    [1, 3, 2],
  );
  assert.deepEqual(sink.records[2], responseLine(firstText, 2, conversation1, helloText, true));
});

test("a prompt that the page sends again with the same ID of the answer message keeps the open answer, after a failed try and with no failure", () => {
  const prompt = promptOfConversation2("0006", "Search the web for the history of the lighthouses.");
  for (const failedTry of [true, false]) {
    const { sink, feed } = claudeReader();
    sendBody(feed, "p1", prompt);
    openStream(feed, "s1", streamOpen2);
    // Each event before the end: the end event has no text block, so only the open answer knows the text.
    sendEvents(feed, "s1", answerWebSearch, 0, 22);
    if (failedTry) feed.failed("p1", "net::ERR_CONNECTION_RESET");

    // The second try has the same IDs (fact F9). The stream named the model of conversation2 after the first try, so
    // the second try gives a new prompt line with that model.
    sendBody(feed, "p2", prompt);
    feed.response("p2", 200, "application/proto");
    feed.finished("p2");
    sendEvents(feed, "s1", answerWebSearch, 22);

    // The two thinking blocks give their thinking lines (ticket T21), and the tool block of the web search gives its two
    // tool lines (ticket T20), before the failure. The second try gives no others.
    const answerLines = ["thinking", "tool-call", "tool-response", "thinking"];
    const lines = failedTry
      ? ["prompt", ...answerLines, "error", "prompt", `response complete: ${webSearchText}`]
      : ["prompt", ...answerLines, "prompt", `response complete: ${webSearchText}`];
    assert.deepEqual(typesAndAnswers(sink), lines, `failed try: ${failedTry}`);
  }
});

test("an abort of a prompt request by the page is not a failure: it gives no error line and does not end the answer", () => {
  const { sink, feed } = claudeReader();
  sendBody(feed, "p1", ClaudeFixtures.body(firstPrompt));
  openStream(feed, "s1");

  // The abort comes before each event of the answer message: an answer with no event is open.
  feed.failed("p1", "net::ERR_ABORTED");
  sendEvents(feed, "s1", answerComplete);

  assert.deepEqual(typesAndAnswers(sink), ["prompt", `response complete: ${helloText}`]);
});

// Ticket ER10: two tries of one prompt, with the same conversation ID and the same ID of the answer message (fact F9),
// share one answer. A failed try ends the answer that did not start only when no other try is pending and no try
// succeeded (the owner's decision 6 of 17 December 2026).

test("A failed try of a Claude prompt does not end the answer of another try: when the other try succeeded or is still pending, the events of the answer give one response line", () => {
  for (const other of ["succeeded", "pending"] as const) {
    const { sink, feed } = claudeReader();
    const body = ClaudeFixtures.body(firstPrompt);
    sendBody(feed, "p1", body);
    // The second try has the same IDs, and gives no new prompt line.
    sendBody(feed, "p2", body);
    if (other === "succeeded") {
      feed.response("p2", 200, "application/proto");
      feed.finished("p2");
    }
    openStream(feed, "s1");
    // The events before the answer message: the conversation, and the prompt in the stream.
    sendEvents(feed, "s1", answerComplete, 0, 14);

    const failed = feed.failed("p1", "net::ERR_CONNECTION_RESET");
    const firstText = sendEvents(feed, "s1", answerComplete, 14)[1] ?? "";
    // The pending try succeeds after the end of the answer: one accepted try gives one answer, and no second line.
    if (other === "pending") {
      feed.response("p2", 200, "application/proto");
      feed.finished("p2");
    }

    assert.deepEqual(typesAndAnswers(sink), ["prompt", "error", `response complete: ${helloText}`], other);
    assert.deepEqual(sink.records[1], { ...errorBase, time: failed, seq: 2, category: "network", detail: "net::ERR_CONNECTION_RESET" }, other);
    assert.deepEqual(sink.records[2], responseLine(firstText, 3, conversation1, helloText, true), other);
  }
});

test("A failed try of a Claude prompt does not end the answer of another try: when the try fails before the page sends the other try (fact F9), the other try keeps the answer, as before", () => {
  const { sink, feed } = claudeReader();
  const body = ClaudeFixtures.body(firstPrompt);

  const sent = sendBody(feed, "p1", body);
  const failed = feed.failed("p1", "net::ERR_INTERNET_DISCONNECTED");
  // The second try has the same IDs, and gives no new prompt line. Claude accepts it.
  sendBody(feed, "p2", body);
  feed.response("p2", 200, "application/proto");
  feed.finished("p2");
  openStream(feed, "s1");
  const firstText = sendEvents(feed, "s1", answerComplete)[15] ?? "";

  assert.deepEqual(typesAndAnswers(sink), ["prompt", "error", `response complete: ${helloText}`]);
  assert.deepEqual(typesAndTimes(sink).slice(0, 2), [`prompt ${sent}`, `error network ${failed}`]);
  assert.deepEqual(sink.records[2], responseLine(firstText, 3, conversation1, helloText, true));
});

test("A failed try of a Claude prompt does not end the answer of another try: when each try fails before the first event of the answer, the answer ends, and each try gives its error line", () => {
  const orders: readonly (readonly [string, (feed: NetworkEventFeed, body: Uint8Array) => readonly string[]])[] = [
    [
      "the second try is sent before the first try fails",
      (feed, body) => {
        sendBody(feed, "p1", body);
        sendBody(feed, "p2", body);
        return [feed.failed("p1", "net::ERR_CONNECTION_RESET"), feed.failed("p2", "net::ERR_CONNECTION_RESET")];
      },
    ],
    [
      "the second try is sent after the first try fails",
      (feed, body) => {
        sendBody(feed, "p1", body);
        const first = feed.failed("p1", "net::ERR_CONNECTION_RESET");
        sendBody(feed, "p2", body);
        return [first, feed.failed("p2", "net::ERR_CONNECTION_RESET")];
      },
    ],
  ];

  for (const [name, fail] of orders) {
    const { sink, feed } = claudeReader();
    openStream(feed, "s1");
    sendEvents(feed, "s1", answerComplete, 0, 14);

    const [first, second] = fail(feed, ClaudeFixtures.body(firstPrompt));
    // The answer ended: its events give no line, and the next prompt gives no gap line for it.
    sendEvents(feed, "s1", answerComplete, 14, 22);
    sendAction(feed, "p3", "prompt-next.request.message.json");

    assert.deepEqual(typesAndAnswers(sink), ["prompt", "error", "error", "prompt"], name);
    assert.deepEqual(typesAndTimes(sink).slice(1, 3), [`error network ${first}`, `error network ${second}`], name);
  }
});

test("A failed try of a Claude prompt does not end the answer of another try: an abort of a try is not a failure, and the end of the last pending try ends the answer only when a try failed, none succeeded and no event of the answer came", () => {
  // Each case ends the two tries, and gives the index of the next event of answer-complete: 14 is the first event of
  // the answer message.
  const cases: readonly (readonly [string, (feed: NetworkEventFeed) => number, readonly string[]])[] = [
    [
      "the abort of the second try, and then the failure of the first try",
      (feed) => {
        feed.failed("p2", "net::ERR_ABORTED");
        feed.failed("p1", "net::ERR_CONNECTION_RESET");
        return 14;
      },
      ["prompt", "error"],
    ],
    [
      "the failure of the first try, and then the abort of the second try",
      (feed) => {
        feed.failed("p1", "net::ERR_CONNECTION_RESET");
        feed.failed("p2", "net::ERR_ABORTED");
        return 14;
      },
      ["prompt", "error"],
    ],
    [
      "the failure of the first try, the first event of the answer, and then the abort of the second try",
      (feed) => {
        feed.failed("p1", "net::ERR_CONNECTION_RESET");
        // Event 14 names the answer message and has no text: the first text comes in event 15, after the abort.
        sendEvents(feed, "s1", answerComplete, 14, 15);
        feed.failed("p2", "net::ERR_ABORTED");
        return 15;
      },
      ["prompt", "error", `response complete: ${helloText}`],
    ],
    [
      "the abort of the first try, and then the success of the second try",
      (feed) => {
        feed.failed("p1", "net::ERR_ABORTED");
        feed.response("p2", 200, "application/proto");
        feed.finished("p2");
        return 14;
      },
      ["prompt", `response complete: ${helloText}`],
    ],
  ];

  for (const [name, end, lines] of cases) {
    const { sink, feed } = claudeReader();
    const body = ClaudeFixtures.body(firstPrompt);
    sendBody(feed, "p1", body);
    sendBody(feed, "p2", body);
    openStream(feed, "s1");
    sendEvents(feed, "s1", answerComplete, 0, 14);

    const next = end(feed);
    sendEvents(feed, "s1", answerComplete, next);

    assert.deepEqual(typesAndAnswers(sink), lines, name);
  }
});

test("A failed try of a Claude prompt does not end the answer of another try: a failure of each try after the text of the answer started keeps the answer, as before", () => {
  const { sink, feed } = claudeReader();
  const body = ClaudeFixtures.body(firstPrompt);
  sendBody(feed, "p1", body);
  sendBody(feed, "p2", body);
  openStream(feed, "s1");
  const firstText = sendEvents(feed, "s1", answerComplete, 0, 18)[15] ?? "";

  feed.failed("p1", "net::ERR_CONNECTION_RESET");
  feed.failed("p2", "net::ERR_CONNECTION_RESET");
  sendEvents(feed, "s1", answerComplete, 18);

  assert.deepEqual(typesAndAnswers(sink), ["prompt", "error", "error", `response complete: ${helloText}`]);
  // The response line took its seq at the first text, before the two error lines: no seq is without a line.
  assert.deepEqual(
    sink.records.map((record) => record.seq),
    [1, 3, 4, 2],
  );
  assert.deepEqual(sink.records[3], responseLine(firstText, 2, conversation1, helloText, true));
});

/**
 * The page sends two tries of `firstPrompt`, `p1` and `p2`, and the stream gives the events before the answer message.
 * The test gives the end of each try.
 */
function startTwoTries(feed: NetworkEventFeed): void {
  const body = ClaudeFixtures.body(firstPrompt);
  sendBody(feed, "p1", body);
  sendBody(feed, "p2", body);
  openStream(feed, "s1");
  sendEvents(feed, "s1", answerComplete, 0, 14);
}

/** The sample of the next prompt of `conversation1`, with the answer message b0002. */
const nextPrompt = "prompt-next.request.message.json";

test("A failed try of a Claude prompt does not end the answer of another try: after a failed try, the next prompt gives the gap line of an answer that no event names only when another try finished with a status from 200 to 299", () => {
  // How the second try ends, after the failure of the first try and before each event of the answer, and true when
  // the end is a try that succeeded. Only such a try shows that Claude accepted the prompt (the owner's decision of 17
  // December 2026).
  const ends: readonly (readonly [string, (feed: NetworkEventFeed) => void, boolean])[] = [
    [
      "the status 200, and then the end",
      (feed) => {
        feed.response("p2", 200, "application/proto");
        feed.finished("p2");
      },
      true,
    ],
    ["a redirect", (feed) => feed.redirect("p2", 307), false],
    [
      "the status 300, and then the end",
      (feed) => {
        feed.response("p2", 300, "application/proto");
        feed.finished("p2");
      },
      false,
    ],
    ["the end with no status", (feed) => feed.finished("p2"), false],
  ];

  for (const [name, end, succeeded] of ends) {
    const { sink, feed } = claudeReader();
    startTwoTries(feed);
    feed.failed("p1", "net::ERR_CONNECTION_RESET");

    end(feed);
    const next = sendAction(feed, "p3", nextPrompt);

    assert.deepEqual(typesAndAnswers(sink), succeeded ? ["prompt", "error", "gap", "prompt"] : ["prompt", "error", "prompt"], name);
    assert.deepEqual(
      sink.records.filter((record) => record.type === "gap"),
      succeeded ? [unreadableResponse(next, 3, unnamedMessage)] : [],
      name,
    );
  }
});

test("A failed try of a Claude prompt does not end the answer of another try: after a failed try, an open try or an aborted try gives no gap line at the next prompt, in both orders of the abort and the next prompt", () => {
  const orders: readonly (readonly [string, (feed: NetworkEventFeed) => void])[] = [
    [
      "the abort of the second try, and then the next prompt",
      (feed) => {
        feed.failed("p2", "net::ERR_ABORTED");
        sendAction(feed, "p3", nextPrompt);
      },
    ],
    [
      "the next prompt, and then the abort of the second try",
      (feed) => {
        sendAction(feed, "p3", nextPrompt);
        feed.failed("p2", "net::ERR_ABORTED");
      },
    ],
  ];

  for (const [name, end] of orders) {
    const { sink, feed } = claudeReader();
    startTwoTries(feed);
    feed.failed("p1", "net::ERR_CONNECTION_RESET");

    end(feed);

    assert.deepEqual(typesAndAnswers(sink), ["prompt", "error", "prompt"], name);
  }
});

test("A failed try of a Claude prompt does not end the answer of another try: a try that is still open when its answer ends at the next prompt gives no second line of that answer, and does not end the answer of the next prompt", () => {
  // How the first try ends, and the lines that the end of the answer at the next prompt gives.
  const firstTries: readonly (readonly [string, (feed: NetworkEventFeed) => void, readonly string[]])[] = [
    ["the first try failed", (feed) => feed.failed("p1", "net::ERR_CONNECTION_RESET"), ["prompt", "error", "prompt"]],
    [
      "the first try succeeded",
      (feed) => {
        feed.response("p1", 200, "application/proto");
        feed.finished("p1");
      },
      ["prompt", "gap", "prompt"],
    ],
  ];
  // How the second try ends after the next prompt, and the lines that it gives: only a failure gives its error line.
  const lateEnds: readonly (readonly [string, (feed: NetworkEventFeed) => void, readonly string[]])[] = [
    [
      "the second try succeeds",
      (feed) => {
        feed.response("p2", 200, "application/proto");
        feed.finished("p2");
      },
      [],
    ],
    ["the page aborts the second try", (feed) => feed.failed("p2", "net::ERR_ABORTED"), []],
    ["the second try fails", (feed) => feed.failed("p2", "net::ERR_CONNECTION_RESET"), ["error"]],
  ];

  for (const [firstName, endFirst, atNextPrompt] of firstTries) {
    for (const [lateName, endLate, late] of lateEnds) {
      const name = `${firstName}, ${lateName}`;
      const { sink, feed } = claudeReader();
      startTwoTries(feed);
      endFirst(feed);
      sendAction(feed, "p3", nextPrompt);

      // The events of the first answer come after the next prompt, and then the second try ends. The stream stays open:
      // the frame with the flag 2 would end it (ticket ER12).
      sendEvents(feed, "s1", answerComplete, 14, 22);
      endLate(feed);
      sendEventsOf(feed, "s1", answerCompleteFor("0002"));

      assert.deepEqual(typesAndAnswers(sink), [...atNextPrompt, ...late, `response complete: ${helloText}`], name);
    }
  }
});

test("a prompt with no ID of its answer message, or with an empty one, gives its prompt line and ends the open answer of its conversation, and no event of the stream names its answer", () => {
  const changes: readonly (readonly [string, (prompt: Record<string, unknown>) => void])[] = [
    ["no 2.2", (prompt) => delete prompt["2"]],
    ["an empty 2.2", (prompt) => (prompt["2"] = "")],
  ];
  for (const [name, change] of changes) {
    const { sink, feed } = claudeReader();
    const firstText = startAnswer(feed);

    sendBody(feed, "p2", changedBody("prompt-next.request.message.json", (tree) => change(tree["2"] ?? {})));
    // The events of the answer of the second prompt (b0002): no event names the answer of a prompt with no ID, so they give no line.
    sendEventsOf(feed, "s1", answerCompleteFor("0002"));

    assert.deepEqual(typesAndAnswers(sink), ["prompt", `response not complete: ${helloText}`, "prompt"], name);
    assert.deepEqual(sink.records[1], responseLine(firstText, 2, conversation1, helloText, false), name);
  }
});

/** One event of the stream with this message, as Claude sends it with no compression. */
function eventOf(message: MessageTree): string[] {
  return ClaudeFixtures.eventsOf([message]);
}

// Ticket ER13: the text of an answer is the text of each text block that has text, in the order of their first text
// that is not empty, with an empty line between two blocks (the choices of T15). An empty text does not give a new
// block its place in the order. Since T39, only a text block (2 in 1.1.5.10.1) gives text.
const er13Title = "An empty block of Claude does not change the order of the paragraphs";

/** An event with the text block `blockId` of the group grp_0002 of the answer b0001, with the text `text` in .9. */
function textBlockEvent(blockId: string, text: string): string[] {
  return eventOf({ 1: { 1: { 5: { 1: blockId, 2: "grp_0002", 9: text, 10: { 1: 2 } } } } });
}

/** An event with the group grp_0002 of the answer b0001, and its text block `blockId` with the text `text` in .9. */
function answerGroupEvent(blockId: string, text: string): string[] {
  const answerGroup = { 1: "grp_0002", 2: "00000000-0000-4000-8000-0000000b0001" };
  return eventOf({ 1: { 1: { 4: answerGroup, 5: { 1: blockId, 2: "grp_0002", 9: text, 10: { 1: 2 } } } } });
}

/** The event that ends the answer b0001. */
function answerEndEvent(): string[] {
  return eventOf({ 1: { 1: { 3: { 1: "00000000-0000-4000-8000-0000000b0001", 3: 2, 7: 1 } } } });
}

/** The page sends the first prompt, and Claude sends the events of answer-complete to the answer message (b0001), before the first event of its group. */
function startAnswerWithNoGroup(): ClaudeReaderHarness {
  const reader = claudeReader();
  sendAction(reader.feed, "p1", firstPrompt);
  openStream(reader.feed, "s1");
  sendEvents(reader.feed, "s1", answerComplete, 0, 15);
  return reader;
}

test(`${er13Title}: block A comes empty, B gets "one", then A gets "two": the response is "one", an empty line and "two", and the first text of B gives the time and the seq`, () => {
  const { sink, feed } = startAnswerWithNoGroup();

  // The group of the answer, and the text block A with an empty text. Then a line of another conversation takes the
  // next seq.
  sendEventsOf(feed, "s1", answerGroupEvent("blk_000a", ""));
  sendAction(feed, "p2", "prompt-other-model.request.message.json");
  const [firstText = ""] = sendEventsOf(feed, "s1", textBlockEvent("blk_000b", "one"));
  sendEventsOf(feed, "s1", [...textBlockEvent("blk_000a", "two"), ...answerEndEvent()]);

  assert.deepEqual(typesAndAnswers(sink), ["prompt", "prompt", "response complete: one\n\ntwo"]);
  assert.deepEqual(sink.records[2], responseLine(firstText, 3, conversation1, "one\n\ntwo", true));
});

test(`${er13Title}: an empty text clears the text of a block that has its place: A gets "old", B gets "B", A gets an empty text, then a part "new" of A: the response is "new", an empty line and "B", with the time and the seq of the first text of A`, () => {
  const { sink, feed } = startAnswerWithNoGroup();

  // The group of the answer, and the text block A with "old". Then a line of another conversation takes the next seq.
  const [firstText = ""] = sendEventsOf(feed, "s1", answerGroupEvent("blk_000a", "old"));
  sendAction(feed, "p2", "prompt-other-model.request.message.json");
  sendEventsOf(feed, "s1", [...textBlockEvent("blk_000b", "B"), ...textBlockEvent("blk_000a", "")]);
  sendEventsOf(feed, "s1", [...eventOf({ 1: { 2: { 1: "blk_000a", 2: "new" } } }), ...answerEndEvent()]);

  assert.deepEqual(typesAndAnswers(sink), ["prompt", "prompt", "response complete: new\n\nB"]);
  assert.deepEqual(sink.records[2], responseLine(firstText, 2, conversation1, "new\n\nB", true));
});

test("a stop of the capture forgets the open streams: after the stop, the end of the only stream that the reader reads ends an answer that started", () => {
  const { sink, feed } = claudeReader();
  startAnswer(feed);
  feed.captureStopped("detach");

  // The stream request comes before the prompt: a prompt before it has a lost stream (ticket T19).
  openStream(feed, "s2", streamResume);
  sendAction(feed, "p2", "prompt-next.request.message.json");
  // The events of the answer of the second prompt (b0002), to its first text.
  sendEventsOf(feed, "s2", answerCompleteFor("0002").slice(0, 18));
  feed.finished("s2");

  assert.deepEqual(typesAndAnswers(sink), ["prompt", `response not complete: ${helloText}`, "gap", "prompt", `response not complete: ${helloText}`]);
});

test("the model of a conversation event goes to the conversation in 1.1.2.1, and not to the conversation of the stream", () => {
  const { sink, feed } = claudeReader();
  openStream(feed, "s1");

  // The stream of conversation1 gives a conversation event of conversation2.
  sendEventsOf(feed, "s1", eventOf({ 1: { 1: { 2: { 1: conversation2, 6: { 2: "claude-c" } } } } }));
  sendAction(feed, "p1", "prompt-to-stop.request.message.json");
  sendAction(feed, "p2", "prompt-next.request.message.json");

  // prompt-to-stop is in conversation2, and prompt-next in conversation1. Neither request has a model.
  assert.deepEqual(promptModels(sink), ["claude-c", undefined]);
});

test("a failed stream request gives an error line with the conversation ID as its thread ID, and an abort by the page gives none", () => {
  const { sink, feed } = claudeReader();

  feed.requestBytes("s1", "POST", streamPath, streamOpen);
  const unauthorized = feed.response("s1", 401, "application/json");
  feed.finished("s1");
  feed.requestBytes("s2", "POST", streamPath, streamOpen2);
  const serverError = feed.response("s2", 503, "application/json");
  feed.finished("s2");
  feed.requestBytes("s3", "POST", streamPath, streamOpen);
  const disconnected = feed.failed("s3", "net::ERR_INTERNET_DISCONNECTED");
  openStream(feed, "s4");
  const reset = feed.failed("s4", "net::ERR_CONNECTION_RESET");
  openStream(feed, "s5");
  feed.failed("s5", "net::ERR_ABORTED");

  assert.deepEqual(sink.records, [
    streamError(unauthorized, 1, conversation1, { category: "auth", httpStatus: 401 }),
    streamError(serverError, 2, conversation2, { category: "server", httpStatus: 503 }),
    streamError(disconnected, 3, conversation1, { category: "network", detail: "net::ERR_INTERNET_DISCONNECTED" }),
    streamError(reset, 4, conversation1, { category: "network", detail: "net::ERR_CONNECTION_RESET" }),
  ]);
});

test("a failure after the stream gave an event, while no answer of its conversation is open, loses no data: it gives no error line", () => {
  // An idle stream: only a heartbeat came.
  const idle = claudeReader();
  openStream(idle.feed, "s1");
  sendEvents(idle.feed, "s1", answerComplete, 0, 1);
  idle.feed.failed("s1", "net::ERR_INTERNET_DISCONNECTED");
  assert.deepEqual(idle.sink.records, []);

  // The answer ended before the failure.
  const ended = claudeReader();
  sendAction(ended.feed, "p1", firstPrompt);
  openStream(ended.feed, "s1");
  sendEvents(ended.feed, "s1", answerComplete, 0, 22);
  ended.feed.failed("s1", "net::ERR_INTERNET_DISCONNECTED");
  assert.deepEqual(typesAndAnswers(ended.sink), ["prompt", `response complete: ${helloText}`]);

  // An open answer with no event of its answer message yet: the failure can lose the answer.
  const open = claudeReader();
  sendAction(open.feed, "p1", firstPrompt);
  openStream(open.feed, "s1");
  sendEvents(open.feed, "s1", answerComplete, 0, 14);
  const failed = open.feed.failed("s1", "net::ERR_INTERNET_DISCONNECTED");
  assert.deepEqual(open.sink.records[1], streamError(failed, 2, conversation1, { category: "network", detail: "net::ERR_INTERNET_DISCONNECTED" }));
});

/** A gap line about a stream request, with the thread ID when the reader knows it. */
function streamGap(time: string, seq: number, reason: string, message: string, threadId?: string): object {
  return { ...actionGap(time, seq, reason, message, threadId), endpoint: streamEndpoint };
}

test("a stream request whose frame the reader cannot read gives one unreadable-request gap line at the time of the request, and the reader reads no event of that stream", () => {
  const notAMessage = new Uint8Array([0x00, 0x01, 0x02]);
  const cases: readonly (readonly [string, Uint8Array | undefined, string])[] = [
    ["no body", undefined, "The request has no body."],
    ["a body that is not a frame", new Uint8Array([0, 0, 0]), "The body is not a frame: frame shorter than 5 bytes."],
    ["a frame that ends a stream", ProtobufBytes.frame(2, MessageTreeBytes.message({ 1: conversation1 })), "The frame of the request ends a stream."],
    ["a flag that the protocol does not name", ProtobufBytes.frame(4, MessageTreeBytes.message({ 1: conversation1 })), "The frame has a flag that the Connect protocol does not name."],
    ["a compressed frame that no compression reads", ProtobufBytes.frame(1, new Uint8Array([1, 2, 3])), "No compression gives the message of the frame: bytes not gzip, zstd or br."],
    ["a message that is not a protobuf message", ProtobufBytes.frame(0, notAMessage), "The message of the frame is not a protobuf message: field number not from 1 to 536870911."],
    ["a conversation ID of the wrong type", ProtobufBytes.frame(0, MessageTreeBytes.message({ 1: 7, 3: 1 })), "Field 1 is not a text."],
    ["no conversation ID", ProtobufBytes.frame(0, MessageTreeBytes.message({ 3: 1 })), "The frame has no conversation ID in field 1."],
    ["an empty conversation ID", ProtobufBytes.frame(0, MessageTreeBytes.message({ 1: "", 3: 1 })), "The frame has no conversation ID in field 1."],
  ];

  for (const [name, frame, cause] of cases) {
    const { sink, feed } = claudeReader();
    sendAction(feed, "p1", firstPrompt);
    const sent = feed.requestBytes("s1", "POST", streamPath, frame);
    feed.response("s1", 200, "text/event-stream");
    sendEvents(feed, "s1", answerComplete);
    const closed = feed.failed("s1", "net::ERR_INTERNET_DISCONNECTED");

    assert.deepEqual(typesAndAnswers(sink), ["prompt", "gap", "error"], name);
    assert.deepEqual(sink.records[1], streamGap(sent, 2, "unreadable-request", cause), name);
    assert.deepEqual(sink.records[2], streamError(closed, 3, undefined, { category: "network", detail: "net::ERR_INTERNET_DISCONNECTED" }), name);
  }
});

test("a lost request body of the stream gives a not-available gap line with no thread ID, and a lost response body gives one with the conversation ID", () => {
  const { sink, feed } = claudeReader();

  feed.requestBytes("s1", "POST", streamPath);
  const lostRequest = feed.lost("s1", "request");
  feed.response("s1", 200, "text/event-stream");
  feed.finished("s1");
  openStream(feed, "s2");
  const lostResponse = feed.lost("s2", "response");
  feed.finished("s2");

  assert.deepEqual(sink.records, [lostGap(lostRequest, 1, "request", streamEndpoint), { ...lostGap(lostResponse, 2, "response", streamEndpoint), threadId: conversation1 }]);
});

// Ticket ER09: the tap can lose the response body of a stream request, and still send the end of the request later.
// The lost stream then no longer counts as a readable stream of its conversation, one time. When no readable stream of
// the conversation is left, the conversation has a lost stream, as after a stop of the capture (ticket T19): each new
// prompt gets one not-available gap line, until the next stream request of the conversation. The message is the
// owner's decision 7 of 17 December 2026. The gap line of the lost body at the loss does not change.
const er09Title = "A Claude stream whose body is lost does not hide the answers that come after it";
const lostBodyMessage = "The app lost the answer stream of the conversation. The app cannot read this answer.";

/** The not-available gap line of a prompt of `conversation1` whose stream lost its body (ticket ER09). */
function lostBodyGap(time: string, seq: number): object {
  return streamGap(time, seq, "not-available", lostBodyMessage, conversation1);
}

/** The not-available gap line of the lost response body of a stream of `conversation1`, at the loss (ticket T15). */
function lostResponseGap(time: string, seq: number): object {
  return { ...lostGap(time, seq, "response", streamEndpoint), threadId: conversation1 };
}

test(`${er09Title}: after the loss of the body of the only stream of a conversation, each prompt of the conversation gives its prompt line and one not-available gap line with the message of the loss`, () => {
  const { sink, feed } = claudeReader();
  openStream(feed, "s1");
  const lost = feed.lost("s1", "response");
  const first = sendAction(feed, "p1", firstPrompt);
  // The page keeps the stream, and the answers come in it, but the tap gives no event of a stream whose body it lost.
  const second = sendAction(feed, "p2", "prompt-next.request.message.json");
  feed.finished("s1");

  assert.deepEqual(typesAndReasons(sink), ["gap not-available", "prompt", "gap not-available", "prompt", "gap not-available"]);
  assert.deepEqual(sink.records[0], lostResponseGap(lost, 1));
  assert.deepEqual(sink.records[2], lostBodyGap(first, 3));
  assert.deepEqual(sink.records[4], lostBodyGap(second, 5));
});

test(`${er09Title}: an answer that started in a stream that ended with its frame with the flag 2 ends with its response line, not complete, at the loss of the body of the next stream, before any byte of it, when no readable stream of the conversation is left`, () => {
  // The tap gives the lost event in the place of the response body, so a stream whose body is lost gives no event, and
  // no answer can start in it. An answer can go on in the next stream (ticket ER12), so it can wait for a lost stream.
  const { sink, feed } = claudeReader();
  const firstText = startAnswer(feed);
  sendEventsOf(feed, "s1", ClaudeFixtures.events(answerComplete).slice(22));
  openStream(feed, "s2", streamResume);
  const lost = feed.lost("s2", "response");

  assert.deepEqual(typesAndAnswers(sink), ["prompt", `response not complete: ${helloText}`, "gap"]);
  assert.deepEqual(sink.records[1], responseLine(firstText, 2, conversation1, helloText, false));
  assert.deepEqual(sink.records[2], lostResponseGap(lost, 3));
});

test(`${er09Title}: a new stream of the conversation that gives its response ends the loss, but when the new stream fails before its response or loses its body while the lost stream is open, the next prompt gets the gap line again`, () => {
  const replacements: readonly (readonly [string, (feed: NetworkEventFeed) => void, readonly string[]])[] = [
    [
      "a failure before the response",
      (feed) => {
        feed.requestBytes("s2", "POST", streamPath, streamResume);
        feed.failed("s2", "net::ERR_INTERNET_DISCONNECTED");
      },
      ["gap not-available", "error", "prompt", "gap not-available"],
    ],
    [
      "a lost body",
      (feed) => {
        openStream(feed, "s2", streamResume);
        feed.lost("s2", "response");
      },
      ["gap not-available", "gap not-available", "prompt", "gap not-available"],
    ],
  ];
  for (const [name, replace, types] of replacements) {
    const { sink, feed } = claudeReader();
    openStream(feed, "s1");
    feed.lost("s1", "response");
    replace(feed);
    const sent = sendAction(feed, "p1", firstPrompt);

    assert.deepEqual(typesAndReasons(sink), types, name);
    assert.deepEqual(sink.records[3], lostBodyGap(sent, 4), name);
  }
});

/** The message of the gap line of a prompt whose answer can come only in a stream that an event over the limit of the app stopped (ticket ER28). */
const stoppedStreamMessage = "An earlier event of the answer stream was larger than 4 MiB. The app cannot read this answer.";

/** The two losses of the only stream `s1` of `conversation1`, each with the gap line of a prompt after it. */
const losses: readonly (readonly [string, (feed: NetworkEventFeed) => void, (time: string, seq: number) => object])[] = [
  [
    "a lost body",
    (feed) => {
      openStream(feed, "s1");
      feed.lost("s1", "response");
    },
    lostBodyGap,
  ],
  [
    "an event over the limit of the app (ticket ER28)",
    (feed) => {
      feed.requestBytes("s1", "POST", streamPath, streamOpen);
      feed.response("s1", 200, "application/connect+proto");
      // The flag 0, and a length of 4 MiB and one byte.
      feed.bytes("s1", new Uint8Array([0, 0x00, 0x40, 0x00, 0x01]));
    },
    (time, seq) => unreadableResponse(time, seq, stoppedStreamMessage),
  ],
];

test(`${er09Title}: a replacement stream that fails before its response does not clear the loss, when the page aborts the lost stream before or after the failure: each of the next two prompts gets the gap line of the loss, and after a replacement that gives its response, the answers are normal again`, () => {
  for (const [loss, lose, gapOf] of losses) {
    for (const abortFirst of [true, false]) {
      const name = `${loss}, the abort ${abortFirst ? "before" : "after"} the failure`;
      const { sink, feed } = claudeReader();
      lose(feed);
      feed.requestBytes("s2", "POST", streamPath, streamResume);
      if (abortFirst) feed.failed("s1", "net::ERR_ABORTED");
      feed.failed("s2", "net::ERR_INTERNET_DISCONNECTED");
      if (!abortFirst) feed.failed("s1", "net::ERR_ABORTED");
      const first = sendAction(feed, "p1", firstPrompt);
      const second = sendAction(feed, "p2", nextPrompt);
      openStream(feed, "s3", streamResume);
      sendBody(feed, "p3", promptOfConversation1("0003", "A third prompt."));
      sendEventsOf(feed, "s3", answerCompleteFor("0003"));

      assert.deepEqual(typesAndAnswers(sink), ["gap", "error", "prompt", "gap", "prompt", "gap", "prompt", `response complete: ${helloText}`], name);
      assert.deepEqual(sink.records[3], gapOf(first, 4), name);
      assert.deepEqual(sink.records[5], gapOf(second, 6), name);
    }
  }
});

test(`${er09Title}: after a new stream of the conversation that the reader reads, the answers are normal again`, () => {
  const { sink, feed } = claudeReader();
  openStream(feed, "s1");
  feed.lost("s1", "response");
  sendAction(feed, "p1", firstPrompt);
  openStream(feed, "s2", streamResume);
  sendAction(feed, "p2", "prompt-next.request.message.json");
  sendEventsOf(feed, "s2", answerCompleteFor("0002"));

  assert.deepEqual(typesAndAnswers(sink), ["gap", "prompt", "gap", "prompt", `response complete: ${helloText}`]);
});

test(`${er09Title}: the loss of the body of one of two open streams of the conversation, while the other stays readable, gives no gap line for the next prompt, and the answer comes in the other stream`, () => {
  const { sink, feed } = claudeReader();
  openStream(feed, "s1");
  openStream(feed, "s2", streamResume);
  feed.lost("s1", "response");
  sendAction(feed, "p1", firstPrompt);
  sendEvents(feed, "s2", answerComplete);

  assert.deepEqual(typesAndAnswers(sink), ["gap", "prompt", `response complete: ${helloText}`]);
});

test("A gap line of a lost body tells the correct cause (ticket ER22): the gap line of a lost request body of PerformAction and of the stream, and of a lost response body of the stream, of the account request and of the sign-out, has the fixed message of the cause of the lost event", () => {
  const cases: readonly { readonly name: string; readonly lose: (feed: NetworkEventFeed, cause: LostCause) => object }[] = [
    {
      name: "the request body of PerformAction",
      lose: (feed, cause) => {
        feed.requestBytes("p1", "POST", performActionPath);
        return lostGap(feed.lost("p1", "request", cause), 1, "request", performActionEndpoint, "unknown", cause);
      },
    },
    {
      name: "the request body of the stream",
      lose: (feed, cause) => {
        feed.requestBytes("s1", "POST", streamPath);
        return lostGap(feed.lost("s1", "request", cause), 1, "request", streamEndpoint, "unknown", cause);
      },
    },
    {
      name: "the response body of the stream",
      lose: (feed, cause) => {
        openStream(feed, "s1");
        return { ...lostGap(feed.lost("s1", "response", cause), 1, "response", streamEndpoint, "unknown", cause), threadId: conversation1 };
      },
    },
    ...([
      ["the account request", "GET", appStartPath],
      ["the sign-out", "POST", logoutPath],
    ] as const).map(([name, method, requestPath]) => ({
      name: `the response body of ${name}`,
      lose: (feed: NetworkEventFeed, cause: LostCause) => {
        feed.request("a1", method, requestPath);
        feed.response("a1", 200, "application/json");
        return lostGap(feed.lost("a1", "response", cause), 1, "response", `${method} ${product.origin}${requestPath}`, "unknown", cause);
      },
    })),
  ];
  for (const cause of LostBodyMessages.causes) {
    for (const { name, lose } of cases) {
      const { sink, feed } = claudeReader();

      const line = lose(feed, cause);

      assert.deepEqual(
        sink.records.filter((record) => record.type === "gap"),
        [line],
        `${name}, ${cause}`,
      );
    }
  }
});

test("the reader keeps the last model for each conversation: a prompt with no model gets the last model of its own conversation, or none", () => {
  const { sink, feed } = claudeReader();

  sendAction(feed, "p1", firstPrompt);
  sendAction(feed, "p2", "prompt-to-stop.request.message.json");
  sendAction(feed, "p3", "prompt-other-model.request.message.json");
  sendAction(feed, "p4", "prompt-next.request.message.json");
  sendBody(feed, "m1", changedBody(modelChangeSample, (tree) => (tree["27"] = { 1: { 2: "claude-c" } })));
  sendAction(feed, "p5", "prompt-with-file.request.message.json");
  sendAction(feed, "p6", promptAfterModelChange);

  // p2 and p5 are in conversation2, and the others in conversation1. The page named no model for conversation2 before p3.
  assert.deepEqual(promptModels(sink), ["claude-a", undefined, "claude-b", "claude-a", "claude-b", "attachment line", "claude-c"]);
});

test("the model of a conversation event is the model of its conversation: a prompt in a conversation that the page opened again has it", () => {
  const { sink, feed } = claudeReader();

  openStream(feed, "s1");
  sendEventsOf(feed, "s1", readableEvents("conversation-opened.response.events.json"));
  feed.finished("s1");
  sendAction(feed, "p1", "prompt-reopened-conversation.request.message.json");
  // The conversation event after the change of the model names the new model (answer-after-model-change, event 1).
  openStream(feed, "s2", streamResume);
  sendEvents(feed, "s2", answerAfterModelChange, 0, 2);
  sendAction(feed, "p2", "prompt-next.request.message.json");

  // The stream gave events after the first prompt, but no answer of it came. Thus the second prompt gives the gap line
  // of an answer that the stream does not name (ticket T19).
  assert.deepEqual(promptModels(sink), ["claude-a", "gap line", "claude-b"]);
});

test("the reader no longer names the PATCH of model_selector_state: it gives no model and no line", () => {
  const { sink, feed, reader } = claudeReader();

  assert.equal(reader.reads("PATCH", `${product.origin}${modelPath}`), undefined);
  sendAction(feed, "p1", firstPrompt);
  feed.request("m1", "PATCH", modelPath, ClaudeFixtures.text("model-selector-state.request.json"));
  feed.failed("m1", "net::ERR_INTERNET_DISCONNECTED");
  sendAction(feed, "p2", "prompt-next.request.message.json");

  assert.deepEqual(promptModels(sink), ["claude-a", "claude-a"]);
});

// Ticket T17, rows 2 and 3: a stopped answer. The stop is the action of field 3, with the ID of the answer message in
// 3.1 (F23). When that answer is open, the reader writes a user-stopped error line, with the time of the stop request,
// the conversation ID as the thread ID, and the endpoint of the prompt request (rule 12). No field of the stream marks a
// stopped answer, and text comes after the stop: it is text of the answer. The response line comes at the end of the
// answer, and is not complete. A stop for an answer that is not open gives no line. A failed stop request gives an
// error line, with the conversation ID in 1.2 of the stop as its thread ID (rule 11). An answer is a stopped answer
// while one of its stop requests did not fail. A stop of a stopped answer gives no second line. When each stop request
// of the answer failed, its response line is complete at its end, and the next stop gives its own user-stopped line.

/** The sample of the stop of the answer message b0004 of prompt-to-stop.request.message.json, in conversation2. */
const stopSample = "stop.request.message.json";
/** The stopped answer with text of the third sample, and the index of its first event after the stop: `1.14` of the stop. */
const stoppedWithText = "answer-stopped-with-text.response.events.json";
const afterStop = 10;
/** The text of the stopped answer with text before the stop, and all its text: the parts before the stop, and the parts after it. */
const textBeforeStop = "Here is the weather in Example Town for each day of this week. On Monday, the sky is grey and the wind is light.";
const stoppedText = `${textBeforeStop} On Tuesday, rain comes in the morning. On Wednesday, the sun`;
/** The text of the thinking block of the stopped answer with text: its two parts, with one new line between them (tickets T21 and T36). */
const stoppedThinking = "I give the weather for each day.\nI start with Monday.";

/** The user-stopped error line of the answer of prompt-to-stop: the thread ID and the endpoint of the prompt request. */
function userStopped(time: string, seq: number): object {
  return { ...errorFields(conversation2), time, seq, category: "user-stopped" };
}

/** The type of each line of the sink, with the category of an error line, and the text and the completion of a response line. */
function linesWithCategories(sink: RecordingRecordSink): string[] {
  const lines = typesAndAnswers(sink);
  return sink.records.map((record, index) => (record.type === "error" ? `error ${record.category}` : (lines[index] ?? "")));
}

/**
 * The page sends prompt-to-stop, and opens the stream of conversation2. Claude starts the stopped answer with text, up
 * to the stop. Returns the time of the first text. Event 7 makes the thinking block complete and gives the first text:
 * the thinking line takes the seq 2, and the first text the seq 3 (ticket T21).
 */
function startStoppedAnswer(feed: NetworkEventFeed): string {
  sendAction(feed, "p1", "prompt-to-stop.request.message.json");
  openStream(feed, "s1", streamOpen2);
  return sendEvents(feed, "s1", stoppedWithText, 0, afterStop)[7] ?? "";
}

test("the stop of the fixtures gives a user-stopped error line at the time of the stop request, with the thread ID and the endpoint of the prompt request", () => {
  const { sink, feed } = claudeReader();
  startStoppedAnswer(feed);

  const stopped = sendAction(feed, "x1", stopSample);

  // The thinking line took the seq 2, and the response line the seq 3 at the first text, before the stop.
  assert.deepEqual(linesWithCategories(sink), ["prompt", "thinking", "error user-stopped"]);
  assert.deepEqual(sink.records[2], userStopped(stopped, 4));
});

test("the text after the stop is text of the answer: at the end of the stopped answer, the response line has the text before and after the stop, and is not complete", () => {
  const { sink, feed } = claudeReader();
  const firstText = startStoppedAnswer(feed);
  sendAction(feed, "x1", stopSample);

  sendEvents(feed, "s1", stoppedWithText, afterStop);

  assert.deepEqual(linesWithCategories(sink), ["prompt", "thinking", "error user-stopped", `response not complete: ${stoppedText}`]);
  assert.deepEqual(sink.records[3], responseLine(firstText, 3, conversation2, stoppedText, false));
});

test("a stop right after the prompt request, before the first event of the answer message, stops the open answer: its response line is not complete when the answer comes later and ends", () => {
  const { sink, feed } = claudeReader();
  sendAction(feed, "p1", "prompt-to-stop.request.message.json");
  const stopped = sendAction(feed, "x1", stopSample);
  openStream(feed, "s1", streamOpen2);

  const times = sendEvents(feed, "s1", stoppedWithText);

  assert.deepEqual(sink.records.slice(1), [
    userStopped(stopped, 2),
    thinkingLine(times[4] ?? "", 3, stoppedThinking),
    responseLine(times[7] ?? "", 4, conversation2, stoppedText, false),
  ]);
});

test("a stopped answer with no event of its answer message gives its user-stopped line and no response line", () => {
  const { sink, feed } = claudeReader();
  sendAction(feed, "p1", "prompt-to-stop.request.message.json");
  const stopped = sendAction(feed, "x1", stopSample);
  openStream(feed, "s1", streamOpen2);

  // The stream ends with no event, and the next prompt of the conversation ends the answer.
  feed.finished("s1");
  sendBody(feed, "p2", promptOfConversation2("0005", "And next week?"));
  feed.response("p2", 200, "application/proto");
  feed.finished("p2");

  assert.deepEqual(typesAndAnswers(sink), ["prompt", "error", "prompt"]);
  assert.deepEqual(sink.records[1], userStopped(stopped, 2));
});

/** The events of the stop while a tool ran, of the second sample. */
const stoppedTool = ClaudeFixtures.events("answer-stopped.response.events.json");

/**
 * The page sends prompt-to-stop, and opens the stream of conversation2. Claude starts the stopped answer of the second
 * sample, up to its event 4, and the page stops the answer. Event 4 has the group of the answer message and the tool
 * block, with no input: the first event of the answer message. The events leave out event 3, a compressed frame that the
 * recorder did not read. Returns the time of event 4 and the time of the stop request.
 */
function stopWhileToolRuns(feed: NetworkEventFeed): { readonly toolBlock: string; readonly stopped: string } {
  sendAction(feed, "p1", "prompt-to-stop.request.message.json");
  openStream(feed, "s1", streamOpen2);
  const [toolBlock = ""] = sendEventsOf(feed, "s1", [...stoppedTool.slice(0, 3), ...stoppedTool.slice(4, 5)]).slice(3);
  return { toolBlock, stopped: sendAction(feed, "x1", stopSample) };
}

test("a stopped answer with no text gives a response line with an empty text that is not complete, at the time of the first event of its answer message", () => {
  const { sink, feed } = claudeReader();
  // The stop while a tool ran, of the second sample. The test leaves out the two compressed frames that the recorder did
  // not read, and adds the event that ends the stopped answer of the third sample: the same answer message.
  const { toolBlock, stopped } = stopWhileToolRuns(feed);
  sendEventsOf(feed, "s1", [...stoppedTool.slice(5, 9), ...ClaudeFixtures.events(stoppedWithText).slice(17, 18)]);

  // A response line with no text takes its seq when the reader writes it, at the end of the answer. The tool block
  // gives its tool-call line at event 8, with its input, and the seq of event 4: it is not done, so it gives no
  // tool-response line (ticket T20).
  assert.deepEqual(sink.records.slice(1), [
    userStopped(stopped, 3),
    toolCall(toolBlock, 2, "lookup_weather", "Example Town"),
    responseLine(toolBlock, 4, conversation2, "", false),
  ]);
});

test("a stop after the end of its answer, and a stop for an answer that is not open, give no line", () => {
  const ended = claudeReader();
  sendAction(ended.feed, "p1", "prompt-to-stop.request.message.json");
  openStream(ended.feed, "s1", streamOpen2);
  // With no stop request, the answer of the sample is complete at its end.
  sendEvents(ended.feed, "s1", stoppedWithText);
  sendAction(ended.feed, "x1", stopSample);
  assert.deepEqual(typesAndAnswers(ended.sink), ["prompt", "thinking", `response complete: ${stoppedText}`], "after the end");

  const notComplete = claudeReader();
  startStoppedAnswer(notComplete.feed);
  notComplete.feed.finished("s1");
  sendAction(notComplete.feed, "x1", stopSample);
  assert.deepEqual(typesAndAnswers(notComplete.sink), ["prompt", "thinking", `response not complete: ${textBeforeStop}`], "after an end with no completion");

  // A stop of another answer message, while the answer of prompt-to-stop is open.
  const other = claudeReader();
  startStoppedAnswer(other.feed);
  sendBody(other.feed, "x1", changedBody(stopSample, (tree) => (tree["3"] = { 1: "00000000-0000-4000-8000-0000000b0099", 2: 1 })));
  sendEvents(other.feed, "s1", stoppedWithText, afterStop);
  assert.deepEqual(typesAndAnswers(other.sink), ["prompt", "thinking", `response complete: ${stoppedText}`], "another answer");
});

test("a failed stop request gives an error line at the time of the failure, with the endpoint and the conversation ID as the thread ID, and an abort by the page gives none", () => {
  const { sink, feed } = claudeReader();

  // No answer is open: the failure still gives its error line (rule 11).
  sendBody(feed, "x1", ClaudeFixtures.body(stopSample));
  const serverError = feed.response("x1", 500, "application/json");
  feed.finished("x1");
  sendBody(feed, "x2", ClaudeFixtures.body(stopSample));
  const disconnected = feed.failed("x2", "net::ERR_INTERNET_DISCONNECTED");
  sendBody(feed, "x3", ClaudeFixtures.body(stopSample));
  feed.failed("x3", "net::ERR_ABORTED");
  // A stop with no conversation ID in 1.2 finds its answer by 3.1, and its error line has no thread ID.
  sendBody(
    feed,
    "x4",
    changedBody(stopSample, (tree) => {
      delete tree["1"]?.["2"];
    }),
  );
  const noConversation = feed.failed("x4", "net::ERR_CONNECTION_RESET");

  assert.deepEqual(sink.records, [
    { ...errorFields(conversation2), time: serverError, seq: 1, category: "server", httpStatus: 500 },
    { ...errorFields(conversation2), time: disconnected, seq: 2, category: "network", detail: "net::ERR_INTERNET_DISCONNECTED" },
    { ...errorFields(undefined), time: noConversation, seq: 3, category: "network", detail: "net::ERR_CONNECTION_RESET" },
  ]);
});

/** Two failures of the stop request `x1`: the name of the case, the failure, and the type and the category of its error line. */
const stopFailures: readonly (readonly [string, (feed: NetworkEventFeed) => void, string])[] = [
  [
    "an HTTP error",
    (feed) => {
      feed.response("x1", 503, "application/json");
      feed.finished("x1");
    },
    "error server",
  ],
  ["a closed connection", (feed) => feed.failed("x1", "net::ERR_CONNECTION_RESET"), "error network"],
];

test("when the only stop request of the answer failed, the answer is not a stopped answer: its response line is complete at its end", () => {
  for (const [name, fail, failureLine] of stopFailures) {
    const { sink, feed } = claudeReader();
    startStoppedAnswer(feed);
    sendBody(feed, "x1", ClaudeFixtures.body(stopSample));

    fail(feed);
    sendEvents(feed, "s1", stoppedWithText, afterStop);

    assert.deepEqual(linesWithCategories(sink), ["prompt", "thinking", "error user-stopped", failureLine, `response complete: ${stoppedText}`], name);
  }
});

test("a stop request that fails after the end of the answer does not change the response line", () => {
  const { sink, feed } = claudeReader();
  const firstText = startStoppedAnswer(feed);
  const stopped = sendBody(feed, "x1", ClaudeFixtures.body(stopSample));
  sendEvents(feed, "s1", stoppedWithText, afterStop);

  const failure = feed.failed("x1", "net::ERR_CONNECTION_RESET");

  assert.deepEqual(sink.records.slice(2), [
    userStopped(stopped, 4),
    responseLine(firstText, 3, conversation2, stoppedText, false),
    { ...errorFields(conversation2), time: failure, seq: 5, category: "network", detail: "net::ERR_CONNECTION_RESET" },
  ]);
});

test("an abort of a stop request by the page is not a failure: the answer stays a stopped answer", () => {
  const { sink, feed } = claudeReader();
  startStoppedAnswer(feed);
  sendBody(feed, "x1", ClaudeFixtures.body(stopSample));

  feed.failed("x1", "net::ERR_ABORTED");
  sendEvents(feed, "s1", stoppedWithText, afterStop);

  assert.deepEqual(linesWithCategories(sink), ["prompt", "thinking", "error user-stopped", `response not complete: ${stoppedText}`]);
});

test("a second stop of a stopped answer gives no second user-stopped line, and the answer stays stopped while one of its stop requests has not failed", () => {
  const { sink, feed } = claudeReader();
  startStoppedAnswer(feed);
  sendBody(feed, "x1", ClaudeFixtures.body(stopSample));
  sendBody(feed, "x2", ClaudeFixtures.body(stopSample));

  feed.failed("x1", "net::ERR_CONNECTION_RESET");
  sendEvents(feed, "s1", stoppedWithText, afterStop);

  assert.deepEqual(linesWithCategories(sink), ["prompt", "thinking", "error user-stopped", "error network", `response not complete: ${stoppedText}`]);
});

/** A change of the stop: its 1.2 has the conversation ID of another conversation than the answer of its 3.1. */
function inConversation1(tree: Record<string, Record<string, unknown>>): void {
  tree["1"] = { ...tree["1"], 2: conversation1 };
}

test("a stop finds its open answer by 3.1: a stop with no conversation ID, or with the conversation ID of another conversation, stops the answer, and its user-stopped line has the conversation ID of the answer", () => {
  const stops: readonly (readonly [string, (tree: Record<string, Record<string, unknown>>) => void])[] = [
    ["no conversation ID", (tree) => delete tree["1"]?.["2"]],
    ["the conversation ID of another conversation", inConversation1],
  ];

  for (const [name, change] of stops) {
    const { sink, feed } = claudeReader();
    const firstText = startStoppedAnswer(feed);
    const stopped = sendBody(feed, "x1", changedBody(stopSample, change));
    feed.response("x1", 200, "application/proto");
    feed.finished("x1");

    sendEvents(feed, "s1", stoppedWithText, afterStop);

    assert.deepEqual(sink.records.slice(2), [userStopped(stopped, 4), responseLine(firstText, 3, conversation2, stoppedText, false)], name);
  }
});

test("a failed stop with the conversation ID of another conversation gives an error line with that conversation ID as its thread ID", () => {
  const { sink, feed } = claudeReader();
  const firstText = startStoppedAnswer(feed);
  const stopped = sendBody(feed, "x1", changedBody(stopSample, inConversation1));

  const failure = feed.failed("x1", "net::ERR_CONNECTION_RESET");
  sendEvents(feed, "s1", stoppedWithText, afterStop);

  assert.deepEqual(sink.records.slice(2), [
    userStopped(stopped, 4),
    { ...errorFields(conversation1), time: failure, seq: 5, category: "network", detail: "net::ERR_CONNECTION_RESET" },
    responseLine(firstText, 3, conversation2, stoppedText, true),
  ]);
});

test("two stop requests of the answer that do not fail give one user-stopped line, at the time of the first", () => {
  const { sink, feed } = claudeReader();
  const firstText = startStoppedAnswer(feed);
  const firstStop = sendAction(feed, "x1", stopSample);
  sendAction(feed, "x2", stopSample);

  sendEvents(feed, "s1", stoppedWithText, afterStop);

  assert.deepEqual(sink.records.slice(2), [userStopped(firstStop, 4), responseLine(firstText, 3, conversation2, stoppedText, false)]);
});

test("when each stop request of the answer failed, the next stop gives its own user-stopped line at the time of its request, and the answer is a stopped answer again", () => {
  const { sink, feed } = claudeReader();
  const firstText = startStoppedAnswer(feed);
  const failedStop = sendBody(feed, "x1", ClaudeFixtures.body(stopSample));
  const failure = feed.failed("x1", "net::ERR_CONNECTION_RESET");
  const secondStop = sendAction(feed, "x2", stopSample);

  sendEvents(feed, "s1", stoppedWithText, afterStop);

  assert.deepEqual(sink.records.slice(2), [
    userStopped(failedStop, 4),
    { ...errorFields(conversation2), time: failure, seq: 5, category: "network", detail: "net::ERR_CONNECTION_RESET" },
    userStopped(secondStop, 6),
    responseLine(firstText, 3, conversation2, stoppedText, false),
  ]);
});

test("a stopped answer that ends with no completion gives its user-stopped line and its response line, not complete", () => {
  for (const cause of ["detach", "quit"] as const) {
    const { sink, feed } = claudeReader();
    startStoppedAnswer(feed);
    sendAction(feed, "x1", stopSample);

    feed.captureStopped(cause);

    const lines = ["prompt", "thinking", "error user-stopped", `response not complete: ${textBeforeStop}`, ...(cause === "quit" ? [] : ["gap"])];
    assert.deepEqual(linesWithCategories(sink), lines, cause);
  }
});

// Ticket T17, row 4: an end with no completion. Ticket T15 has the code, and the tests above of T15 have most cases. These
// tests add the cases that had no test.

test("an end with no completion gives no user-stopped error line and no gap line of the answer: a failed stream gives its own error line, and a detach only its capture-stopped gap line", () => {
  const failed = claudeReader();
  const firstText = startAnswer(failed.feed);
  const disconnected = failed.feed.failed("s1", "net::ERR_INTERNET_DISCONNECTED");
  assert.deepEqual(failed.sink.records.slice(1), [
    responseLine(firstText, 2, conversation1, helloText, false),
    streamError(disconnected, 3, conversation1, { category: "network", detail: "net::ERR_INTERNET_DISCONNECTED" }),
  ]);

  const detached = claudeReader();
  startAnswer(detached.feed);
  detached.feed.captureStopped("detach");
  assert.deepEqual(
    detached.sink.records.map((record) => (record.type === "gap" ? `gap ${record.reason}` : record.type)),
    ["prompt", "response", "gap capture-stopped"],
  );
});

test("the reader ignores a later event of an answer that ended with no completion: after the end of its last stream, and after the next prompt", () => {
  const streamEnded = claudeReader();
  startAnswer(streamEnded.feed);
  streamEnded.feed.finished("s1");
  openStream(streamEnded.feed, "s2", streamResume);
  sendEvents(streamEnded.feed, "s2", answerComplete, 15);
  assert.deepEqual(typesAndAnswers(streamEnded.sink), ["prompt", `response not complete: ${helloText}`], "after the end of the stream");

  const nextPrompt = claudeReader();
  startAnswer(nextPrompt.feed);
  sendAction(nextPrompt.feed, "p2", "prompt-next.request.message.json");
  sendEvents(nextPrompt.feed, "s1", answerComplete, 15);
  assert.deepEqual(typesAndAnswers(nextPrompt.sink), ["prompt", `response not complete: ${helloText}`, "prompt"], "after the next prompt");
});

// Ticket T19, row 2: an answer that the reader cannot read. An event of the stream that the reader cannot read gives one
// unreadable-response gap line, and the open answer of its conversation ends with no response line. The reader writes
// no second such gap line for the conversation before its next prompt. An answer that the stream does not name, and an
// answer with no ID, give the gap line at the next prompt of their conversation, when a stream of the conversation gave
// an event after the prompt request, and no stream of the conversation failed after it. At a stop of the capture, a
// conversation with an open stream has a lost stream: each of its prompts gives a not-available gap line, until the
// next stream request of the conversation.

/** The message of the gap line of an answer that the stream does not name, and of an answer with no ID. */
const unnamedMessage = "No event of the answer stream names the answer message of the prompt.";
const noAnswerIdMessage = "The prompt has no ID of the answer message in field 2.2, so no event of the answer stream can name the answer.";
/** The message of the gap line of a prompt in a conversation with a lost stream. */
const lostStreamMessage = "The answer stream of the conversation was open when the app stopped reading. The app cannot read this answer.";
/** The cause of a compressed frame that no compression reads. */
const noCompression = "No compression gives the message of the frame: bytes not gzip, zstd or br.";

/** The event of a stream with base64 of these bytes. */
function eventWithBytes(bytes: Uint8Array): string {
  return `data: ${ProtobufBytes.base64(bytes)}\n\n`;
}

/** An event that the reader cannot read: a compressed frame whose bytes no compression knows. */
const unknownCompression = eventWithBytes(ProtobufBytes.frame(1, new Uint8Array([1, 2, 3])));

/** The events that the reader cannot read, for each of the four causes, and the cause. */
const unreadableEvents: readonly (readonly [string, string, string])[] = [
  ["data that is not base64", "data: not*base64!\n\n", "The data of the event is not base64."],
  ["data that is not a frame", eventWithBytes(new Uint8Array([0, 0, 0])), "The data of the event is not a frame: frame shorter than 5 bytes."],
  ["a compressed frame that no compression reads", unknownCompression, noCompression],
  [
    "a message that is not a protobuf message",
    eventWithBytes(ProtobufBytes.frame(0, new Uint8Array([0x00, 0x01, 0x02]))),
    "The message of the frame is not a protobuf message: field number not from 1 to 536870911.",
  ],
  ["a field of the wrong type", eventOf({ 1: { 1: { 3: { 1: "00000000-0000-4000-8000-0000000b0001", 3: "answer" } } } })[0] ?? "", "Field 1.1.3.3 is not a number."],
  ["a field with more than one value", eventOf({ 1: { 1: { 2: [{ 1: conversation1 }, { 1: conversation2 }] } } })[0] ?? "", "Field 1.1.2 has more than one value."],
];

/** An unreadable-response gap line about the stream of the conversation `threadId`. */
function unreadableResponse(time: string, seq: number, message: string, threadId = conversation1): object {
  return streamGap(time, seq, "unreadable-response", message, threadId);
}

/** The not-available gap line of a prompt of `conversation1` with a lost stream. */
function lostStreamGap(time: string, seq: number): object {
  return streamGap(time, seq, "not-available", lostStreamMessage, conversation1);
}

/** The type of each line of the sink, with the reason of a gap line. */
function typesAndReasons(sink: RecordingRecordSink): string[] {
  return sink.records.map((record) => (record.type === "gap" ? `gap ${record.reason}` : record.type));
}

/**
 * The body of a prompt in `conversation1`, as prompt-next.request.message.json, with the prompt message `a<number>`,
 * the answer message `b<number>` and this text. `change` can then change its field 2.
 */
function promptOfConversation1(number: string, text: string, change: (prompt: Record<string, unknown>) => void = () => {}): Uint8Array {
  return changedBody("prompt-next.request.message.json", (tree) => {
    const prompt = tree["2"] ?? {};
    Object.assign(prompt, { 1: `00000000-0000-4000-8000-0000000a${number}`, 2: `00000000-0000-4000-8000-0000000b${number}`, 3: text });
    change(prompt);
  });
}

/** The two forms of a prompt with no ID of its answer message: no 2.2, or an empty 2.2. */
const noAnswerIds: readonly (readonly [string, (prompt: Record<string, unknown>) => void])[] = [
  ["no 2.2", (prompt) => delete prompt["2"]],
  ["an empty 2.2", (prompt) => (prompt["2"] = "")],
];

test("each of the four causes of an event that the reader cannot read gives one unreadable-response gap line at the time of the event, with the endpoint of the stream request, the conversation ID and the cause, and the open answer gets no response line", () => {
  for (const [name, event, cause] of unreadableEvents) {
    const { sink, feed } = claudeReader();
    sendAction(feed, "p1", firstPrompt);
    openStream(feed, "s1");
    // The events before the answer message: the conversation, and the prompt in the stream.
    sendEvents(feed, "s1", answerComplete, 0, 14);
    const [unread = ""] = sendEventsOf(feed, "s1", [event]);
    // The answer ended at that event, so the reader ignores the events of the answer.
    sendEvents(feed, "s1", answerComplete, 14);
    feed.finished("s1");

    assert.deepEqual(sink.records.slice(1), [unreadableResponse(unread, 2, cause)], name);
  }
});

test("the gap line of an event that the reader cannot read takes the seq of the first text of the open answer, so that no seq is lost", () => {
  const { sink, feed } = claudeReader();
  startAnswer(feed);
  // A line of another conversation takes the next seq after the first text.
  sendAction(feed, "p2", "prompt-other-model.request.message.json");

  const [unread = ""] = sendEventsOf(feed, "s1", [unknownCompression]);
  sendEvents(feed, "s1", answerComplete, 18);

  assert.deepEqual(typesAndAnswers(sink), ["prompt", "prompt", "gap"]);
  assert.deepEqual(sink.records[2], unreadableResponse(unread, 2, noCompression));
});

test("a second event that the reader cannot read gives no second gap line before the next prompt of the conversation, and the next answer of the conversation gets its lines as usual", () => {
  const { sink, feed } = claudeReader();
  sendAction(feed, "p1", firstPrompt);
  openStream(feed, "s1");
  const [first = ""] = sendEventsOf(feed, "s1", [unknownCompression, unknownCompression]);
  // A second stream of the same conversation gives no second gap line either. A stream of another conversation gives its own.
  openStream(feed, "s2", streamResume);
  sendEventsOf(feed, "s2", [unknownCompression]);
  openStream(feed, "s3", streamOpen2);
  const [other = ""] = sendEventsOf(feed, "s3", [unknownCompression]);

  sendAction(feed, "p2", "prompt-next.request.message.json");
  // The stream stays open after the answer: the frame with the flag 2 would end it (ticket ER12).
  sendEventsOf(feed, "s1", answerCompleteFor("0002").slice(0, 22));
  const [afterNext = ""] = sendEventsOf(feed, "s1", [unknownCompression]);

  assert.deepEqual(typesAndAnswers(sink), ["prompt", "gap", "gap", "prompt", `response complete: ${helloText}`, "gap"]);
  assert.deepEqual(sink.records[1], unreadableResponse(first, 2, noCompression));
  assert.deepEqual(sink.records[2], unreadableResponse(other, 3, noCompression, conversation2));
  assert.deepEqual(sink.records[5], unreadableResponse(afterNext, 6, noCompression));
});

test("an event with only fields that the reader does not read, and the frame that ends the stream, give no gap line", () => {
  const { sink, feed } = claudeReader();
  sendAction(feed, "p1", firstPrompt);
  openStream(feed, "s1");

  sendEventsOf(feed, "s1", [
    ...eventOf({ 1: { 6: { 1: 3 } } }),
    ...eventOf({ 4: { 1: 1, 2: "a" } }),
    // The reader never reads the fields 1.1.2.42 and 1.1.2.43, so their type does not matter.
    ...eventOf({ 1: { 1: { 2: { 1: conversation1, 42: 7, 43: "text" } } } }),
  ]);
  sendEvents(feed, "s1", answerComplete);

  assert.deepEqual(typesAndAnswers(sink), ["prompt", `response complete: ${helloText}`]);
});

test("each of the four samples of the second sample with a compressed frame that the recorder did not read gives one unreadable-response gap line, at the first such frame", () => {
  const samples: readonly (readonly [string, number])[] = [
    ["answer-stopped.response.events.json", 3],
    ["answer-page-read.response.events.json", 2],
    ["conversation-opened.response.events.json", 1],
    ["answer-reopened-conversation.response.events.json", 4],
  ];
  for (const [name, first] of samples) {
    const { sink, feed } = claudeReader();
    openStream(feed, "s1");
    const times = sendEvents(feed, "s1", name);
    feed.finished("s1");

    assert.deepEqual(sink.records, [unreadableResponse(times[first] ?? "", 1, noCompression)], name);
  }
});

test("an event that the reader cannot read ends a stopped answer with no response line: the user-stopped error line stays, and the log gets the gap line", () => {
  const { sink, feed } = claudeReader();
  startStoppedAnswer(feed);
  const stopped = sendAction(feed, "x1", stopSample);

  const [unread = ""] = sendEventsOf(feed, "s1", [unknownCompression]);
  sendEvents(feed, "s1", stoppedWithText, afterStop);

  // The thinking line took the seq 2, and the response line the seq 3 at the first text, before the stop. The gap line
  // takes the seq 3.
  assert.deepEqual(sink.records.slice(2), [userStopped(stopped, 4), unreadableResponse(unread, 3, noCompression, conversation2)]);
});

test("an answer that the stream does not name gives one unreadable-response gap line at the time of the next prompt of its conversation, with the endpoint of the stream and the conversation ID", () => {
  const { sink, feed } = claudeReader();
  sendAction(feed, "p1", firstPrompt);
  openStream(feed, "s1");
  // Claude changed its field numbers: the events after the prompt request name no answer message.
  sendEvents(feed, "s1", answerComplete, 0, 14);

  const next = sendAction(feed, "p2", "prompt-next.request.message.json");
  sendEventsOf(feed, "s1", answerCompleteFor("0002"));

  assert.deepEqual(typesAndAnswers(sink), ["prompt", "gap", "prompt", `response complete: ${helloText}`]);
  assert.deepEqual(sink.records[1], unreadableResponse(next, 2, unnamedMessage));
});

test("an answer that the stream does not name gives no gap line when no stream of its conversation gave an event after its prompt request", () => {
  const { sink, feed } = claudeReader();
  openStream(feed, "s1");
  // Events of the stream of conversation1 before the prompt, and events of a stream of conversation2 after it.
  sendEvents(feed, "s1", answerComplete, 0, 4);
  sendAction(feed, "p1", firstPrompt);
  openStream(feed, "s2", streamOpen2);
  sendEvents(feed, "s2", answerComplete, 0, 14);

  sendAction(feed, "p2", "prompt-next.request.message.json");

  assert.deepEqual(typesAndAnswers(sink), ["prompt", "prompt"]);
});

test("an answer that the stream does not name gives no gap line after a failed stream of its conversation, and an abort of the stream is not a failure", () => {
  const fails: readonly (readonly [string, (feed: NetworkEventFeed) => void, readonly string[]])[] = [
    ["a closed connection", (feed) => feed.failed("s1", "net::ERR_INTERNET_DISCONNECTED"), ["prompt", "error", "prompt"]],
    [
      "an HTTP error",
      (feed) => {
        feed.response("s1", 503, "application/json");
        feed.finished("s1");
      },
      ["prompt", "error", "prompt"],
    ],
    ["an abort by the page", (feed) => feed.failed("s1", "net::ERR_ABORTED"), ["prompt", "gap unreadable-response", "prompt"]],
  ];
  for (const [name, fail, lines] of fails) {
    const { sink, feed } = claudeReader();
    sendAction(feed, "p1", firstPrompt);
    openStream(feed, "s2", streamResume);
    sendEvents(feed, "s2", answerComplete, 0, 14);
    feed.requestBytes("s1", "POST", streamPath, streamOpen);
    fail(feed);

    sendAction(feed, "p2", "prompt-next.request.message.json");

    assert.deepEqual(typesAndReasons(sink), lines, name);
  }
});

/** The page sends the first prompt, and the stream `s1` gives the events before the first event of its answer message. Then the capture stops for `cause`. */
function stopBeforeTheAnswer(cause: Parameters<NetworkEventFeed["captureStopped"]>[0]): ClaudeReaderHarness {
  const reader = claudeReader();
  sendAction(reader.feed, "p1", firstPrompt);
  openStream(reader.feed, "s1");
  sendEvents(reader.feed, "s1", answerComplete, 0, 14);
  reader.feed.captureStopped(cause);
  return reader;
}

test("an answer that the stream does not name gives no gap line when the capture stops", () => {
  for (const cause of ["detach", "quit"] as const) {
    const { sink } = stopBeforeTheAnswer(cause);

    assert.deepEqual(typesAndReasons(sink), ["prompt", ...(cause === "quit" ? [] : ["gap capture-stopped"])], cause);
  }
});

test("a prompt that the page sends again with the same IDs after its answer ended opens a new answer: when Claude sends the answer again, with the same ID of the answer message, it gives its response line", () => {
  const { sink, feed } = claudeReader();
  answerInOpenStream(feed);

  // The page sends the prompt again with the same IDs (F9): no new prompt line. Claude sends the answer b0001 again.
  sendAction(feed, "p2", firstPrompt);
  sendEvents(feed, "s1", answerComplete, 14);

  assert.deepEqual(typesAndAnswers(sink), ["prompt", `response complete: ${helloText}`, `response complete: ${helloText}`]);
});

/**
 * The page sends prompt-to-stop, opens the stream of conversation2, and Claude sends the first `before` events of the
 * stopped answer with text. Then the employee stops the answer with the request `x1`. No event of the answer message
 * came.
 */
function stopBeforeTheFirstEvent(feed: NetworkEventFeed, before: number): void {
  sendAction(feed, "p1", "prompt-to-stop.request.message.json");
  openStream(feed, "s1", streamOpen2);
  sendEvents(feed, "s1", stoppedWithText, 0, before);
  sendBody(feed, "x1", ClaudeFixtures.body(stopSample));
}

test("a stopped answer that the stream does not name gives no gap line at the next prompt of its conversation: its user-stopped error line shows why it has no response line", () => {
  for (const before of [0, 1, 2, 3]) {
    const { sink, feed } = claudeReader();
    stopBeforeTheFirstEvent(feed, before);
    feed.response("x1", 200, "application/proto");
    feed.finished("x1");
    // The events of the stop: 1.14, 1.5 and the second 1.5. They are events of a stream, but no event names the answer.
    sendEvents(feed, "s1", stoppedWithText, afterStop, afterStop + 3);

    sendBody(feed, "p2", promptOfConversation2("0005", "And next week?"));

    assert.deepEqual(linesWithCategories(sink), ["prompt", "error user-stopped", "prompt"], `${before} events before the stop`);
  }
});

test("when each stop request of an answer that the stream does not name failed, the answer is not a stopped answer: it gives the gap line at the next prompt on the two conditions", () => {
  for (const [name, fail, failureLine] of stopFailures) {
    const { sink, feed } = claudeReader();
    stopBeforeTheFirstEvent(feed, 3);
    fail(feed);
    sendEvents(feed, "s1", stoppedWithText, afterStop, afterStop + 3);

    const next = sendBody(feed, "p2", promptOfConversation2("0005", "And next week?"));

    assert.deepEqual(linesWithCategories(sink), ["prompt", "error user-stopped", failureLine, "gap", "prompt"], name);
    assert.deepEqual(sink.records[3], unreadableResponse(next, 4, unnamedMessage, conversation2), name);
  }
});

test("a stopped answer that started gives its response line at the next prompt of its conversation, and the line is not complete", () => {
  const { sink, feed } = claudeReader();
  const firstText = startStoppedAnswer(feed);
  sendBody(feed, "x1", ClaudeFixtures.body(stopSample));
  feed.response("x1", 200, "application/proto");
  feed.finished("x1");

  sendBody(feed, "p2", promptOfConversation2("0005", "And next week?"));

  assert.deepEqual(linesWithCategories(sink), ["prompt", "thinking", "error user-stopped", `response not complete: ${textBeforeStop}`, "prompt"]);
  assert.deepEqual(sink.records[3], responseLine(firstText, 3, conversation2, textBeforeStop, false));
});

test("a prompt with no ID of its answer message, or with an empty one, opens an answer with no ID: at the next prompt of its conversation, it gives the gap line, and the message names field 2.2", () => {
  for (const [name, change] of noAnswerIds) {
    const { sink, feed } = claudeReader();
    sendBody(feed, "p1", promptOfConversation1("0011", "First", change));
    openStream(feed, "s1");
    // The stream gives an answer, but no event can name the answer of the prompt.
    sendEvents(feed, "s1", answerComplete);

    const next = sendAction(feed, "p2", "prompt-next.request.message.json");

    assert.deepEqual(typesAndAnswers(sink), ["prompt", "gap", "prompt"], name);
    assert.deepEqual(sink.records[1], unreadableResponse(next, 2, noAnswerIdMessage), name);
  }
});

test("an answer with no ID gives the gap line on the same conditions: none with no event of a stream after its prompt request, none after a failed stream, and none when the capture stops", () => {
  const [, noAnswerId = () => {}] = noAnswerIds[0] ?? [];

  const noEvent = claudeReader();
  openStream(noEvent.feed, "s1");
  sendBody(noEvent.feed, "p1", promptOfConversation1("0011", "First", noAnswerId));
  sendAction(noEvent.feed, "p2", "prompt-next.request.message.json");
  assert.deepEqual(typesAndReasons(noEvent.sink), ["prompt", "prompt"], "no event");

  const failed = claudeReader();
  sendBody(failed.feed, "p1", promptOfConversation1("0011", "First", noAnswerId));
  openStream(failed.feed, "s1");
  sendEvents(failed.feed, "s1", answerComplete, 0, 14);
  failed.feed.failed("s1", "net::ERR_INTERNET_DISCONNECTED");
  sendAction(failed.feed, "p2", "prompt-next.request.message.json");
  assert.deepEqual(typesAndReasons(failed.sink), ["prompt", "error", "prompt"], "a failed stream");

  const stopped = claudeReader();
  sendBody(stopped.feed, "p1", promptOfConversation1("0011", "First", noAnswerId));
  openStream(stopped.feed, "s1");
  sendEvents(stopped.feed, "s1", answerComplete, 0, 14);
  stopped.feed.captureStopped("quit");
  assert.deepEqual(typesAndReasons(stopped.sink), ["prompt"], "a stop of the capture");
});

test("two answers with no ID are never the same answer: a second prompt with no 2.2 ends the first one, and each gives its own gap line", () => {
  const [, noAnswerId = () => {}] = noAnswerIds[0] ?? [];
  const { sink, feed } = claudeReader();
  sendBody(feed, "p1", promptOfConversation1("0011", "First", noAnswerId));
  openStream(feed, "s1");
  sendEvents(feed, "s1", answerComplete, 0, 14);

  const second = sendBody(feed, "p2", promptOfConversation1("0012", "Second", noAnswerId));
  sendEvents(feed, "s1", answerComplete, 0, 14);
  const third = sendAction(feed, "p3", "prompt-next.request.message.json");
  sendEventsOf(feed, "s1", answerCompleteFor("0002"));

  assert.deepEqual(typesAndAnswers(sink), ["prompt", "gap", "prompt", "gap", "prompt", `response complete: ${helloText}`]);
  assert.deepEqual(sink.records[1], unreadableResponse(second, 2, noAnswerIdMessage));
  assert.deepEqual(sink.records[3], unreadableResponse(third, 4, noAnswerIdMessage));
});

test("after a stop of the capture, each prompt of a conversation whose stream was open gives its prompt line and one not-available gap line, with the time of the prompt request, the endpoint of the lost stream and the conversation ID, and no response line", () => {
  for (const cause of ["detach", "enable", "crash"] as const) {
    const { sink, feed } = stopBeforeTheAnswer(cause);

    const second = sendAction(feed, "p2", "prompt-next.request.message.json");
    // The page keeps its stream, and the answer comes in it, but the tap gives no more events of that request.
    sendEventsOf(feed, "s1", answerCompleteFor("0002"));
    const third = sendBody(feed, "p3", promptOfConversation1("0003", "Third"));

    assert.deepEqual(typesAndReasons(sink), ["prompt", "gap capture-stopped", "prompt", "gap not-available", "prompt", "gap not-available"], cause);
    assert.deepEqual(sink.records[3], lostStreamGap(second, 4), cause);
    assert.deepEqual(sink.records[5], lostStreamGap(third, 6), cause);
  }
});

test("a prompt of a conversation with a lost stream opens no answer: after the next stream request of the conversation, the events of its answer give no line, and the next prompt gives no gap line for it", () => {
  for (const withAnswer of [false, true]) {
    const { sink, feed } = stopBeforeTheAnswer("detach");
    sendAction(feed, "p2", "prompt-next.request.message.json");

    // The page opens a new stream of the conversation, and it gives events: the events before the first event of an
    // answer message, and then, in one case, the answer of the second prompt (b0002).
    openStream(feed, "s2", streamResume);
    sendEvents(feed, "s2", answerComplete, 0, 14);
    if (withAnswer) sendEventsOf(feed, "s2", answerCompleteFor("0002").slice(14));
    sendBody(feed, "p3", promptOfConversation1("0003", "Third"));

    assert.deepEqual(typesAndReasons(sink), ["prompt", "gap capture-stopped", "prompt", "gap not-available", "prompt"], `with the answer: ${withAnswer}`);
  }
});

test("a conversation has a lost stream until the next stream request of the conversation: the answer after it gets its lines as usual, as after a crash, when the page loads again", () => {
  const { sink, feed } = claudeReader();
  sendAction(feed, "p1", firstPrompt);
  openStream(feed, "s1");
  feed.captureStopped("crash");

  // The page loads again, and opens the stream of the conversation that it shows.
  openStream(feed, "s2", streamResume);
  sendAction(feed, "p2", "prompt-next.request.message.json");
  sendEventsOf(feed, "s2", answerCompleteFor("0002"));

  assert.deepEqual(typesAndAnswers(sink), ["prompt", "gap", "prompt", `response complete: ${helloText}`]);
});

test("a conversation with no open stream at the stop of the capture gets no not-available gap line", () => {
  const { sink, feed } = claudeReader();
  // The stream of conversation1 ended before the stop. Conversation2 had no stream.
  sendAction(feed, "p1", firstPrompt);
  openStream(feed, "s1");
  sendEvents(feed, "s1", answerComplete);
  sendAction(feed, "p2", "prompt-to-stop.request.message.json");
  feed.finished("s1");
  feed.captureStopped("detach");

  sendAction(feed, "p3", "prompt-next.request.message.json");
  sendBody(feed, "p4", promptOfConversation2("0011", "Go on"));

  assert.deepEqual(typesAndReasons(sink), ["prompt", "response", "prompt", "gap capture-stopped", "prompt", "prompt"]);
});

test("a prompt of a conversation with a lost stream that the page sends again with the same values gives no new prompt line and no second not-available gap line", () => {
  const { sink, feed } = claudeReader();
  sendAction(feed, "p1", firstPrompt);
  openStream(feed, "s1");
  feed.captureStopped("detach");

  const sent = sendBody(feed, "p2", ClaudeFixtures.body("prompt-next.request.message.json"));
  feed.failed("p2", "net::ERR_INTERNET_DISCONNECTED");
  sendBody(feed, "p3", ClaudeFixtures.body("prompt-next.request.message.json"));

  assert.deepEqual(typesAndReasons(sink), ["prompt", "gap capture-stopped", "prompt", "gap not-available", "error"]);
  assert.deepEqual(sink.records[3], lostStreamGap(sent, 4));
});

test("a prompt with a file in a conversation with a lost stream gives its prompt line, its attachment line and then the not-available gap line, in this order", () => {
  const { sink, feed } = claudeReader();
  sendAction(feed, "p1", "prompt-to-stop.request.message.json");
  openStream(feed, "s1", streamOpen2);
  feed.captureStopped("detach");

  // A prompt with the file expenses.csv in conversation2.
  const sent = sendAction(feed, "p2", fileSample);

  assert.deepEqual(typesAndReasons(sink), ["prompt", "gap capture-stopped", "prompt", "attachment", "gap not-available"]);
  const attachment = { formatVersion: 2, time: sent, seq: 4, product: "claude-webapp", source: "browser", user: "unknown", type: "attachment" };
  assert.deepEqual(sink.records[3], { ...attachment, threadId: conversation2, messageId: fileMessageId, files: [csvFile] });
  assert.deepEqual(sink.records[4], streamGap(sent, 5, "not-available", lostStreamMessage, conversation2));
});

// The tool lines (ticket T20, and "The tool lines (T20)" in the rules of the reader of Claude). Each tool block of an
// answer gives one tool-call line, and a tool block that is done gives one tool-response line. The README of the
// fixtures of Claude tells how the reader makes the output of a tool.

const thinkingAndTool = "answer-thinking-and-tool.response.events.json";
const pageRead = "answer-page-read.response.events.json";
/** The output of the web search of answer-web-search.response.events.json: one line for each page. */
const lighthousePages = "Lighthouses of the coast — https://example.com/lighthouses\nThe first lamps — https://example.org/first-lamps";

/** A tool-call line of the reader of Claude, in `conversation2`. */
function toolCall(time: string, seq: number, tool: string, input?: string): object {
  const line = { formatVersion: 2, time, seq, product: "claude-webapp", source: "browser", user: "unknown", type: "tool-call", threadId: conversation2, tool };
  return input === undefined ? line : { ...line, input };
}

/** A tool-response line of the reader of Claude, in `conversation2`. */
function toolResponse(time: string, seq: number, tool: string, output?: string): object {
  const line = { formatVersion: 2, time, seq, product: "claude-webapp", source: "browser", user: "unknown", type: "tool-response", threadId: conversation2, tool };
  return output === undefined ? line : { ...line, output };
}

/** The type of each line of the sink, with the tool of a tool line, and the text and the completion of a response line. */
function typesAndTools(sink: RecordingRecordSink): string[] {
  const lines = typesAndAnswers(sink);
  return sink.records.map((record, index) => (record.type === "tool-call" || record.type === "tool-response" ? `${record.type} ${record.tool}` : (lines[index] ?? "")));
}

/** The page sends a prompt of `conversation2` with this number, and opens the stream of `conversation2`. */
function startPromptOfConversation2(feed: NetworkEventFeed, number: string, text: string): void {
  sendBody(feed, "p1", promptOfConversation2(number, text));
  feed.response("p1", 200, "application/proto");
  feed.finished("p1");
  openStream(feed, "s1", streamOpen2);
}

/** The tool block of the web search in an event of answer-web-search. Only event 9 has the output in .13. */
type WebSearchBlock = { 13: { 4: { 1: unknown } } } & MessageTree;

/**
 * The events of answer-web-search.response.events.json, after `change` changed a copy of the tool block of the web
 * search in each event of `indices`. Event 8 makes the block done, with no output, and event 9, a compressed event, has
 * the output of the web search.
 */
function webSearchWithToolBlocks(indices: readonly number[], change: (block: WebSearchBlock) => void): string[] {
  type EventOfBlock = { 1: { 1: { 5: WebSearchBlock } } };
  return ClaudeFixtures.eventsOf(
    ClaudeFixtures.eventTrees(answerWebSearch).map((tree, index) => {
      if (!indices.includes(index)) return tree;
      const copy = JSON.parse(JSON.stringify(tree)) as { message?: EventOfBlock } & EventOfBlock;
      change((copy.message ?? copy)[1][1][5]);
      return copy as unknown as MessageTree;
    }),
  );
}

/** The events of answer-web-search.response.events.json, with these pages in the output of the web search, in event 9. */
function webSearchWithPages(pages: readonly Record<string, string>[]): string[] {
  return webSearchWithToolBlocks([9], (block) => {
    block[13][4][1] = pages;
  });
}

test("a tool block gives its tool-call line at the event that gives its input, with the time of the first event of the block, and its tool-response line at the event in which it is done and has its output", () => {
  const { sink, feed } = claudeReader();
  startPromptOfConversation2(feed, "0006", "Search the web for the history of the lighthouses.");

  // Event 6 starts the tool block of the web search, with no input. It also makes a thinking block complete: its thinking
  // line takes the seq 2 (ticket T21).
  const times = sendEvents(feed, "s1", answerWebSearch, 0, 7);
  assert.deepEqual(typesAndTools(sink), ["prompt", "thinking"], "no tool line before the input");
  times.push(...sendEvents(feed, "s1", answerWebSearch, 7, 8));
  assert.deepEqual(sink.records.slice(2), [toolCall(times[6] ?? "", 3, "search_web", "history of the lighthouses")], "the input");
  // Event 8 makes the block done, with no output. The output comes in event 9.
  times.push(...sendEvents(feed, "s1", answerWebSearch, 8, 9));
  assert.equal(sink.records.length, 3, "no tool-response line before the output");
  times.push(...sendEvents(feed, "s1", answerWebSearch, 9, 10));
  // The line takes the seq of the event that made the block done, and the time of the event that gives the output.
  assert.deepEqual(sink.records[3], toolResponse(times[9] ?? "", 4, "search_web", lighthousePages), "the output");
  times.push(...sendEvents(feed, "s1", answerWebSearch, 10));

  assert.deepEqual(typesAndTools(sink), [
    "prompt",
    "thinking",
    "tool-call search_web",
    "tool-response search_web",
    "thinking",
    `response complete: ${webSearchText}`,
  ]);
  assert.deepEqual(sink.records[5], responseLine(times[14] ?? "", 6, conversation2, webSearchText, true));
});

test("the answer with the thinking and three tools gives the tool lines of the rules: the weather tool of a connector and the tool with no output give a tool-response line with no output, and each thinking block with text gives its thinking line", () => {
  const { sink, feed } = claudeReader();
  startPromptOfConversation2(feed, "0005", "Weather today?");

  const times = sendEvents(feed, "s1", thinkingAndTool);

  const at = (index: number): string => times[index] ?? "";
  assert.deepEqual(sink.records.slice(1), [
    // The first thinking block starts in event 4, and is complete in event 7 (ticket T21).
    thinkingLine(at(4), 2, "I look up the weather first."),
    // mcp__fake__prepare starts in event 7 with no input, and is done in event 8: its tool-call line comes then.
    toolCall(at(7), 3, "mcp__fake__prepare"),
    // lookup_weather starts in event 12 with its output, and gets its input in event 13.
    toolCall(at(12), 5, "lookup_weather", "Example Town"),
    // search_web starts in event 13, and gets its input in event 14.
    toolCall(at(13), 6, "search_web", "weather in Example Town"),
    // lookup_weather is done in event 16. Its output in .13.13 is not a list of pages: the line has no output.
    toolResponse(at(16), 8, "lookup_weather"),
    // search_web is done in event 15, and gets its output in event 17.
    toolResponse(at(17), 7, "search_web", "Weather in Example Town — https://example.com/weather\nRain and wind — https://example.org/rain"),
    // The thinking block of event 11 has no text: it gives no line. The third thinking block starts in event 18, and is
    // complete in event 21, with the first text.
    thinkingLine(at(18), 9, "I compare the forecast with the web.\nI write the answer."),
    // mcp__fake__prepare never gets an output: its line comes at the end of the answer, with the time of event 8.
    toolResponse(at(8), 4, "mcp__fake__prepare"),
    responseLine(
      at(21),
      10,
      conversation2,
      "Today in Example Town, the sky is grey with some rain. The wind is light. It is 10 degrees now. In the afternoon, it stays near 10 degrees. Rain stops in the evening. Tomorrow is dry. Take a coat if you go out. The web agrees with the forecast.",
      true,
    ),
  ]);
});

test("the output of the tool that reads a page is one line for its one page, and a block that is done with no output gives its tool-response line at the end of the answer", () => {
  const { sink, feed } = claudeReader();
  startPromptOfConversation2(feed, "0006", "Read the page about the lighthouses.");
  // The test leaves out the compressed frames that the recorder did not read (ticket T19), so the sample has no end.
  const times = sendEventsOf(feed, "s1", readableEvents(pageRead));
  const at = (index: number): string => times[index] ?? "";
  const linesBeforeEnd = sink.records.length;

  feed.finished("s1");

  assert.equal(linesBeforeEnd, 4, "the tool-response line of search_web and the thinking line wait for the end of the answer");
  assert.deepEqual(sink.records.slice(1), [
    // search_web starts in readable event 2, and fetch_page in readable event 3, with the input of search_web.
    toolCall(at(2), 2, "search_web", "history of the lighthouses"),
    toolCall(at(3), 3, "fetch_page", "https://example.com/lighthouses"),
    // search_web is done in readable event 5, and fetch_page in readable event 6. Readable event 7 has its page.
    toolResponse(at(7), 5, "fetch_page", "Lighthouses of the coast — https://example.com/lighthouses"),
    // The thinking block starts in readable event 8, gets its parts in readable events 9 and 10, and is not complete: its
    // line comes at the end of the answer, with the parts so far, before the tool lines that wait (ticket T21).
    thinkingLine(at(8), 6, "I compare the two sources.\n Both give the same year."),
    toolResponse(at(5), 4, "search_web"),
    responseLine(at(2), 7, conversation2, "", false),
  ]);
});

test("the output of a list of pages: a page with no title gives its address, a page with no address gives no line, and a list with no address gives no output", () => {
  const cases: readonly (readonly [string, readonly Record<string, string>[], string | undefined])[] = [
    ["a page with no title", [{ 3: "https://example.com/a" }, { 1: "Page B", 3: "https://example.com/b" }], "https://example.com/a\nPage B — https://example.com/b"],
    ["a page with no address", [{ 1: "Page A" }, { 1: "Page B", 2: "example.com", 3: "https://example.com/b" }], "Page B — https://example.com/b"],
    ["an empty title and an empty address", [{ 1: "", 3: "https://example.com/a" }, { 1: "Page B", 3: "" }], "https://example.com/a"],
    ["no page with an address", [{ 1: "Page A" }], undefined],
    ["no page", [], undefined],
  ];
  for (const [name, pages, output] of cases) {
    const { sink, feed } = claudeReader();
    startPromptOfConversation2(feed, "0006", "Search the web for the history of the lighthouses.");
    const times = sendEventsOf(feed, "s1", webSearchWithPages(pages));

    // The thinking line of event 6 and the tool-call line come before it (ticket T21).
    assert.deepEqual(sink.records[3], toolResponse(times[9] ?? "", 4, "search_web", output), name);
  }
});

test("at each end of an answer with no completion, the reader writes the tool lines that wait before the response line: the next prompt of the conversation, a stop of the capture, and the end of the last stream of the conversation", () => {
  const ends: readonly (readonly [string, (feed: NetworkEventFeed) => void])[] = [
    ["the next prompt", (feed) => sendBody(feed, "p2", promptOfConversation2("0007", "And the lamps?"))],
    ["a stop of the capture", (feed) => feed.captureStopped("detach")],
    ["the end of the last stream", (feed) => feed.finished("s1")],
  ];
  for (const [name, end] of ends) {
    // After event 6, the tool block has no input and is not done: its tool-call line waits, with no input. Event 6 also
    // makes a thinking block complete: its thinking line takes the seq 2 (ticket T21).
    const started = claudeReader();
    startPromptOfConversation2(started.feed, "0006", "Search the web for the history of the lighthouses.");
    const startTimes = sendEvents(started.feed, "s1", answerWebSearch, 0, 7);
    end(started.feed);
    assert.deepEqual(
      started.sink.records.filter((record) => record.type === "tool-call" || record.type === "tool-response"),
      [toolCall(startTimes[6] ?? "", 3, "search_web")],
      `${name}: a block that is not done`,
    );
    assert.equal(started.sink.records[3]?.type, "response", `${name}: the tool-call line comes before the response line`);

    // After event 8, the block is done with no output: its tool-response line waits, with the time of event 8.
    const done = claudeReader();
    startPromptOfConversation2(done.feed, "0006", "Search the web for the history of the lighthouses.");
    const doneTimes = sendEvents(done.feed, "s1", answerWebSearch, 0, 9);
    end(done.feed);
    assert.deepEqual(
      done.sink.records.slice(2, 5),
      [toolCall(doneTimes[6] ?? "", 3, "search_web", "history of the lighthouses"), toolResponse(doneTimes[8] ?? "", 4, "search_web"), responseLine(doneTimes[4] ?? "", 5, conversation2, "", false)],
      `${name}: a block that is done`,
    );
  }
});

test("at an end of the answer, the reader writes the tool lines that wait in the order of the blocks: for each block, its tool-call line and then its tool-response line", () => {
  const { sink, feed } = claudeReader();
  startPromptOfConversation2(feed, "0005", "Weather today?");
  // mcp__fake__prepare is done in event 8 with no output: its tool-response line waits. lookup_weather starts in event
  // 12 with no input, and is not done: its tool-call line waits. The first thinking block gives its line in event 7, and
  // the thinking block of event 11 has no text (ticket T21).
  const times = sendEvents(feed, "s1", thinkingAndTool, 0, 13);
  const at = (index: number): string => times[index] ?? "";
  const linesBeforeEnd = sink.records.length;

  feed.finished("s1");

  assert.equal(linesBeforeEnd, 3, "the two lines wait for the end of the answer");
  assert.deepEqual(typesAndTools(sink), [
    "prompt",
    "thinking",
    "tool-call mcp__fake__prepare",
    "tool-response mcp__fake__prepare",
    "tool-call lookup_weather",
    "response not complete: ",
  ]);
  assert.deepEqual(sink.records.slice(3, 5), [toolResponse(at(8), 4, "mcp__fake__prepare"), toolCall(at(12), 5, "lookup_weather")]);
});

/**
 * The page sends the prompt of answer-web-search.response.events.json, and Claude sends the answer up to its event 8,
 * in which the block of the web search is done with no output. Then come the events `ending`, and the rest of the
 * answer. Gives the time of each event of the answer before `ending`, and the time of the first event of `ending`.
 */
function webSearchEndedBy(feed: NetworkEventFeed, ending: readonly string[]): { readonly times: string[]; readonly ended: string } {
  startPromptOfConversation2(feed, "0006", "Search the web for the history of the lighthouses.");
  const times = sendEvents(feed, "s1", answerWebSearch, 0, 9);
  const [ended = ""] = sendEventsOf(feed, "s1", ending);
  sendEvents(feed, "s1", answerWebSearch, 9);
  return { times, ended };
}

/** The lines that wait when the answer of `webSearchEndedBy()` ends: event 6 makes a thinking block complete (ticket T21), and the block of the web search is done. */
function linesOfDoneSearch(times: readonly string[]): object[] {
  return [
    thinkingLine(times[4] ?? "", 2, "I search the web for the history."),
    toolCall(times[6] ?? "", 3, "search_web", "history of the lighthouses"),
    toolResponse(times[8] ?? "", 4, "search_web"),
  ];
}

test("an event that the reader cannot read ends the answer: the reader writes the tool lines that wait, and then the unreadable-response gap line", () => {
  // The block of the web search is done with no output when the event comes.
  const done = claudeReader();
  const { times, ended: unread } = webSearchEndedBy(done.feed, [unknownCompression]);

  assert.deepEqual(done.sink.records.slice(1), [...linesOfDoneSearch(times), unreadableResponse(unread, 5, noCompression, conversation2)]);

  // The text of the answer took a seq before the event: the gap line takes it (ticket T19).
  const withText = claudeReader();
  startPromptOfConversation2(withText.feed, "0005", "Weather today?");
  const textTimes = sendEvents(withText.feed, "s1", thinkingAndTool, 0, 22);
  const [unreadAfterText = ""] = sendEventsOf(withText.feed, "s1", [unknownCompression]);

  assert.deepEqual(typesAndTools(withText.sink), [
    "prompt",
    "thinking",
    "tool-call mcp__fake__prepare",
    "tool-call lookup_weather",
    "tool-call search_web",
    "tool-response lookup_weather",
    "tool-response search_web",
    "thinking",
    "tool-response mcp__fake__prepare",
    "gap",
  ]);
  assert.deepEqual(withText.sink.records.slice(8), [toolResponse(textTimes[8] ?? "", 4, "mcp__fake__prepare"), unreadableResponse(unreadAfterText, 10, noCompression, conversation2)]);
});

test("a stopped answer with a tool block that runs gives its tool-call line at the end of the answer, and no tool-response line", () => {
  const { sink, feed } = claudeReader();
  // The stop while a tool ran, of the second sample: event 4 starts the tool block, with no input.
  const { toolBlock, stopped } = stopWhileToolRuns(feed);
  // The event that ends the stopped answer of the third sample comes before the input of the tool.
  sendEventsOf(feed, "s1", ClaudeFixtures.events(stoppedWithText).slice(17, 18));

  assert.deepEqual(sink.records.slice(1), [userStopped(stopped, 3), toolCall(toolBlock, 2, "lookup_weather"), responseLine(toolBlock, 4, conversation2, "", false)]);
});

// The thinking lines (ticket T21, and "The thinking lines (T21)" in the rules of the reader of Claude). Each thinking
// block of an answer with text gives one thinking line, with the kind thought. Its text is the parts of the block in
// their order, with one new line between two parts (ticket T36). The reader writes the line when the block is complete,
// or at the end of the answer when the block is not complete. The line has the time of the first event of the block, and takes its seq when
// the reader writes it (rules 6 and 10 of the browser capture plan). A thinking block with no text gives no line.

/** A thinking line of the reader of Claude, with the kind thought, in `conversation2`. */
function thinkingLine(time: string, seq: number, text: string): object {
  return { formatVersion: 2, time, seq, product: "claude-webapp", source: "browser", user: "unknown", type: "thinking", threadId: conversation2, kind: "thought", text };
}

/** The page sends prompt-to-stop, and opens the stream of conversation2. Claude sends the stopped answer with text, from its event 0 to before `end`. Returns the time of each event. */
function sendStoppedAnswer(feed: NetworkEventFeed, end?: number): string[] {
  sendAction(feed, "p1", "prompt-to-stop.request.message.json");
  openStream(feed, "s1", streamOpen2);
  return sendEvents(feed, "s1", stoppedWithText, 0, end);
}

test("each complete thinking block gives one thinking line when it is complete, with the kind thought, the thread ID of the prompt, its parts with one new line between two of them, and the time of its first event", () => {
  const { sink, feed } = claudeReader();
  startPromptOfConversation2(feed, "0006", "Search the web for the history of the lighthouses.");

  // Event 4 starts the first thinking block, and event 5 gives its part.
  const times = sendEvents(feed, "s1", answerWebSearch, 0, 6);
  assert.deepEqual(typesAndAnswers(sink), ["prompt"], "no line before the block is complete");
  // Event 6 makes the block complete.
  times.push(...sendEvents(feed, "s1", answerWebSearch, 6, 7));
  assert.deepEqual(sink.records.slice(1), [thinkingLine(times[4] ?? "", 2, "I search the web for the history.")], "the complete block");
  times.push(...sendEvents(feed, "s1", answerWebSearch, 7));

  const at = (index: number): string => times[index] ?? "";
  assert.deepEqual(sink.records.slice(1), [
    thinkingLine(at(4), 2, "I search the web for the history."),
    toolCall(at(6), 3, "search_web", "history of the lighthouses"),
    toolResponse(at(9), 4, "search_web", lighthousePages),
    // The second thinking block starts in event 10, gets its two parts in events 11 and 12, and is complete in event 14.
    thinkingLine(at(10), 5, "The results agree on the main dates.\nI write a short answer."),
    responseLine(at(14), 6, conversation2, webSearchText, true),
  ]);
});

test("each answer of the third sample with the thinking, tools and text gives one line for each seq from 1 to the last seq", () => {
  const answers: readonly (readonly [string, string, string])[] = [
    [answerWebSearch, "0006", "Search the web for the history of the lighthouses."],
    [thinkingAndTool, "0005", "Weather today?"],
    [stoppedWithText, "0004", "What is the weather in Example Town this week?"],
  ];
  for (const [stream, number, text] of answers) {
    const { sink, feed } = claudeReader();
    startPromptOfConversation2(feed, number, text);
    sendEvents(feed, "s1", stream);

    const seqs = sink.records.map((record) => record.seq).sort((first, second) => first - second);
    assert.deepEqual(
      seqs,
      seqs.map((_seq, index) => index + 1),
      stream,
    );
    assert.ok(sink.records.some((record) => record.type === "thinking"), `${stream} gives a thinking line`);
  }
});

test("in an event that makes a thinking block complete and also starts a tool block or gives the first text of the answer, the thinking line takes its seq first", () => {
  // The name of the case, the sample, the number of the prompt, the event that starts the thinking block, the event that
  // makes it complete, and the type of the line of the other block of that event.
  const cases: readonly (readonly [string, string, string, number, number, string])[] = [
    ["answer-web-search, event 6: the start of a tool block", answerWebSearch, "0006", 4, 6, "tool-call"],
    ["answer-web-search, event 14: the first text", answerWebSearch, "0006", 10, 14, "response"],
    ["answer-thinking-and-tool, event 7: the start of a tool block", thinkingAndTool, "0005", 4, 7, "tool-call"],
    ["answer-thinking-and-tool, event 21: the first text, before the thinking block in the list of the blocks", thinkingAndTool, "0005", 18, 21, "response"],
    ["answer-stopped-with-text, event 7: the first text", stoppedWithText, "0004", 4, 7, "response"],
  ];
  for (const [name, stream, number, start, complete, type] of cases) {
    const { sink, feed } = claudeReader();
    startPromptOfConversation2(feed, number, "A prompt");
    const times = sendEvents(feed, "s1", stream);

    const thinking = sink.records.find((record) => record.type === "thinking" && record.time === times[start]);
    const other = sink.records.find((record) => record.type === type && record.time === times[complete]);
    assert.ok(thinking !== undefined && other !== undefined, `${name}: the two lines`);
    assert.equal(other.seq, thinking.seq + 1, name);
  }
});

test("at each end of an answer with no completion, a thinking block that is not complete gives its line with the parts so far, before the response line, and a block with no text gives no line", () => {
  const ends: readonly (readonly [string, (feed: NetworkEventFeed) => void])[] = [
    ["the next prompt", (feed) => sendBody(feed, "p2", promptOfConversation2("0007", "And next week?"))],
    ["a stop of the capture", (feed) => feed.captureStopped("detach")],
    ["the end of the last stream", (feed) => feed.finished("s1")],
  ];
  for (const [name, end] of ends) {
    // After event 6 of the stopped answer with text, the thinking block has its two parts, and is not complete.
    const withParts = claudeReader();
    const times = sendStoppedAnswer(withParts.feed, 7);
    assert.deepEqual(typesAndAnswers(withParts.sink), ["prompt"], `${name}: no line before the end`);
    end(withParts.feed);
    assert.deepEqual(
      withParts.sink.records.slice(1, 3),
      [thinkingLine(times[4] ?? "", 2, stoppedThinking), responseLine(times[4] ?? "", 3, conversation2, "", false)],
      `${name}: a block with parts`,
    );

    // After event 4 of the answer with a web search, the thinking block has no text.
    const noText = claudeReader();
    startPromptOfConversation2(noText.feed, "0006", "Search the web for the history of the lighthouses.");
    const noTextTimes = sendEvents(noText.feed, "s1", answerWebSearch, 0, 5);
    end(noText.feed);
    assert.deepEqual(noText.sink.records.slice(1, 2), [responseLine(noTextTimes[4] ?? "", 2, conversation2, "", false)], `${name}: a block with no text`);
    assert.ok(!noText.sink.records.some((record) => record.type === "thinking"), `${name}: no thinking line for a block with no text`);
  }
});

test("an event that the reader cannot read ends the answer: a thinking block that is not complete gives its line with the parts so far, and then the unreadable-response gap line", () => {
  const withParts = claudeReader();
  const times = sendStoppedAnswer(withParts.feed, 7);
  const [unread = ""] = sendEventsOf(withParts.feed, "s1", [unknownCompression]);
  // The later events of the answer that ended give no line.
  sendEvents(withParts.feed, "s1", stoppedWithText, 7);

  assert.deepEqual(withParts.sink.records.slice(1), [thinkingLine(times[4] ?? "", 2, stoppedThinking), unreadableResponse(unread, 3, noCompression, conversation2)]);

  // A thinking block with no text gives no line.
  const noText = claudeReader();
  startPromptOfConversation2(noText.feed, "0006", "Search the web for the history of the lighthouses.");
  sendEvents(noText.feed, "s1", answerWebSearch, 0, 5);
  const [unreadNoText = ""] = sendEventsOf(noText.feed, "s1", [unknownCompression]);

  assert.deepEqual(noText.sink.records.slice(1), [unreadableResponse(unreadNoText, 2, noCompression, conversation2)]);
});

test("when the text of the answer took a seq before an event that the reader cannot read, the gap line takes that seq, and a thinking line that waits takes the next seq", () => {
  const { sink, feed } = claudeReader();
  sendAction(feed, "p1", firstPrompt);
  openStream(feed, "s1");
  const trees = ClaudeFixtures.eventTrees(answerComplete);
  const answerId = "00000000-0000-4000-8000-0000000b0001";
  const events = [
    // Event 15 gives the first text of the answer: it takes the seq 2.
    ...trees.slice(0, 17),
    // A thinking block of the answer starts, and gets one part. It is not complete.
    { 1: { 1: { 4: { 1: "grp_0091", 2: answerId, 3: 1, 4: 2 }, 5: { 1: "blk_0091", 2: "grp_0091", 8: 1, 10: { 1: 1 } } } } },
    { 1: { 2: { 1: "blk_0091", 6: { 1: "I check the greeting." } } } },
  ];
  const times = sendEventsOf(feed, "s1", ClaudeFixtures.eventsOf(events as ReturnType<typeof ClaudeFixtures.eventTrees>));
  const [unread = ""] = sendEventsOf(feed, "s1", [unknownCompression]);
  // The later events of the answer that ended give no line.
  sendEventsOf(feed, "s1", ClaudeFixtures.eventsOf(trees.slice(17)));

  // Rule 13 of the browser capture plan: the gap line takes the seq of the text. The thinking line comes first in the
  // file, with the next seq.
  assert.deepEqual(sink.records.slice(1), [
    { ...thinkingLine(times[17] ?? "", 3, "I check the greeting."), threadId: conversation1 },
    unreadableResponse(unread, 2, noCompression),
  ]);
  assert.deepEqual(
    sink.records.map((record) => record.seq).sort((first, second) => first - second),
    [1, 2, 3],
    "each seq from 1 to 3 has one line",
  );
});

test("a stopped answer with a thinking block gives the thinking line when the block is complete, before the stop, and its response line at the end", () => {
  const { sink, feed } = claudeReader();
  const times = sendStoppedAnswer(feed, afterStop);
  const stopped = sendAction(feed, "x1", stopSample);
  sendEvents(feed, "s1", stoppedWithText, afterStop);

  // Event 7 makes the thinking block complete, and gives the first text: the thinking line takes its seq first.
  assert.deepEqual(sink.records.slice(1), [
    thinkingLine(times[4] ?? "", 2, stoppedThinking),
    userStopped(stopped, 4),
    responseLine(times[7] ?? "", 3, conversation2, stoppedText, false),
  ]);
});

test("the text of a thinking block is its last 1.1.5.12 and each part that comes after it, and a later event of a block that has its line gives no second line", () => {
  const { sink, feed } = claudeReader();
  sendAction(feed, "p1", firstPrompt);
  openStream(feed, "s1");
  const trees = ClaudeFixtures.eventTrees(answerComplete);
  const answerId = "00000000-0000-4000-8000-0000000b0001";
  const thinkingBlock = (fields: MessageTree): MessageTree => ({ 1: { 1: { 5: { 1: "blk_0091", 2: "grp_0091", 10: { 1: 1 }, ...fields } } } });
  const thinkingPart = (text: string): MessageTree => ({ 1: { 2: { 1: "blk_0091", 6: { 1: text } } } });
  const events = [
    ...trees.slice(0, 15),
    { 1: { 1: { 4: { 1: "grp_0091", 2: answerId, 4: 2 }, 5: { 1: "blk_0091", 2: "grp_0091", 8: 1, 10: { 1: 1 } } } } },
    thinkingPart("First part."),
    // A 1.1.5.12 with more text than the parts so far: the reader keeps it.
    thinkingBlock({ 8: 1, 12: [{ 1: "First part." }, { 1: " Second part." }] }),
    thinkingPart(" Third part."),
    // The block is complete in an event with no 1.1.5.12: the reader keeps the parts so far.
    thinkingBlock({ 4: 1, 8: 2 }),
    // A part and a complete block after the line give no second line.
    thinkingPart(" Late part."),
    thinkingBlock({ 4: 1, 8: 2, 12: { 1: "Another text." } }),
    // A second thinking block that is complete with no text gives no line, and takes no seq.
    { 1: { 1: { 4: { 1: "grp_0092", 2: answerId, 4: 2 }, 5: { 1: "blk_0092", 2: "grp_0092", 4: 1, 8: 2, 10: { 1: 1 }, 12: { 1: "" } } } } },
    ...trees.slice(15),
  ];
  const times = sendEventsOf(feed, "s1", ClaudeFixtures.eventsOf(events as ReturnType<typeof ClaudeFixtures.eventTrees>));

  assert.deepEqual(sink.records.slice(1), [
    { ...thinkingLine(times[15] ?? "", 2, "First part.\n Second part.\n Third part."), threadId: conversation1 },
    responseLine(times[23] ?? "", 3, conversation1, helloText, true),
  ]);
});

test("the reader takes the thinking only from the thinking blocks of the answer: a thinking block of the prompt message and a part of the thinking of a text block give no line", () => {
  const { sink, feed } = claudeReader();
  sendAction(feed, "p1", firstPrompt);
  openStream(feed, "s1");
  const trees = ClaudeFixtures.eventTrees(answerComplete);
  const events = [
    ...trees.slice(0, 16),
    // grp_0001 is the group of the prompt message in event 10: the stream gives the prompt back.
    { 1: { 1: { 5: { 1: "blk_0090", 2: "grp_0001", 4: 1, 8: 2, 10: { 1: 1 }, 12: { 1: "The thinking of another message." } } } } },
    ...trees.slice(16, 18),
    // blk_0002 is the text block of the answer. The stream ends before events 18 and 20, which give the full text again:
    // thus a part of the thinking that the reader added to the text would show in the response line.
    { 1: { 2: { 1: "blk_0002", 6: { 1: " Not a part of a thinking block." } } } },
  ];
  sendEventsOf(feed, "s1", ClaudeFixtures.eventsOf(events as ReturnType<typeof ClaudeFixtures.eventTrees>));
  feed.finished("s1");

  assert.deepEqual(typesAndAnswers(sink), ["prompt", `response not complete: ${helloText}`]);
});

// The new line between two parts of a thinking line (ticket T36). A part is each value of the last 1.1.5.12 of the
// block, and each part 1.2.6.1 that comes after it (ticket T21). An empty part is no part. The text of the line has one
// new line (U+000A) between two parts, none before the first part, and none after the last part. The text of the answer
// does not change: the response line still puts nothing between its parts. The reader does not read 1.1.11 and 1.1.12.

/** The conversation of steps 1 to 5 of the fourth sample (G2c). */
const conversation3 = "00000000-0000-4000-8000-0000000c0003";
/** The frame that opens the stream of `conversation3`. */
const streamOpen3 = ProtobufBytes.frame(0, MessageTreeBytes.message({ ...ClaudeFixtures.tree("stream-open.request.frame.json"), 1: conversation3 }));
const thinkingSecond = "answer-thinking-second.response.events.json";

/** The page sends the prompt of the sample `prompt`, and opens the stream of `conversation3`. Claude sends these events. Returns the time of each event. */
function sendInConversation3(feed: NetworkEventFeed, prompt: string, events: readonly string[]): string[] {
  sendAction(feed, "p1", prompt);
  openStream(feed, "s1", streamOpen3);
  return sendEventsOf(feed, "s1", events);
}

test("the thinking block of answer-thinking-first gives one thinking line with its two parts and one new line between them, and the answer gives its complete response line", () => {
  const { sink, feed } = claudeReader();
  const times = sendInConversation3(feed, "prompt-thinking-first.request.message.json", ClaudeFixtures.events("answer-thinking-first.response.events.json"));

  // Event 12 starts the thinking block, events 13 and 14 give its two parts, and event 15 makes it complete and gives the
  // first text of the answer.
  assert.deepEqual(sink.records.slice(1), [
    { ...thinkingLine(times[12] ?? "", 2, "I recall how air scatters light.\nBlue light has short waves, so it scatters the most."), threadId: conversation3 },
    responseLine(
      times[15] ?? "",
      3,
      conversation3,
      "The sky is blue because the air scatters blue light more than red light. Sunlight has all colours, and the gas of the air scatters the short blue waves in each direction. Thus blue light comes to your eyes from all of the sky.",
      true,
    ),
  ]);
});

test("a thinking line has one new line between two parts, and none before the first part or after the last part: one part gives no new line, and an empty part gives none", () => {
  const block = (fields: MessageTree): MessageTree => ({ 1: { 1: { 5: { 1: "blk_0093", 2: "grp_0093", 10: { 1: 1 }, ...fields } } } });
  const part = (text: string): MessageTree => ({ 1: { 2: { 1: "blk_0093", 6: { 1: text } } } });
  const complete = block({ 4: 1, 8: 2 });
  // The name of the case, the events of the thinking block after the event that starts it, and the text of its line.
  const cases: readonly (readonly [string, readonly MessageTree[], string])[] = [
    ["two parts in 1.1.5.12, with an empty part between them", [block({ 8: 1, 12: [{ 1: "First part." }, { 1: "" }, { 1: "Second part." }] }), complete], "First part.\nSecond part."],
    ["a part in 1.1.5.12, and then an empty part and a part in 1.2.6.1", [block({ 8: 1, 12: { 1: "First part." } }), part(""), part("Second part."), complete], "First part.\nSecond part."],
    ["three parts in 1.2.6.1", [part("First part."), part("Second part."), part("Third part."), complete], "First part.\nSecond part.\nThird part."],
    ["one part in 1.2.6.1", [part("Only part."), complete], "Only part."],
    ["one part in 1.1.5.12, with an empty part before it and after it, and then an empty part in 1.2.6.1", [block({ 8: 1, 12: [{ 1: "" }, { 1: "Only part." }, { 1: "" }] }), part(""), complete], "Only part."],
  ];
  for (const [name, thinking, text] of cases) {
    const { sink, feed } = claudeReader();
    const trees = ClaudeFixtures.eventTrees(answerComplete);
    const start: MessageTree = { 1: { 1: { 4: { 1: "grp_0093", 2: "00000000-0000-4000-8000-0000000b0001", 4: 2 }, 5: { 1: "blk_0093", 2: "grp_0093", 8: 1, 10: { 1: 1 } } } } };
    sendAction(feed, "p1", firstPrompt);
    openStream(feed, "s1");
    const events = [...trees.slice(0, 15), start, ...thinking, ...trees.slice(15)] as ReturnType<typeof ClaudeFixtures.eventTrees>;
    const times = sendEventsOf(feed, "s1", ClaudeFixtures.eventsOf(events));

    // The text of the answer does not change.
    assert.deepEqual(
      sink.records.slice(1),
      [{ ...thinkingLine(times[15] ?? "", 2, text), threadId: conversation1 }, responseLine(times[16 + thinking.length] ?? "", 3, conversation1, helloText, true)],
      name,
    );
  }
});

test("the thinking block of answer-thinking-second gets no text: the answer gives a complete response line, and no thinking line and no gap line", () => {
  const { sink, feed } = claudeReader();
  const times = sendInConversation3(feed, "prompt-thinking-second.request.message.json", ClaudeFixtures.events(thinkingSecond));

  // Event 6 starts the thinking block, and event 7 starts the text block.
  assert.deepEqual(sink.records.slice(1), [
    responseLine(times[7] ?? "", 2, conversation3, "Blue light scatters more in the air than red light, so the sky looks blue in the day.", true),
  ]);
});

test("an event with 1.1.11 and 1.1.12 gives the same lines as the same event with no such field", () => {
  // The prompt sample, the stream sample, and the event that names the thinking group and the thinking block in 1.1.11
  // and 1.1.12: the start of the text block in answer-thinking-second, and the start of the tool block in
  // answer-read-page-done.
  const cases: readonly (readonly [string, string, number])[] = [
    ["prompt-thinking-second.request.message.json", thinkingSecond, 7],
    ["prompt-read-page.request.message.json", "answer-read-page-done.response.events.json", 5],
  ];
  for (const [prompt, stream, index] of cases) {
    const trees = ClaudeFixtures.eventTrees(stream);
    const changed = JSON.parse(JSON.stringify(trees)) as ReturnType<typeof ClaudeFixtures.eventTrees>;
    const head = (changed[index] as { 1: { 1: Record<string, unknown> } })[1][1];
    assert.ok(head["11"] !== undefined && head["12"] !== undefined, `${stream}, event ${index}: the sample has 1.1.11 and 1.1.12`);
    delete head["11"];
    delete head["12"];

    const withFields = claudeReader();
    sendInConversation3(withFields.feed, prompt, ClaudeFixtures.eventsOf(trees));
    const withNoField = claudeReader();
    sendInConversation3(withNoField.feed, prompt, ClaudeFixtures.eventsOf(changed));

    assert.deepEqual(withFields.sink.records, withNoField.sink.records, stream);
    assert.ok(withFields.sink.records.some((record) => record.type === "response" && record.complete), `${stream}: a complete response line`);
    assert.ok(!withFields.sink.records.some((record) => record.type === "gap"), `${stream}: no gap line`);
  }
});

// Ticket T38: a file that the page sends inside a prompt, in 2.15 (the fourth sample). It gets a file-upload line with
// the name, the size and the media type of 2.15, and no file ID, and a place in the attachment line of the prompt. The
// file-upload line has the time of the prompt line, and comes right after the attachment line. The attachment line
// lists the files of 2.4 first, and then the files of 2.15. The reader never reads the text of a file with a name in
// 2.15.4. A file of 2.15 with no name is a pasted text (ticket T42, see the tests at the end of this file).

/** The sample of the fourth sample with a PDF file in 2.4 and a markdown file in 2.15. */
const twoFilesSample = "prompt-with-two-files.request.message.json";
/** The sample of the fifth sample with a pasted text in 2.15, with no name. */
const pastedTextSample = "prompt-pasted-text.request.message.json";
/** The conversation ID of `twoFilesSample`. */
const conversationOfTwoFiles = "00000000-0000-4000-8000-0000000c0003";
/** The fields of each line of the reader of Claude in these tests. */
const lineBase = { formatVersion: 2, product: "claude-webapp", source: "browser", user: "unknown" } as const;
/** The fields of each line of `twoFilesSample` that has its thread ID and the ID of its prompt message. */
const twoFilesLine = { ...lineBase, threadId: conversationOfTwoFiles, messageId: "00000000-0000-4000-8000-0000000a0014" } as const;
/** The text of `twoFilesSample`. */
const twoFilesText = "Compare the two files in two sentences.";
/** The PDF file of `twoFilesSample` in the attachment line. */
const pdfFile = { name: "first.pdf", fileId: "00000000-0000-4000-8000-0000000f0003" } as const;

/** The file-upload line of a file inside a prompt, with the time of the prompt line, and with no file ID and no thread ID. */
function fileInsideLine(time: string, seq: number, name: string, sizeBytes: number, mediaType?: string): object {
  const line = { ...lineBase, time, seq, type: "file-upload", name, sizeBytes };
  return mediaType === undefined ? line : { ...line, mediaType };
}

/** The body of `twoFilesSample` after `change` changed a copy of its prompt in field 2. */
function twoFilesWith(change: (prompt: Record<string, unknown>) => void): Uint8Array {
  return changedBody(twoFilesSample, (tree) => {
    change(tree["2"] ?? {});
  });
}

/** The page sends `twoFilesSample` after `change` changed a copy of its prompt. Returns the time of the request. */
function sendTwoFilesWith(feed: NetworkEventFeed, change: (prompt: Record<string, unknown>) => void): string {
  return sendBody(feed, "p1", twoFilesWith(change));
}

/** The prompt line of `twoFilesSample` with the seq 1 and this text, and then its attachment line with these files. */
function promptAndAttachment(time: string, files: readonly object[], text = twoFilesText): object[] {
  return [
    { ...twoFilesLine, time, seq: 1, type: "prompt", text },
    { ...twoFilesLine, time, seq: 2, type: "attachment", files },
  ];
}

/** The page uploads a file, and Claude answers with the sample of this name. Returns the time of the request. */
function uploadFile(feed: NetworkEventFeed, requestId: string, response: string): string {
  const sent = feed.request(requestId, "POST", "/api/00000000-0000-4000-8000-0000000d0001/upload");
  feed.response(requestId, 200, "application/json");
  feed.data(requestId, ClaudeFixtures.text(response));
  feed.finished(requestId);
  return sent;
}

test("the samples of the fourth sample give the file-upload line of the PDF file, the prompt line, the attachment line with the two files and the file-upload line of the markdown file, in this order", () => {
  const { sink, feed } = claudeReader();

  const uploaded = uploadFile(feed, "u1", "upload-pdf.response.json");
  // The action of field 15 that attaches the PDF file to the draft gives no line.
  sendAction(feed, "a1", "attach-pdf.request.message.json");
  const sent = sendAction(feed, "p1", twoFilesSample);

  assert.deepEqual(sink.records, [
    { ...lineBase, time: uploaded, seq: 1, type: "file-upload", fileId: pdfFile.fileId, name: pdfFile.name, sizeBytes: 824000, mediaType: "application/pdf" },
    { ...twoFilesLine, time: sent, seq: 2, type: "prompt", text: twoFilesText },
    { ...twoFilesLine, time: sent, seq: 3, type: "attachment", files: [pdfFile, { name: "second.md" }] },
    fileInsideLine(sent, 4, "second.md", 74, "text/markdown"),
  ]);
});

test("the files of 2.15 give file-upload lines in their order right after the attachment line, and a media type that is absent or empty is not in the line", () => {
  const { sink, feed } = claudeReader();

  const sent = sendTwoFilesWith(feed, (prompt) => {
    prompt["15"] = [
      { 1: "third.md", 2: 10, 3: "text/markdown", 4: "# Third\n" },
      // A file with no name is not a file: it has no line, and no place in the attachment line. It is a pasted text, so
      // its text is in the prompt line (ticket T42).
      { 2: 6, 3: "txt", 4: "Pasted" },
      { 1: "fourth.txt", 2: 0 },
      { 1: "fifth.csv", 2: 4, 3: "", 4: "a,b\n" },
    ];
  });

  assert.deepEqual(sink.records, [
    ...promptAndAttachment(sent, [pdfFile, { name: "third.md" }, { name: "fourth.txt" }, { name: "fifth.csv" }], `${twoFilesText}\nPasted`),
    fileInsideLine(sent, 3, "third.md", 10, "text/markdown"),
    fileInsideLine(sent, 4, "fourth.txt", 0),
    fileInsideLine(sent, 5, "fifth.csv", 4),
  ]);
});

test("a prompt with a file only in 2.15 gets an attachment line, and then the file-upload line of the file", () => {
  const { sink, feed } = claudeReader();

  const sent = sendTwoFilesWith(feed, (prompt) => {
    delete prompt["4"];
  });

  assert.deepEqual(sink.records, [...promptAndAttachment(sent, [{ name: "second.md" }]), fileInsideLine(sent, 3, "second.md", 74, "text/markdown")]);
});

test("no line has the text of a file with a name inside a prompt", () => {
  const { sink, feed } = claudeReader();
  sendAction(feed, "p1", twoFilesSample);

  const text = ClaudeFixtures.textInside(twoFilesSample);
  const lines = JSON.stringify(sink.records);
  for (const line of text.split("\n").filter((part) => part.trim() !== "")) {
    assert.ok(!lines.includes(JSON.stringify(line).slice(1, -1)), `A line has the text "${line}" of 2.15.4`);
  }
});

test("a prompt with a file of 2.15 and with no ID of the prompt message gives its prompt line and the file-upload line, and no attachment line", () => {
  const { sink, feed } = claudeReader();

  const sent = sendTwoFilesWith(feed, (prompt) => {
    delete prompt["1"];
  });

  assert.deepEqual(sink.records, [
    { ...lineBase, time: sent, seq: 1, type: "prompt", threadId: conversationOfTwoFiles, text: twoFilesText },
    fileInsideLine(sent, 2, "second.md", 74, "text/markdown"),
  ]);
});

test("a prompt with a file of 2.15 that the page sends again gives a new file-upload line only with a new prompt line", () => {
  const first = ClaudeFixtures.body(twoFilesSample);
  const markdown = { 1: "second.md", 2: 74, 3: "text/markdown", 4: "# Second file\n" };
  const third = { 1: "third.md", 2: 10, 3: "text/markdown", 4: "# Third\n" };
  const lines = [[1, "prompt"], [2, "attachment", [pdfFile, { name: "second.md" }]], [3, "file-upload"], [4, "error"]];
  // The reader compares the field, the name and the file ID of each file (tickets T18 and T38), and not the size or the media type.
  const cases = [
    ["the same files", first, []],
    [
      "another size and another media type of the file of 2.15",
      twoFilesWith((prompt) => {
        prompt["15"] = { ...markdown, 2: 75, 3: "text/plain" };
      }),
      [],
    ],
    [
      "another name of the file of 2.15",
      twoFilesWith((prompt) => {
        prompt["15"] = third;
      }),
      [[5, "prompt"], [6, "attachment", [pdfFile, { name: "third.md" }]], [7, "file-upload"]],
    ],
    [
      "one more file of 2.15",
      twoFilesWith((prompt) => {
        prompt["15"] = [markdown, third];
      }),
      [[5, "prompt"], [6, "attachment", [pdfFile, { name: "second.md" }, { name: "third.md" }]], [7, "file-upload"], [8, "file-upload"]],
    ],
    [
      "no file of 2.15 now",
      twoFilesWith((prompt) => {
        delete prompt["15"];
      }),
      [[5, "prompt"], [6, "attachment", [pdfFile]]],
    ],
  ] as const;

  assertTries(first, lines, cases);
});

test("a prompt that the page sends again with a file that moved between 2.4 and 2.15 gives a new prompt line, a new attachment line, and the file-upload line of a file of 2.15", () => {
  // The file has the same name, and no file ID, in 2.4 and in 2.15: only its place changes.
  const inside = ClaudeFixtures.body(twoFilesSample);
  const uploaded = twoFilesWith((prompt) => {
    prompt["4"] = [prompt["4"], { 2: "second.md" }];
    delete prompt["15"];
  });
  const files = [pdfFile, { name: "second.md" }];
  const cases = [
    ["from 2.4 to 2.15", uploaded, inside, [[1, "prompt"], [2, "attachment", files], [3, "error"], [4, "prompt"], [5, "attachment", files], [6, "file-upload"]]],
    ["from 2.15 to 2.4", inside, uploaded, [[1, "prompt"], [2, "attachment", files], [3, "file-upload"], [4, "error"], [5, "prompt"], [6, "attachment", files]]],
  ] as const;

  // One comparison for all cases, so that a failure shows each case that fails.
  assert.deepEqual(
    cases.map(([name, first, again]) => [name, sendAgain(first, again)]),
    cases.map(([name, , , lines]) => [name, lines]),
  );
});

test("a prompt with a file of 2.15 in a conversation with a lost stream gives its prompt line, its attachment line, its file-upload line and then the not-available gap line, in this order", () => {
  const { sink, feed } = claudeReader();
  sendAction(feed, "p1", "prompt-thinking-first.request.message.json");
  openStream(feed, "s1", ProtobufBytes.frame(0, MessageTreeBytes.message({ ...ClaudeFixtures.tree("stream-open.request.frame.json"), 1: conversationOfTwoFiles })));
  feed.captureStopped("detach");

  const sent = sendAction(feed, "p2", twoFilesSample);

  assert.deepEqual(typesAndReasons(sink), ["prompt", "gap capture-stopped", "prompt", "attachment", "file-upload", "gap not-available"]);
  assert.deepEqual(sink.records[4], fileInsideLine(sent, 5, "second.md", 74, "text/markdown"));
  assert.deepEqual(sink.records[5], streamGap(sent, 6, "not-available", lostStreamMessage, conversationOfTwoFiles));
});

test("a field of 2.15 that the reader cannot read, or a size of 2.15 that is too large for a line, gives one unreadable-request gap line with the cause, and no prompt line", () => {
  const cases: readonly (readonly [unknown, string])[] = [
    [7, "Field 2.15 is not a message."],
    [{ 1: 7, 2: 10 }, "Field 2.15.1 is not a text."],
    [{ 1: "notes.md", 2: "ten" }, "Field 2.15.2 is not a number."],
    [{ 1: "notes.md", 2: 10, 3: 7 }, "Field 2.15.3 is not a text."],
    [{ 1: "notes.md", 2: { varint: "9007199254740992" } }, "The size in field 2.15.2 is too large."],
  ];

  for (const [files, cause] of cases) {
    const { sink, feed } = claudeReader();

    const sent = sendTwoFilesWith(feed, (prompt) => {
      prompt["15"] = files;
    });
    feed.response("p1", 200, "application/proto");
    feed.finished("p1");

    assert.deepEqual(sink.records, [actionGap(sent, 1, "unreadable-request", cause, conversationOfTwoFiles)], cause);
  }
});

test("a file of 2.15 with a name and with no size gives its prompt line, its attachment line and a file-upload line with the size 0, and no gap line", () => {
  const { sink, feed } = claudeReader();

  // Protobuf can leave out a number that is 0, so an empty file can come with no size.
  const sent = sendTwoFilesWith(feed, (prompt) => {
    prompt["15"] = { 1: "empty.md", 3: "text/markdown" };
  });

  assert.deepEqual(sink.records, [...promptAndAttachment(sent, [pdfFile, { name: "empty.md" }]), fileInsideLine(sent, 3, "empty.md", 0, "text/markdown")]);
});

// Ticket T38, row 5: guards. After the upload of the PDF file, the page loaded the small picture of the file three times
// (F32, the fourth sample): GET /api/<org>/files/<file ID>/thumbnail, with a response of the type image/webp. The
// reader does not name this request, so it gives no line. The upload response of the PDF file gives a file-upload line
// with the media type application/pdf (ticket T22).

test("a request for the small picture of a file gives no line", () => {
  const { reader, sink, feed } = claudeReader();
  const upload = JSON.parse(ClaudeFixtures.text("upload-pdf.response.json")) as { readonly thumbnail_asset: { readonly url: string } };
  const thumbnailPath = upload.thumbnail_asset.url;

  assert.equal(reader.reads("GET", `${product.origin}${thumbnailPath}`), undefined);
  // The tap gives no event of a request that the reader does not name. These events check that the reader still writes
  // no line for them.
  feed.request("t1", "GET", thumbnailPath);
  feed.response("t1", 200, "image/webp");
  feed.finished("t1");

  assert.deepEqual(sink.records, []);
});

test("the upload response of the PDF file of the fourth sample gives a file-upload line with the media type application/pdf", () => {
  const { sink, feed } = claudeReader();

  const sent = uploadFile(feed, "u1", "upload-pdf.response.json");

  assert.deepEqual(sink.records, [{ ...lineBase, time: sent, seq: 1, type: "file-upload", fileId: pdfFile.fileId, name: pdfFile.name, sizeBytes: 824000, mediaType: "application/pdf" }]);
});

test("A reload during a ChatGPT answer on the WebSocket gives the response line: the reader of Claude ignores a new document of the page, and its lines do not change, also after 60 seconds", () => {
  /** A prompt and its answer, with a pause of more than 60 seconds in the answer. With `reload`, the page replaces its document before the pause. */
  function answerWithPause(reload: boolean): RecordingRecordSink {
    const { sink, feed } = claudeReader();
    sendAction(feed, "p1", firstPrompt);
    openStream(feed, "s1");
    const paused = sendEvents(feed, "s1", answerComplete, 0, 11).at(-1) ?? "";
    if (reload) feed.documentReplaced();
    feed.waitUntil(new Date(Date.parse(paused) + 60_001).toISOString());
    sendEvents(feed, "s1", answerComplete, 11);
    sendAction(feed, "p2", promptAfterModelChange);
    return sink;
  }

  const sink = answerWithPause(true);

  assert.deepEqual(sink.records, answerWithPause(false).records);
  assert.deepEqual(typesAndAnswers(sink), ["prompt", `response complete: ${helloText}`, "prompt"]);
  assert.deepEqual(
    sink.records.map((line) => line.seq),
    [1, 2, 3],
  );
});

// Ticket T37: a stream of Claude can list the messages of its conversation (the fifth sample, F37 to F40). The README of
// the fixtures of Claude tells the samples. Rule of the plan: a list gives no line and no gap line, and the reader takes
// the model of the conversation from it. While the conversation of the stream has an open answer, a list gives one
// unreadable-response gap line, and the answer ends with no response line. The reader also reads a stream response of
// the type application/connect+proto: its frames, one after the other, each as the frame of an event.
const listTitle = "A stream of Claude that lists the messages of a conversation gives no gap line";
/** The conversation of the fifth sample, and the second conversation of its step 2. */
const conversation5 = "00000000-0000-4000-8000-0000000c0005";
const framesType = "application/connect+proto";
const listFirst = "list-first.response.events.json";
const answerAfterList = "answer-after-list.response.events.json";
const answerAfterReload = "answer-after-reload.response.events.json";
const reloadList = "reload-list.response.frames.json";

/** The page opens a stream with the frame of this sample, and Claude starts the response with this media type. Returns the time of the request. */
function openStreamOf(feed: NetworkEventFeed, requestId: string, frameSample: string, contentType = "text/event-stream"): string {
  const sent = feed.requestBytes(requestId, "POST", streamPath, ClaudeFixtures.body(frameSample));
  feed.response(requestId, 200, contentType);
  return sent;
}

/** Claude sends these frames of a response of the type application/connect+proto, one piece for each frame. Returns the time of each frame. */
function sendFrames(feed: NetworkEventFeed, requestId: string, frames: readonly Uint8Array[]): string[] {
  return frames.map((frame) => feed.bytes(requestId, frame));
}

/** The frame of each item of the sample `name`: of a stream sample (`.events.json`) or of a `.frames.json` sample. */
function framesOfSample(name: string): Uint8Array[] {
  return ClaudeFixtures.framesOf(name.endsWith(".frames.json") ? ClaudeFixtures.frameTrees(name) : ClaudeFixtures.eventTrees(name));
}

/**
 * The step of the fifth sample after the load of the page: the first stream has no position, and its response, with
 * the media type `contentType`, lists the messages. The page aborts it after the frame with the flag 2, opens the
 * stream with the position of the list, and sends a prompt after three heartbeats of the new stream.
 */
function promptAfterLoad(contentType: string): RecordingRecordSink {
  const { sink, feed } = claudeReader();
  openStreamOf(feed, "s1", "stream-reload.request.frame.json", contentType);
  sendFrames(feed, "s1", framesOfSample(reloadList));
  feed.failed("s1", "net::ERR_ABORTED");
  openStreamOf(feed, "s2", "stream-after-reload.request.frame.json");
  sendEvents(feed, "s2", answerAfterReload, 0, 4);
  sendAction(feed, "p1", "prompt-after-reload.request.message.json");
  sendEvents(feed, "s2", answerAfterReload, 4);
  return sink;
}

test(`${listTitle}: an open from the list, then the stream with the position of the list, the prompt and its answer: the prompt line has the model of the list, the answer gives its lines, and the log has no gap line`, () => {
  const { sink, feed } = claudeReader();
  openStreamOf(feed, "s1", "stream-from-list.request.frame.json");
  sendEvents(feed, "s1", listFirst);
  // The page aborts the stream after its frame with the flag 2, and opens a stream with the position of the list.
  feed.failed("s1", "net::ERR_ABORTED");
  openStreamOf(feed, "s2", "stream-after-list.request.frame.json");
  sendEvents(feed, "s2", answerAfterList, 0, 3);
  sendAction(feed, "p1", "prompt-after-list.request.message.json");
  sendEvents(feed, "s2", answerAfterList, 3);

  assert.deepEqual(typesAndAnswers(sink), ["prompt", "response complete: Green and grey."]);
  assert.deepEqual(textsAndModels(sink), ["Two more colors, please. | claude-a"]);
});

test(`${listTitle}: each list stream of the fifth sample gives no line, also when the page aborts it after its frame with the flag 2, and the next prompt of its conversation has the model of the list`, () => {
  // In list-second, only the list names the model.
  const lists: readonly (readonly [string, string, string, string])[] = [
    ["stream-from-list.request.frame.json", listFirst, conversation5, "claude-a"],
    ["stream-from-list-second.request.frame.json", "list-second.response.events.json", "00000000-0000-4000-8000-0000000c0006", "claude-b"],
    ["stream-from-list.request.frame.json", "list-first-again.response.events.json", conversation5, "claude-a"],
  ];
  for (const [request, list, conversation, model] of lists) {
    const { sink, feed } = claudeReader();
    openStreamOf(feed, "s1", request);
    sendEvents(feed, "s1", list);
    feed.failed("s1", "net::ERR_ABORTED");

    assert.deepEqual(sink.records, [], list);
    sendBody(feed, "p1", changedBody("prompt-after-list.request.message.json", (tree) => Object.assign(tree["1"] ?? {}, { 2: conversation })));
    assert.deepEqual(textsAndModels(sink), [`Two more colors, please. | ${model}`], list);
  }
});

test(`${listTitle}: after a load of the page, the list in the response of the type application/connect+proto gives the model of the next prompt, also with capital letters and a parameter in the media type, and the log has no gap line`, () => {
  for (const contentType of [framesType, "APPLICATION/CONNECT+PROTO", "Application/Connect+Proto; charset=utf-8", " application/connect+proto ;x=1"]) {
    const sink = promptAfterLoad(contentType);

    assert.deepEqual(typesAndAnswers(sink), ["prompt", "response complete: Often green or brown."], contentType);
    assert.deepEqual(textsAndModels(sink), ["And the color of a lake? | claude-a"], contentType);
  }
});

test(`${listTitle}: a stream response with another media type is read as an event stream`, () => {
  for (const contentType of ["text/event-stream; charset=utf-8", "application/connect+json", "application/proto", "application/connect+proto-x", ""]) {
    const { sink, feed } = claudeReader();
    sendAction(feed, "p1", firstPrompt);
    feed.requestBytes("s1", "POST", streamPath, streamOpen);
    feed.response("s1", 200, contentType);
    sendEvents(feed, "s1", answerComplete);

    assert.deepEqual(typesAndAnswers(sink), ["prompt", `response complete: ${helloText}`], contentType);
  }
  // The frames of a load of the page, with another media type, give no event: the model stays unknown.
  assert.deepEqual(textsAndModels(promptAfterLoad("text/event-stream")), ["And the color of a lake? | no model"]);
});

test(`${listTitle}: an answer in a response of the type application/connect+proto gives the lines of the same answer in an event stream`, () => {
  const samples: readonly (readonly [string, string, Uint8Array])[] = [
    [answerComplete, firstPrompt, streamOpen],
    [thinkingAndTool, "", streamOpen2],
    [answerWebSearch, "", streamOpen2],
  ];
  for (const [answer, prompt, frame] of samples) {
    /** The lines of the prompt and of its answer, with this media type of the stream response. */
    const lines = (contentType: string): RecordingRecordSink => {
      const { sink, feed } = claudeReader();
      if (prompt === "") sendBody(feed, "p1", promptOfConversation2(answer === thinkingAndTool ? "0005" : "0006", "A prompt."));
      else sendAction(feed, "p1", prompt);
      feed.requestBytes("s1", "POST", streamPath, frame);
      feed.response("s1", 200, contentType);
      if (contentType === framesType) sendFrames(feed, "s1", framesOfSample(answer));
      else sendEvents(feed, "s1", answer);
      return sink;
    };
    const inFrames = lines(framesType);

    assert.ok(typesAndAnswers(inFrames).some((type) => type.startsWith("response complete")), answer);
    assert.deepEqual(inFrames.records, lines("text/event-stream").records, answer);
  }
});

// Ticket T37, point 3 of the rule: a list while the conversation of the stream has an open answer. No sample has this
// case. An open answer is an answer from its prompt to its end, also before the first event of the answer.
const listWhileAnswer = "The stream lists the messages of the conversation while an answer is open.";

/** An event that lists two messages of the conversation `conversation`, with the model `model`, in the form of event 0 of list-first. */
function listEventOf(conversation: string, model: string): string[] {
  return eventOf(listOf(conversation, model));
}

/** The message of the event of `listEventOf()`. */
function listOf(conversation: string, model: string): MessageTree {
  const messages: MessageTree[] = [
    { 1: "00000000-0000-4000-8000-0000000a0091", 3: 1, 6: 1 },
    { 1: "00000000-0000-4000-8000-0000000b0091", 3: 2, 6: 1, 7: 1 },
  ];
  return { 1: { 1: { 1: 1, 2: { 1: conversation, 3: 1, 6: { 2: model } }, 3: messages } } };
}

test(`${listTitle}: a list while the conversation of the stream has an open answer gives one unreadable-response gap line, before the first event of the answer and after its first text, and the answer gives no response line`, () => {
  // The prompt went, and no event of its answer came.
  const before = claudeReader();
  sendAction(before.feed, "p1", firstPrompt);
  openStream(before.feed, "s1");
  const [listed = ""] = sendEventsOf(before.feed, "s1", listEventOf(conversation1, "claude-b"));
  // The answer ended at the list, so the reader ignores the events of the answer.
  sendEvents(before.feed, "s1", answerComplete);
  before.feed.finished("s1");

  assert.deepEqual(before.sink.records.slice(1), [unreadableResponse(listed, 2, listWhileAnswer)]);

  // The text of the answer took the seq 2: the gap line takes it (ticket T19).
  const after = claudeReader();
  startAnswer(after.feed);
  const [listedAfterText = ""] = sendEventsOf(after.feed, "s1", listEventOf(conversation1, "claude-b"));
  sendEvents(after.feed, "s1", answerComplete, 18);
  after.feed.finished("s1");

  assert.deepEqual(after.sink.records.slice(1), [unreadableResponse(listedAfterText, 2, listWhileAnswer)]);
});

test(`${listTitle}: a list while an answer is open ends the answer: the reader writes the thinking lines and the tool lines that wait, and then the unreadable-response gap line`, () => {
  const { sink, feed } = claudeReader();
  const { times, ended: listed } = webSearchEndedBy(feed, listEventOf(conversation2, "claude-b"));

  assert.deepEqual(sink.records.slice(1), [...linesOfDoneSearch(times), unreadableResponse(listed, 5, listWhileAnswer, conversation2)]);
});

test(`${listTitle}: a second list before the next prompt gives no second gap line, and the next prompt has the model of the last list`, () => {
  const { sink, feed } = claudeReader();
  sendAction(feed, "p1", firstPrompt);
  openStream(feed, "s1");
  const [listed = ""] = sendEventsOf(feed, "s1", listEventOf(conversation1, "claude-b"));
  sendEventsOf(feed, "s1", listEventOf(conversation1, "claude-c"));
  sendAction(feed, "p2", promptAfterModelChange);

  assert.deepEqual(typesAndAnswers(sink), ["prompt", "gap", "prompt"]);
  assert.deepEqual(sink.records[1], unreadableResponse(listed, 2, listWhileAnswer));
  assert.deepEqual(promptModels(sink), ["claude-a", "gap line", "claude-c"]);
});

// Ticket T37, row 6: guards with the other samples of the fifth sample. They pass before T37, and they must still pass.
const answerAfterNetworkChange = "answer-after-network-change.response.events.json";
const streamAfterNetworkChange = "stream-after-network-change.request.frame.json";

test(`${listTitle}: in the break of the network of the fifth sample, the stream that ends with net::ERR_NETWORK_CHANGED after its events, with no open answer, gives no line, each stream request that fails before its response gives an error line, and the stream after the break gives no gap line`, () => {
  const { sink, feed } = claudeReader();
  openStreamOf(feed, "s1", "stream-after-reload.request.frame.json");
  sendEvents(feed, "s1", answerAfterReload, 0, 4);
  sendAction(feed, "p1", "prompt-after-reload.request.message.json");
  sendEvents(feed, "s1", answerAfterReload, 4);
  feed.failed("s1", "net::ERR_NETWORK_CHANGED");

  assert.deepEqual(typesAndAnswers(sink), ["prompt", "response complete: Often green or brown."], "no line for the end of the stream");

  // The page sends the same stream request again. The first four fail before their response.
  const failures = ["s2", "s3", "s4", "s5"].map((requestId) => {
    feed.requestBytes(requestId, "POST", streamPath, ClaudeFixtures.body(streamAfterNetworkChange));
    return feed.failed(requestId, "net::ERR_INTERNET_DISCONNECTED");
  });

  assert.deepEqual(
    sink.records.slice(2),
    failures.map((time, index) => streamError(time, 3 + index, conversation5, { category: "network", detail: "net::ERR_INTERNET_DISCONNECTED" })),
  );

  // The fifth gets its response: it lists no message, and gives the prompt of step 4 and its answer.
  openStreamOf(feed, "s6", streamAfterNetworkChange);
  sendEvents(feed, "s6", answerAfterNetworkChange, 0, 1);
  sendAction(feed, "p2", "prompt-after-network-change.request.message.json");
  sendEvents(feed, "s6", answerAfterNetworkChange, 1);

  assert.deepEqual(typesAndAnswers(sink).slice(6), ["prompt", "response complete: Yes, I can read your prompt again."]);
});

test(`${listTitle}: the small stream after-list gives no line, and the actions draft-before-prompt and open-from-list give no line`, () => {
  const { sink, feed } = claudeReader();
  sendAction(feed, "a1", "open-from-list.request.message.json");
  openStreamOf(feed, "s1", "stream-after-list.request.frame.json");
  sendEvents(feed, "s1", "after-list.response.events.json");
  feed.failed("s1", "net::ERR_ABORTED");
  sendAction(feed, "a2", "draft-before-prompt.request.message.json");

  assert.deepEqual(sink.records, []);
});

// Ticket ER12: the frame with the flag 2 or 3 ends the count of its stream for the lost-stream rule (ticket T19), at
// once and one time. A later HTTP end, failure or abort of the same request changes nothing. The answer stays open: the
// page aborts the ended stream and opens the next stream at the same time, and an answer can go on in the next stream
// (the fourth and fifth samples).
const er12Title = "The last frame of a Claude stream ends its count for the lost-stream rule";
/** The frame with the flag 2 at the end of answer-complete.response.events.json, as an event. */
const lastFrame = ClaudeFixtures.events(answerComplete).slice(22);

/** The prompt of prompt-after-list.request.message.json in the conversation `conversation`. */
function promptAfterListIn(conversation: string): Uint8Array {
  return changedBody("prompt-after-list.request.message.json", (tree) => Object.assign(tree["1"] ?? {}, { 2: conversation }));
}

test(`${er12Title}: a stream that ended with its frame with the flag 2 before a stop of the capture is not a lost stream, also when its request did not end: the next prompt of its conversation gets no gap line`, () => {
  const { sink, feed } = claudeReader();
  sendAction(feed, "p1", firstPrompt);
  openStream(feed, "s1");
  sendEvents(feed, "s1", answerComplete);
  assert.deepEqual(lastFrame.length, 1, "answer-complete ends with the frame with the flag 2");
  feed.captureStopped("detach");
  sendAction(feed, "p2", "prompt-next.request.message.json");

  assert.deepEqual(typesAndReasons(sink), ["prompt", "response", "gap capture-stopped", "prompt"]);
});

test(`${er12Title}: each list stream of the fifth sample, which ends with the flag 2, gives no gap line when the page aborts it, or when the capture stops before the abort`, () => {
  const lists: readonly (readonly [string, string, string, string])[] = [
    ["stream-from-list.request.frame.json", listFirst, conversation5, "text/event-stream"],
    ["stream-from-list-second.request.frame.json", "list-second.response.events.json", "00000000-0000-4000-8000-0000000c0006", "text/event-stream"],
    ["stream-from-list.request.frame.json", "list-first-again.response.events.json", conversation5, "text/event-stream"],
    ["stream-reload.request.frame.json", reloadList, conversation5, framesType],
  ];
  for (const [request, list, conversation, contentType] of lists) {
    for (const end of ["abort", "stop"] as const) {
      const { sink, feed } = claudeReader();
      openStreamOf(feed, "s1", request, contentType);
      sendFrames(feed, "s1", framesOfSample(list).map((frame) => (contentType === framesType ? frame : encoder.encode(`data: ${ProtobufBytes.base64(frame)}\n\n`))));
      if (end === "abort") feed.failed("s1", "net::ERR_ABORTED");
      else feed.captureStopped("detach");
      sendBody(feed, "p1", promptAfterListIn(conversation));

      assert.deepEqual(typesAndReasons(sink), end === "abort" ? ["prompt"] : ["gap capture-stopped", "prompt"], `${list}, ${end}`);
    }
  }
});

test(`${er12Title}: an answer that goes on in the next stream gives its complete response line, when the page opens the next stream before or after it aborts the stream that ended with the flag 2`, () => {
  for (const nextFirst of [true, false]) {
    const { sink, feed } = claudeReader();
    startAnswer(feed);
    sendEventsOf(feed, "s1", lastFrame);
    if (nextFirst) openStream(feed, "s2", streamResume);
    feed.failed("s1", "net::ERR_ABORTED");
    if (!nextFirst) openStream(feed, "s2", streamResume);
    sendEvents(feed, "s2", answerComplete, 18, 22);

    assert.deepEqual(typesAndAnswers(sink), ["prompt", `response complete: ${helloText}`], `the next stream first: ${nextFirst}`);
  }
});

test(`${er12Title}: a failure of a stream request after its frame with the flag 2 gives no error line, and an answer that no event names still gets its gap line at the next prompt, as after a finish or an abort of that request`, () => {
  const ends: readonly (readonly [string, (feed: NetworkEventFeed) => void])[] = [
    ["a failure", (feed) => feed.failed("s1", "net::ERR_NETWORK_CHANGED")],
    ["a finish", (feed) => feed.finished("s1")],
    ["an abort", (feed) => feed.failed("s1", "net::ERR_ABORTED")],
  ];
  for (const [name, end] of ends) {
    const { sink, feed } = claudeReader();
    openStream(feed, "s1");
    sendEventsOf(feed, "s1", lastFrame);
    openStream(feed, "s2", streamResume);
    sendAction(feed, "p1", firstPrompt);
    // A heartbeat of the next stream.
    sendEvents(feed, "s2", answerComplete, 0, 1);
    end(feed);
    const next = sendAction(feed, "p2", nextPrompt);

    assert.deepEqual(typesAndReasons(sink), ["prompt", "gap unreadable-response", "prompt"], name);
    assert.deepEqual(sink.records[1], unreadableResponse(next, 2, unnamedMessage), name);
  }
});

/** One piece of the body of a stream response with the media type `contentType`, with the events of these trees: an event stream, or the frames one after the other. */
function pieceOf(contentType: string, trees: ReturnType<typeof ClaudeFixtures.eventTrees>): Uint8Array {
  return contentType === framesType ? ProtobufBytes.frames(...ClaudeFixtures.framesOf(trees)) : encoder.encode(ClaudeFixtures.eventsOf(trees).join(""));
}

test(`${er12Title}: the reader reads no event of a stream after its frame with the flag 2: a list after that frame, in the same piece or in a later piece, of an event stream or of a response of the type application/connect+proto, gives no gap line, and the answer goes on in the next stream`, () => {
  const trees = ClaudeFixtures.eventTrees(answerComplete);
  // The frame with the flag 2, and then a list of the conversation.
  const ending = trees.slice(22);
  const list = listOf(conversation1, "claude-b");
  for (const contentType of ["text/event-stream", framesType]) {
    for (const pieces of [[[...ending, list]], [ending, [list]]]) {
      const name = `${contentType}, ${pieces.length === 1 ? "one piece" : "two pieces"}`;
      const { sink, feed } = claudeReader();
      sendAction(feed, "p1", firstPrompt);
      feed.requestBytes("s1", "POST", streamPath, streamOpen);
      feed.response("s1", 200, contentType);
      for (const tree of trees.slice(0, 18)) feed.bytes("s1", pieceOf(contentType, [tree]));
      for (const piece of pieces) feed.bytes("s1", pieceOf(contentType, piece));
      openStream(feed, "s2", streamResume);
      sendEvents(feed, "s2", answerComplete, 18, 22);

      assert.deepEqual(typesAndAnswers(sink), ["prompt", `response complete: ${helloText}`], name);
    }
  }
});

// Ticket T42: "A text that a person pastes into a prompt of Claude is in the prompt line". A file of 2.15 with no name,
// or with an empty name, is a text that the person pasted (the fifth sample). The text of the prompt line is the typed
// text of 2.3, then one new line, then the pasted text. A pasted text gets no file-upload line and no place in the
// attachment line. The rule of T18 compares the text of the prompt line, so it also compares the pasted text. A wrong
// type of 2.15.4 of a pasted text makes a prompt request that the reader cannot read (ticket T19).

/** The title of ticket T42, in the name of each test of the ticket. */
const t42 = "A text that a person pastes into a prompt of Claude is in the prompt line";
/** The conversation ID of `pastedTextSample`. */
const conversationOfPastedText = "00000000-0000-4000-8000-0000000c0005";
/** The fields of each line of `pastedTextSample` that has its thread ID and the ID of its prompt message. */
const pastedTextLine = { ...lineBase, threadId: conversationOfPastedText, messageId: "00000000-0000-4000-8000-0000000a0027" } as const;
/** The text that the person typed in 2.3 of `pastedTextSample`. */
const typedText = "Count the words of the pasted text.";

/** The body of `pastedTextSample` after `change` changed a copy of its prompt in field 2. */
function pastedTextWith(change: (prompt: Record<string, unknown>) => void): Uint8Array {
  return changedBody(pastedTextSample, (tree) => {
    change(tree["2"] ?? {});
  });
}

test(`${t42}: the sample gives one prompt line with the typed text, one new line and the pasted text, and no attachment line and no file-upload line`, () => {
  const { sink, feed } = claudeReader();

  const sent = sendAction(feed, "p1", pastedTextSample);

  assert.deepEqual(sink.records, [{ ...pastedTextLine, time: sent, seq: 1, type: "prompt", text: `${typedText}\n${ClaudeFixtures.textInside(pastedTextSample)}` }]);
});

test(`${t42}: a prompt with no typed text, or with an empty typed text, and with a pasted text gives a prompt line with the pasted text, and no gap line`, () => {
  for (const typed of [undefined, ""]) {
    const { sink, feed } = claudeReader();

    const sent = sendBody(
      feed,
      "p1",
      pastedTextWith((prompt) => {
        if (typed === undefined) delete prompt["3"];
        else prompt["3"] = typed;
      }),
    );
    feed.response("p1", 200, "application/proto");
    feed.finished("p1");

    assert.deepEqual(sink.records, [{ ...pastedTextLine, time: sent, seq: 1, type: "prompt", text: ClaudeFixtures.textInside(pastedTextSample) }], String(typed));
  }
});

test(`${t42}: a try with the same typed text and the same pasted text gives no new prompt line, and a try with another pasted text gives a new prompt line`, () => {
  const first = ClaudeFixtures.body(pastedTextSample);
  const other = { 2: 10, 3: "txt", 4: "Other text" };
  // The reader does not use the size or the word of 2.15.3 of a pasted text.
  const cases = [
    ["the same texts", first, []],
    [
      "another size and another word in 2.15.3",
      pastedTextWith((prompt) => {
        prompt["15"] = { ...(prompt["15"] as object), 2: 1, 3: "text" };
      }),
      [],
    ],
    [
      "another pasted text",
      pastedTextWith((prompt) => {
        prompt["15"] = other;
      }),
      [[3, "prompt"]],
    ],
    [
      "one more pasted text",
      pastedTextWith((prompt) => {
        prompt["15"] = [prompt["15"], other];
      }),
      [[3, "prompt"]],
    ],
    [
      "no pasted text now",
      pastedTextWith((prompt) => {
        delete prompt["15"];
      }),
      [[3, "prompt"]],
    ],
  ] as const;

  assertTries(first, [[1, "prompt"], [2, "error"]], cases);
});

test(`${t42}: a prompt with a file of 2.15 and a pasted text gives the lines of the file, and its prompt line has the pasted text`, () => {
  const { sink, feed } = claudeReader();

  const sent = sendTwoFilesWith(feed, (prompt) => {
    prompt["15"] = [prompt["15"], { 2: 6, 3: "txt", 4: "Pasted" }];
  });

  assert.deepEqual(sink.records, [
    ...promptAndAttachment(sent, [pdfFile, { name: "second.md" }], `${twoFilesText}\nPasted`),
    fileInsideLine(sent, 3, "second.md", 74, "text/markdown"),
  ]);
});

test(`${t42}: a wrong type of 2.15.4 of a pasted text, or more than one value, gives one unreadable-request gap line with the cause, and no prompt line`, () => {
  // Each cause, with the values of 2.15.4 that give it.
  const causes = new Map<string, readonly unknown[]>([
    ["Field 2.15.4 is not a text.", [7, { bytes: 3 }]],
    ["Field 2.15.4 has more than one value.", [["One", "Two"]]],
  ]);

  for (const [cause, texts] of causes) {
    for (const text of texts) {
      const { sink, feed } = claudeReader();

      const sent = sendBody(
        feed,
        "p1",
        pastedTextWith((prompt) => {
          prompt["15"] = { 2: 3, 3: "txt", 4: text };
        }),
      );
      feed.response("p1", 200, "application/proto");
      feed.finished("p1");

      assert.deepEqual(sink.records, [actionGap(sent, 1, "unreadable-request", cause, conversationOfPastedText)], JSON.stringify(text));
    }
  }
});

// Ticket T39: the output of a command of Claude (the fourth sample, F36). Only a text block (2 in 1.1.5.10.1) gives text
// of the answer, and a part 1.2.2 counts only for a block that an event of the answer gave as a text block. A tool block
// with a text in .9 and with 3 in .10.1 has that text as its output. Its tool-response line comes at the event of the
// rule of T20: the block is done, and it has its output. An output in .13 stays as decision 2 after T30 says: for a
// block with the two forms in one event, the line has the output of .13. A later event of the block changes nothing:
// the first output wins. This is a limit and a reading, as "The output of a command" in the fixtures README says.
const commandTitle = "The output of a command of Claude is in its tool-response line, and not in the response line";
const conversation4 = "00000000-0000-4000-8000-0000000c0004";
/** The frame that opens the stream of `conversation4`. */
const streamOpen4 = ProtobufBytes.frame(0, MessageTreeBytes.message({ ...ClaudeFixtures.tree("stream-open.request.frame.json"), 1: conversation4 }));

test(`${commandTitle}: with prompt-command and answer-command, the response line has only the text of the text block, the tool-response line has the output, and the tool-call, tool-response and response lines have their seq in this order`, () => {
  const { sink, feed } = claudeReader();
  sendAction(feed, "p1", "prompt-command.request.message.json");
  openStream(feed, "s1", streamOpen4);
  const times = sendEvents(feed, "s1", "answer-command.response.events.json");

  // Event 7 starts the thinking block. Event 10 makes it complete, and starts the tool block of the command. Event 11 gives
  // the input, and event 12 makes the block done with its output in .9. Event 13 gives the first text of the answer.
  const inConversation4 = (line: object): object => ({ ...line, threadId: conversation4 });
  assert.deepEqual(sink.records.slice(1), [
    inConversation4(thinkingLine(times[7] ?? "", 2, "I will count the words with a command.\nThe command counts the words of a file.")),
    inConversation4(toolCall(times[10] ?? "", 3, "run_command", `printf '%s' "$TEXT" | wc -w`)),
    inConversation4(toolResponse(times[12] ?? "", 4, "run_command", "42")),
    responseLine(times[13] ?? "", 5, conversation4, "Your last answer has 42 words, as the command counted.", true),
  ]);
});

test(`${commandTitle}: a part 1.2.2 counts only for a block that an event of the answer gave as a text block, also in the same event, and a block with text in .9 and with no kind gives no text`, () => {
  const { sink, feed } = claudeReader();
  sendAction(feed, "p1", firstPrompt);
  openStream(feed, "s1");
  sendEvents(feed, "s1", answerComplete, 0, 19);

  // In the group of the answer: a block with no kind and with a text in .9, the tool block of a command, and a thinking
  // block, each with a part 1.2.2. Then a text block with no text in .9, with its part in the same event.
  const partOf = (blockId: string, text: string): MessageTree => ({ 1: { 2: { 1: blockId, 2: text } } });
  const blockOf = (blockId: string, fields: MessageTree): MessageTree => ({ 1: { 1: { 5: { 1: blockId, 2: "grp_0002", ...fields } } } });
  const events = ClaudeFixtures.eventsOf([
    blockOf("blk_0003", { 9: "A text with no kind." }),
    partOf("blk_0003", " A part of a block with no kind."),
    blockOf("blk_0004", { 40: "run_command", 8: 2, 9: "12 note.md", 10: { 1: 3 } }),
    partOf("blk_0004", " A part of the output."),
    blockOf("blk_0005", { 10: { 1: 1 } }),
    partOf("blk_0005", " A part of a thinking block."),
    { 1: { 1: { 5: { 1: "blk_0006", 2: "grp_0002", 10: { 1: 2 } } }, 2: { 1: "blk_0006", 2: "Anything else?" } } },
  ]);
  sendEventsOf(feed, "s1", events);
  sendEvents(feed, "s1", answerComplete, 19);

  assert.deepEqual(typesAndTools(sink), ["prompt", "tool-call run_command", "tool-response run_command", `response complete: ${helloText}\n\nAnything else?`]);
});

test(`${commandTitle}: a tool block with pages in .13, and with a text in .9 and 3 in .10.1 in the same event, has the output of the pages, and its text is no text of the answer`, () => {
  const { sink, feed } = claudeReader();
  startPromptOfConversation2(feed, "0006", "Search the web for the history of the lighthouses.");

  const times = sendEventsOf(
    feed,
    "s1",
    webSearchWithToolBlocks([9], (block) => {
      Object.assign(block, { 9: "A text of the tool.", 10: { 1: 3 } });
    }),
  );

  assert.deepEqual(sink.records[3], toolResponse(times[9] ?? "", 4, "search_web", lighthousePages));
  assert.deepEqual(sink.records[5], responseLine(times[14] ?? "", 6, conversation2, webSearchText, true));
});

test(`${commandTitle}: a limit, the first output wins: when the event that makes a tool block done has the output of a command in .9, and a later event also has .13, the tool-response line has the text of .9, with the time and the seq of the first event, and the later .13 gives no second line`, () => {
  const { sink, feed } = claudeReader();
  startPromptOfConversation2(feed, "0006", "Search the web for the history of the lighthouses.");

  // Event 8 makes the tool block of the web search done. Events 8 and 9 have a text in .9 and 3 in .10.1. The pages stay
  // in .13 of event 9.
  const times = sendEventsOf(
    feed,
    "s1",
    webSearchWithToolBlocks([8, 9], (block) => {
      Object.assign(block, { 9: "temporary output", 10: { 1: 3 } });
    }),
  );

  assert.deepEqual(typesAndTools(sink), ["prompt", "thinking", "tool-call search_web", "tool-response search_web", "thinking", `response complete: ${webSearchText}`]);
  assert.deepEqual(sink.records[3], toolResponse(times[8] ?? "", 4, "search_web", "temporary output"));
  assert.deepEqual(sink.records[5], responseLine(times[14] ?? "", 6, conversation2, webSearchText, true));
});

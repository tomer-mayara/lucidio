import assert from "node:assert/strict";
import { test } from "node:test";
import { ClaudeFixtures } from "../fixtures/claude/claude-fixtures.ts";
import { ClaudeReaderHarness } from "../fixtures/claude-reader-harness.ts";
import { LostBodyMessages } from "../fixtures/lost-body-messages.ts";
import type { NetworkEventFeed } from "../fixtures/network-event-feed.ts";

// The upload of a file to Claude (ticket T22 of the plan of more AI products). The reader names
// `POST /api/<organization ID>/upload` by the form of its path (fact F8), and reads only its JSON response, as text. The
// response gives the file-upload line: the name, the size, the file ID and the media type. A response that the reader
// cannot read gives a gap line, and a failed upload gives an error line (rules 11, 13 and 14 of the browser capture
// plan). The tests give the reader a test address: no test opens Claude.

const { product } = ClaudeReaderHarness;
/** The path of the upload, with the fake organization ID of the fixtures. */
const uploadPath = "/api/00000000-0000-4000-8000-0000000d0001/upload";
const endpoint = `POST ${product.origin}${uploadPath}`;
/** The path of each action on a conversation. */
const performActionPath = "/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/PerformAction";
/** The response of the upload of the fixtures. */
const uploadResponse = ClaudeFixtures.text("upload.response.json");
/** The fields of each line that the reader writes in these tests. */
const base = { formatVersion: 2, product: "claude-webapp", source: "browser", user: "unknown" } as const;
/** The fields of the file-upload line of upload.response.json, with no time and no seq. */
const uploadedFile = {
  ...base,
  type: "file-upload",
  fileId: "00000000-0000-4000-8000-0000000f0001",
  name: "expenses.csv",
  sizeBytes: 2048,
  mediaType: "text/csv",
} as const;

/** A reader of Claude that writes to a recording sink, and a feed that gives it network events. */
function claudeReader(): ClaudeReaderHarness {
  return new ClaudeReaderHarness();
}

/** The upload response of the fixtures with these changes of its fields. A field with the value undefined is left out. */
function changedResponse(changes: Readonly<Record<string, unknown>>): string {
  const fields: Record<string, unknown> = { ...(JSON.parse(uploadResponse) as Record<string, unknown>), ...changes };
  for (const [name, value] of Object.entries(changes)) if (value === undefined) delete fields[name];
  return JSON.stringify(fields);
}

/**
 * The page uploads a file, and the response has this status and comes in these pieces. Gives the time of the request
 * and the time of the end of the response.
 */
function upload(feed: NetworkEventFeed, requestId: string, pieces: readonly string[], status = 200): { sent: string; ended: string } {
  const sent = feed.request(requestId, "POST", uploadPath);
  feed.response(requestId, status, "application/json");
  for (const piece of pieces) feed.data(requestId, piece);
  return { sent, ended: feed.finished(requestId) };
}

/** The unreadable-response gap line of an upload with this message, at the end of its response. */
function unreadableGap(time: string, seq: number, message: string, fileId?: string): object {
  return { ...base, time, seq, type: "gap", reason: "unreadable-response", message, endpoint, ...(fileId === undefined ? {} : { fileId }) };
}

test("the reader names the upload by the form of its path, with only its response body as text: never the request body with the file, and no bytes", () => {
  const { reader } = claudeReader();

  for (const path of [uploadPath, "/api/o1/upload"]) assert.deepEqual(reader.reads("POST", `${product.origin}${path}`), { requestBody: false, responseBody: true }, path);
});

test("another path, another method or another origin is not the upload", () => {
  const { reader } = claudeReader();
  const unknownPost = { requestBody: false, responseBody: false };

  // Each other POST to the origin of Claude is a request that the reader does not know (ticket T07).
  for (const path of ["/api/upload", "/api//upload", "/api/o1/o2/upload", "/api/o1/upload/x", "/api/o1/uploads", "/o1/upload"]) {
    assert.deepEqual(reader.reads("POST", `${product.origin}${path}`), unknownPost, path);
  }
  for (const method of ["GET", "PUT", "PATCH"]) assert.equal(reader.reads(method, `${product.origin}${uploadPath}`), undefined, method);
  assert.equal(reader.reads("POST", `https://other.example${uploadPath}`), undefined);
});

test("the upload response of the fixtures gives one file-upload line with the file ID, the name, the size and the media type, at the time of the request", () => {
  const { sink, feed } = claudeReader();

  const { sent } = upload(feed, "u1", [uploadResponse]);

  assert.deepEqual(sink.records, [{ ...uploadedFile, time: sent, seq: 1 }]);
});

test("the reader writes the file-upload line at the end of the response: the line takes its seq then, and has no thread ID", () => {
  const { sink, feed } = claudeReader();
  const sent = feed.request("u1", "POST", uploadPath);
  feed.response("u1", 200, "application/json");
  // The response comes in two pieces. The reader joins them.
  feed.data("u1", uploadResponse.slice(0, 40));
  feed.data("u1", uploadResponse.slice(40));
  assert.deepEqual(sink.records, [], "The reader wrote a line before the end of the response");
  const prompt = feed.requestBytes("p1", "POST", performActionPath, ClaudeFixtures.body("prompt-new-conversation.request.message.json"));

  feed.finished("u1");

  assert.deepEqual(sink.types(), ["prompt", "file-upload"]);
  assert.deepEqual(sink.records[1], { ...uploadedFile, time: sent, seq: 2 });
  assert.ok(sent < prompt, "The upload does not come before the prompt");
  assert.deepEqual(
    sink.inLogOrder().map((record) => record.type),
    ["file-upload", "prompt"],
  );
});

test("the line has only the four values of the response: no other field of the body", () => {
  const { sink, feed } = claudeReader();
  const secret = "Secret value of the response";

  upload(feed, "u1", [changedResponse({ path: secret, sanitized_name: secret, thumbnail_url: `https://claude.example/${secret}`, user_uuid: secret })]);

  assert.deepEqual(Object.keys(sink.records[0] ?? {}).sort(), [...Object.keys(uploadedFile), "time", "seq"].sort());
  assert.ok(!JSON.stringify(sink.records).includes(secret), "A line has another field of the response");
});

test("a file ID or a media type that is absent, empty or not a text is left out of the file-upload line", () => {
  for (const value of [undefined, "", 7, null, { id: "x" }]) {
    const { sink, feed } = claudeReader();

    const { sent } = upload(feed, "u1", [changedResponse({ file_uuid: value, media_type: value })]);

    const { type, name, sizeBytes } = uploadedFile;
    assert.deepEqual(sink.records, [{ ...base, type, name, sizeBytes, time: sent, seq: 1 }], JSON.stringify(value));
  }
});

test("a file of 0 bytes, and a name of one character, give a file-upload line", () => {
  const { sink, feed } = claudeReader();

  const { sent } = upload(feed, "u1", [changedResponse({ file_name: "a", size_bytes: 0 })]);

  assert.deepEqual(sink.records, [{ ...uploadedFile, name: "a", sizeBytes: 0, time: sent, seq: 1 }]);
});

test("a response body that is not a JSON object gives one unreadable-response gap line at the end of the response, with the endpoint, and no file-upload line", () => {
  for (const body of ["", "Not JSON", "[]", "null", '"expenses.csv"', uploadResponse.slice(0, 40)]) {
    const { sink, feed } = claudeReader();

    const { ended } = upload(feed, "u1", body === "" ? [] : [body]);

    assert.deepEqual(sink.records, [unreadableGap(ended, 1, "The response body is not a JSON object.")], body);
  }
});

test("a response with no file name that is a text of one character or more gives one unreadable-response gap line that names file_name, with the file ID when the response has it", () => {
  for (const name of [undefined, "", 7, null, ["expenses.csv"]]) {
    for (const fileId of [uploadedFile.fileId, undefined]) {
      const { sink, feed } = claudeReader();

      const { ended } = upload(feed, "u1", [changedResponse({ file_name: name, file_uuid: fileId })]);

      assert.deepEqual(sink.records, [unreadableGap(ended, 1, "The response has no file_name.", fileId)], `${JSON.stringify(name)} ${fileId}`);
    }
  }
});

test("a response with no size that is a whole number from 0 gives one unreadable-response gap line that names size_bytes, with the file ID", () => {
  for (const size of [undefined, -1, 2.5, "2048", null, Number.MAX_SAFE_INTEGER + 1]) {
    const { sink, feed } = claudeReader();

    const { ended } = upload(feed, "u1", [changedResponse({ size_bytes: size })]);

    const message = "The response has no size_bytes that is a whole number from 0.";
    assert.deepEqual(sink.records, [unreadableGap(ended, 1, message, uploadedFile.fileId)], JSON.stringify(size));
  }
});

test("the message of a gap line has no value of the response", () => {
  const { sink, feed } = claudeReader();
  const secret = "Secret value of the response";

  upload(feed, "u1", [changedResponse({ file_name: { secret }, size_bytes: secret })]);
  upload(feed, "u2", [`${secret} is not JSON`]);

  assert.deepEqual(sink.types(), ["gap", "gap"]);
  assert.ok(!JSON.stringify(sink.records).includes(secret), "A gap line has a value of the response");
});

test("a response with a status that is not from 200 to 299 and not an error gives the file-upload line of its body, and no gap line for a body that the reader cannot read", () => {
  const { sink, feed } = claudeReader();

  const { sent } = upload(feed, "u1", [uploadResponse], 304);
  upload(feed, "u2", ["Not JSON"], 304);
  upload(feed, "u3", [changedResponse({ file_name: undefined })], 300);

  assert.deepEqual(sink.records, [{ ...uploadedFile, time: sent, seq: 1 }]);
});

test("a lost response body gives only one not-available gap line, at the time of the lost event, with the endpoint and no file ID", () => {
  const { sink, feed } = claudeReader();
  feed.request("u1", "POST", uploadPath);
  feed.response("u1", 200, "application/json");

  const lost = feed.lost("u1", "response");
  feed.finished("u1");

  // The cause of the lost event is a timeout (ticket ER22).
  const message = LostBodyMessages.response.timeout;
  assert.deepEqual(sink.records, [{ ...base, time: lost, seq: 1, type: "gap", reason: "not-available", message, endpoint }]);
});

test("A gap line of a lost body tells the correct cause (ticket ER22): the gap line of a lost response body of an upload has the fixed message of the cause of the lost event", () => {
  for (const cause of LostBodyMessages.causes) {
    const { sink, feed } = claudeReader();
    feed.request("u1", "POST", uploadPath);
    feed.response("u1", 200, "application/json");

    const lost = feed.lost("u1", "response", cause);
    feed.finished("u1");

    assert.deepEqual(sink.records, [{ ...base, time: lost, seq: 1, type: "gap", reason: "not-available", message: LostBodyMessages.response[cause], endpoint }], cause);
  }
});

test("a failed upload gives one error line with the endpoint, and no thread ID, no file ID, no file-upload line and no gap line", () => {
  for (const [status, category] of [
    [401, "auth"],
    [413, "other"],
    [429, "rate-limit"],
    [500, "server"],
  ] as const) {
    const { sink, feed } = claudeReader();
    feed.request("u1", "POST", uploadPath);

    // An HTTP error ends the request when its status comes. The tap gives no body of an HTTP error.
    const refused = feed.response("u1", status, "application/json");
    feed.finished("u1");

    assert.deepEqual(sink.records, [{ ...base, time: refused, seq: 1, type: "error", category, endpoint, httpStatus: status }], `${status}`);
  }
});

test("an upload whose connection closes, before or after the start of the response, gives one network error line with the browser's error text", () => {
  for (const responseStarted of [false, true]) {
    const { sink, feed } = claudeReader();
    feed.request("u1", "POST", uploadPath);
    if (responseStarted) {
      feed.response("u1", 200, "application/json");
      // A part of the body came, with the file ID. The error line still has no file ID.
      feed.data("u1", uploadResponse.slice(0, 160));
    }

    const closed = feed.failed("u1", "net::ERR_CONNECTION_RESET");

    const detail = "net::ERR_CONNECTION_RESET";
    assert.deepEqual(sink.records, [{ ...base, time: closed, seq: 1, type: "error", category: "network", endpoint, detail }], `${responseStarted}`);
  }
});

test("an abort of the upload by the page and a redirect give no line, and the reader forgets the request", () => {
  const { sink, feed } = claudeReader();
  feed.request("u1", "POST", uploadPath);
  feed.response("u1", 200, "application/json");
  feed.data("u1", uploadResponse);
  feed.failed("u1", "net::ERR_ABORTED");
  feed.request("u2", "POST", uploadPath);
  feed.redirect("u2", 307);

  // Events with the IDs of requests that ended give no line.
  for (const requestId of ["u1", "u2"]) {
    feed.data(requestId, uploadResponse);
    feed.finished(requestId);
    feed.failed(requestId, "net::ERR_CONNECTION_RESET");
  }

  assert.deepEqual(sink.records, []);
});

test("after a redirect, the reader reads the upload to the new address, with the same request ID", () => {
  const { sink, feed } = claudeReader();
  feed.request("u1", "POST", "/api/o1/upload");
  feed.redirect("u1", 307);

  const { sent } = upload(feed, "u1", [uploadResponse]);

  assert.deepEqual(sink.records, [{ ...uploadedFile, time: sent, seq: 1 }]);
});

test("a stop of the capture before the end of the response gives no file-upload line, and the reader forgets the request", () => {
  for (const cause of ["quit", "crash"] as const) {
    const { sink, feed } = claudeReader();
    feed.request("u1", "POST", uploadPath);
    feed.response("u1", 200, "application/json");
    feed.data("u1", uploadResponse);

    feed.captureStopped(cause);
    feed.finished("u1");

    assert.deepEqual(sink.types(), cause === "quit" ? [] : ["gap"], cause);
    assert.ok(sink.records.every((record) => record.type === "gap" && record.reason === "capture-stopped"), cause);
  }
});

test("each upload gives its own file-upload line, also two uploads at the same time", () => {
  const { sink, feed } = claudeReader();
  const second = changedResponse({ file_uuid: "00000000-0000-4000-8000-0000000f0002", file_name: "budget.xlsx", size_bytes: 9000, media_type: undefined });
  const first = feed.request("u1", "POST", uploadPath);
  const next = feed.request("u2", "POST", uploadPath);
  feed.response("u2", 200, "application/json");
  feed.data("u2", second);
  feed.finished("u2");
  feed.response("u1", 200, "application/json");
  feed.data("u1", uploadResponse);
  feed.finished("u1");

  assert.deepEqual(sink.records, [
    { ...base, type: "file-upload", fileId: "00000000-0000-4000-8000-0000000f0002", name: "budget.xlsx", sizeBytes: 9000, time: next, seq: 1 },
    { ...uploadedFile, time: first, seq: 2 },
  ]);
});

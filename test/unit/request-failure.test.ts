import assert from "node:assert/strict";
import { test } from "node:test";
import type { CaptureRecord, RecordBase } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { RequestFailure } from "../../src/lucidio-app/capture/request-failure.ts";

/** The fields that the reader gives to each line. */
const stamp: RecordBase = { formatVersion: 2, time: "2026-12-01T14:07:30.016Z", seq: 7, product: "chatgpt-webapp", source: "browser", user: "alex@example.com" };
const endpoint = "POST https://chatgpt.com/backend-api/f/conversation";

/** The error line of the failure, with no links. Undefined when there is no failure. */
function lineOf(failure: RequestFailure | undefined): CaptureRecord | undefined {
  return failure?.line(stamp, endpoint, {});
}

test("an HTTP status from 400 to 599 gives the category of the status, and the error line has the HTTP status", () => {
  const statuses = { auth: [401, 403], "rate-limit": [429], server: [500, 599], other: [400, 404, 499] };
  for (const [category, codes] of Object.entries(statuses)) {
    for (const httpStatus of codes) {
      assert.deepEqual(lineOf(RequestFailure.ofStatus(httpStatus)), { ...stamp, type: "error", category, endpoint, httpStatus }, `HTTP ${httpStatus}`);
    }
  }
});

test("a status below 400 or above 599, or a status that is not a whole number, is not a failure", () => {
  for (const status of [399, 600, 401.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.equal(RequestFailure.ofStatus(status), undefined, `HTTP ${status}`);
  }
});

test("the error text net::ERR_ABORTED of the page's own abort is not a failure", () => {
  assert.equal(RequestFailure.ofErrorText("net::ERR_ABORTED"), undefined);
});

test("another error text gives a network failure, and the error line has the text as the detail, with no change", () => {
  for (const detail of ["net::ERR_CONNECTION_RESET", "net::ERR_INCOMPLETE_CHUNKED_ENCODING", " net::ERR_TIMED_OUT\n"]) {
    assert.deepEqual(lineOf(RequestFailure.ofErrorText(detail)), { ...stamp, type: "error", category: "network", endpoint, detail }, JSON.stringify(detail));
  }
});

test("an error text that is empty or has only white space gives a network failure with no detail", () => {
  for (const errorText of ["", " ", "  ", "\t\n"]) {
    assert.deepEqual(lineOf(RequestFailure.ofErrorText(errorText)), { ...stamp, type: "error", category: "network", endpoint }, JSON.stringify(errorText));
  }
});

test("a failed connection of the app's own request is a network failure, also with net::ERR_ABORTED, and a text with only white space gives no detail", () => {
  const network = { ...stamp, type: "error", category: "network", endpoint };

  assert.deepEqual(lineOf(RequestFailure.ofFailedConnection("net::ERR_ABORTED")), { ...network, detail: "net::ERR_ABORTED" });
  for (const errorText of ["", " \t\n"]) assert.deepEqual(lineOf(RequestFailure.ofFailedConnection(errorText)), network, JSON.stringify(errorText));
});

test("the error line has the fields of the stamp, the endpoint, and each link only when the reader knows it", () => {
  const failure = RequestFailure.ofStatus(503);
  const links = { threadId: "44444444-4444-4444-8444-000000000133", parentThreadId: "11111111-1111-4111-8111-111111111111", fileId: "file-AbC123" };
  const line = { ...stamp, type: "error", category: "server", endpoint, httpStatus: 503 };

  assert.deepEqual(failure?.line(stamp, endpoint, links), { ...line, ...links });
  for (const [name, value] of Object.entries(links)) {
    assert.deepEqual(failure?.line(stamp, endpoint, { [name]: value }), { ...line, [name]: value }, name);
  }
  assert.deepEqual(failure?.line(stamp, endpoint, { threadId: undefined, parentThreadId: undefined, fileId: undefined }), line);
});

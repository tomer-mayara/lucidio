import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { ChatGptGapLines, GapLineHarnesses } from "../fixtures/chatgpt-gap-lines.ts";
import { ChatGptReaderHarness } from "../fixtures/chatgpt-reader-harness.ts";

// The unreadable-response gap lines of the reader for upload responses that it cannot read (plan, rule 13).

const {
  createdFileId,
  gap,
  messages,
  unreadableResponses,
} = ChatGptGapLines;
const { product, reservationFlow, createFlow, reservedFileId } = ChatGptReaderHarness;

const harnesses = new GapLineHarnesses();

afterEach(() => harnesses.checkSeqs());

test("a reservation or create response with a status from 200 to 299 and no file ID or no upload address gives an unreadable-response gap line at its end, with the file ID if it has one, and no file-upload line", () => {
  const reservation = (fields: object) => ChatGptFixtures.changed(reservationFlow.response, fields);
  const created = (fields: object) => ChatGptFixtures.changed(createFlow.response, fields);
  // Only an http or https address is an upload address. A blob address has the origin of its page, so only its protocol shows that it is not an upload address.
  const otherAddresses = ["data:text/plain,abc", "file:///tmp/x", "ftp://host/x", "blob:https://chatgpt.com/00000000-0000-4000-8000-000000000002"];
  const cases = [
    { flow: reservationFlow, body: reservation({ reservation_id: undefined }), message: messages.noReservationId },
    { flow: reservationFlow, body: reservation({ reservation_id: "" }), message: messages.noReservationId },
    { flow: reservationFlow, body: "not JSON", message: messages.noReservationId },
    { flow: reservationFlow, body: reservation({ upload_url: undefined }), message: messages.noUploadUrl, links: { fileId: reservedFileId } },
    { flow: reservationFlow, body: reservation({ upload_url: "not an address" }), message: messages.noUploadUrl, links: { fileId: reservedFileId } },
    { flow: createFlow, body: created({ file_id: 7 }), message: messages.noFileId },
    { flow: createFlow, body: created({ upload_url: [ChatGptReaderHarness.uploadUrl(createFlow)] }), message: messages.noUploadUrl, links: { fileId: createdFileId } },
    ...otherAddresses.flatMap((address) => [
      { flow: reservationFlow, body: reservation({ upload_url: address }), message: messages.noUploadUrl, links: { fileId: reservedFileId } },
      { flow: createFlow, body: created({ upload_url: address }), message: messages.noUploadUrl, links: { fileId: createdFileId } },
    ]),
  ];
  for (const [index, { flow, body, message, links = {} }] of cases.entries()) {
    const harness = harnesses.create();
    const ended = harness.sendUploadResponse("u1", flow, body);

    // The page can still send its PUT, but the reader does not know the upload address.
    harness.sendPut("p1", flow);
    harness.sendClaim("c1");

    assert.deepEqual(harness.sink.records, [gap(ended, 1, "unreadable-response", message, `POST ${product.origin}${flow.path}`, links)], `case ${index}`);
  }
});

test("an upload response with a status that is not from 200 to 299, a failed connection or an abort gives no gap line", () => {
  for (const status of [600, 500]) {
    const harness = harnesses.create();

    harness.sendUploadResponse("u1", reservationFlow, "{}", status);

    assert.deepEqual(unreadableResponses(harness), [], `HTTP ${status}`);
  }
  for (const errorText of ["net::ERR_CONNECTION_RESET", "net::ERR_ABORTED"]) {
    const harness = harnesses.create();
    harness.feed.request("u1", "POST", reservationFlow.path);
    harness.feed.response("u1", 200, "application/json");

    harness.feed.failed("u1", errorText);

    assert.deepEqual(unreadableResponses(harness), [], errorText);
  }
});

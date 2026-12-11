import assert from "node:assert/strict";
import { test } from "node:test";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { ChatGptReaderHarness } from "../fixtures/chatgpt-reader-harness.ts";

// The uploads of files in both upload flows (plan, rule 5): the file-upload lines, and the error and gap lines of the upload requests.

const { product, reservationFlow, createFlow } = ChatGptReaderHarness;
const threadId = "11111111-1111-4111-8111-111111111111";
const followUp = "conversation-follow-up.request.json";

/** The fields of each line that the reader writes in these tests. */
const base = { formatVersion: 2, product: "chatgpt-webapp", source: "browser", user: "unknown" } as const;
/** The fields of the file-upload line of the reservation flow of the fixtures, with no time and no seq. */
const reservedFile = { ...base, type: "file-upload", fileId: ChatGptReaderHarness.reservedFileId, name: "minutes.txt", sizeBytes: 5625, mediaType: "text/plain" };
/** The fields of the file-upload line of the create flow of the fixtures, with no time and no seq. */
const createdFile = { ...base, type: "file-upload", fileId: "file_00000000000040008000000000000001", name: "expenses.csv", sizeBytes: 2048, mediaType: "text/csv" };
/** The endpoint of the PUT of an upload flow: the origin and the path of its upload_url, with no query. */
const putEndpoint = (flow: typeof createFlow) => {
  const { origin, pathname } = new URL(ChatGptReaderHarness.uploadUrl(flow));
  return `PUT ${origin}${pathname}`;
};
/** The endpoint of the claim of the reservation with this file ID. */
const claimEndpoint = (fileId: string) => `POST ${product.origin}${reservationFlow.path}/${fileId}/claim_and_finish`;
/** Sends the PUT to the upload address of the reservation flow, and then the claim of its file ID. Gives the time of the PUT. */
function putAndClaim(harness: ChatGptReaderHarness): string {
  const put = harness.sendPut("p1", reservationFlow);
  harness.sendClaim("c1");
  return put;
}
/** The type, the seq and the thread ID of each line, in the order of the log: by time, and then by seq. */
const inLogOrder = (harness: ChatGptReaderHarness): unknown[][] =>
  harness.sink.inLogOrder().map((record) => [record.type, record.seq, "threadId" in record ? record.threadId : undefined]);

test("the create flow gives one file-upload line, with the file of the request, the file ID of the response and the time of the PUT", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendUploadRequest("u1", createFlow);
  harness.feed.finished("u1");

  const put = harness.sendPut("p1", createFlow);

  assert.deepEqual(harness.sink.records, [{ ...createdFile, time: put, seq: 1 }]);
});

test("the reservation flow gives one file-upload line at the claim, with the time of the PUT, so it comes before a line that the reader wrote between the PUT and the claim", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendUploadRequest("u1", reservationFlow);
  harness.feed.finished("u1");
  const put = harness.sendPut("p1", reservationFlow);
  const sent = harness.sendPrompt("r1", followUp);
  assert.deepEqual(harness.sink.types(), ["prompt"]);

  harness.sendClaim("c1");

  assert.deepEqual(harness.sink.records[1], { ...reservedFile, time: put, seq: 2 });
  assert.ok(put < sent, "The PUT does not come before the prompt");
  assert.deepEqual(inLogOrder(harness), [
    ["file-upload", 2, undefined],
    ["prompt", 1, threadId],
  ]);
});

test("more than one PUT to the upload address gives one file-upload line, with the time of the first PUT", () => {
  for (const flow of [reservationFlow, createFlow]) {
    const harness = new ChatGptReaderHarness();
    harness.sendUploadRequest("u1", flow);
    harness.feed.finished("u1");
    const first = harness.sendPut("p1", flow);
    harness.sendPut("p2", flow);
    if (flow === reservationFlow) harness.sendClaim("c1");

    harness.sendPut("p3", flow);

    assert.deepEqual(
      harness.sink.records.map((record) => [record.type, record.time, record.seq]),
      [["file-upload", first, 1]],
      flow.path,
    );
  }
});

test("the reader reads the response of an upload request as its data comes, so a PUT before the end of the response gives the line", () => {
  for (const flow of [reservationFlow, createFlow]) {
    const harness = new ChatGptReaderHarness();
    // The response comes in two pieces, and the first piece ends inside the upload_url.
    harness.sendUploadRequest("u1", flow);
    const put = harness.sendPut("p1", flow);
    harness.feed.finished("u1");

    if (flow === reservationFlow) harness.sendClaim("c1");

    assert.deepEqual(
      harness.sink.records.map((record) => [record.type, record.time]),
      [["file-upload", put]],
      flow.path,
    );
  }
});

test("reads only the response of a reservation, only the request of a claim and both bodies of a create request, and reads each PUT to an upload address that it has, with no body, also after the line of the upload is written", () => {
  const harness = new ChatGptReaderHarness();
  const { reader } = harness;
  const at = (path: string) => `${product.origin}${path}`;
  const claimPath = `${reservationFlow.path}/${ChatGptReaderHarness.reservedFileId}/claim_and_finish`;
  // The origin and the path of the upload_url of each flow.
  const created = "https://sdmntprcentralus.oaiusercontent.com/files/00000000-0000-4000-8000-000000000001/raw";
  const reserved = "https://sdmntprcentralus.oaiusercontent.com/files/00000000-0000-4000-8000-000000000002/raw";
  const noBody = { requestBody: false, responseBody: false };
  const readsNothing = (requests: readonly (readonly [string, string])[]) => {
    for (const [method, url] of requests) assert.equal(reader.reads(method, url), undefined, `${method} ${url}`);
  };

  assert.deepEqual(reader.reads("POST", at(reservationFlow.path)), { requestBody: false, responseBody: true });
  assert.deepEqual(reader.reads("POST", at(claimPath)), { requestBody: true, responseBody: false });
  assert.deepEqual(reader.reads("POST", at(createFlow.path)), { requestBody: true, responseBody: true });
  readsNothing([
    ["POST", at("/backend-api/files/process_upload_stream")],
    ["GET", at(`/backend-api/files/${createdFile.fileId}/simple`)],
    ["GET", at(`/backend-api/files/download/${createdFile.fileId}`)],
    ["GET", at(createFlow.path)],
    ["POST", `https://other.example${reservationFlow.path}`],
    ["POST", `https://other.example${claimPath}`],
    ["POST", `https://other.example${createFlow.path}`],
    // The reader has no upload address yet.
    ["PUT", created],
  ]);
  // These are not claims. As each other POST to the origin of the AI product, the reader names them with no body (plan, rule 13).
  assert.deepEqual(reader.reads("POST", at(`${reservationFlow.path}//claim_and_finish`)), noBody);
  assert.deepEqual(reader.reads("POST", at(`${reservationFlow.path}/${ChatGptReaderHarness.reservedFileId}/more/claim_and_finish`)), noBody);

  // The create flow writes the line at the PUT.
  harness.sendUploadRequest("u1", createFlow);
  assert.deepEqual(reader.reads("PUT", created), noBody);
  // The browser sends a CORS request to the upload address before the PUT.
  readsNothing([
    ["OPTIONS", created],
    ["POST", created],
    ["PUT", created.replace("https:", "http:")],
    ["PUT", created.replace("sdmntprcentralus", "other")],
    ["PUT", `${created}/more`],
  ]);
  harness.sendPut("p1", createFlow);
  // A large file can use more than one PUT, and a later PUT can fail.
  assert.deepEqual(reader.reads("PUT", created), noBody);

  // The reservation flow writes the line at the claim, after the PUT.
  harness.sendUploadRequest("u2", reservationFlow);
  harness.sendPut("p2", reservationFlow);
  assert.deepEqual(reader.reads("PUT", reserved), noBody);
  harness.sendClaim("c2");
  assert.deepEqual(reader.reads("PUT", reserved), noBody);
});

test("a failed reservation or create request gives an error line with no thread ID and no file ID, and no file-upload line", () => {
  const failures = [
    { flow: reservationFlow, status: 500, category: "server" },
    { flow: createFlow, status: 429, category: "rate-limit" },
  ];
  for (const { flow, status, category } of failures) {
    const harness = new ChatGptReaderHarness();
    harness.feed.request("u1", "POST", flow.path, flow.request === undefined ? undefined : ChatGptFixtures.text(flow.request));

    const refused = harness.feed.response("u1", status, "application/json");
    harness.feed.finished("u1");

    assert.deepEqual(
      harness.sink.records,
      [{ ...base, time: refused, seq: 1, type: "error", category, endpoint: `POST ${product.origin}${flow.path}`, httpStatus: status }],
      flow.path,
    );
  }
});

test("a failed PUT in the create flow gives an error line with the file ID and the address of the PUT, after the file-upload line that the PUT started", () => {
  const endings = [
    { fields: { category: "auth", httpStatus: 403 }, end: (harness: ChatGptReaderHarness) => harness.feed.response("p1", 403, "application/xml") },
    { fields: { category: "network", detail: "net::ERR_CONNECTION_RESET" }, end: (harness: ChatGptReaderHarness) => harness.feed.failed("p1", "net::ERR_CONNECTION_RESET") },
  ];
  for (const { fields, end } of endings) {
    const harness = new ChatGptReaderHarness();
    harness.sendUploadRequest("u1", createFlow);
    harness.feed.finished("u1");
    const put = harness.startPut("p1", createFlow);

    const failed = end(harness);

    assert.deepEqual(
      harness.sink.records,
      [
        { ...createdFile, time: put, seq: 1 },
        { ...base, time: failed, seq: 2, type: "error", endpoint: putEndpoint(createFlow), fileId: createdFile.fileId, ...fields },
      ],
      fields.category,
    );
  }
});

test("a failed PUT in the reservation flow gives an error line with the file ID of the reservation, and no file-upload line when no claim comes", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendUploadRequest("u1", reservationFlow);
  harness.feed.finished("u1");
  harness.startPut("p1", reservationFlow);

  const refused = harness.feed.response("p1", 500, "application/xml");
  harness.feed.finished("p1");

  assert.deepEqual(harness.sink.records, [
    { ...base, time: refused, seq: 1, type: "error", category: "server", endpoint: putEndpoint(reservationFlow), httpStatus: 500, fileId: reservedFile.fileId },
  ]);
});

test("a failed later PUT of a large file gives an error line with the file ID", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendUploadRequest("u1", createFlow);
  harness.feed.finished("u1");
  const put = harness.sendPut("p1", createFlow);
  harness.startPut("p2", createFlow);

  const failed = harness.feed.failed("p2", "net::ERR_TIMED_OUT");

  assert.deepEqual(harness.sink.records, [
    { ...createdFile, time: put, seq: 1 },
    { ...base, time: failed, seq: 2, type: "error", category: "network", endpoint: putEndpoint(createFlow), detail: "net::ERR_TIMED_OUT", fileId: createdFile.fileId },
  ]);
});

test("a claim with an HTTP error gives an error line with the file ID of its path, after the file-upload line that the claim wrote", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendUploadRequest("u1", reservationFlow);
  harness.feed.finished("u1");
  const put = harness.sendPut("p1", reservationFlow);
  harness.startClaim("c1");
  const refused = harness.feed.response("c1", 500, "application/json");
  harness.feed.finished("c1");
  // A claim of a reservation that the reader does not know.
  const unknownFile = "file_00000000000040008000000000000009";
  harness.startClaim("c2", { fileId: unknownFile });

  const missing = harness.feed.response("c2", 404, "application/json");

  assert.deepEqual(harness.sink.records, [
    { ...reservedFile, time: put, seq: 1 },
    { ...base, time: refused, seq: 2, type: "error", category: "server", endpoint: claimEndpoint(reservedFile.fileId), httpStatus: 500, fileId: reservedFile.fileId },
    { ...base, time: missing, seq: 3, type: "error", category: "other", endpoint: claimEndpoint(unknownFile), httpStatus: 404, fileId: unknownFile },
  ]);
});

test("a claim of a reservation that the reader does not know, and a reservation and its PUT with no claim, give no line", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendClaim("c1");
  harness.sendUploadRequest("u1", reservationFlow);
  harness.feed.finished("u1");
  harness.sendPut("p1", reservationFlow);

  harness.sendClaim("c2", { fileId: "file_00000000000040008000000000000009" });

  assert.deepEqual(harness.sink.records, []);
});

/**
 * Sends two reservations with the same file ID and different upload
 * addresses. The PUT of the second reservation comes first.
 */
function twoReservationsWithOneFileId(): ChatGptReaderHarness {
  const harness = new ChatGptReaderHarness();
  harness.sendUploadRequest("u1", reservationFlow);
  harness.feed.finished("u1");
  const otherAddress = "https://sdmntprcentralus.oaiusercontent.com/files/00000000-0000-4000-8000-000000000003/raw";
  harness.sendUploadResponse("u2", reservationFlow, ChatGptFixtures.changed(reservationFlow.response, { upload_url: otherAddress }));
  harness.feed.requestTo("p2", "PUT", otherAddress);
  return harness;
}

test("when two reservations have the same file ID, the claim gives the file to the first reservation", () => {
  const harness = twoReservationsWithOneFileId();

  const put = putAndClaim(harness);

  assert.deepEqual(harness.sink.records, [{ ...reservedFile, time: put, seq: 1 }]);
});

test("when two reservations have the same file ID, the claim covers both, so a stop gives no capture-stopped gap line for the second reservation", () => {
  const harness = twoReservationsWithOneFileId();
  const put = putAndClaim(harness);

  harness.feed.captureStopped("quit");

  assert.deepEqual(harness.sink.records, [{ ...reservedFile, time: put, seq: 1 }]);
});

test("when a reservation comes again with the same file ID and upload address, its PUT and its claim give one file-upload line", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendUploadRequest("u1", reservationFlow);
  harness.feed.finished("u1");
  harness.sendUploadRequest("u2", reservationFlow);
  harness.feed.finished("u2");

  const put = putAndClaim(harness);

  assert.deepEqual(harness.sink.records, [{ ...reservedFile, time: put, seq: 1 }], "The PUT and the claim found different uploads");
});

test("a file with no name, or with a size that is not a whole number of 0 or more, gives an unreadable-request gap line at the time of its claim or create request and no file-upload line, and a file with no media type gives a line with no media type", () => {
  const noName = "The body has no file_name.";
  const noSize = "The body has no file_size that is a whole number from 0.";
  const unreadable = [
    { changes: { file_name: undefined }, message: noName },
    { changes: { file_name: "" }, message: noName },
    { changes: { file_name: 7 }, message: noName },
    { changes: { file_size: undefined }, message: noSize },
    { changes: { file_size: -1 }, message: noSize },
    { changes: { file_size: 1.5 }, message: noSize },
    { changes: { file_size: "2048" }, message: noSize },
  ];
  for (const { changes, message } of unreadable) {
    const harness = new ChatGptReaderHarness();
    harness.sendUploadRequest("u1", reservationFlow);
    harness.sendPut("p1", reservationFlow);
    const claimed = harness.sendClaim("c1", { changes });
    const created = harness.sendUploadRequest("u2", createFlow, changes);
    harness.sendPut("p2", createFlow);

    // The gap line of the claim has the file ID of its path. The create request has no file ID: only its response gives it.
    const gap = { ...base, type: "gap", reason: "unreadable-request", message };
    assert.deepEqual(
      harness.sink.records,
      [
        { ...gap, time: claimed, seq: 1, endpoint: claimEndpoint(reservedFile.fileId), fileId: reservedFile.fileId },
        { ...gap, time: created, seq: 2, endpoint: `POST ${product.origin}${createFlow.path}` },
      ],
      JSON.stringify(changes),
    );
  }

  // A file has no media type when its mime_type and its client_resolved_mime_type are absent or are not a text.
  const harness = new ChatGptReaderHarness();
  harness.sendUploadRequest("u1", reservationFlow);
  const reservedPut = harness.sendPut("p1", reservationFlow);
  harness.sendClaim("c1", { changes: { mime_type: undefined, file_size: 0 } });
  harness.sendUploadRequest("u2", createFlow, { mime_type: "", client_resolved_mime_type: "" });
  const createdPut = harness.sendPut("p2", createFlow);

  const { mediaType: _reserved, ...reservedWithNoType } = reservedFile;
  const { mediaType: _created, ...createdWithNoType } = createdFile;
  assert.deepEqual(harness.sink.records, [
    { ...reservedWithNoType, sizeBytes: 0, time: reservedPut, seq: 1 },
    { ...createdWithNoType, time: createdPut, seq: 2 },
  ]);
});

test("a file whose mime_type is empty or absent has the media type of its client_resolved_mime_type, in the claim and in the create request, and a mime_type that is a text comes first", () => {
  // A browser can give no type for a file, for example for some .md files. Then the page resolves a type from the name of the file.
  const types = [
    { changes: { mime_type: "", client_resolved_mime_type: "text/markdown" }, mediaType: "text/markdown" },
    { changes: { mime_type: undefined, client_resolved_mime_type: "text/markdown" }, mediaType: "text/markdown" },
    { changes: { mime_type: "text/x-markdown", client_resolved_mime_type: "text/markdown" }, mediaType: "text/x-markdown" },
  ];
  for (const { changes, mediaType } of types) {
    const harness = new ChatGptReaderHarness();
    harness.sendUploadRequest("u1", reservationFlow);
    const reservedAt = harness.sendPut("p1", reservationFlow);
    harness.sendClaim("c1", { changes });
    harness.sendUploadRequest("u2", createFlow, changes);
    const createdAt = harness.sendPut("p2", createFlow);

    assert.deepEqual(
      harness.sink.records,
      [
        { ...reservedFile, mediaType, time: reservedAt, seq: 1 },
        { ...createdFile, mediaType, time: createdAt, seq: 2 },
      ],
      JSON.stringify(changes),
    );
  }
});

test("a claim links to its reservation by the file ID of its path with the percent-encoding decoded, and its error line and its gap line have the decoded file ID", () => {
  // A file ID with a space. The path of the claim has the space as %20.
  const fileId = "file 0002";
  const inPath = "file%200002";
  const harness = new ChatGptReaderHarness();
  harness.sendUploadResponse("u1", reservationFlow, ChatGptFixtures.changed(reservationFlow.response, { reservation_id: fileId }));
  const put = harness.sendPut("p1", reservationFlow);
  harness.startClaim("c1", { fileId: inPath });
  const refused = harness.feed.response("c1", 500, "application/json");

  const unnamed = harness.sendClaim("c2", { fileId: inPath, changes: { file_name: undefined } });

  assert.deepEqual(harness.sink.records, [
    { ...reservedFile, fileId, time: put, seq: 1 },
    { ...base, time: refused, seq: 2, type: "error", category: "server", endpoint: claimEndpoint(inPath), httpStatus: 500, fileId },
    { ...base, time: unnamed, seq: 3, type: "gap", reason: "unreadable-request", message: "The body has no file_name.", endpoint: claimEndpoint(inPath), fileId },
  ]);
});

test("a claim path whose percent-encoding does not decode keeps the file ID as it is, and gives no file-upload line for a reservation that the reader does not know", () => {
  // %E0%A4%A is not a complete escape of a UTF-8 character.
  const malformed = "%E0%A4%A";
  const harness = new ChatGptReaderHarness();
  harness.sendUploadRequest("u1", reservationFlow);
  harness.sendPut("p1", reservationFlow);
  harness.startClaim("c1", { fileId: malformed });

  const missing = harness.feed.response("c1", 404, "application/json");

  assert.deepEqual(harness.sink.records, [{ ...base, time: missing, seq: 1, type: "error", category: "other", endpoint: claimEndpoint(malformed), httpStatus: 404, fileId: malformed }]);
});

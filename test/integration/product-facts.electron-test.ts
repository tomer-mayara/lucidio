import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProductResponse } from "../../src/lucidio-app/capture/product-request.ts";
import { Poll } from "../fixtures/poll.ts";
import { ProductPageHarness } from "../fixtures/product-page-harness.ts";
import { ConnectCompressions } from "../fixtures/connect-compressions.ts";
import { ProtobufBytes } from "../fixtures/protobuf-bytes.ts";
import { FakeSignIn } from "../fixtures/fake-sign-in.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";
import { TestWebProduct } from "../fixtures/test-web-product.ts";
import { type RecordedLine, TrafficRecordFile } from "../fixtures/traffic-record-file.ts";

// The capture and the traffic recorder use the facts that a product declares
// (plan of more AI products, rule 2, ticket T03). The test product has the ID
// claude-webapp, because the contract has no other ID, and none of its other
// facts is a fact of ChatGPT. A failed check shows header names, and no header value.

/** The test product, with the ID claude-webapp. */
function testProduct(): TestWebProduct {
  return new TestWebProduct("claude-webapp", "Test product", "https://test-product.example/");
}

/** A test product with the ID claude-webapp, which lists this path with protobuf bodies. */
function protobufProduct(path: string): TestWebProduct {
  return new TestWebProduct("claude-webapp", "Test product", "https://test-product.example/", "released", {
    pathsWithNoBody: [],
    pathsWithBody: [{ path, requestBody: "protobuf", responseBody: "protobuf" }],
  });
}

/** The result with no time. */
function withoutTime(result: ProductResponse): object {
  const { time: _time, ...rest } = result;
  return rest;
}

/** The request line and the response line of the request to this address. Undefined until the two lines are in the file. */
function linesOf(file: TrafficRecordFile, url: URL): { request: RecordedLine; response: RecordedLine } | undefined {
  const request = file.lines.find((line) => line.kind === "request" && line.url === url.href);
  const response = file.lines.find((line) => line.kind === "response" && line.id === request?.id);
  return response === undefined || request === undefined ? undefined : { request, response };
}

/** Whether the request line and the response line of the request to this address have a body. */
function bodiesOf(file: TrafficRecordFile, url: URL): { request: boolean; response: boolean } | undefined {
  const lines = linesOf(file, url);
  return lines === undefined ? undefined : { request: "body" in lines.request, response: "body" in lines.response };
}

test("The capture uses the facts that a product declares: each line has the ID of the test product, and the own request has the sign-in headers of the test product", async (t) => {
  // Given a test product with its own ID, API path, sign-in header names and own request path
  const product = testProduct();
  const harness = await ProductPageHarness.capture(t, product);
  const signIn = new FakeSignIn(TestWebProduct.signInHeaders);
  // The page also sends the sign-in headers of ChatGPT, with other values. The own request must not have them.
  const chatGptSignIn = new FakeSignIn();
  const headers = { ...chatGptSignIn.headers(), ...signIn.headers() };
  // And the page sent its sign-in on a request of its API that the reader does not read. The shell keeps a sign-in
  // only after the reader got its request (ticket ER29), so the own request of a prompt has the sign-in of an earlier
  // request of the page.
  await harness.post(`${TestWebProduct.apiPath}settings`, headers, "{}");

  // When the page of the test product sends a prompt
  await harness.post(TestWebProduct.promptPath, headers, "Hello");
  // And the reader of the test product asks for an own request
  const ownResponse = await Poll.until("own request of the reader", () => product.readers[0]?.ownResponses[0]);

  // Then each line has the ID of the test product
  // And the own request has the sign-in headers of the test product
  const [sent] = harness.site.receivedAt(TestWebProduct.ownRequestPath);
  const names = [...signIn.headerNames(), ...chatGptSignIn.headerNames()];
  assert.deepEqual(
    {
      lines: harness.sink.records.map(({ type, product: id }) => ({ type, product: id })),
      ownRequest: ownResponse.kind === "response" ? Object.keys(sent?.headers ?? {}).filter((name) => names.includes(name)).toSorted() : withoutTime(ownResponse),
    },
    { lines: [{ type: "prompt", product: "claude-webapp" }], ownRequest: signIn.headerNames() },
  );
  assert.ok(signIn.isIn(sent?.headers ?? {}), "The own request does not have the values of the sign-in of the page");
  assert.deepEqual(harness.errors, []);
});

test("The traffic recorder uses the paths that a product declares: the traffic file has no body of a request to the path with no body", async (t) => {
  // Given a test product that names a path with no body
  const product = testProduct();
  const folder = TemporaryFolder.create(t);
  const harness = await ProductPageHarness.record(t, product, folder);
  const session = harness.site.page(TestWebProduct.sessionPath);
  // Another path of the API, whose bodies the traffic recorder reads.
  const other = harness.site.page(`${TestWebProduct.apiPath}other`);

  // When the page of the test product sends a request to that path, with the traffic recorder on
  await harness.post(TestWebProduct.sessionPath, {}, '{"value":"session request"}');
  await harness.post(other.pathname, {}, '{"value":"other request"}');
  await Poll.until("response lines of the two requests", async () => {
    const file = await TrafficRecordFile.read(folder);
    return bodiesOf(file, session) !== undefined && bodiesOf(file, other) !== undefined ? true : undefined;
  });
  await harness.quit();

  // Then the traffic file has no body for that request
  const file = await TrafficRecordFile.read(folder);
  assert.deepEqual(
    { session: bodiesOf(file, session), other: bodiesOf(file, other) },
    { session: { request: false, response: false }, other: { request: true, response: true } },
  );
  assert.deepEqual(harness.errors, []);
});

test("The traffic recorder writes a protobuf body as a tree with the tap of the app: the traffic file has the tree of a binary request body and of a binary response, with no ID", async (t) => {
  // Given a test product that lists a path with protobuf bodies
  const rpcPath = `${TestWebProduct.apiPath}rpc`;
  const product = protobufProduct(rpcPath);
  const folder = TemporaryFolder.create(t);
  const harness = await ProductPageHarness.record(t, product, folder);
  const rpc = harness.site.page(rpcPath);
  const id = "4f1c2a9e-7b3d-4e8a-9c6f-2d5b8e1a7c3f";
  const request = ProtobufBytes.message(ProtobufBytes.text(1, "Hello"), ProtobufBytes.varint(2, 150), ProtobufBytes.text(3, id));
  const answer = ProtobufBytes.message(ProtobufBytes.text(1, id), ProtobufBytes.length(2, ProtobufBytes.message(ProtobufBytes.text(1, "Hi there"))));
  harness.site.answer(rpcPath, (response) => response.writeHead(200, { "content-type": "application/proto" }).end(answer));

  // When the page sends a binary request to that path, and gets a binary answer, with the traffic recorder on
  await harness.post(rpcPath, { "content-type": "application/proto" }, request);
  await Poll.until("response line of the request", async () => linesOf(await TrafficRecordFile.read(folder), rpc));
  await harness.quit();

  // Then the traffic file has the tree of each body, with a placeholder in the place of the ID
  const file = await TrafficRecordFile.read(folder);
  const lines = linesOf(file, rpc);
  assert.deepEqual(
    {
      request: { bytes: lines?.request["bytes"], protobuf: lines?.request["protobuf"] },
      response: { contentType: lines?.response["contentType"], bytes: lines?.response["bytes"], protobuf: lines?.response["protobuf"] },
    },
    {
      request: { bytes: request.length, protobuf: { "1": "Hello", "2": 150, "3": "<uuid-1>" } },
      response: { contentType: "application/proto", bytes: answer.length, protobuf: { "1": "<uuid-1>", "2": { "1": "Hi there" } } },
    },
  );
  assert.ok(!file.text.includes(id), "The traffic file has the ID");
  assert.deepEqual(harness.errors, []);
});

test("The traffic recorder removes the compression of a frame in the runtime of the app: the traffic file has the tree of a compressed message of each of the three compressions (ticket T29)", async (t) => {
  // Given a test product that lists a path with protobuf bodies
  const streamPath = `${TestWebProduct.apiPath}stream`;
  const folder = TemporaryFolder.create(t);
  const harness = await ProductPageHarness.record(t, protobufProduct(streamPath), folder);
  const stream = harness.site.page(streamPath);
  const message = ProtobufBytes.message(ProtobufBytes.text(1, "Hi there"));
  const events = ConnectCompressions.all.map(({ compress }) => `data: ${ProtobufBytes.base64(ProtobufBytes.frame(1, compress(message)))}\n\n`);
  harness.site.answer(streamPath, (response) => response.writeHead(200, { "content-type": "text/event-stream" }).end(events.join("")));

  // When the page gets an answer stream with a frame with the flag 1 for each compression, with the traffic recorder on
  await harness.post(streamPath, { "content-type": "application/proto" }, ProtobufBytes.message(ProtobufBytes.varint(1, 1)));
  await Poll.until("response line of the request", async () => linesOf(await TrafficRecordFile.read(folder), stream));
  await harness.quit();

  // Then the traffic file has the tree of each message, with the name of its compression
  const lines = linesOf(await TrafficRecordFile.read(folder), stream);
  assert.deepEqual(
    lines?.response["protobuf"],
    ConnectCompressions.all.map(({ name }) => ({ compressed: name, message: { "1": "Hi there" } })),
  );
  assert.deepEqual(harness.errors, []);
});

test("The traffic recorder reads a response of the type application/connect+proto in the runtime of the app: the traffic file has the tree of each message of a response in two pieces, and the trees of the frames that came before the page aborted a second response (ticket T40)", async (t) => {
  // Given a test product that lists a path with protobuf bodies
  const streamPath = `${TestWebProduct.apiPath}stream`;
  const folder = TemporaryFolder.create(t);
  const harness = await ProductPageHarness.record(t, protobufProduct(streamPath), folder);
  const frame = (text: string): Uint8Array => ProtobufBytes.frame(0, ProtobufBytes.message(ProtobufBytes.text(1, text)));
  const first = frame("Once");
  const body = ProtobufBytes.frames(first, frame(" upon a time"), ProtobufBytes.frame(2, new TextEncoder().encode("{}")));
  // The second piece starts in the first 5 bytes of the second frame.
  const cut = first.length + 3;
  const cutFrame = frame(" there").subarray(0, 7);
  const abortedBody = ProtobufBytes.frames(frame("Hello"), cutFrame);
  let answers = 0;
  harness.site.answer(streamPath, (response) => {
    answers += 1;
    response.writeHead(200, { "content-type": "application/connect+proto" });
    if (answers === 1) {
      response.write(body.subarray(0, cut));
      setTimeout(() => response.end(body.subarray(cut)), 300);
    } else {
      // The response does not end: the page aborts it.
      response.write(abortedBody);
    }
  });
  const request = ProtobufBytes.message(ProtobufBytes.varint(1, 1));

  // When the page gets a response of the type application/connect+proto in two pieces, with a pause between them
  await harness.post(streamPath, { "content-type": "application/proto" }, request);
  // And the page aborts a second such request before its end
  await harness.postAndAbort(streamPath, { "content-type": "application/proto" }, request, abortedBody.length);
  const stream = harness.site.page(streamPath).href;
  const responses = async (): Promise<RecordedLine[]> => {
    const { lines } = await TrafficRecordFile.read(folder);
    const ids = new Set(lines.filter((line) => line.kind === "request" && line.url === stream).map((line) => line.id));
    return lines.filter((line) => line.kind === "response" && ids.has(line.id));
  };
  await Poll.until("response lines of the two requests", async () => ((await responses()).length === 2 ? true : undefined));
  await harness.quit();

  // Then the traffic file has the tree of each message of the first response, and the trees of the frames of the second response that came
  assert.deepEqual(
    (await responses()).map(({ contentType, errorText, bytes, truncated, protobuf }) => ({ contentType, errorText, bytes, truncated, protobuf })),
    [
      {
        contentType: "application/connect+proto",
        errorText: undefined,
        bytes: body.length,
        truncated: undefined,
        protobuf: [{ "1": "Once" }, { "1": " upon a time" }, { unread: "frame flag 2", bytes: 2 }],
      },
      {
        contentType: "application/connect+proto",
        errorText: "net::ERR_ABORTED",
        bytes: abortedBody.length,
        truncated: undefined,
        protobuf: [{ "1": "Hello" }, { unread: "frame not complete", bytes: cutFrame.length }],
      },
    ],
  );
  assert.deepEqual(harness.errors, []);
});

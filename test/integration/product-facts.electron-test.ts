import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProductResponse } from "../../src/lucidio-app/capture/product-request.ts";
import { Poll } from "../fixtures/poll.ts";
import { ProductPageHarness } from "../fixtures/product-page-harness.ts";
import { FakeSignIn } from "../fixtures/signed-in-requests-harness.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";
import { TestWebProduct } from "../fixtures/test-web-product.ts";
import { TrafficRecordFile } from "../fixtures/traffic-record-file.ts";

// The capture and the traffic recorder use the facts that a product declares
// (plan of more AI products, rule 2, ticket T03). The test product has the ID
// claude-webapp, because the contract has no other ID, and none of its other
// facts is a fact of ChatGPT. A failed check shows header names, and no header value.

/** The test product, with the ID claude-webapp. */
function testProduct(): TestWebProduct {
  return new TestWebProduct("claude-webapp", "Test product", "https://test-product.example/");
}

/** The result with no time. */
function withoutTime(result: ProductResponse): object {
  const { time: _time, ...rest } = result;
  return rest;
}

/** Whether the request line and the response line of the request to this address have a body. */
function bodiesOf(file: TrafficRecordFile, url: URL): { request: boolean; response: boolean } | undefined {
  const request = file.lines.find((line) => line.kind === "request" && line.url === url.href);
  const response = file.lines.find((line) => line.kind === "response" && line.id === request?.id);
  return response === undefined || request === undefined ? undefined : { request: "body" in request, response: "body" in response };
}

test("The capture uses the facts that a product declares: each line has the ID of the test product, and the own request has the sign-in headers of the test product", async (t) => {
  // Given a test product with its own ID, API path, sign-in header names and own request path
  const product = testProduct();
  const harness = await ProductPageHarness.capture(t, product);
  const signIn = new FakeSignIn(TestWebProduct.signInHeaders);
  // The page also sends the sign-in headers of ChatGPT, with other values. The own request must not have them.
  const chatGptSignIn = new FakeSignIn();

  // When the page of the test product sends a prompt
  await harness.post(TestWebProduct.promptPath, { ...chatGptSignIn.headers(), ...signIn.headers() }, "Hello");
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

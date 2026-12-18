import assert from "node:assert/strict";
import { test } from "node:test";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import { ChatGptReader } from "../../src/lucidio-app/capture/chatgpt/chatgpt-reader.ts";
import { ClaudeReader } from "../../src/lucidio-app/capture/claude/claude-reader.ts";
import { LaunchSettings } from "../../src/lucidio-app/shell/launch-settings.ts";
import { ProductCatalog } from "../../src/lucidio-app/shell/product-catalog.ts";
import { FakeProductRequests } from "../fixtures/fake-product-requests.ts";
import { RecordingRecordSink } from "../fixtures/recording-record-sink.ts";
import { TestWebProduct } from "../fixtures/test-web-product.ts";

// The catalog of the AI products (plan of more AI products, "The product
// catalog" and rules 1 and 3): it lists the products, in the order of the
// bar. A packaged app offers the released products. A development build
// defaults to the full catalog. The tests of the settings with the catalog of the app
// compare the start page of Claude only as a value: no test opens it.

/** The scenario of ticket T25: Given the catalog of the release, When a packaged app asks for its products, Then the products are ChatGPT and Claude, in this order. */
const scenario = "The packaged app offers ChatGPT and Claude";

/** The ID and the address of each product that the app offers with the catalog of the app, in their order. */
function offeredByTheApp(isPackaged: boolean, environment: Readonly<Record<string, string>>): [string, string][] {
  return LaunchSettings.read(isPackaged, environment, [], ProductCatalog.ofTheApp()).products.map(({ product, address }) => [product.id, address.href]);
}

test("the catalog of the app gives ChatGPT and then Claude, with their IDs, names and start pages", () => {
  const { products } = ProductCatalog.ofTheApp();

  assert.deepEqual(
    products.map(({ id, name, startPage }) => ({ id, name, startPage: startPage.href })),
    [
      { id: "chatgpt-webapp", name: "ChatGPT", startPage: "https://chatgpt.com/" },
      { id: "claude-webapp", name: "Claude", startPage: "https://claude.ai/" },
    ],
  );
});

test(`${scenario}: in the catalog of the app, ChatGPT and Claude are released, in this order`, () => {
  assert.deepEqual(
    ProductCatalog.ofTheApp().released.map((product) => product.id),
    ["chatgpt-webapp", "claude-webapp"],
  );
});

test("the released products of a catalog are its products with the availability released, in the order of the catalog", () => {
  const first = new TestWebProduct("chatgpt-webapp", "ChatGPT", "https://chatgpt.example/");
  const second = new TestWebProduct("claude-webapp", "Claude", "https://claude.example/");
  const inDevelopment = new TestWebProduct("claude-webapp", "Claude", "https://claude.example/", "development");

  assert.deepEqual(new ProductCatalog([second, first]).released, [second, first]);
  assert.deepEqual(new ProductCatalog([inDevelopment, first]).released, [first]);
  assert.deepEqual(new ProductCatalog([inDevelopment]).released, []);
});

test(`${scenario}: with the catalog of the app, a packaged app offers ChatGPT and then Claude, at their start pages, also when LUCIDIO_PRODUCTS names only Claude`, () => {
  const environments: Readonly<Record<string, string>>[] = [{}, { LUCIDIO_PRODUCTS: "claude-webapp", LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP: "http://127.0.0.1:8081/" }];
  for (const environment of environments) {
    assert.deepEqual(offeredByTheApp(true, environment), [
      ["chatgpt-webapp", "https://chatgpt.com/"],
      ["claude-webapp", "https://claude.ai/"],
    ]);
  }
});

test("a development build offers ChatGPT and Claude by default at their start pages", () => {
  assert.deepEqual(offeredByTheApp(false, {}), [
    ["chatgpt-webapp", "https://chatgpt.com/"],
    ["claude-webapp", "https://claude.ai/"],
  ]);
});

test("with the catalog of the app, a development build offers Claude when LUCIDIO_PRODUCTS names it, at the address of LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP", () => {
  assert.deepEqual(offeredByTheApp(false, { LUCIDIO_PRODUCTS: "claude-webapp", LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP: "http://127.0.0.1:8081/" }), [
    ["claude-webapp", "http://127.0.0.1:8081/"],
  ]);
});

test("with the catalog of the app and the traffic recorder, a development build that offers ChatGPT and Claude does not start, and one that offers only Claude starts", () => {
  const addresses = { LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP: "http://127.0.0.1:8080/", LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP: "http://127.0.0.1:8081/" };
  const recording = { ...addresses, LUCIDIO_TRAFFIC_RECORD: "/tmp/lucidio-traffic" };

  assert.throws(() => offeredByTheApp(false, { ...recording, LUCIDIO_PRODUCTS: "chatgpt-webapp,claude-webapp" }), /LUCIDIO_TRAFFIC_RECORD/);
  assert.deepEqual(offeredByTheApp(false, { ...recording, LUCIDIO_PRODUCTS: "claude-webapp" }), [["claude-webapp", "http://127.0.0.1:8081/"]]);
});

test("ChatGPT in the catalog makes a reader of ChatGPT that reads the requests to the address that it gets, and writes to the sink", () => {
  const sink = new RecordingRecordSink();
  const chatGpt = ProductCatalog.ofTheApp().find("chatgpt-webapp");

  const reader = chatGpt?.reader(new URL("http://127.0.0.1:8080/"), sink, new RecordSequence(), new FakeProductRequests(), () => undefined);

  assert.ok(reader instanceof ChatGptReader);
  assert.deepEqual(reader.reads("POST", "http://127.0.0.1:8080/backend-api/f/conversation"), { requestBody: true, responseBody: true });
  assert.equal(reader.reads("POST", "https://chatgpt.com/backend-api/f/conversation"), undefined);
  reader.captureStopped("2026-12-10T10:00:00.000Z", "crash");
  assert.deepEqual(
    sink.records.map(({ type, product, seq }) => ({ type, product, seq })),
    [{ type: "gap", product: "chatgpt-webapp", seq: 1 }],
  );
});

test("Claude in the catalog makes a reader of Claude that names the POST requests to the address that it gets, not to the start page, and takes its seq from the counter that it gets", () => {
  const sink = new RecordingRecordSink();
  const sequence = new RecordSequence();
  // The event log took the first seq, so the first line of the reader has seq 2.
  sequence.next();
  const claude = ProductCatalog.ofTheApp().find("claude-webapp");
  const address = new URL("http://127.0.0.1:8081/");

  const reader = claude?.reader(address, sink, sequence, new FakeProductRequests(), () => undefined);

  assert.ok(claude !== undefined && reader instanceof ClaudeReader);
  assert.deepEqual(reader.reads("POST", new URL("/api/stream", address).href), { requestBody: false, responseBody: false });
  assert.equal(reader.reads("POST", new URL("/api/stream", claude.startPage).href), undefined);
  reader.captureStopped("2026-12-10T10:00:00.000Z", "enable");
  assert.deepEqual(
    sink.records.map((record) => [record.type, record.product, record.seq]),
    [["gap", "claude-webapp", 2]],
  );
});

test("each ID is in the catalog of the app one time", () => {
  const ids = ProductCatalog.ofTheApp().products.map((product) => product.id);

  assert.deepEqual(ids, [...new Set(ids)]);
});

test("a catalog with one ID two times cannot exist", () => {
  const chatGpt = new TestWebProduct("chatgpt-webapp", "ChatGPT", "https://chatgpt.example/");
  const other = new TestWebProduct("chatgpt-webapp", "Other", "https://other.example/");

  assert.throws(() => new ProductCatalog([chatGpt, other]), /chatgpt-webapp/);
});

test("the catalog finds a product by its ID, and gives nothing for an ID that it does not have", () => {
  const chatGpt = new TestWebProduct("chatgpt-webapp", "ChatGPT", "https://chatgpt.example/");
  const claude = new TestWebProduct("claude-webapp", "Claude", "https://claude.example/");
  const catalog = new ProductCatalog([chatGpt, claude]);

  assert.equal(catalog.find("claude-webapp"), claude);
  assert.equal(catalog.find("chatgpt-webapp"), chatGpt);
  for (const id of ["other-webapp", "chatgpt", "CHATGPT-WEBAPP", ""]) assert.equal(catalog.find(id), undefined, id);
  assert.deepEqual(catalog.products, [chatGpt, claude]);
});

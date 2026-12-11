import assert from "node:assert/strict";
import { test } from "node:test";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import { ChatGptReader } from "../../src/lucidio-app/capture/chatgpt/chatgpt-reader.ts";
import { ProductCatalog } from "../../src/lucidio-app/shell/product-catalog.ts";
import { FakeProductRequests } from "../fixtures/fake-product-requests.ts";
import { RecordingRecordSink } from "../fixtures/recording-record-sink.ts";
import { TestWebProduct } from "../fixtures/test-web-product.ts";

// The catalog of the AI products (plan of more AI products, "The product
// catalog" and rule 1): it lists the products, in the order of the bar.

test("the catalog of the app gives ChatGPT, with the ID chatgpt-webapp, the name ChatGPT and the start page https://chatgpt.com/", () => {
  const { products } = ProductCatalog.ofTheApp();

  assert.deepEqual(
    products.map(({ id, name, startPage }) => ({ id, name, startPage: startPage.href })),
    [{ id: "chatgpt-webapp", name: "ChatGPT", startPage: "https://chatgpt.com/" }],
  );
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

import assert from "node:assert/strict";
import { test } from "node:test";
import { LinkMessages, type LaptopMessage, type RelayMessage } from "../../src/test-relay/link/link-messages.ts";

const request: RelayMessage = {
  type: "request",
  id: 7,
  httpMethod: "POST",
  path: "/mcp",
  headerNames: ["content-type", "accept", "mcp-protocol-version"],
  body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}',
};
const timing: RelayMessage = { type: "timing", id: 7, relayIn: "2026-12-06T14:05:20.100Z", relayOut: "2026-12-06T14:05:20.112Z", relayMs: 12.345 };
const reply: LaptopMessage = { type: "reply", id: 7, status: 200, contentType: "application/json", body: '{"jsonrpc":"2.0","id":1,"result":{}}' };

test("each message goes on the link as JSON text, and the other side reads the same message", () => {
  for (const message of [request, timing, { type: "linked" } as const]) assert.deepEqual(LinkMessages.fromRelay(LinkMessages.text(message)), message);
  for (const message of [reply, { type: "hello", key: "a test link key that has 32 characters" } as const]) {
    assert.deepEqual(LinkMessages.fromLaptop(LinkMessages.text(message)), message);
  }
});

test("a reply with no body has no media type", () => {
  const empty: LaptopMessage = { type: "reply", id: 8, status: 202, body: "" };

  assert.equal(LinkMessages.text(empty), '{"type":"reply","id":8,"status":202,"body":""}');
  assert.deepEqual(LinkMessages.fromLaptop(LinkMessages.text(empty)), empty);
});

test("a text that is not JSON, not an object, or a message of the other side is not a message", () => {
  for (const text of ["", "hello", "[]", "null", '"request"', "{}", '{"type":"unknown"}']) {
    assert.equal(LinkMessages.fromRelay(text), undefined, text);
    assert.equal(LinkMessages.fromLaptop(text), undefined, text);
  }
  assert.equal(LinkMessages.fromLaptop(LinkMessages.text(request)), undefined);
  assert.equal(LinkMessages.fromRelay(LinkMessages.text(reply)), undefined);
});

test("a request needs a request number, a method, a path, header names and a body as text", () => {
  for (const change of [
    { id: 0 },
    { id: -1 },
    { id: 1.5 },
    { id: "7" },
    { httpMethod: "" },
    { httpMethod: 1 },
    { path: "mcp" },
    { path: undefined },
    { headerNames: "content-type" },
    { headerNames: ["content-type", 1] },
    { body: undefined },
    { body: {} },
  ]) {
    assert.equal(LinkMessages.fromRelay(JSON.stringify({ ...request, ...change })), undefined, JSON.stringify(change));
  }
});

test("a timing needs a request number, two times and a duration of zero or more", () => {
  for (const change of [{ id: 0 }, { relayIn: 1 }, { relayOut: undefined }, { relayMs: -1 }, { relayMs: "12" }, { relayMs: undefined }]) {
    assert.equal(LinkMessages.fromRelay(JSON.stringify({ ...timing, ...change })), undefined, JSON.stringify(change));
  }
});

test("a reply needs a request number, a final HTTP status, a body as text, and a media type with no control character", () => {
  for (const change of [
    { id: 0 },
    { status: 99 },
    { status: 101 },
    { status: 600 },
    { status: 200.5 },
    { status: "200" },
    { contentType: 1 },
    { contentType: "" },
    { contentType: "application/json\r\nset-cookie: a=b" },
    { body: undefined },
  ]) {
    assert.equal(LinkMessages.fromLaptop(JSON.stringify({ ...reply, ...change })), undefined, JSON.stringify(change));
  }
});

test("a hello needs the key as text", () => {
  for (const key of [undefined, 1, null]) assert.equal(LinkMessages.fromLaptop(JSON.stringify({ type: "hello", key })), undefined);
});

test("the link is at /link, and the relay refuses a link with the close code 1008", () => {
  assert.equal(LinkMessages.path, "/link");
  assert.equal(LinkMessages.refusedCode, 1008);
});

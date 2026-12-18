import assert from "node:assert/strict";
import { test } from "node:test";
import { ClaudeProduct } from "../../src/lucidio-app/capture/claude/claude-product.ts";
import type { WebProduct } from "../../src/lucidio-app/capture/web-product.ts";
import { ZlibMessageCompression } from "../../src/lucidio-app/shell/message-compression.ts";

// The declaration of Claude (plan of more AI products, "The product catalog",
// rules 2 and 3, and tickets T07 and T25). The test only compares the value
// of the start page: no test opens the real Claude.

test("the declaration of Claude has the ID claude-webapp, the name Claude, the start page https://claude.ai/ and the partition persist:claude", () => {
  const { id, name, startPage, partition } = new ClaudeProduct(new ZlibMessageCompression());

  assert.deepEqual({ id, name, startPage: startPage.href, partition }, { id: "claude-webapp", name: "Claude", startPage: "https://claude.ai/", partition: "persist:claude" });
});

test("The packaged app offers ChatGPT and Claude: Claude is a released product, with no own requests", () => {
  const claude = new ClaudeProduct(new ZlibMessageCompression());
  const product: WebProduct = claude;

  assert.equal(claude.availability, "released");
  assert.equal(product.ownRequests, undefined);
  assert.equal("ownRequests" in product, false);
});

test("the sign-in hosts of Claude are the hosts of the Google sign-in", () => {
  assert.deepEqual(new ClaudeProduct(new ZlibMessageCompression()).signInHosts, ["accounts.google.com", "accounts.youtube.com"]);
});

test("Claude lists the seven paths whose bodies the traffic recorder reads, with the form of each body, and no other path, and the recorder leaves out 2.15.4 of the PerformAction request", () => {
  const rpc = "/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService";

  // The account request (fact F7) is not in the list: its response has the name of the account.
  // 2.15.4 of a prompt has all the text of a file or of a pasted text (ticket ER01).
  assert.deepEqual(new ClaudeProduct(new ZlibMessageCompression()).recordingRules, {
    pathsWithNoBody: [],
    pathsWithBody: [
      { path: `${rpc}/PerformAction`, requestBody: "protobuf", responseBody: "protobuf", requestFieldsLeftOut: ["2.15.4"] },
      { path: `${rpc}/StreamTimeline`, requestBody: "protobuf", responseBody: "protobuf" },
      { path: `${rpc}/GetNewConversationDefaults`, requestBody: "protobuf", responseBody: "protobuf" },
      { path: `${rpc}/ReadConversation`, requestBody: "protobuf", responseBody: "protobuf" },
      { path: "/api/*/upload", responseBody: "text" },
      { path: "/api/organizations/*/model_selector_state/chat", requestBody: "text", responseBody: "text" },
      { path: "/api/auth/logout", requestBody: "text", responseBody: "text" },
    ],
  });
});

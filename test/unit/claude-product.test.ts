import assert from "node:assert/strict";
import { test } from "node:test";
import { ClaudeProduct } from "../../src/lucidio-app/capture/claude/claude-product.ts";
import type { WebProduct } from "../../src/lucidio-app/capture/web-product.ts";

// The declaration of Claude (plan of more AI products, "The product catalog",
// rules 2 and 3, and ticket T07). The test only compares the value of the
// start page: no test opens the real Claude.

test("the declaration of Claude has the ID claude-webapp, the name Claude, the start page https://claude.ai/ and the partition persist:claude", () => {
  const { id, name, startPage, partition } = new ClaudeProduct();

  assert.deepEqual({ id, name, startPage: startPage.href, partition }, { id: "claude-webapp", name: "Claude", startPage: "https://claude.ai/", partition: "persist:claude" });
});

test("Claude is a product of a development build, with no own requests", () => {
  const claude = new ClaudeProduct();
  const product: WebProduct = claude;

  assert.equal(claude.availability, "development");
  assert.equal(product.ownRequests, undefined);
  assert.equal("ownRequests" in product, false);
});

test("the sign-in hosts of Claude are the hosts of the Google sign-in, and its recording rules have no path", () => {
  const { signInHosts, recordingRules } = new ClaudeProduct();

  assert.deepEqual({ signInHosts, recordingRules }, { signInHosts: ["accounts.google.com", "accounts.youtube.com"], recordingRules: { pathsWithNoBody: [] } });
});

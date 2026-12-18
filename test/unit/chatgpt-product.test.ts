import assert from "node:assert/strict";
import { test } from "node:test";
import { ChatGptProduct } from "../../src/lucidio-app/capture/chatgpt/chatgpt-product.ts";

// The declaration of ChatGPT (plan of more AI products, "The product catalog"
// and rule 2). It has the values that the shell and the traffic recorder had
// in their code before ticket T03.

test("the declaration of ChatGPT has the values of today: the sign-in hosts, the partition, the own requests and the path with no body", () => {
  const { signInHosts, partition, ownRequests, recordingRules } = new ChatGptProduct();

  assert.deepEqual(
    { signInHosts, partition, ownRequests, recordingRules },
    {
      signInHosts: ["auth.openai.com", "accounts.google.com", "accounts.youtube.com"],
      // The partition of today, so that the employee keeps the sign-in.
      partition: "persist:chatgpt",
      ownRequests: {
        apiPath: "/backend-api/",
        paths: ["/backend-api/flora/subagent/thread/turns"],
        accountCheckPath: "/backend-api/me",
        tokenHeader: "authorization",
        signInHeaders: ["chatgpt-account-id"],
        signInHeaderStarts: ["oai-"],
      },
      recordingRules: { pathsWithNoBody: ["/api/auth/session"] },
    },
  );
});

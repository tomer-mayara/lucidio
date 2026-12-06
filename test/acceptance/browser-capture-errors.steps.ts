import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Given, Then } from "@cucumber/cucumber";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

/** The state of a scenario in a conversation: the conversation that the start page continues. */
interface ConversationWorld extends BrowserCaptureWorld {
  /** The ID of the conversation that the start page continues. */
  conversationId?: string;
}

/** The HTTP status of a request that the AI product refuses because the sign-in has expired. */
const signInExpired = 401;
/** The form of an error text of the network stack of the browser, for example `net::ERR_CONNECTION_RESET`. */
const browserErrorText = /^net::ERR_[A-Z0-9_]+$/;
/** The browser's error text when the page aborts a request. The page's own abort is never an error. */
const pageAbortText = "net::ERR_ABORTED";

Given("the employee is in a conversation", async function (this: ConversationWorld) {
  this.conversationId = randomUUID();
  await this.start({ conversationId: this.conversationId });
});

Given("the AI product refuses the request because the sign-in has expired", function (this: ConversationWorld) {
  this.runningSite.refusePrompts(signInExpired);
});

Given("the AI product drops the connection", function (this: ConversationWorld) {
  this.runningSite.dropPrompts();
});

Then("the error line has the HTTP status {int}", function (this: ConversationWorld, status: number) {
  const { httpStatus, detail } = this.foundLine("error");
  assert.deepEqual({ httpStatus, detail }, { httpStatus: status, detail: undefined });
});

// The test site only drops the connection. Thus only the browser can give this text.
Then("the error line has the browser's error text", function (this: ConversationWorld) {
  const { detail, httpStatus } = this.foundLine("error");
  assert.ok(typeof detail === "string", "The error line has no detail");
  assert.match(detail, browserErrorText);
  assert.notEqual(detail, pageAbortText, "The detail is the error text of the page's own abort");
  assert.equal(httpStatus, undefined, "The error line has an HTTP status");
});

// The endpoint has the method, the origin and the path of the request, with no query.
Then("the error line names the request of the prompt", function (this: ConversationWorld) {
  assert.equal(this.foundLine("error").endpoint, `POST ${this.runningSite.url.origin}${ChatBackend.conversationPath}`);
});

Then("both lines have the thread ID of the conversation", function (this: ConversationWorld) {
  const { conversationId } = this;
  assert.ok(conversationId !== undefined, "No step before started a conversation");
  for (const line of this.foundPair()) assert.equal(line.threadId, conversationId, `The ${line.type} line has another thread ID`);
});

import { randomUUID } from "node:crypto";
import { Given } from "@cucumber/cucumber";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

/** The HTTP status of a request that the AI product refuses because the sign-in has expired. */
const signInExpired = 401;

Given("the employee is in a conversation", async function (this: BrowserCaptureWorld) {
  await this.start({ conversationId: randomUUID() });
});

Given("the AI product refuses the request because the sign-in has expired", function (this: BrowserCaptureWorld) {
  this.runningSite.refusePrompts(signInExpired);
});

Given("the AI product drops the connection", function (this: BrowserCaptureWorld) {
  this.runningSite.dropPrompts();
});

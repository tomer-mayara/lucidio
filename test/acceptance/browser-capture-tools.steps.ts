import assert from "node:assert/strict";
import { Given, Then, When } from "@cucumber/cucumber";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

/** The state of a scenario with a tool call: the tool use that the AI product sends before its next answer. */
interface ToolCallWorld extends BrowserCaptureWorld {
  /** The tool that the AI product calls before its next answer. */
  calledTool?: string;
  /** The output that the tool gives to the AI product. */
  toolOutput?: string;
}

Given("the employee sent the prompt {string} with web search on", async function (this: ToolCallWorld, prompt: string) {
  await this.sendPrompt(prompt, true);
});

// The AI product sends the tool call, the tool response and the answer in one answer stream, in the step that answers.
When("the AI product calls the tool {string}", function (this: ToolCallWorld, tool: string) {
  this.calledTool = tool;
});

When("the tool responds {string} with a citation of {string}", function (this: ToolCallWorld, output: string, reference: string) {
  this.toolOutput = `${output} ${ChatBackend.citation(reference)}`;
});

When(
  "the AI product thinks, and then answers {string} with a citation of {string}",
  async function (this: ToolCallWorld, answer: string, reference: string) {
    const { calledTool: tool, toolOutput: output } = this;
    assert.ok(tool !== undefined && output !== undefined, "No step before gave the tool call and the tool response");
    await this.answer(`${answer} ${ChatBackend.citation(reference)}`, { tool: { tool, output } });
  },
);

Then("the tool-call line names the tool {string}", function (this: ToolCallWorld, tool: string) {
  assert.equal(this.foundLine("tool-call").tool, tool);
});

Then("the tool-call line has the input {string}", function (this: ToolCallWorld, input: string) {
  assert.equal(this.foundLine("tool-call").input, input);
});

Then("the tool-response line names the tool {string}", function (this: ToolCallWorld, tool: string) {
  assert.equal(this.foundLine("tool-response").tool, tool);
});

Then("the tool-response line has the output {string}", function (this: ToolCallWorld, output: string) {
  assert.equal(this.foundLine("tool-response").output, output);
});

import assert from "node:assert/strict";
import { Then, When } from "@cucumber/cucumber";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

/** The state of a scenario with a scratch pad: what the AI product shows before its next answer. */
interface ScratchPadWorld extends BrowserCaptureWorld {
  /** The note that the AI product shows before the work. */
  note?: string;
  /** The final summary of the thought that the AI product shows. */
  thought?: string;
  /** The summary of a thought after `thought` that a later patch hides. */
  hiddenThought?: string;
}

// The AI product sends the scratch pad and the answer in one answer stream, in the step that answers.
When("the AI product shows the note {string}", function (this: ScratchPadWorld, note: string) {
  this.note = note;
});

When("the AI product shows the finished thought {string}", function (this: ScratchPadWorld, thought: string) {
  this.thought = thought;
});

When("the AI product sends the thought {string}, and a later patch hides it", function (this: ScratchPadWorld, thought: string) {
  this.hiddenThought = thought;
});

When(
  "the AI product answers {string}, and shows the recap {string}",
  async function (this: ScratchPadWorld, answer: string, recap: string) {
    const { note, thought, hiddenThought } = this;
    assert.ok(note !== undefined && thought !== undefined, "No step before gave the note and the thought");
    await this.answer(answer, { scratchPad: { note, thought, recap, ...(hiddenThought === undefined ? {} : { hiddenThought }) } });
  },
);

Then(
  "the event log has a prompt line, three thinking lines and a response line, in this order",
  async function (this: ScratchPadWorld) {
    this.lines = await this.runningApp.eventLog.waitForTypes(["prompt", "thinking", "thinking", "thinking", "response"]);
  },
);

// The thinking line that the last "the event log has" step found. The step also looks at all thinking lines of the log, so
// that a second thinking line fails the step.
Then("the thinking line has the kind {string} and the text {string}", async function (this: BrowserCaptureWorld, kind: string, text: string) {
  const thinking = this.foundLine("thinking");
  assert.deepEqual([thinking.kind, thinking.text], [kind, text]);
  const lines = (await this.runningApp.eventLog.lines()).filter((line) => line.type === "thinking");
  assert.equal(lines.length, 1, `The event log has ${lines.length} thinking lines, not one`);
});

// All thinking lines of the log, so that a line with a draft of the thought, or a second line of an entry, fails the step.
Then(
  "the thinking lines have the kinds note, thought and recap, with the texts {string}, {string} and {string}",
  async function (this: ScratchPadWorld, note: string, thought: string, recap: string) {
    const lines = await this.runningApp.eventLog.lines();
    assert.deepEqual(
      lines.filter((line) => line.type === "thinking").map((line) => [line.kind, line.text]),
      [
        ["note", note],
        ["thought", thought],
        ["recap", recap],
      ],
    );
  },
);

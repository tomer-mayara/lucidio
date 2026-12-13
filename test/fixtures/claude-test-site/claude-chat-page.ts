import type { Page } from "playwright";
import { ClaudeFixtures } from "../claude/claude-fixtures.ts";

/**
 * The chat part of the start page of the test Claude (plan of more AI
 * products, ticket T14). It acts as the page of Claude, in the form of the
 * fixtures of Claude (see the README in test/fixtures/claude/):
 *
 * - When the employee selects a model, the page sends
 *   `PATCH /api/organizations/<org>/model_selector_state/chat` with the
 *   model in a JSON body, as in model-selector-state.request.json. When the
 *   response comes, the page shows `modelSavedText()`.
 * - The page sends each prompt as two actions of `PerformAction`, each a
 *   protobuf message. First the settings of the draft (field 15), as in
 *   draft-settings.request.message.json. Then the prompt (field 2), as in
 *   prompt-new-conversation.request.message.json for the first prompt of a
 *   new conversation, and as in prompt-next.request.message.json for the
 *   next prompt. Only the first prompt and the settings before it have the
 *   model. A prompt with an empty text has no field 2.3: a prompt request
 *   with no text (ticket T19). When the response of the prompt comes, the
 *   page shows `promptSentText()`, or `noTextSentText` for a prompt with no
 *   text. When an action fails, with an HTTP error or with no
 *   response, the page shows `promptFailedText()` (ticket T18). The page does
 *   not send the prompt again.
 * - The page makes the conversation ID and the IDs of the two messages of
 *   each prompt with `crypto.randomUUID()`. The ID of the page and the 32
 *   bytes of `1.15` are the fake values of the fixtures.
 * - The page starts with no conversation. Its first prompt starts a new
 *   conversation, and each next prompt goes to the same conversation.
 *
 * The page does not open the answer stream: the reader of T14 does not read
 * it (ticket T15).
 */
export class ClaudeChatPage {
  /** The label of the model selector. */
  static readonly modelLabel = "Model";
  /** The models that the employee can select. The first one is the default. The scenarios use "claude-a" and "claude-b". */
  static readonly models = ["claude-default", "claude-a", "claude-b"] as const;
  /** The label of the prompt box. */
  static readonly promptLabel = "Prompt";
  /** The name of the button that sends the prompt. */
  static readonly sendButton = "Send";

  /** The text that the page shows when the test Claude saved the model that the employee selected. */
  static modelSavedText(model: string): string {
    return `The model is ${model}.`;
  }

  /** The text that the page shows when the test Claude answered the request of a prompt with no text. */
  static readonly noTextSentText = "Sent a prompt with no text.";

  /** The text that the page shows when the test Claude answered the request of the prompt `text`. */
  static promptSentText(text: string): string {
    return `Sent: ${text}`;
  }

  /** The text that the page shows when the request of the prompt `text` failed. */
  static promptFailedText(text: string): string {
    return `Failed: ${text}`;
  }

  /** The employee selects `model` on the page. Resolves when the test Claude saved it. */
  static async selectModel(page: Page, model: string): Promise<void> {
    await page.getByLabel(ClaudeChatPage.modelLabel).selectOption(model);
    await page.getByText(ClaudeChatPage.modelSavedText(model), { exact: true }).waitFor();
  }

  /** The employee sends the prompt `text` on the page. Resolves when the test Claude answered the request of the prompt. */
  static async sendPrompt(page: Page, text: string): Promise<void> {
    await ClaudeChatPage.submit(page, text);
    await page.getByText(ClaudeChatPage.promptSentText(text), { exact: true }).waitFor();
  }

  /** The page sends a prompt request with no text (no field 2.3). Resolves when the test Claude answered the request of the prompt. */
  static async sendPromptWithNoText(page: Page): Promise<void> {
    await ClaudeChatPage.submit(page, "");
    await page.getByText(ClaudeChatPage.noTextSentText, { exact: true }).waitFor();
  }

  /** The employee sends the prompt `text` on the page. Resolves when the page shows that the request of the prompt failed. */
  static async sendFailedPrompt(page: Page, text: string): Promise<void> {
    await ClaudeChatPage.submit(page, text);
    await page.getByText(ClaudeChatPage.promptFailedText(text), { exact: true }).waitFor();
  }

  /** The HTML of the chat, with its script. The page sends the actions to `performActionPath`, and the model to `modelPath`. */
  static html(performActionPath: string, modelPath: string): string {
    const options = ClaudeChatPage.models.map((model) => `<option>${model}</option>`).join("");
    return (
      `<form id="composer">` +
      `<label>${ClaudeChatPage.modelLabel} <select name="model">${options}</select></label>` +
      `<label>${ClaudeChatPage.promptLabel} <textarea name="prompt"></textarea></label>` +
      `<button>${ClaudeChatPage.sendButton}</button>` +
      `</form>` +
      `<p id="model-state"></p><p id="chat-state"></p>` +
      `<script>${ClaudeChatPage.script(performActionPath, modelPath)}</script>`
    );
  }

  /** Types the prompt `text` and presses the send button. */
  private static async submit(page: Page, text: string): Promise<void> {
    await page.getByLabel(ClaudeChatPage.promptLabel).fill(text);
    // The start page also has the button "Send a request" of ticket T07.
    await page.getByRole("button", { name: ClaudeChatPage.sendButton, exact: true }).click();
  }

  private static script(performActionPath: string, modelPath: string): string {
    const settings = {
      performActionPath,
      modelPath,
      modelSaved: ClaudeChatPage.modelSavedText("MODEL"),
      promptSent: ClaudeChatPage.promptSentText("TEXT"),
      noTextSent: ClaudeChatPage.noTextSentText,
      promptFailed: ClaudeChatPage.promptFailedText("TEXT"),
      // The page changes the fields of the conversation, of the messages, of the text and of the model in these trees.
      draft: ClaudeFixtures.tree("draft-settings.request.message.json"),
      firstPrompt: ClaudeFixtures.tree("prompt-new-conversation.request.message.json"),
      nextPrompt: ClaudeFixtures.tree("prompt-next.request.message.json"),
    };
    return `"use strict";
const settings = ${JSON.stringify(settings)};
const encoder = new TextEncoder();
// conversationId: undefined until the first prompt. counter: the counter of the page in 1.1.2 of each prompt.
const chat = { conversationId: undefined, counter: 0 };

document.querySelector("select[name=model]").addEventListener("change", async (event) => {
  const model = event.currentTarget.value;
  const state = document.getElementById("model-state");
  state.textContent = "";
  await fetch(settings.modelPath, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ model }) });
  state.textContent = settings.modelSaved.replace("MODEL", model);
});

document.getElementById("composer").addEventListener("submit", (event) => {
  event.preventDefault();
  const fields = event.currentTarget.elements;
  send(fields.model.value, fields.prompt.value);
});

async function send(model, text) {
  const state = document.getElementById("chat-state");
  state.textContent = "";
  const first = chat.conversationId === undefined;
  if (first) chat.conversationId = crypto.randomUUID();
  chat.counter += 1;
  const draft = structuredClone(settings.draft);
  draft[1][2] = chat.conversationId;
  if (first) draft[15][1][7][2] = model;
  else for (const field of [7, 8, 21]) delete draft[15][1][field];
  const prompt = structuredClone(first ? settings.firstPrompt : settings.nextPrompt);
  prompt[1][1][2] = chat.counter;
  prompt[1][2] = chat.conversationId;
  Object.assign(prompt[2], { 1: crypto.randomUUID(), 2: crypto.randomUUID(), 3: text });
  if (text === "") delete prompt[2][3];
  if (first) prompt[2][7][2] = model;
  try {
    await performAction(draft);
    await performAction(prompt);
    state.textContent = text === "" ? settings.noTextSent : settings.promptSent.replace("TEXT", text);
  } catch {
    state.textContent = settings.promptFailed.replace("TEXT", text);
  }
}

// Rejects when the request gets an HTTP error, or no response.
async function performAction(tree) {
  const response = await fetch(settings.performActionPath, { method: "POST", headers: { "content-type": "application/proto" }, body: new Uint8Array(messageBytes(tree)) });
  if (!response.ok) throw new Error("The action failed.");
  await response.arrayBuffer();
}

// The bytes of a protobuf message from its tree, as test/fixtures/message-tree-bytes.ts makes them: a number is a
// varint, a text is UTF-8, { bytes: n } is n zero bytes, another object is a message, and a list has one field for
// each item.
function messageBytes(tree) {
  return Object.entries(tree).flatMap(([key, value]) => (Array.isArray(value) ? value : [value]).flatMap((item) => field(Number(key), item)));
}

function field(number, value) {
  if (typeof value === "number") return [...varint(number * 8), ...varint(value)];
  const bytes = typeof value === "string" ? [...encoder.encode(value)] : "bytes" in value ? new Array(value.bytes).fill(0) : messageBytes(value);
  return [...varint(number * 8 + 2), ...varint(bytes.length), ...bytes];
}

function varint(value) {
  const bytes = [];
  let rest = value;
  while (rest >= 0x80) {
    bytes.push((rest % 0x80) | 0x80);
    rest = Math.floor(rest / 0x80);
  }
  bytes.push(rest);
  return bytes;
}`;
  }
}

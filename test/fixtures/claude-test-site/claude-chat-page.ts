import type { Page } from "playwright";
import { ClaudeFixtures } from "../claude/claude-fixtures.ts";
import type { FilePayload } from "../test-file.ts";
import type { StoredConversation } from "./claude-conversation-streams.ts";

/** The paths to which the chat sends its requests. */
export interface ChatPaths {
  /** The path of each action on a conversation. */
  readonly performActionPath: string;
  /** The path of the answer stream of a conversation. */
  readonly streamPath: string;
  /** The path of the change of the model. */
  readonly modelPath: string;
  /** The path of the upload of a file. */
  readonly uploadPath: string;
}

/**
 * The chat part of the start page of the test Claude (plan of more AI
 * products, tickets T14, T15, T17, T22, T31, T37 and T38). It acts as the page of Claude, in
 * the form of the fixtures of Claude (see the README in
 * test/fixtures/claude/):
 *
 * - When the employee selects a model before the first prompt of a new
 *   conversation, the page sends
 *   `PATCH /api/organizations/<org>/model_selector_state/chat` with the model
 *   in a JSON body, as in model-selector-state.request.json. Inside a
 *   conversation, it sends the action of field 27 of `PerformAction`, as in
 *   model-change.request.message.json (ticket T31): the conversation ID in
 *   `1.2`, the model in `27.1.2`, and the counter of the page in `1.1.2`.
 *   When the response comes, the page shows `modelSavedText()`.
 * - The page sends each prompt as two actions of `PerformAction`, each a
 *   protobuf message. First the settings of the draft (field 15), as in
 *   draft-settings.request.message.json. Then the prompt (field 2), as in
 *   prompt-new-conversation.request.message.json for the first prompt of a
 *   new conversation, as in prompt-next.request.message.json for the next
 *   prompt, and as in prompt-reopened-conversation.request.message.json for
 *   a prompt in a conversation that the page opened from the list. Only the
 *   first prompt of a new conversation and the settings before it have the
 *   model. A prompt with an empty text has no field 2.3: a prompt request
 *   with no text (ticket T19). When the response of the prompt comes, the
 *   page shows `promptSentText()`, or `noTextSentText` for a prompt with no
 *   text. When an action fails, with an HTTP error or with no
 *   response, the page shows `promptFailedText()` (ticket T18). The page does
 *   not send the prompt again.
 * - When the employee attaches files, the page uploads each file at once
 *   (ticket T22): `POST /api/<org>/upload`, with the file in
 *   `multipart/form-data`. The response gives the file ID, as in
 *   upload.response.json. Then the page sends the action of field 15 that
 *   attaches the file to the draft, with the file ID in `15.1.4.1`, as in
 *   attach-file.request.message.json. When the response of that action
 *   comes, the page shows `fileAttachedText()`. The next prompt names each
 *   attached file in `2.4`, in the order of the attach actions, as in
 *   prompt-with-file.request.message.json: the file ID, the name, the size
 *   and the media type of the upload response, and the flag `2.63` (ticket
 *   T23). After that prompt, the draft has no file.
 * - The page keeps a file whose name ends with `.md` for the next prompt
 *   (ticket T38). It sends no upload request and no action of field 15 for
 *   that file. It starts to read the file when the employee selects it, and
 *   shows `fileAttachedText()` when the read ends. The next prompt has each
 *   such file in `2.15`, in the order in which the employee selected the
 *   files, as in prompt-with-two-files.request.message.json: the name, the
 *   size of the UTF-8 text in bytes, the media type and all the text, and
 *   the flag `2.63`. A prompt that the employee sends before the end of a
 *   read waits for it. Thus the file is in that prompt, and not in the next
 *   one. This is a rule of the test page only: the rule of the page of
 *   Claude is not known. Each other file goes to the upload path.
 * - The page keeps each text that the employee pastes into the prompt box
 *   for the next prompt, as a file with no name (ticket T42). It sends no
 *   upload request and no action of field 15 for it, and the text does not
 *   go into the prompt box. It shows `textPastedText()`. The next prompt has
 *   the text in `2.15`, in the order of the files that the page keeps, as in
 *   prompt-pasted-text.request.message.json: no name, the size of the UTF-8
 *   text in bytes, the word `txt` and all the text, and the flag `2.63`. The
 *   page of Claude did this with a text of more than 5,000 characters. The
 *   test page does it with each pasted text: that is a rule of the test page
 *   only.
 * - The page makes the conversation ID and the IDs of the two messages of
 *   each prompt with `crypto.randomUUID()`. The ID of the page, the 32 bytes
 *   of `1.15` and the position of a stream are the fake values of the
 *   fixtures.
 * - Before a prompt, the page opens the answer stream of its conversation,
 *   if the conversation has no open stream (ticket T15):
 *   `POST …/ConversationService/StreamTimeline`, with a frame as in
 *   stream-open.request.frame.json. When the page had a stream of the
 *   conversation before, the frame has a position, as in
 *   stream-resume.request.frame.json. The page reads the stream to its end,
 *   but does not show the answer. It shows the count of the events that it
 *   read from the event stream of the conversation that it shows:
 *   `streamEventsText()` (ticket T17). It does not count the frames of a
 *   response of the type `application/connect+proto`.
 * - When the employee clicks `stopButton`, the page sends the stop of the
 *   answer of the last prompt of the conversation that it shows (ticket
 *   T17): the action of field 3 of `PerformAction`, as in
 *   stop.request.message.json, with the conversation ID in `1.2`, the ID of
 *   the answer message of that prompt in `3.1`, and the ID of the page and
 *   the counter of the page in `1.1`. When the response comes, the page
 *   shows `stoppedText`.
 * - The page starts with no conversation. Its first prompt starts a new
 *   conversation, and each next prompt goes to the same conversation. An
 *   attached file before the first prompt gets the conversation ID of that
 *   prompt. The button `newConversationButton` starts a new conversation
 *   with the next prompt.
 * - The page lists each conversation: first the conversations of the test
 *   Claude before the page opens, and then each new conversation of the
 *   page, with the title `conversationTitle()`. When the employee opens a
 *   conversation of the list, the page aborts the stream of the conversation
 *   that it shows, and opens the stream of the other conversation, with no
 *   position, as in stream-from-list.request.frame.json (ticket T37). For a
 *   conversation with messages, the stream lists them and ends: the page
 *   waits for that end, and then opens the stream of the conversation with
 *   the position of the list, as in stream-after-list.request.frame.json.
 *   Then the page shows `conversationOpenText()`.
 * - The page can load at the address of a conversation of the test Claude,
 *   `/chat/<conversation ID>` (ticket T37). Then its first stream request
 *   has no position and no field 15, as in stream-reload.request.frame.json,
 *   and the response lists the messages. The page waits for its end, opens
 *   the stream with the position of the list, as in
 *   stream-after-reload.request.frame.json, and shows
 *   `conversationOpenText()`. At the start of the load, the page shows the
 *   address of the start page again, with `history.replaceState()`: the
 *   driver of the app finds the page of a product at its start address.
 *   This is a rule of the test page only.
 * - The positions of the streams are the fake positions of the samples.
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
  /** The label of the file input. */
  static readonly attachLabel = "Attach files";
  /** The name of the button that starts a new conversation. */
  static readonly newConversationButton = "New conversation";
  /** The text that the page shows when the employee started a new conversation. */
  static readonly newConversationText = "A new conversation.";
  /** The name of the button that stops the answer (ticket T17). */
  static readonly stopButton = "Stop";
  /** The text that the page shows when the test Claude answered the stop. */
  static readonly stoppedText = "Stopped.";

  /** The text that the page shows when it read `count` events from the stream of the conversation that it shows. */
  static streamEventsText(count: number): string {
    return `Stream events: ${count}`;
  }

  /** The title of the new conversation `number` of the page in the list: 1 for the first. */
  static conversationTitle(number: number): string {
    return `Conversation ${number}`;
  }

  /** The text that the page shows when it opened the conversation with the title `title`. */
  static conversationOpenText(title: string): string {
    return `Open: ${title}`;
  }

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

  /** The text that the page shows when the test Claude answered the action that attaches the file `name` to the draft. */
  static fileAttachedText(name: string): string {
    return `Attached: ${name}`;
  }

  /** The text that the page shows when the request of the prompt `text` failed. */
  static promptFailedText(text: string): string {
    return `Failed: ${text}`;
  }

  /** The text that the page shows when it keeps the pasted text `text` for the next prompt (ticket T42). */
  static textPastedText(text: string): string {
    return `Pasted: ${text}`;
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

  /** Resolves when the page has read `count` events from the stream of the conversation that it shows. */
  static async waitForStreamEvents(page: Page, count: number): Promise<void> {
    await page.getByText(ClaudeChatPage.streamEventsText(count), { exact: true }).waitFor();
  }

  /** The employee clicks the stop button: the page sends the stop of the last answer. Resolves when the test Claude answered the stop. */
  static async stop(page: Page): Promise<void> {
    await page.getByRole("button", { name: ClaudeChatPage.stopButton, exact: true }).click();
    await page.getByText(ClaudeChatPage.stoppedText, { exact: true }).waitFor();
  }

  /** The employee starts a new conversation on the page. Its next prompt starts the conversation. */
  static async startNewConversation(page: Page): Promise<void> {
    await page.getByRole("button", { name: ClaudeChatPage.newConversationButton, exact: true }).click();
    await page.getByText(ClaudeChatPage.newConversationText, { exact: true }).waitFor();
  }

  /**
   * The employee loads the page at the address `address` of the conversation
   * with the title `title` (ticket T37). Resolves when the page shows it.
   */
  static async loadAt(page: Page, address: URL, title: string): Promise<void> {
    await page.goto(address.href);
    await page.getByText(ClaudeChatPage.conversationOpenText(title), { exact: true }).waitFor();
  }

  /** The employee opens the conversation with the title `title` from the list of the page. Resolves when the page shows it. */
  static async openConversation(page: Page, title: string): Promise<void> {
    await page.getByRole("button", { name: title, exact: true }).click();
    await page.getByText(ClaudeChatPage.conversationOpenText(title), { exact: true }).waitFor();
  }

  /**
   * The employee attaches the files in one selection. Resolves when the test
   * Claude answered the action that attaches each file to the draft.
   */
  static async attachFiles(page: Page, files: readonly FilePayload[]): Promise<void> {
    await page.getByLabel(ClaudeChatPage.attachLabel).setInputFiles([...files]);
    for (const { name } of files) await page.getByText(ClaudeChatPage.fileAttachedText(name), { exact: true }).waitFor();
  }

  /**
   * The employee pastes `text` into the prompt box (ticket T42): the box gets
   * a paste event with the text, as from the clipboard. The test does not use
   * the clipboard of the computer. Resolves when the page shows, in the item
   * that this paste adds to the list of files, that it keeps the text for the
   * next prompt. Thus a second paste of the same text waits for its own item.
   */
  static async pasteText(page: Page, text: string): Promise<void> {
    const index = await page.getByLabel(ClaudeChatPage.promptLabel).evaluate((box, pasted) => {
      const count = box.ownerDocument.querySelectorAll("#files-state > li").length;
      const data = new DataTransfer();
      data.setData("text/plain", pasted);
      box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      return count;
    }, text);
    await page
      .locator("#files-state > li")
      .nth(index)
      .and(page.getByText(ClaudeChatPage.textPastedText(text), { exact: true }))
      .waitFor();
  }

  /**
   * The HTML of the chat, with its script. The page sends its requests to
   * `paths`. The list has the conversations `stored` of the test Claude first.
   * With `loadAt`, the page loads at the conversation with this ID (ticket
   * T37).
   */
  static html(paths: ChatPaths, stored: readonly StoredConversation[], loadAt?: string): string {
    const options = ClaudeChatPage.models.map((model) => `<option>${model}</option>`).join("");
    return (
      `<button type="button" id="new-conversation">${ClaudeChatPage.newConversationButton}</button>` +
      `<ul id="conversations"></ul><p id="conversation-state"></p>` +
      `<form id="composer">` +
      `<label>${ClaudeChatPage.modelLabel} <select name="model">${options}</select></label>` +
      `<label>${ClaudeChatPage.promptLabel} <textarea name="prompt"></textarea></label>` +
      `<label>${ClaudeChatPage.attachLabel} <input type="file" id="files" multiple></label>` +
      `<button>${ClaudeChatPage.sendButton}</button>` +
      `</form>` +
      `<button type="button" id="stop">${ClaudeChatPage.stopButton}</button>` +
      `<p id="model-state"></p><p id="chat-state"></p><p id="stream-events"></p><p id="stop-state"></p><ul id="files-state"></ul>` +
      `<script>${ClaudeChatPage.script(paths, stored, loadAt)}</script>`
    );
  }

  /** Types the prompt `text` and presses the send button. */
  private static async submit(page: Page, text: string): Promise<void> {
    await page.getByLabel(ClaudeChatPage.promptLabel).fill(text);
    // The start page also has the button "Send a request" of ticket T07.
    await page.getByRole("button", { name: ClaudeChatPage.sendButton, exact: true }).click();
  }

  private static script(paths: ChatPaths, stored: readonly StoredConversation[], loadAt: string | undefined): string {
    const settings = {
      ...paths,
      stored,
      loadAt: loadAt ?? null,
      modelSaved: ClaudeChatPage.modelSavedText("MODEL"),
      promptSent: ClaudeChatPage.promptSentText("TEXT"),
      noTextSent: ClaudeChatPage.noTextSentText,
      promptFailed: ClaudeChatPage.promptFailedText("TEXT"),
      fileAttached: ClaudeChatPage.fileAttachedText("NAME"),
      textPasted: ClaudeChatPage.textPastedText("TEXT"),
      conversationTitle: ClaudeChatPage.conversationTitle(0).replace("0", "NUMBER"),
      conversationOpen: ClaudeChatPage.conversationOpenText("TITLE"),
      newConversation: ClaudeChatPage.newConversationText,
      streamEvents: ClaudeChatPage.streamEventsText(0).replace("0", "COUNT"),
      stopped: ClaudeChatPage.stoppedText,
      // The page changes the fields of the conversation, of the messages, of the text and of the model in these trees.
      draft: ClaudeFixtures.tree("draft-settings.request.message.json"),
      firstPrompt: ClaudeFixtures.tree("prompt-new-conversation.request.message.json"),
      nextPrompt: ClaudeFixtures.tree("prompt-next.request.message.json"),
      reopenedPrompt: ClaudeFixtures.tree("prompt-reopened-conversation.request.message.json"),
      attachFile: ClaudeFixtures.tree("attach-file.request.message.json"),
      modelChange: ClaudeFixtures.tree("model-change.request.message.json"),
      streamOpen: ClaudeFixtures.tree("stream-open.request.frame.json"),
      streamResume: ClaudeFixtures.tree("stream-resume.request.frame.json"),
      // The stream requests of an open from the list and of a load of the page, and the stream requests after them, with the
      // position of the list (ticket T37).
      streamFromList: ClaudeFixtures.tree("stream-from-list.request.frame.json"),
      streamAfterList: ClaudeFixtures.tree("stream-after-list.request.frame.json"),
      streamReload: ClaudeFixtures.tree("stream-reload.request.frame.json"),
      streamAfterReload: ClaudeFixtures.tree("stream-after-reload.request.frame.json"),
      stop: ClaudeFixtures.tree("stop.request.message.json"),
    };
    return `"use strict";
// Each text of the page that has a text or a name of the employee gives it to replace() in a function, so that a "$&" or
// a "$1" of it stays as it is.
const settings = ${JSON.stringify(settings)};
const encoder = new TextEncoder();
// conversations: each conversation of the list. current: the conversation that the page shows, or undefined before the
// first prompt or the first attached file of a new conversation. files: the uploaded files of the draft, each in the form
// of 2.4 of a prompt. kept: the reads of the files that the page keeps for the next prompt, and the pasted texts, in the
// order of the selection and of the pastes; each gives its file in the form of 2.15 of a prompt (tickets T38 and T42). A
// conversation has: its id and its
// title; stored: true for a conversation of the test Claude before the page opened; counter: the counter of the page in
// 1.1.2 of each prompt, of each stop and of each change of the model in the conversation, 0 until its first prompt;
// streamed: true when the page had a stream of it; stream: the AbortController of its open stream, or undefined; events:
// the count of the events of its open stream; last: the ID of the page in 1.1.1 and the ID of the answer message in 2.2
// of its last prompt, or undefined before its first prompt.
const chat = { conversations: [], current: undefined, files: [], kept: [] };
for (const { id, title } of settings.stored) addConversation({ id, title, stored: true, counter: 0, streamed: false, stream: undefined, events: 0, last: undefined });

function addConversation(conversation) {
  chat.conversations.push(conversation);
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = conversation.title;
  button.addEventListener("click", () => openConversation(conversation));
  const item = document.createElement("li");
  item.append(button);
  document.getElementById("conversations").append(item);
  return conversation;
}

// As Claude does, the page makes the ID of a new conversation.
function newConversation() {
  const number = chat.conversations.filter(({ stored }) => !stored).length + 1;
  return addConversation({ id: crypto.randomUUID(), title: settings.conversationTitle.replace("NUMBER", number), stored: false, counter: 0, streamed: false, stream: undefined, events: 0, last: undefined });
}

// True before the first prompt of a new conversation.
function beforeFirstPrompt() {
  return chat.current === undefined || (!chat.current.stored && chat.current.counter === 0);
}

// The page aborts the stream of the conversation that it shows, and shows no conversation.
function leave() {
  chat.current?.stream?.abort();
  if (chat.current !== undefined) chat.current.stream = undefined;
  chat.current = undefined;
}

document.getElementById("new-conversation").addEventListener("click", () => {
  leave();
  document.getElementById("conversation-state").textContent = settings.newConversation;
});

async function openConversation(conversation) {
  const state = document.getElementById("conversation-state");
  state.textContent = "";
  if (chat.current !== conversation) leave();
  chat.current = conversation;
  if (conversation.stream === undefined) {
    if (hasMessages(conversation)) await listMessages(conversation, settings.streamFromList, settings.streamAfterList);
    else await openStream(conversation);
  }
  state.textContent = settings.conversationOpen.replace("TITLE", conversation.title);
}

// True for a conversation with messages: a conversation of the test Claude before the page opened, or after a prompt.
function hasMessages(conversation) {
  return conversation.stored || conversation.counter > 0;
}

// As Claude does at an open from the list and at a load of the page (ticket T37): the stream with no position lists the
// messages of the conversation, and ends. Then the page opens the stream with the position of the list.
async function listMessages(conversation, listFrame, afterFrame) {
  const { ended } = await openStream(conversation, listFrame);
  await ended;
  await openStream(conversation, afterFrame);
}

// The page loads at the address of a conversation of the test Claude (ticket T37). It shows the address of the start
// page again: the driver of the app finds the page of a product at its start address.
async function loadAtConversation(id) {
  history.replaceState(null, "", "/");
  const conversation = chat.conversations.find((stored) => stored.id === id);
  chat.current = conversation;
  await listMessages(conversation, settings.streamReload, settings.streamAfterReload);
  document.getElementById("conversation-state").textContent = settings.conversationOpen.replace("TITLE", conversation.title);
}

// Opens the answer stream of the conversation, with the frame of this tree. The default tree has a position when the page
// had a stream of the conversation before. Resolves when the response came, with the promise of the end of the stream.
// Rejects when the request fails before the response.
async function openStream(conversation, tree = conversation.streamed ? settings.streamResume : settings.streamOpen) {
  const frame = structuredClone(tree);
  frame[1] = conversation.id;
  conversation.streamed = true;
  const controller = new AbortController();
  conversation.stream = controller;
  const body = new Uint8Array(frameBytes(messageBytes(frame)));
  const response = await fetch(settings.streamPath, { method: "POST", headers: { "content-type": "application/connect+proto" }, body, signal: controller.signal });
  return { ended: readStream(conversation, controller, response) };
}

// Reads the stream to its end, or until the page aborts it. The page does not show the answer. It counts the events of
// an event stream: each event ends with an empty line. It does not count the frames of another response (ticket T37).
async function readStream(conversation, controller, response) {
  const decoder = new TextDecoder();
  const eventStream = (response.headers.get("content-type") ?? "").startsWith("text/event-stream");
  let rest = "";
  conversation.events = 0;
  showEvents(conversation);
  try {
    const reader = response.body.getReader();
    for (let read = await reader.read(); !read.done; read = await reader.read()) {
      const events = eventStream ? (rest + decoder.decode(read.value, { stream: true })).split("\\n\\n") : [""];
      rest = events.pop();
      if (conversation.stream === controller) conversation.events += events.length;
      showEvents(conversation);
    }
  } catch {
    // The page aborted the stream, or the connection closed.
  }
  if (conversation.stream === controller) conversation.stream = undefined;
}

// Shows the count of the events of the stream of the conversation, when the page shows that conversation.
function showEvents(conversation) {
  if (chat.current === conversation) document.getElementById("stream-events").textContent = settings.streamEvents.replace("COUNT", conversation.events);
}

// As Claude does: the stop of the answer of the last prompt of the conversation. The counter of the page adds 1 for it.
document.getElementById("stop").addEventListener("click", async () => {
  const state = document.getElementById("stop-state");
  state.textContent = "";
  const conversation = chat.current;
  conversation.counter += 1;
  const stop = structuredClone(settings.stop);
  stop[1][1] = { 1: conversation.last.pageId, 2: conversation.counter };
  stop[1][2] = conversation.id;
  stop[3][1] = conversation.last.answerId;
  await performAction(stop);
  state.textContent = settings.stopped;
});

// As Claude does: before the first prompt, the PATCH of the model. Inside a conversation, the action of field 27.
document.querySelector("select[name=model]").addEventListener("change", async (event) => {
  const model = event.currentTarget.value;
  const state = document.getElementById("model-state");
  state.textContent = "";
  if (beforeFirstPrompt()) await fetch(settings.modelPath, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ model }) });
  else await performAction(modelChange(model));
  state.textContent = settings.modelSaved.replace("MODEL", model);
});

// The action of field 27 that changes the model inside the conversation. The counter of the page adds 1 for it.
function modelChange(model) {
  chat.current.counter += 1;
  const change = structuredClone(settings.modelChange);
  change[1][1][2] = chat.current.counter;
  change[1][2] = chat.current.id;
  change[27][1][2] = model;
  return change;
}

document.getElementById("composer").addEventListener("submit", (event) => {
  event.preventDefault();
  const fields = event.currentTarget.elements;
  send(fields.model.value, fields.prompt.value);
});

async function send(model, text) {
  const state = document.getElementById("chat-state");
  state.textContent = "";
  const first = beforeFirstPrompt();
  chat.current ??= newConversation();
  const conversation = chat.current;
  conversation.counter += 1;
  const draft = structuredClone(settings.draft);
  draft[1][2] = conversation.id;
  if (first) draft[15][1][7][2] = model;
  else for (const field of [7, 8, 21]) delete draft[15][1][field];
  const prompt = structuredClone(first ? settings.firstPrompt : conversation.stored ? settings.reopenedPrompt : settings.nextPrompt);
  prompt[1][1][2] = conversation.counter;
  prompt[1][2] = conversation.id;
  Object.assign(prompt[2], { 1: crypto.randomUUID(), 2: crypto.randomUUID(), 3: text });
  if (text === "") delete prompt[2][3];
  if (first) prompt[2][7][2] = model;
  if (chat.files.length > 0) Object.assign(prompt[2], { 4: chat.files, 63: 1 });
  // The prompt takes the reads of the draft. A file that the employee selects after this goes to the next prompt.
  const reads = chat.kept;
  chat.files = [];
  chat.kept = [];
  conversation.last = { pageId: prompt[1][1][1], answerId: prompt[2][2] };
  try {
    // The page waits for the end of each read, and keeps the files in the order of the selection.
    const kept = await Promise.all(reads);
    if (kept.length > 0) Object.assign(prompt[2], { 15: kept, 63: 1 });
    if (conversation.stream === undefined) await openStream(conversation);
    await performAction(draft);
    await performAction(prompt);
    state.textContent = text === "" ? settings.noTextSent : settings.promptSent.replace("TEXT", () => text);
  } catch {
    state.textContent = settings.promptFailed.replace("TEXT", () => text);
  }
}

// As Claude does: each file uploads when the employee attaches it, and then an action attaches it to the draft. The page
// keeps a file whose name ends with ".md" for the next prompt (ticket T38).
document.getElementById("files").addEventListener("change", (event) => {
  for (const file of event.currentTarget.files) {
    if (file.name.endsWith(".md")) chat.kept.push(keep(file));
    else attach(file);
  }
});

// As the page of Claude did with a markdown file (the fourth sample): no upload and no action of field 15. The next
// prompt has the file in 2.15. The read starts at once, and gives the file in the form of 2.15 of a prompt.
async function keep(file) {
  const text = await file.text();
  showAttached(file.name);
  return { 1: file.name, 2: encoder.encode(text).length, 3: file.type, 4: text };
}

// As the page of Claude did with a long pasted text (the fifth sample): the text does not go into the prompt box, and
// the page sends no upload and no action of field 15. The next prompt has the text in 2.15, as a file with no name and
// with the word "txt" (ticket T42).
document.querySelector("textarea[name=prompt]").addEventListener("paste", (event) => {
  const text = event.clipboardData?.getData("text/plain") ?? "";
  if (text === "") return;
  event.preventDefault();
  chat.kept.push(Promise.resolve({ 2: encoder.encode(text).length, 3: "txt", 4: text }));
  const item = document.createElement("li");
  item.textContent = settings.textPasted.replace("TEXT", () => text);
  document.getElementById("files-state").append(item);
});

async function attach(file) {
  const form = new FormData();
  form.append("file", file);
  const response = await fetch(settings.uploadPath, { method: "POST", body: form });
  if (!response.ok) throw new Error("The upload failed.");
  const uploaded = await response.json();
  chat.current ??= newConversation();
  const action = structuredClone(settings.attachFile);
  action[1][2] = chat.current.id;
  action[15][1][4][1] = uploaded.file_uuid;
  await performAction(action);
  chat.files.push({ 1: uploaded.file_uuid, 2: uploaded.file_name, 3: uploaded.size_bytes, 4: uploaded.media_type });
  showAttached(file.name);
}

function showAttached(name) {
  const item = document.createElement("li");
  item.textContent = settings.fileAttached.replace("NAME", () => name);
  document.getElementById("files-state").append(item);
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

// A frame of the Connect protocol: the flag 0, the length of the message in 4 bytes (big-endian), and the message.
function frameBytes(message) {
  const length = message.length;
  return [0, (length >>> 24) & 0xff, (length >>> 16) & 0xff, (length >>> 8) & 0xff, length & 0xff, ...message];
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
}

// The page loads at the address of a conversation (ticket T37).
if (settings.loadAt !== null) loadAtConversation(settings.loadAt);`;
  }
}

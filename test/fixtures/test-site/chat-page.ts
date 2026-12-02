import { ChatBackend } from "./chat-backend.ts";
import { ChatSocket } from "./chat-socket.ts";

/**
 * The chat part of the start page of the test AI product. It acts as the
 * page of ChatGPT:
 *
 * - When it opens, it sends `GET /backend-api/me` and shows the email.
 * - When it opens, it opens a WebSocket to the site. Its first command has
 *   the page's sign-in token.
 * - It sends each prompt as `POST /backend-api/f/conversation`, with a JSON
 *   body in the form of the request fixtures, and with the page's sign-in
 *   token in the `authorization` header.
 * - It shows the answer as it streams, and aborts the request after `[DONE]`.
 * - After a hand-off in the stream, it subscribes to the topic of the
 *   hand-off on the WebSocket. It shows the answer from the stream items of
 *   the topic, and unsubscribes after the `done` message.
 * - It sends the next prompt in the same conversation.
 */
export class ChatPage {
  /** The label of the model selector. */
  static readonly modelLabel = "Model";
  /** The models that the employee can select. The first one is the default. */
  static readonly models = ["auto", "model-a", "model-b"] as const;
  /** The label of the prompt box. */
  static readonly promptLabel = "Prompt";
  /** The name of the button that sends the prompt. */
  static readonly sendButton = "Send";
  /** The sign-in token that the page sends in its `authorization` header. It is fake. */
  static readonly accessToken = "FAKE-ACCESS-TOKEN";
  /** The sign-in token that the page sends in its first command on the WebSocket. It is fake. */
  static readonly socketToken = "FAKE.SOCKET.TOKEN";
  /** The ID of the element that shows the answer. */
  static readonly answerId = "answer";

  /** The HTML of the chat, with its script. */
  static html(): string {
    const options = ChatPage.models.map((model) => `<option>${model}</option>`).join("");
    return (
      `<p id="account"></p>` +
      `<form id="composer">` +
      `<label>${ChatPage.modelLabel} <select name="model">${options}</select></label>` +
      `<label>${ChatPage.promptLabel} <textarea name="prompt"></textarea></label>` +
      `<button>${ChatPage.sendButton}</button>` +
      `</form>` +
      `<p id="${ChatPage.answerId}"></p>` +
      `<script>${ChatPage.script()}</script>`
    );
  }

  private static script(): string {
    const settings = {
      accountPath: ChatBackend.accountPath,
      conversationPath: ChatBackend.conversationPath,
      socketPath: ChatSocket.path,
      authorization: `Bearer ${ChatPage.accessToken}`,
      socketToken: ChatPage.socketToken,
      answerId: ChatPage.answerId,
    };
    return `"use strict";
const settings = ${JSON.stringify(settings)};
const chat = { conversationId: undefined, parentMessageId: "client-created-root", topic: undefined, streamItems: new Set() };
const answer = document.getElementById(settings.answerId);
let commandId = 0;
const socket = openSocket();

fetch(settings.accountPath, { headers: { authorization: settings.authorization } })
  .then((response) => response.json())
  .then((account) => { document.getElementById("account").textContent = account.email; });

document.getElementById("composer").addEventListener("submit", (event) => {
  event.preventDefault();
  const fields = event.currentTarget.elements;
  send(fields.model.value, fields.prompt.value);
});

function openSocket() {
  const url = new URL(settings.socketPath, location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const opened = new WebSocket(url);
  opened.addEventListener("open", () => command({ type: "connect", token: settings.socketToken }));
  opened.addEventListener("message", (event) => {
    if (typeof event.data === "string") receive(JSON.parse(event.data));
  });
  return opened;
}

function command(fields) {
  commandId += 1;
  socket.send(JSON.stringify([{ command: fields, id: commandId }]));
}

async function send(model, text) {
  const body = {
    turn_attribution: { turn_trigger: "composer" },
    action: "next",
    model,
    ...(chat.conversationId === undefined ? {} : { conversation_id: chat.conversationId }),
    parent_message_id: chat.parentMessageId,
    timezone: "UTC",
    timezone_offset_min: 0,
    model_response_contracts: [{ id: "web.mica.v1" }],
    is_do_not_remember: false,
    client_contextual_info: { app_name: "chatgpt.com" },
    supported_encodings: ["v1"],
    browser_context: {},
    genui_state_snapshots: [],
    client_prepare_state: {},
    local_function_names: [],
    messages: [{
      id: crypto.randomUUID(),
      author: { role: "user", name: null, metadata: {} },
      channel: null,
      content: { content_type: "text", parts: [text] },
      create_time: Date.now() / 1000,
      end_turn: null,
      metadata: {},
      recipient: "all",
      status: null,
      update_time: null,
      weight: 1.0,
    }],
  };
  const controller = new AbortController();
  const response = await fetch(settings.conversationPath, {
    method: "POST",
    headers: { authorization: settings.authorization, "content-type": "application/json", accept: "text/event-stream" },
    body: JSON.stringify(body),
    signal: controller.signal,
  });
  answer.textContent = "";
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    const events = split(pending + value);
    pending = events.rest;
    for (const data of events.data) {
      if (data === "[DONE]") {
        // As ChatGPT does: the page aborts the answer stream after [DONE].
        controller.abort();
        return;
      }
      const event = JSON.parse(data);
      if (event.type === "stream_handoff") subscribe(event);
      else read(event);
    }
  }
}

/** The data of each complete event of an event stream, and the text after the last complete event. */
function split(text) {
  const data = [];
  let rest = text;
  let end;
  while ((end = rest.indexOf("\\n\\n")) !== -1) {
    const lines = rest.slice(0, end).split("\\n");
    rest = rest.slice(end + 2);
    const value = lines.filter((line) => line.startsWith("data: ")).map((line) => line.slice(6)).join("\\n");
    if (value !== "") data.push(value);
  }
  return { data, rest };
}

/** After a hand-off, the answer comes on a topic of the WebSocket. */
function subscribe(handoff) {
  chat.topic = handoff.options.find((option) => option.type === "subscribe_ws_topic").topic_id;
  command({ type: "subscribe", topic_id: chat.topic, offset: "0" });
  command({ type: "presence" });
}

/** Takes the messages of a frame. The reply to the subscribe command has the stream items that came before. */
function receive(messages) {
  for (const message of messages) {
    if (message.type === "reply" && message.reply.type === "subscribe") message.reply.catchups.forEach(readTopic);
    else readTopic(message);
  }
}

function readTopic(message) {
  if (message.type !== "message" || chat.topic === undefined || message.topic_id !== chat.topic) return;
  const item = message.payload.payload;
  if (item.type === "done") {
    command({ type: "unsubscribe", topic_id: chat.topic });
    chat.topic = undefined;
    return;
  }
  if (item.type !== "stream-item" || chat.streamItems.has(item.stream_item_id)) return;
  chat.streamItems.add(item.stream_item_id);
  for (const data of split(item.encoded_item).data) {
    if (data !== "[DONE]") read(JSON.parse(data));
  }
}

// Delta encoding v1: an event with no p or no o repeats the one of the event before it.
const delta = { p: undefined, o: undefined };

function read(event) {
  const conversationId = event.conversation_id ?? event.v?.conversation_id;
  if (typeof conversationId === "string") chat.conversationId = conversationId;
  // The "v1" of the delta encoding is not an object, and an event with a type is not a delta.
  if (typeof event !== "object" || event === null || event.type !== undefined || !("v" in event)) return;
  delta.p = event.p ?? delta.p;
  delta.o = event.o ?? delta.o;
  const message = event.v?.message;
  if (message?.author?.role === "assistant") chat.parentMessageId = message.id;
  const changes = Array.isArray(event.v) && delta.o === "patch" ? event.v : [{ p: delta.p, o: delta.o, v: event.v }];
  for (const change of changes) {
    if (change.o === "append" && change.p === "/message/content/parts/0") answer.textContent += change.v;
  }
}
`;
  }
}

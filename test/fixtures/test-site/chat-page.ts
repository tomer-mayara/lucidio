import { ChatBackend } from "./chat-backend.ts";

/**
 * The chat part of the start page of the test AI product. It acts as the
 * page of ChatGPT:
 *
 * - When it opens, it sends `GET /backend-api/me` and shows the email.
 * - It sends each prompt as `POST /backend-api/f/conversation`, with a JSON
 *   body in the form of the request fixtures, and with the page's sign-in
 *   token in the `authorization` header.
 * - It shows the answer as it streams, and aborts the request after `[DONE]`.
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
      `<p id="answer"></p>` +
      `<script>${ChatPage.script()}</script>`
    );
  }

  private static script(): string {
    const settings = {
      accountPath: ChatBackend.accountPath,
      conversationPath: ChatBackend.conversationPath,
      authorization: `Bearer ${ChatPage.accessToken}`,
    };
    return `"use strict";
const settings = ${JSON.stringify(settings)};
const chat = { conversationId: undefined, parentMessageId: "client-created-root" };

fetch(settings.accountPath, { headers: { authorization: settings.authorization } })
  .then((response) => response.json())
  .then((account) => { document.getElementById("account").textContent = account.email; });

document.getElementById("composer").addEventListener("submit", (event) => {
  event.preventDefault();
  const fields = event.currentTarget.elements;
  send(fields.model.value, fields.prompt.value);
});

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
  const answer = document.getElementById("answer");
  answer.textContent = "";
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    pending += value;
    let end;
    while ((end = pending.indexOf("\\n\\n")) !== -1) {
      const lines = pending.slice(0, end).split("\\n");
      pending = pending.slice(end + 2);
      const data = lines.filter((line) => line.startsWith("data: ")).map((line) => line.slice(6)).join("\\n");
      if (data === "[DONE]") {
        // As ChatGPT does: the page aborts the answer stream after [DONE].
        controller.abort();
        return;
      }
      if (data !== "") read(JSON.parse(data), answer);
    }
  }
}

function read(event, answer) {
  const conversationId = event.conversation_id ?? event.v?.conversation_id;
  if (typeof conversationId === "string") chat.conversationId = conversationId;
  const message = event.v?.message;
  if (message?.author?.role === "assistant") chat.parentMessageId = message.id;
  const patches = Array.isArray(event.v) ? event.v : [];
  for (const patch of patches) {
    if (patch.o === "append" && patch.p === "/message/content/parts/0") answer.textContent += patch.v;
  }
}
`;
  }
}

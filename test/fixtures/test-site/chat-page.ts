import { ChatGptFixtures } from "../chatgpt/chatgpt-fixtures.ts";
import { ChatBackend } from "./chat-backend.ts";
import type { ChatForm } from "./chat-form.ts";
import { ChatSocket } from "./chat-socket.ts";
import { PageSession } from "./page-session.ts";
import { UploadBackend, type UploadFlow } from "./upload-backend.ts";

/**
 * The chat part of the start page of the test AI product. It acts as the
 * page of ChatGPT:
 *
 * - When it opens, it gets its access token from `GET /api/auth/session`:
 *   see `PageSession`. It sends the token as `authorization: Bearer <token>`,
 *   and a device ID as `oai-device-id`, on each of its requests to
 *   `/backend-api/`, as ChatGPT does. The PUT of a file to the storage host
 *   has neither. The script waits for the session before it continues, so
 *   that the page has the token before the load ends. Thus a test can send a
 *   prompt as soon as the page has loaded, and the prompt request goes at
 *   once.
 * - When it opens, it sends `GET /backend-api/me` and shows the email.
 * - When it opens, it opens a WebSocket to the site. Its first command has
 *   the page's sign-in token for the socket.
 * - It sends each prompt as `POST /backend-api/f/conversation`, with a JSON
 *   body in the form of the request fixtures. With web search on, the body
 *   has the system hint `search`, and the text starts with `@Web search `, as
 *   in conversation-web-search.request.json.
 * - It shows the answer as it streams, and aborts the request after `[DONE]`.
 *   It shows only the text of the answer message, not the text of another
 *   message, for example a note of the scratch pad.
 * - After a hand-off in the stream, it subscribes to the topic of the
 *   hand-off on the WebSocket. It shows the answer from the stream items of
 *   the topic, and unsubscribes after the `done` message.
 * - It sends the next prompt in the same conversation. The site can open
 *   the page in a conversation that exists: then the first prompt continues
 *   that conversation.
 * - When the employee attaches files, it uploads each file at once, before
 *   any prompt, in the upload flow that the site gives it: see
 *   `UploadBackend`. The requests have the bodies of the upload fixtures,
 *   with the name, the size and the media type of the file. The PUT of the
 *   file goes to the upload address on the storage host, with the signed
 *   query. The page reads the processing events of the file until the file
 *   is processed, and then aborts the response.
 * - The next prompt waits for the uploads of its files, and names them in
 *   `messages[0].metadata.attachments`, in the order of attaching, as in
 *   conversation-with-two-attachments.request.json. Then the page clears
 *   them.
 * - Its Stop button acts as the Stop button of ChatGPT. When the answer
 *   stream still runs, the page aborts it. Then the page sends
 *   `POST /backend-api/stop_conversation` for the conversation. After a
 *   hand-off, the page unsubscribes after the stream item that interrupts
 *   the answer. The button also sends the stop request after the end of an
 *   answer, as when the employee clicks it at the end of the answer.
 * - When the conversation request fails, the page shows an error message in
 *   the answer element, as ChatGPT shows an error in the chat: see
 *   `errorMessage`. The page does not read the body of an HTTP error, a
 *   status that is not from 200 to 299. A failed connection gives the same
 *   message. When the Stop button aborts the answer stream, the page does
 *   not show the message.
 * - When the answer stream breaks after it started, the page asks for the
 *   rest of the answer at `POST /backend-api/f/conversation/resume`, as
 *   ChatGPT does (ticket T34, see "An answer after a broken stream" in the
 *   README of the fixtures). The body names the conversation and the count
 *   of the events that the page got in the answer stream (`offset`). The
 *   page reads the response as more of the same stream, and aborts it after
 *   `[DONE]`. It tries again after a short wait when a try fails, gets a
 *   status that is not from 200 to 299, or breaks. When each try fails, the
 *   page keeps the text so far, and shows `resumeFailedMessage` in the
 *   notice element.
 * - The site gives the page the form of the chat when the page loads: see
 *   `ChatForm`. The page sends each prompt to the address of the form, with
 *   the prompt in the field of the form. It shows the text of the answer
 *   message on the channel of the form.
 */
export class ChatPage {
  /** The label of the model selector. */
  static readonly modelLabel = "Model";
  /**
   * The models that the employee can select. The first one is the default.
   * The scenarios of the policy file use the IDs "gpt-6-2" and "gpt-6-pro".
   */
  static readonly models = ["auto", "model-a", "model-b", "gpt-6-2", "gpt-6-pro"] as const;
  /** The label of the prompt box. */
  static readonly promptLabel = "Prompt";
  /** The label of the check box that turns on web search for the next prompt. */
  static readonly webSearchLabel = "Web search";
  /** The label of the file input. The employee can select more than one file. */
  static readonly attachLabel = "Attach files";
  /** The name of the button that sends the prompt. */
  static readonly sendButton = "Send";
  /** The name of the button that stops the answer. */
  static readonly stopButton = "Stop";
  /** The sign-in token that the page sends in its first command on the WebSocket. It is fake. */
  static readonly socketToken = "FAKE.SOCKET.TOKEN";
  /** The ID of the element that shows the answer. */
  static readonly answerId = "answer";
  /** The ID of the element that shows a notice below the answer. */
  static readonly noticeId = "notice";
  /** The notice of the page when each try of the resume of a broken answer stream fails (ticket T34). */
  static readonly resumeFailedMessage = "The connection stopped before the end of the answer.";
  /** How many times the page tries the resume of a broken answer stream. */
  private static readonly resumeTries = 3;
  /** The wait before each try of the resume, in ms. */
  private static readonly resumeWait = 100;
  /** The message that the page shows in the answer element when the conversation request fails. */
  private static readonly errorMessage = "Something went wrong. Try again.";

  /**
   * The HTML of the chat, with its script. The chat has the form `form`, and
   * the page uploads files in `uploadFlow`. With `conversationId`, the page
   * continues that conversation. Without it, the first prompt starts a new
   * conversation.
   */
  static html(form: ChatForm, uploadFlow: UploadFlow, conversationId?: string): string {
    const options = ChatPage.models.map((model) => `<option>${model}</option>`).join("");
    return (
      `<p id="account"></p>` +
      `<form id="composer">` +
      `<label>${ChatPage.modelLabel} <select name="model">${options}</select></label>` +
      `<label>${ChatPage.promptLabel} <textarea name="prompt"></textarea></label>` +
      `<label><input type="checkbox" name="search"> ${ChatPage.webSearchLabel}</label>` +
      `<label>${ChatPage.attachLabel} <input type="file" id="files" multiple></label>` +
      `<button>${ChatPage.sendButton}</button>` +
      `</form>` +
      `<button type="button" id="stop">${ChatPage.stopButton}</button>` +
      `<p id="${ChatPage.answerId}"></p>` +
      `<p id="${ChatPage.noticeId}"></p>` +
      `<script>${ChatPage.script(form, uploadFlow, conversationId)}</script>`
    );
  }

  private static script(form: ChatForm, uploadFlow: UploadFlow, conversationId: string | undefined): string {
    const fixture = (name: string): unknown => JSON.parse(ChatGptFixtures.text(name));
    const settings = {
      sessionPath: PageSession.path,
      accountPath: ChatBackend.accountPath,
      conversationPath: form.conversationPath,
      promptInText: form.promptInText,
      answerChannel: form.answerChannel,
      stopPath: ChatBackend.stopPath,
      resumePath: ChatBackend.resumePath,
      resumeTries: ChatPage.resumeTries,
      resumeWait: ChatPage.resumeWait,
      noticeId: ChatPage.noticeId,
      resumeFailedMessage: ChatPage.resumeFailedMessage,
      socketPath: ChatSocket.path,
      socketToken: ChatPage.socketToken,
      answerId: ChatPage.answerId,
      errorMessage: ChatPage.errorMessage,
      conversationId,
      uploads: {
        flow: uploadFlow,
        reservationsPath: UploadBackend.reservationsPath,
        createPath: UploadBackend.createPath,
        processPath: UploadBackend.processPath,
        // The page changes the fields of the file in these bodies.
        requests: {
          reservation: fixture("files-upload-reservations.request.json"),
          claim: fixture("files-claim-and-finish.request.json"),
          create: fixture("files-create.request.json"),
          process: fixture("process-upload-stream.request.json"),
        },
      },
    };
    return `"use strict";
const settings = ${JSON.stringify(settings)};
// stream: the AbortController of the last answer stream. interrupted: true when the answer on the topic is interrupted.
// showsAnswer: true when the message that the stream added last is the answer, the message on the answer channel of the form.
// attachments: for each file that the employee attached since the last prompt, the promise of its attachment, in the order of attaching.
const chat = { conversationId: settings.conversationId, parentMessageId: "client-created-root", topic: undefined, streamItems: new Set(), stream: undefined, interrupted: false, showsAnswer: false, attachments: [] };
const answer = document.getElementById(settings.answerId);
const notice = document.getElementById(settings.noticeId);
let commandId = 0;
const socket = openSocket();
const signIn = readSession();

fetch(settings.accountPath, { headers: backendHeaders({}) })
  .then((response) => response.json())
  .then((account) => { document.getElementById("account").textContent = account.email; });

document.getElementById("composer").addEventListener("submit", (event) => {
  event.preventDefault();
  const fields = event.currentTarget.elements;
  send(fields.model.value, fields.prompt.value, fields.search.checked);
});

document.getElementById("stop").addEventListener("click", () => stop());

// As ChatGPT does: each file uploads when the employee attaches it.
document.getElementById("files").addEventListener("change", (event) => {
  for (const file of event.currentTarget.files) chat.attachments.push(upload(file));
  event.currentTarget.value = "";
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

async function send(model, text, search) {
  // As ChatGPT does: the prompt waits for the uploads of its files. Then the page clears them.
  const attachments = await Promise.all(chat.attachments.splice(0));
  const hints = search ? { system_hints: ["search"] } : {};
  const prompt = search ? "@Web search " + text : text;
  const body = {
    turn_attribution: { turn_trigger: "composer" },
    action: "next",
    model,
    ...(chat.conversationId === undefined ? {} : { conversation_id: chat.conversationId }),
    ...hints,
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
      content: settings.promptInText ? { content_type: "text", text: prompt } : { content_type: "text", parts: [prompt] },
      create_time: Date.now() / 1000,
      end_turn: null,
      metadata: attachments.length === 0 ? hints : { ...hints, attachments },
      recipient: "all",
      status: null,
      update_time: null,
      weight: 1.0,
    }],
  };
  const controller = new AbortController();
  chat.stream = controller;
  // started: true when the answer stream started. events: the count of the events that the page got in the answer stream.
  const stream = { started: false, events: 0 };
  try {
    const response = await fetch(settings.conversationPath, {
      method: "POST",
      headers: backendHeaders({ "content-type": "application/json", accept: "text/event-stream" }),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    // An HTTP error: the page does not read the body.
    if (!response.ok) {
      answer.textContent = settings.errorMessage;
      return;
    }
    answer.textContent = "";
    notice.textContent = "";
    stream.started = true;
    await readStream(response, controller, stream);
  } catch (error) {
    // When the Stop button aborts the answer stream, the page does not show the error message.
    if (error.name === "AbortError") return;
    if (stream.started) await resume(stream);
    else answer.textContent = settings.errorMessage;
  }
}

/**
 * As ChatGPT does after an answer stream that broke: the page asks for the rest of the answer at the resume address,
 * with the conversation and the count of the events that it got. The response goes on with the same stream. When a try
 * fails, the page tries again after a short wait. When each try fails, the page keeps the text so far.
 */
async function resume(stream) {
  for (let tries = 0; tries < settings.resumeTries; tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, settings.resumeWait));
    const controller = new AbortController();
    chat.stream = controller;
    try {
      const response = await post(settings.resumePath, { conversation_id: chat.conversationId, offset: stream.events }, controller.signal);
      if (response.ok) {
        await readStream(response, controller, stream);
        return;
      }
    } catch (error) {
      if (error.name === "AbortError") return;
    }
  }
  notice.textContent = settings.resumeFailedMessage;
}

/** Reads the events of an answer stream, and counts them in stream.events. */
async function readStream(response, controller, stream) {
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    const events = split(pending + value);
    pending = events.rest;
    for (const data of events.data) {
      stream.events += 1;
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

/**
 * As the Stop button of ChatGPT: the page aborts the answer stream if it
 * still runs, and then sends the stop request for the conversation. After a
 * hand-off, the page stays on the topic until the item that interrupts the
 * answer.
 */
function stop() {
  chat.stream?.abort();
  post(settings.stopPath, { conversation_id: chat.conversationId, exclude_async_types: [] }).then((response) => response.json());
}

function post(path, body, signal) {
  return fetch(path, {
    method: "POST",
    headers: backendHeaders({ "content-type": "application/json" }),
    body: JSON.stringify(body),
    signal,
  });
}

/**
 * As ChatGPT does: the page gets its access token from the session when it opens, and makes a device ID.
 * The request is synchronous, so that the page has the token before the load ends.
 */
function readSession() {
  const request = new XMLHttpRequest();
  request.open("GET", settings.sessionPath, false);
  request.send();
  return { authorization: "Bearer " + JSON.parse(request.responseText).accessToken, "oai-device-id": crypto.randomUUID() };
}

/** The headers of a request to /backend-api/: the sign-in of the page, and these headers. */
function backendHeaders(headers) {
  return { ...signIn, ...headers };
}

/** Uploads the file in the flow of the site. Resolves with the attachment of the file, in the form of the conversation request. */
async function upload(file) {
  const { fileId, libraryFileId } = settings.uploads.flow === "create" ? await uploadCreated(file) : await uploadReserved(file);
  return { id: fileId, library_file_id: libraryFileId, mime_type: file.type, name: file.name, size: file.size, source: "local" };
}

/** The reservation flow: the reservation gives the file ID and the upload address. After the PUT, the claim names the file. */
async function uploadReserved(file) {
  const { reservationsPath, requests } = settings.uploads;
  const reservation = await (await post(reservationsPath, requests.reservation)).json();
  await put(reservation.upload_url, file);
  const claim = { ...requests.claim, file_name: file.name, file_size: file.size, mime_type: file.type };
  const claimPath = reservationsPath + "/" + reservation.reservation_id + "/claim_and_finish";
  return { fileId: reservation.reservation_id, libraryFileId: await processFile(claimPath, claim) };
}

/** The create flow: the create request names the file, and gets the file ID and the upload address. After the PUT, the page asks to process the file. */
async function uploadCreated(file) {
  const { createPath, processPath, requests } = settings.uploads;
  const create = { ...requests.create, file_name: file.name, file_size: file.size, client_resolved_mime_type: file.type, mime_type: file.type };
  const created = await (await post(createPath, create)).json();
  await put(created.upload_url, file);
  const processing = { ...requests.process, file_id: created.file_id, file_name: file.name, mime_type: file.type };
  return { fileId: created.file_id, libraryFileId: await processFile(processPath, processing) };
}

/** Sends the file to its upload address on the storage host, with the signed query of the address, as ChatGPT sends it to Azure storage. */
async function put(url, file) {
  const response = await fetch(url, { method: "PUT", headers: { "x-ms-blob-type": "BlockBlob" }, body: file });
  if (response.status !== 201) throw new Error("The storage host did not take " + file.name);
}

/**
 * Sends the claim or the process request, and reads the processing events of the file, one JSON object for each line,
 * until the file is processed. Then it aborts the response, as ChatGPT does. Resolves with the ID of the file in the library.
 */
async function processFile(path, body) {
  const controller = new AbortController();
  const response = await post(path, body, controller.signal);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) throw new Error("The processing of " + body.file_name + " ended before the file was processed");
    const lines = (pending + value).split("\\n");
    pending = lines.pop();
    const processed = lines.filter((line) => line !== "").map((line) => JSON.parse(line)).find((event) => event.event === "file.processing.completed");
    if (processed !== undefined) {
      controller.abort();
      return processed.extra.metadata_object_id;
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
  chat.interrupted = false;
  command({ type: "subscribe", topic_id: chat.topic, offset: "0" });
  command({ type: "presence" });
}

function unsubscribe() {
  command({ type: "unsubscribe", topic_id: chat.topic });
  chat.topic = undefined;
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
    unsubscribe();
    return;
  }
  if (item.type !== "stream-item" || chat.streamItems.has(item.stream_item_id)) return;
  chat.streamItems.add(item.stream_item_id);
  for (const data of split(item.encoded_item).data) {
    if (data !== "[DONE]") read(JSON.parse(data));
  }
  // As ChatGPT does: no done message comes after the item that interrupts the answer.
  if (chat.interrupted) unsubscribe();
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
  if (message !== undefined) chat.showsAnswer = message.channel === settings.answerChannel;
  const changes = Array.isArray(event.v) && delta.o === "patch" ? event.v : [{ p: delta.p, o: delta.o, v: event.v }];
  for (const change of changes) {
    if (chat.showsAnswer && change.o === "append" && change.p === "/message/content/parts/0") answer.textContent += change.v;
    if (change.o === "append" && change.p === "/message/metadata" && change.v?.finish_details?.type === "interrupted") chat.interrupted = true;
  }
}
`;
  }
}

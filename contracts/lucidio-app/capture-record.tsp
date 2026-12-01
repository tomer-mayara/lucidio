import "@typespec/json-schema";

using JsonSchema;

/**
 * The lines that the Lucidio app writes to its local event log.
 * Each line is one JSON object that matches `CaptureRecord`.
 * Each line has one type: a prompt, an attachment, a response, a tool call,
 * a tool response, a file upload, an error or a gap. The app never puts two types in one line.
 *
 * docs/spec/log-structure.md describes these lines for users. Change it when you change this file.
 *
 * In the browser capture spike, a line can contain conversation text.
 * Open decision 10 in the product brief decides if lines keep the text.
 */
@jsonSchema
namespace Lucidio.App.Capture;

/** The AI products that the app can read. */
enum Vendor {
  chatgpt: "chatgpt",
}

/** One line of the event log. The `type` property tells which line it is. */
union CaptureRecord {
  prompt: Prompt,
  attachment: Attachment,
  response: Response,
  toolCall: ToolCall,
  toolResponse: ToolResponse,
  fileUpload: FileUpload,
  error: RequestError,
  gap: Gap,
}

/** The properties that each line has. */
model RecordBase {
  /** The version of the line format. */
  formatVersion: 1;

  /** When it occurred, in UTC, with milliseconds, for example "2026-12-01T14:03:07.412Z". Sort the lines by this time to get their order. */
  @format("date-time")
  @pattern("^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{3}Z$")
  time: string;

  /** The AI product. */
  vendor: Vendor;

  /** The employee in charge: the email of the account that the employee uses in the AI product. Later, the app's own sign-in gives it. */
  user: string;
}

/**
 * The thread that a line belongs to: the AI product's ID of the conversation.
 * For a new conversation whose first request failed before the AI product gave an ID,
 * the value is "new:" and the ID of the prompt's message.
 */
scalar ThreadId extends string;

/** The text that the employee sent. The time is when the browser sent the request. */
model Prompt {
  ...Record<never>;
  ...RecordBase;
  type: "prompt";
  threadId: ThreadId;

  /** The AI product's ID of the prompt's message. The attachment line of this prompt has the same ID. Absent when the request has no message, for example when the employee asks for a new answer to the same prompt. */
  messageId?: string;

  /** The model that the request names, for example "gpt-6-2". */
  `model`?: string;

  /** The text. Absent when the employee asks for a new answer to the same prompt. */
  text?: string;
}

/**
 * The files that a prompt uses. The app writes one attachment line for each prompt that uses one file or more.
 * A prompt that uses no files has no attachment line.
 * The time, the thread ID and the message ID are the same as on the prompt line.
 */
model Attachment {
  ...Record<never>;
  ...RecordBase;
  type: "attachment";
  threadId: ThreadId;

  /** The AI product's ID of the prompt's message. The prompt line has the same ID. */
  messageId: string;

  /** The files, in the order of the request. */
  @minItems(1)
  files: AttachedFile[];
}

/** One file of an attachment line. */
model AttachedFile {
  ...Record<never>;

  /** The file name. */
  name: string;

  /** The AI product's ID of the file. The file-upload line of the file has the same ID. */
  fileId?: string;
}

/** The answer of the AI product. The time is when the first part of the answer came. */
model Response {
  ...Record<never>;
  ...RecordBase;
  type: "response";
  threadId: ThreadId;

  /** The text of the answer that the app read. */
  text: string;

  /** True when the AI product finished the answer. False when the answer did not reach its end. An error line in the same thread then says why, for example "user-stopped". */
  complete: boolean;
}

/** The AI agent calls a tool. The time is when the call came in the answer stream. */
model ToolCall {
  ...Record<never>;
  ...RecordBase;
  type: "tool-call";
  threadId: ThreadId;

  /** The ID that links the call to its tool response, if the AI product gives one. ChatGPT gives none. */
  callId?: string;

  /** The name of the tool, for example "web.run" for ChatGPT's web search. */
  tool: string;

  /** The input of the call, as text. Absent when the AI product does not send it. ChatGPT sends no input for its web search. */
  input?: string;
}

/** The response of a tool to a tool call. The time is when the response came. */
model ToolResponse {
  ...Record<never>;
  ...RecordBase;
  type: "tool-response";
  threadId: ThreadId;

  /** The ID of the tool call, if the AI product gives one. */
  callId?: string;

  /** The name of the tool. */
  tool: string;

  /** The output of the tool, as text. */
  output?: string;
}

/** A file that went to the AI product. The upload starts when the employee attaches the file, before the employee sends a prompt. The line never contains the content of the file. The time is when the browser sent the file. */
model FileUpload {
  ...Record<never>;
  ...RecordBase;
  type: "file-upload";

  /** The conversation that was open in the page. Absent for a new conversation: then the attachment line links the file by its `fileId`. */
  threadId?: ThreadId;

  /** The AI product's ID of the file. */
  fileId?: string;

  /** The file name that the AI product received. */
  name: string;

  /** The size of the file. */
  @minValue(0)
  sizeBytes: safeint;

  /** The media type that the AI product received, for example "text/csv". */
  mediaType?: string;

  /** The SHA-256 of the file content, in lowercase hexadecimal. Absent when the app could not read the content. */
  @pattern("^[0-9a-f]{64}$")
  sha256?: string;

  /** Why the SHA-256 is absent. Present only when `sha256` is absent. */
  contentGap?: string;
}

/** What kind of error occurred. */
enum ErrorCategory {
  /** The connection failed, for example "net::ERR_CONNECTION_RESET". */
  network: "network",

  /** The AI product refused the sign-in or the access, with HTTP status 401 or 403. */
  auth: "auth",

  /** The AI product refused because of too many requests, with HTTP status 429. */
  rateLimit: "rate-limit",

  /** The AI product failed, with an HTTP status from 500 to 599. */
  server: "server",

  /** Another HTTP status from 400 to 499. */
  other: "other",

  /** The employee stopped the answer. The page sent the AI product's stop request while the answer was not complete. */
  userStopped: "user-stopped",
}

/**
 * A request that the app reads did not end normally: the network failed, the AI product's service failed, or the employee stopped the answer.
 * An error from the model itself is not an error line. The page's own abort after a complete answer is not an error.
 * The time is when the request failed, or, for "user-stopped", when the page sent the stop request.
 */
model RequestError {
  ...Record<never>;
  ...RecordBase;
  type: "error";

  /** The thread of the failed request, if the app knows it. */
  threadId?: ThreadId;

  category: ErrorCategory;

  /** The method, origin and path of the request that did not end normally, for example "POST https://chatgpt.example/api/conversation". There is no query, because it can contain tokens. */
  endpoint: string;

  /** The HTTP status, if the AI product answered with an error. */
  @minValue(400)
  @maxValue(599)
  httpStatus?: int32;

  /** The browser's error text, if the connection failed. */
  detail?: string;
}

/** Why the app wrote a gap line. */
enum GapReason {
  /** A POST request to the AI product got a streamed response, but the app does not know its address. Example: the AI product moved its conversation request to a new address. The app wrote no prompt line. */
  unknownRequest: "unknown-request",

  /** The app knows the address of the request, but the body does not have the expected form. The app wrote no prompt line. */
  unreadableRequest: "unreadable-request",

  /** The app read the request, but the answer stream does not have the expected form. The app wrote no response line. */
  unreadableResponse: "unreadable-response",

  /** The capture stopped, for example because the page crashed. Events in that time are not in the log. */
  captureStopped: "capture-stopped",
}

/** Something that the app missed. The page continues as usual. */
model Gap {
  ...Record<never>;
  ...RecordBase;
  type: "gap";
  reason: GapReason;

  /**
   * What the app could not read, and why, for people. It starts with a fixed text for each reason:
   * "Unknown request: ", "Cannot read request: ", "Cannot read response: " or "Capture stopped: ".
   * Example: "Cannot read request: the body has no messages[0].content.parts."
   * It names fields and addresses only. It never contains the body or a value from it.
   */
  @pattern("^(Unknown request|Cannot read request|Cannot read response|Capture stopped): .+")
  message: string;

  /** The thread, if the app knows it. */
  threadId?: ThreadId;

  /** The method, origin and path of the request. There is no query. Absent for "capture-stopped". */
  endpoint?: string;
}

import "@typespec/json-schema";

using JsonSchema;

/**
 * The lines of the Lucidio app's event log. Each line is one JSON object that matches `CaptureRecord`.
 * docs/spec/log-structure.md describes the lines for users. Change it when you change this file.
 * The schema checks each field. The app's tests check the rules between fields.
 */
@jsonSchema
namespace Lucidio.App.Capture;

/**
 * The AI products that the app can read. The ID of a web app ends in "-webapp".
 * A later version of the app can add a product with no new format version.
 */
enum Product {
  /** The ChatGPT web app, chatgpt.com. The versions up to 0.2.0 wrote "chatgpt" in format version 1. */
  chatgptWebapp: "chatgpt-webapp",

  /** The Claude web app, claude.ai. */
  claudeWebapp: "claude-webapp",
}

/** Where the app saw the event. */
enum Source {
  /** The app's browser saw what the page sent and received. */
  browser: "browser",
}

/** One line of the event log. The `type` property tells which line it is. */
union CaptureRecord {
  prompt: Prompt,
  attachment: Attachment,
  response: Response,
  toolCall: ToolCall,
  toolResponse: ToolResponse,
  thinking: Thinking,
  fileUpload: FileUpload,
  error: RequestError,
  gap: Gap,
}

/** Text with one character or more. */
@minLength(1)
scalar Text extends string;

/** The AI product's ID of a conversation, or of the thread of a subagent. */
@minLength(1)
scalar ThreadId extends string;

/** The fields of each line. */
model RecordBase {
  /** The version of the line format. The versions up to 0.2.0 wrote format version 1. */
  formatVersion: 2;

  /** When the event occurred, in UTC, with milliseconds. */
  @format("date-time")
  @pattern("^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{3}Z$")
  time: string;

  /** Goes up by one for each event, in the order of the events. It starts at 1 when the app starts. */
  @minValue(1)
  seq: safeint;

  /** The AI product. */
  product: Product;

  /** Where the app saw the event. */
  source: Source;

  /** The email of the employee's account in the AI product, or "unknown". */
  user: Text;
}

/** What the policy would decide. This version of the app permits the request in each case. */
enum Decision {
  permit: "permit",
  wouldBlock: "would-block",
}

/** The result of the checks of the policy, on the line of the event. */
model PolicyResult {
  ...Record<never>;
  decision: Decision;

  /** The `id` of the rule that gave the decision. Absent when no rule applies. */
  rule?: Text;

  /** The `id` of the policy file. */
  policyId: Text;
}

/** Text that the employee sent. */
model Prompt {
  ...Record<never>;
  ...RecordBase;
  type: "prompt";
  threadId: ThreadId;

  /** The ID of the prompt's message. The attachment line of the prompt has the same ID. */
  messageId?: Text;

  /** The model that the request names. When the request of Claude names no model, the last model that the page named for the conversation of the prompt. Absent when no model is known. */
  `model`?: Text;

  /** The text. Absent when the employee asks for a new answer to the same prompt, and when the policy removed the text. */
  text?: string;

  /** What the policy would decide. Absent when the app has no policy. */
  policy?: PolicyResult;

  /** True when the policy removed the text. Then `text` is absent. */
  textRemoved?: true;
}

/** The files that one prompt uses. Only for a prompt with one file or more. */
model Attachment {
  ...Record<never>;
  ...RecordBase;
  type: "attachment";
  threadId: ThreadId;

  /** The ID of the prompt's message. */
  messageId: Text;

  /** The files, in the order of the request. */
  @minItems(1)
  files: AttachedFile[];
}

/** One file of an attachment line. */
model AttachedFile {
  ...Record<never>;

  /** The file name. */
  name: Text;

  /** The AI product's ID of the file. The file-upload line has the same ID. */
  fileId?: Text;
}

/** The answer of the AI product. */
model Response {
  ...Record<never>;
  ...RecordBase;
  type: "response";
  threadId: ThreadId;

  /** The text of the answer that the app received. Absent only when the policy removed the text. */
  text?: string;

  /** True when the AI product finished the answer. */
  complete: boolean;

  /** The thread of the turn that started the subagent. Only on a line in the thread of a subagent. */
  parentThreadId?: ThreadId;

  /** True when the policy removed the text. Then `text` is absent. */
  textRemoved?: true;
}

/** The AI agent calls a tool. */
model ToolCall {
  ...Record<never>;
  ...RecordBase;
  type: "tool-call";
  threadId: ThreadId;

  /** The name of the tool. */
  tool: Text;

  /** The input of the call. Absent when the AI product does not send it, and when the policy removed the text. */
  input?: string;

  /** The name of the subagent, for example "/root/story_review". Only on the lines of the start and the end of a subagent. */
  subagent?: Text;

  /** The thread of the subagent. Its lines have this `threadId`. Only on the lines of the start and the end of a subagent. */
  subagentThreadId?: ThreadId;

  /** True when the policy removed the text. Then `input` is absent. */
  textRemoved?: true;
}

/** A tool gives its result to the AI agent. */
model ToolResponse {
  ...Record<never>;
  ...RecordBase;
  type: "tool-response";
  threadId: ThreadId;

  /** The name of the tool. */
  tool: Text;

  /** The result of the tool, as text. Absent when there is no result or the result is empty, when the reader does not read the form of the result, and when the policy removed the text. For Claude, the reader reads only a list of pages and the output of a command. */
  output?: string;

  /** The name of the subagent, for example "/root/story_review". Only on the lines of the start and the end of a subagent. */
  subagent?: Text;

  /** The thread of the subagent. Its lines have this `threadId`. Only on the lines of the start and the end of a subagent. */
  subagentThreadId?: ThreadId;

  /** True when the policy removed the text. Then `output` is absent. */
  textRemoved?: true;
}

/** What the scratch pad of the AI product shows while it works on an answer. */
enum ThinkingKind {
  /** A short note before the work, for example "I'll use the writing skill to draft the story." */
  note: "note",

  /** The summary of one finished step of the work, for example "Planned and selected a lighthouse mystery premise". */
  thought: "thought",

  /** How long the work took, for example "Worked for 27s". */
  recap: "recap",
}

/** One entry of the scratch pad that the page shows while the AI product works. It is never hidden reasoning. */
model Thinking {
  ...Record<never>;
  ...RecordBase;
  type: "thinking";
  threadId: ThreadId;

  /** What the entry is. */
  kind: ThinkingKind;

  /** The text that the page shows. Absent only when the policy removed the text. */
  text?: Text;

  /** True when the policy removed the text. Then `text` is absent. */
  textRemoved?: true;
}

/**
 * A file that went to the AI product. It has no thread: its attachment line links it by `fileId`.
 * A file that the page of Claude sent inside the prompt has no `fileId`, and has the time of the prompt line.
 * The lines of these files come in the order of the request, right after the attachment line of the prompt,
 * or right after the prompt line when the prompt has no message ID. In the attachment line, these files are
 * the last items, after the uploaded files, in the same order. The line never has the text of the file.
 */
model FileUpload {
  ...Record<never>;
  ...RecordBase;
  type: "file-upload";

  /** The AI product's ID of the file. Absent when the AI product gave none: a file that the page of Claude sent inside the prompt, or a Claude upload whose response has no file ID. */
  fileId?: Text;

  /** The file name. */
  name: Text;

  /** The size of the file, in bytes. 0 for a file that the page of Claude sent inside the prompt with no size. */
  @minValue(0)
  sizeBytes: safeint;

  /** The media type of the file. */
  mediaType?: Text;
}

/** What kind of error occurred. */
enum ErrorCategory {
  /** The connection failed. */
  network: "network",

  /** HTTP status 401 or 403. */
  auth: "auth",

  /** HTTP status 429. */
  rateLimit: "rate-limit",

  /** HTTP status 500 to 599. */
  server: "server",

  /** Another HTTP status from 400 to 499. */
  other: "other",

  /** The employee stopped the answer before its end. */
  userStopped: "user-stopped",
}

/** A request did not end normally. */
model RequestError {
  ...Record<never>;
  ...RecordBase;
  type: "error";

  /** The conversation, if the app knows it. */
  threadId?: ThreadId;

  category: ErrorCategory;

  /** The method, origin and path of the request, with no query string. */
  endpoint: Text;

  /** The HTTP status, if the AI product answered with an error. */
  @minValue(400)
  @maxValue(599)
  httpStatus?: int32;

  /** The browser's error text, if the connection failed. */
  detail?: Text;

  /** The AI product's ID of the file, for a failed upload request, if the app knows it. The file-upload line of the file has the same ID. */
  fileId?: Text;

  /** The thread of the turn that started the subagent. Only on a line in the thread of a subagent. */
  parentThreadId?: ThreadId;
}

/** Why the app wrote a gap line. */
enum GapReason {
  /** A request to an address that the app does not know got a streamed answer. */
  unknownRequest: "unknown-request",

  /** A request to a known address does not have the expected form, for example a conversation request or the body of an upload request. */
  unreadableRequest: "unreadable-request",

  /** A response does not have the expected form, for example an answer stream or the response of an upload request. */
  unreadableResponse: "unreadable-response",

  /** The app stopped reading, for example because the page crashed or the app quit. */
  captureStopped: "capture-stopped",

  /** The AI product does not give the data to the browser, or the app could not ask for it or get it from the browser. */
  notAvailable: "not-available",

  /** The send buffer was full. The app did not keep some lines. */
  logFull: "log-full",

  /** OTEL refused some lines, and the client must not send them again. */
  refusedByOtel: "refused-by-otel",
}

/** Something that the app missed. */
model Gap {
  ...Record<never>;
  ...RecordBase;
  type: "gap";
  reason: GapReason;

  /** What the app could not read, and why, for people. It names fields and URL paths, never a value from the traffic. */
  message: Text;

  /** The conversation, if the app knows it. */
  threadId?: ThreadId;

  /** The method, origin and path of the request, with no query string. */
  endpoint?: Text;

  /** The AI product's ID of the file, for an upload request that the app cannot read, if the app knows it. The attachment line of the file has the same ID. */
  fileId?: Text;

  /** The thread of the turn that started the subagent. Only on a line in the thread of a subagent. */
  parentThreadId?: ThreadId;

  /** How many lines the app lost. Only for the reasons `log-full` and `refused-by-otel`. */
  @minValue(1)
  lostLines?: safeint;
}

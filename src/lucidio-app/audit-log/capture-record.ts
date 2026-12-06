/**
 * The lines of the event log. Each type matches one model of the contract,
 * contracts/lucidio-app/capture-record.tsp. The log structure,
 * docs/spec/log-structure.md, describes the lines for users. An optional
 * field that has no value is absent: never set it to undefined.
 */

/** The fields of each line. */
export interface RecordBase {
  /** The version of the line format. */
  readonly formatVersion: 1;
  /** When the event occurred, in UTC, with milliseconds. */
  readonly time: string;
  /** Goes up by one for each event, in the order of the events. It starts at 1 when the app starts. */
  readonly seq: number;
  /** The AI product. */
  readonly product: "chatgpt";
  /** The email of the employee's account in the AI product, or "unknown". */
  readonly user: string;
}

/** Text that the employee sent. */
interface PromptRecord extends RecordBase {
  readonly type: "prompt";
  readonly threadId: string;
  /** The ID of the prompt's message. */
  readonly messageId?: string;
  /** The model that the request names. */
  readonly model?: string;
  /** The text. Absent when the employee asks for a new answer to the same prompt. */
  readonly text?: string;
}

/** One file of an attachment line. */
interface AttachedFile {
  readonly name: string;
  readonly fileId?: string;
}

/** The files that one prompt uses. */
interface AttachmentRecord extends RecordBase {
  readonly type: "attachment";
  readonly threadId: string;
  readonly messageId: string;
  /** The files, in the order of the request. */
  readonly files: readonly [AttachedFile, ...AttachedFile[]];
}

/** The answer of the AI product. */
interface ResponseRecord extends RecordBase {
  readonly type: "response";
  readonly threadId: string;
  /** The text of the answer that the app received. */
  readonly text: string;
  /** True when the AI product finished the answer. */
  readonly complete: boolean;
  /** The thread of the turn that started the subagent. Only on a line in the thread of a subagent. */
  readonly parentThreadId?: string;
}

/** The AI agent calls a tool. */
interface ToolCallRecord extends RecordBase {
  readonly type: "tool-call";
  readonly threadId: string;
  readonly tool: string;
  readonly input?: string;
  /** The name of the subagent, for example "/root/story_review". Only on the lines of the start and the end of a subagent. */
  readonly subagent?: string;
  /** The thread of the subagent. Only on the lines of the start and the end of a subagent. */
  readonly subagentThreadId?: string;
}

/** A tool gives its result to the AI agent. */
interface ToolResponseRecord extends RecordBase {
  readonly type: "tool-response";
  readonly threadId: string;
  readonly tool: string;
  readonly output?: string;
  /** The name of the subagent, for example "/root/story_review". Only on the lines of the start and the end of a subagent. */
  readonly subagent?: string;
  /** The thread of the subagent. Only on the lines of the start and the end of a subagent. */
  readonly subagentThreadId?: string;
}

/**
 * What an entry of the scratch pad is: a short note before the work, the
 * summary of one step of the work, or how long the work took.
 */
export type ThinkingKind = "note" | "thought" | "recap";

/** One entry of the scratch pad that the page shows while the AI product works. It is never hidden reasoning. */
interface ThinkingRecord extends RecordBase {
  readonly type: "thinking";
  readonly threadId: string;
  readonly kind: ThinkingKind;
  /** The text that the page shows. It has one character or more. */
  readonly text: string;
}

/** A file that went to the AI product. */
interface FileUploadRecord extends RecordBase {
  readonly type: "file-upload";
  readonly fileId?: string;
  readonly name: string;
  readonly sizeBytes: number;
  readonly mediaType?: string;
}

/** A request did not end normally. */
interface ErrorRecord extends RecordBase {
  readonly type: "error";
  readonly threadId?: string;
  readonly category: "network" | "auth" | "rate-limit" | "server" | "other" | "user-stopped";
  /** The method, origin and path of the request, with no query. */
  readonly endpoint: string;
  /** The HTTP status, from 400 to 599. */
  readonly httpStatus?: number;
  /** The browser's error text. */
  readonly detail?: string;
  /** The AI product's ID of the file, for a failed upload request. */
  readonly fileId?: string;
  /** The thread of the turn that started the subagent. Only on a line in the thread of a subagent. */
  readonly parentThreadId?: string;
}

/** Something that the app missed. */
interface GapRecord extends RecordBase {
  readonly type: "gap";
  readonly reason: "unknown-request" | "unreadable-request" | "unreadable-response" | "capture-stopped" | "not-available";
  /** For people. It names fields and URL paths, never a value from the traffic. */
  readonly message: string;
  readonly threadId?: string;
  readonly endpoint?: string;
  /** The AI product's ID of the file, for an upload request that the app cannot read, if the app knows it. */
  readonly fileId?: string;
  /** The thread of the turn that started the subagent. Only on a line in the thread of a subagent. */
  readonly parentThreadId?: string;
}

/** One line of the event log. The `type` field tells which line it is. */
export type CaptureRecord =
  | PromptRecord
  | AttachmentRecord
  | ResponseRecord
  | ToolCallRecord
  | ToolResponseRecord
  | ThinkingRecord
  | FileUploadRecord
  | ErrorRecord
  | GapRecord;

/** Takes the lines that a reader writes, in their order. */
export interface RecordSink {
  write(record: CaptureRecord): void;
}

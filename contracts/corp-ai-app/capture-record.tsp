import "@typespec/json-schema";

using JsonSchema;

/**
 * The records that the Corp AI app writes to its local event log.
 * Each line of the log is one JSON object that matches `CaptureRecord`.
 *
 * In the browser capture spike, a record can contain conversation text.
 * Open decision 10 in the product brief decides if records keep the text.
 */
@jsonSchema
namespace Lucidio.CorpAiApp.Capture;

/** The AI products that the app can read. */
enum Vendor {
  chatgpt: "chatgpt",
}

/** One line of the event log. The `kind` property tells which record it is. */
union CaptureRecord {
  turn: ConversationTurn,
  gap: CaptureGap,
  status: CaptureStatus,
}

/** The properties that each record has. */
model RecordBase {
  /** The version of the record format. */
  formatVersion: 1;

  /** The time when the app wrote the record. */
  recordedAt: utcDateTime;
}

/** One prompt that the employee sent, and the answer that the AI product returned. */
model ConversationTurn {
  ...Record<never>;
  ...RecordBase;
  kind: "conversation.turn";
  vendor: Vendor;

  /** The ID of the conversation, if the request names it. */
  conversationId?: string;

  /** The model that the request names. The value is "auto" or similar when the AI product selects the model. */
  `model`?: string;

  /** The text that the employee sent. */
  prompt: string;

  /** The files that the employee attached to this prompt. The list is empty when there are none. */
  attachments: Attachment[];

  /** The text of the answer, as far as the app received it. Absent when the status is "unavailable". */
  answer?: string;

  /**
   * "complete": the AI product finished the answer.
   * "incomplete": the answer stopped before the end, for example because the employee stopped it.
   * "unavailable": the app could not read the answer. A capture gap record gives the reason.
   */
  answerStatus: "complete" | "incomplete" | "unavailable";
}

/** One file that the employee attached. The record never contains the content of the file. */
model Attachment {
  ...Record<never>;
  /** The file name that the AI product received. */
  name: string;

  /** The size of the file. */
  @minValue(0)
  sizeBytes: safeint;

  /** The media type that the AI product received, for example "text/csv". */
  mediaType?: string;

  /** The SHA-256 of the file content, in lowercase hexadecimal. Absent when the app could not read the content. A capture gap record then gives the reason. */
  @pattern("^[0-9a-f]{64}$")
  sha256?: string;
}

/** Why the app could not read a request or a response. */
enum CaptureGapReason {
  /** The request goes to a conversation endpoint, but its body does not have the expected form. */
  unknownRequestShape: "unknown-request-shape",

  /** The browser did not give the body of the request or the response. */
  bodyUnavailable: "body-unavailable",

  /** The app found an attachment, but could not read its content. */
  attachmentContentUnavailable: "attachment-content-unavailable",
}

/** The app expected to read a conversation turn and could not. The page continues as usual. */
model CaptureGap {
  ...Record<never>;
  ...RecordBase;
  kind: "capture.gap";
  vendor: Vendor;
  reason: CaptureGapReason;

  /** The method, origin and path of the request, for example "POST https://chatgpt.example/api/conversation". The query is not included, because it can contain tokens. */
  endpoint: string;
}

/** The capture started or stopped. */
model CaptureStatus {
  ...Record<never>;
  ...RecordBase;
  kind: "capture.status";
  state: "started" | "stopped";

  /** Why the capture stopped, as the browser reports it. */
  reason?: string;
}

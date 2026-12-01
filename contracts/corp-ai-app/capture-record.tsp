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
  upload: FileUpload,
  gap: CaptureGap,
}

/** The properties that each record has. */
model RecordBase {
  /** The version of the record format. */
  formatVersion: 1;

  /** When it occurred: the time when the browser sent the request, or when the capture stopped. */
  time: utcDateTime;

  /** The AI product. */
  vendor: Vendor;
}

/** One prompt that the employee sent, and the answer that the AI product returned. */
model ConversationTurn {
  ...Record<never>;
  ...RecordBase;
  kind: "conversation.turn";

  /** The ID of the conversation. The request names it, or, for a new conversation, the response gives it. */
  conversationId?: string;

  /** The model that the request names, for example "gpt-6-2". */
  `model`?: string;

  /** The text that the employee sent. Absent when the request has no new text, for example when the employee asks for a new answer. */
  prompt?: string;

  /** The files that this prompt uses. The list is empty when there are none. A file upload record has the details of each file. */
  attachments: AttachmentRef[];

  /** The text of the answer that the app read. */
  answer?: string;

  /** Why the answer is not complete, for example "stopped" when the employee stopped it, or the browser's error text. Present only when the answer is not complete. */
  answerGap?: string;
}

/** A file that a prompt uses. */
model AttachmentRef {
  ...Record<never>;

  /** The AI product's ID of the file. It is the same as the `fileId` of the file upload record. */
  fileId?: string;

  /** The file name. */
  name: string;

  /** The size of the file. */
  @minValue(0)
  sizeBytes?: safeint;

  /** The media type, for example "text/csv". */
  mediaType?: string;
}

/** A file that went to the AI product. The upload starts when the employee attaches the file, before the employee sends a prompt. The record never contains the content of the file. */
model FileUpload {
  ...Record<never>;
  ...RecordBase;
  kind: "file.upload";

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

/** Why the app wrote a gap record. */
enum GapReason {
  /** A POST request to the AI product got a streamed response, but the app could not read it. */
  unreadableRequest: "unreadable-request",

  /** The capture stopped, for example because the page crashed. */
  captureStopped: "capture-stopped",
}

/** Something that the app missed, with no turn or upload to put it on. The page continues as usual. */
model CaptureGap {
  ...Record<never>;
  ...RecordBase;
  kind: "capture.gap";
  reason: GapReason;

  /** The method, origin and path of the request, for example "POST https://chatgpt.example/api/conversation". There is no query, because it can contain tokens. Absent for "capture-stopped". */
  endpoint?: string;

  /** More detail from the browser, for example its error text. */
  detail?: string;
}

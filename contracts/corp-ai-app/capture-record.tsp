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

  /** The ID of the conversation, if the request names it. */
  conversationId?: string;

  /** The model that the request names. The value is "auto" or similar when the AI product selects the model. */
  `model`?: string;

  /** The text that the employee sent. Absent when the request has no new text, for example when the employee asks for a new answer. */
  prompt?: string;

  /** The files that the employee attached to this prompt. The list is empty when there are none. */
  attachments: Attachment[];

  /** The full text of the answer. Absent when the app did not get the full answer. */
  answer?: string;

  /** Why the answer is absent, as the browser reports it. Present only when `answer` is absent. */
  answerGap?: string;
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

  /** The SHA-256 of the file content, in lowercase hexadecimal. Absent when the app could not read the content. */
  @pattern("^[0-9a-f]{64}$")
  sha256?: string;

  /** Why the SHA-256 is absent. Present only when `sha256` is absent. */
  contentGap?: string;
}

/** Why the app wrote a gap record. */
enum GapReason {
  /** A POST request to the AI product got a streamed answer, but the app could not read it as a conversation turn. */
  unreadableRequest: "unreadable-request",

  /** The capture stopped, for example because the page crashed. */
  captureStopped: "capture-stopped",
}

/** Something that the app missed, with no conversation turn to put it on. The page continues as usual. */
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

import type { CaptureRecord } from "../../audit-log/capture-record.ts";
import type { RequestSent } from "../network-event.ts";
import { ProtobufMessage } from "../protobuf-message.ts";
import { ProtobufFields, UnreadField } from "./protobuf-fields.ts";

/** A file of `2.4` of a prompt: its name, and its file ID when the request has one. The page uploaded it. */
type UploadedFile = Extract<CaptureRecord, { type: "attachment" }>["files"][number];

/**
 * A file of `2.15` of a prompt (ticket T38): its name, its size in bytes, and
 * its media type when the request has one. The page sent it inside the
 * prompt, with no upload, so it has no file ID.
 */
type FileInside = Pick<Extract<CaptureRecord, { type: "file-upload" }>, "name" | "sizeBytes" | "mediaType">;

/** One file of a prompt: a file of `2.4`, or a file of `2.15` (see `FileInside`). */
type PromptFile = UploadedFile | FileInside;

/**
 * A body of `PerformAction` that the reader cannot read, and the cause. The
 * cause is a fixed text. It names field numbers only, never a value of the
 * request.
 */
export class UnreadablePrompt {
  constructor(
    readonly cause: string,
    /**
     * The conversation ID in field 1.2, when the class could read it. It is
     * the thread ID of the lines of the request. Undefined when the class
     * could not read the body or field 1.2.
     */
    readonly conversationId?: string,
  ) {}
}

/**
 * A body of `PerformAction` whose action the class does not know (ticket
 * T19). No field of the body after the head in field 1 is the field of an
 * action of the README.
 */
export class UnknownAction {
  constructor(
    /** The number of the first field of the body after field 1. Its number tells the action. */
    readonly field: number,
    /** The conversation ID in field 1.2, when the class can read it. */
    readonly conversationId: string | undefined,
  ) {}
}

/**
 * A change of the model inside a conversation: the action of field 27
 * (ticket T31). The page names the new model in `27.1.2`, in the form of
 * `2.7.2` of a prompt.
 */
export class ModelChange {
  constructor(
    /** The model in `27.1.2`. It is not empty. */
    readonly model: string,
    /**
     * The conversation ID in field 1.2. The model is the last model of this
     * conversation (ticket T15), and the ID is the thread ID of the error
     * line of a failed change.
     */
    readonly conversationId: string,
  ) {}
}

/**
 * A stop of an answer: the action of field 3 (ticket T17). The page names
 * the answer message that the employee stopped in `3.1`.
 */
export class Stop {
  constructor(
    /** The ID of the answer message in `3.1`. It is not empty. */
    readonly answerId: string,
    /**
     * The conversation ID in field 1.2, or undefined when the body has none.
     * It is the thread ID of the error line of a failed stop.
     */
    readonly conversationId: string | undefined,
  ) {}
}

/** A body of `PerformAction` whose action is not a prompt, for example the settings of the draft. */
interface NotAPrompt {
  readonly notAPrompt: true;
}

/**
 * The facts of one prompt of Claude (plan of more AI products, rule 12, and
 * tickets T14, T17, T19, T31 and T38). The page sends each change of a
 * conversation as `POST …/ConversationService/PerformAction`, with one
 * protobuf message as its body. The class reads the body with no schema, by
 * the field numbers of the README of the fixtures of Claude. Field 1 is the
 * head of each action, and one more field tells the action: 2 a prompt, 3 a
 * stop, 9 a setting of the conversation, 15 the settings of the draft, and
 * 27 a change of the model inside a conversation. In a prompt:
 *
 * - `1.2` is the conversation ID;
 * - `2.1` is the ID of the prompt message;
 * - `2.2` is the ID of the answer message (ticket T15);
 * - `2.3` is the text;
 * - `2.7.2` is the model, only in the first prompt of a new conversation;
 * - `2.4` is each file that the page uploaded: `2.4.1` its file ID, and
 *   `2.4.2` its name;
 * - `2.15` is each file that the page sends inside the prompt (ticket T38):
 *   `2.15.1` its name, `2.15.2` its size in bytes, and `2.15.3` its media
 *   type. `2.15.4` is all the text of the file: the class never reads it.
 *
 * In a change of the model, `1.2` is the conversation ID, and `27.1.2` is
 * the model (see `ModelChange`). In a stop, `1.2` is the conversation ID,
 * and `3.1` is the ID of the answer message (see `Stop`).
 *
 * The class reads only these fields. It never reads the ID of the page in
 * `1.1` or the bytes of `1.15`: they are secret values of the page. It has
 * no state.
 */
export class ClaudePromptRequest {
  /** The result of a body whose action is not a prompt, but an action that the class knows. */
  static readonly notAPrompt: NotAPrompt = { notAPrompt: true };
  /** The field of the prompt. */
  private static readonly promptField = 2;
  /** The field of a change of the model inside a conversation (ticket T31). */
  private static readonly modelChangeField = 27;
  /** The field of a stop (ticket T17). */
  private static readonly stopField = 3;
  /** The fields of the other actions that the class knows: a setting of the conversation, and the settings of the draft. */
  private static readonly otherActions: ReadonlySet<number> = new Set([9, 15]);
  private static readonly noBody = new UnreadablePrompt("The request has no body.");
  private static readonly noConversation = new UnreadablePrompt("The body has no conversation ID in field 1.2.");
  private static readonly noText = new UnreadField("The prompt has no text in field 2.3.");
  /** The cause of a file inside the prompt with a name and no size: its file-upload line needs the size (ticket T38). */
  private static readonly noFileSize = new UnreadField("A file in field 2.15 has a name and no size in field 2.15.2.");
  /** The cause of a file inside the prompt whose size is larger than the largest whole number of a line. */
  private static readonly largeFileSize = new UnreadField("The size in field 2.15.2 is too large.");
  /** The cause of a change of the model with no model. It is a text, because the cause also has the conversation ID. */
  private static readonly noModel = "The change of the model has no model in field 27.1.2.";
  private static readonly noModelConversation = new UnreadablePrompt("The change of the model has no conversation ID in field 1.2.");
  /** The cause of a stop with no ID of the answer message. It is a text, because the cause also has the conversation ID. */
  private static readonly noStopAnswer = "The stop has no ID of the answer message in field 3.1.";
  /** The cause of a body with no action. It is a text, because the cause also has the conversation ID. */
  private static readonly noAction = "The body has no action: it has only field 1.";

  private constructor(
    /** The conversation ID. It is the thread ID of the lines. */
    readonly conversationId: string,
    /** The ID of the prompt message. */
    readonly messageId: string | undefined,
    /** The ID of the answer message in `2.2`. The events of the answer in the stream have it (ticket T15). */
    readonly answerId: string | undefined,
    /** The model of the request. Only the first prompt of a new conversation has it. */
    readonly model: string | undefined,
    readonly text: string,
    /** The files of the prompt: each file of `2.4`, and then each file of `2.15`, each list in the order of the request. */
    readonly files: readonly PromptFile[],
  ) {}

  /**
   * Reads the bytes of the body of a request of `PerformAction`. Gives the
   * facts of the prompt, the `ModelChange` of a change of the model, the
   * `Stop` of a stop, `notAPrompt` when the action is another action that the
   * class knows, an `UnknownAction` when the class does not know the action,
   * or the cause when the class cannot read the body: the request has no body
   * or a body of 0 bytes, the body is not a protobuf message, the body has
   * only field 1, the prompt has no conversation ID or no text, the change of
   * the model has no model or no conversation ID, the stop has no ID of the
   * answer message, a file inside the prompt has a name and no size or a
   * size that is too large (ticket T38), or a field that the class reads has
   * the wrong type or more than one value.
   *
   * The body has field 2: it is a prompt. Else the body has field 27: it is a
   * change of the model. A change of the model that the class cannot read
   * must give a cause, so field 27 comes before the fields 3, 9 and 15 (ticket
   * T31). Else the body has field 3: it is a stop. For the same reason, field
   * 3 comes before the fields 9 and 15 (ticket T17). Else a field 9 or 15
   * tells another action that the class knows. A field that the class does
   * not know next to the field of a known action does not change the action.
   * An empty ID, model or name counts as absent. A file with no name is left
   * out.
   */
  static read(request: RequestSent): ClaudePromptRequest | ModelChange | Stop | NotAPrompt | UnknownAction | UnreadablePrompt {
    // A body of 0 bytes is a protobuf message with no field: it has no field 1 either.
    if (request.bytes === undefined || request.bytes.length === 0) return ClaudePromptRequest.noBody;
    const message = ProtobufMessage.read(request.bytes);
    if (!(message instanceof ProtobufMessage)) return new UnreadablePrompt(`The body is not a protobuf message: ${message.cause}.`);
    const body = ProtobufFields.of(message);
    if (body.has(ClaudePromptRequest.promptField)) return ClaudePromptRequest.prompt(body);
    if (body.has(ClaudePromptRequest.modelChangeField)) return ClaudePromptRequest.modelChange(body);
    if (body.has(ClaudePromptRequest.stopField)) return ClaudePromptRequest.stop(body);
    const actions = body.numbers().filter((number) => number !== 1);
    if (actions.some((number) => ClaudePromptRequest.otherActions.has(number))) return ClaudePromptRequest.notAPrompt;
    const conversationId = ClaudePromptRequest.conversationOf(body);
    const [unknown] = actions;
    return unknown === undefined ? new UnreadablePrompt(ClaudePromptRequest.noAction, conversationId) : new UnknownAction(unknown, conversationId);
  }

  /**
   * The change of the model in `27.1.2`, or the cause when the class cannot
   * read a model that is not empty, or a conversation ID that is not empty
   * in `1.2`. The reader keeps the last model for each conversation, so a
   * change of the model needs the conversation ID (ticket T15). The cause
   * about the model comes first, and has the conversation ID when the class
   * can read it.
   */
  private static modelChange(body: ProtobufFields): ModelChange | UnreadablePrompt {
    const model = body.text(ClaudePromptRequest.modelChangeField, 1, 2);
    if (typeof model !== "string" || model === "") {
      const cause = model instanceof UnreadField ? model.cause : ClaudePromptRequest.noModel;
      return new UnreadablePrompt(cause, ClaudePromptRequest.conversationOf(body));
    }
    const conversationId = body.text(1, 2);
    if (conversationId instanceof UnreadField) return new UnreadablePrompt(conversationId.cause);
    return conversationId === undefined || conversationId === "" ? ClaudePromptRequest.noModelConversation : new ModelChange(model, conversationId);
  }

  /**
   * The stop with the ID of the answer message in `3.1` (ticket T17), or the
   * cause: `3.1` has no ID that is not empty, or a field on the path `3.1`
   * or `1.2` has the wrong type or more than one value. The stop finds its
   * answer by that ID, so it needs no conversation ID: a stop with no `1.2`,
   * or an empty one, has none. The cause about `3.1` comes first, and has
   * the conversation ID when the class can read it.
   */
  private static stop(body: ProtobufFields): Stop | UnreadablePrompt {
    const answerId = body.text(ClaudePromptRequest.stopField, 1);
    if (typeof answerId !== "string" || answerId === "") {
      const cause = answerId instanceof UnreadField ? answerId.cause : ClaudePromptRequest.noStopAnswer;
      return new UnreadablePrompt(cause, ClaudePromptRequest.conversationOf(body));
    }
    const conversationId = body.text(1, 2);
    if (conversationId instanceof UnreadField) return new UnreadablePrompt(conversationId.cause);
    return new Stop(answerId, ClaudePromptRequest.nonEmpty(conversationId));
  }

  /** The conversation ID in field 1.2, or undefined when the class cannot read it. */
  private static conversationOf(body: ProtobufFields): string | undefined {
    const conversationId = body.text(1, 2);
    return typeof conversationId === "string" ? ClaudePromptRequest.nonEmpty(conversationId) : undefined;
  }

  /** The facts of a prompt, or the cause. A cause after the class read field 1.2 has the conversation ID. */
  private static prompt(body: ProtobufFields): ClaudePromptRequest | UnreadablePrompt {
    const conversationId = body.text(1, 2);
    if (conversationId instanceof UnreadField) return new UnreadablePrompt(conversationId.cause);
    if (conversationId === undefined || conversationId === "") return ClaudePromptRequest.noConversation;
    const prompt = ClaudePromptRequest.promptIn(body, conversationId);
    return prompt instanceof UnreadField ? new UnreadablePrompt(prompt.cause, conversationId) : prompt;
  }

  /** The facts of a prompt in the conversation with this ID, or the cause. */
  private static promptIn(body: ProtobufFields, conversationId: string): ClaudePromptRequest | UnreadField {
    const text = body.text(2, 3);
    if (text instanceof UnreadField) return text;
    if (text === undefined || text === "") return ClaudePromptRequest.noText;
    const messageId = body.text(2, 1);
    if (messageId instanceof UnreadField) return messageId;
    const answerId = body.text(2, 2);
    if (answerId instanceof UnreadField) return answerId;
    const model = body.text(2, 7, 2);
    if (model instanceof UnreadField) return model;
    const files = ClaudePromptRequest.filesOf(body);
    if (files instanceof UnreadField) return files;
    const [message, answer, requestModel] = [messageId, answerId, model].map((value) => ClaudePromptRequest.nonEmpty(value));
    return new ClaudePromptRequest(conversationId, message, answer, requestModel, text, files);
  }

  /** The files in `2.4`, and then the files in `2.15`, each list in its order. A file with no name is left out. */
  private static filesOf(body: ProtobufFields): PromptFile[] | UnreadField {
    const uploaded = ClaudePromptRequest.uploadedFiles(body);
    if (uploaded instanceof UnreadField) return uploaded;
    const inside = ClaudePromptRequest.filesInside(body);
    return inside instanceof UnreadField ? inside : [...uploaded, ...inside];
  }

  /** The files in `2.4`, in their order. A file with no name is left out. */
  private static uploadedFiles(body: ProtobufFields): UploadedFile[] | UnreadField {
    const messages = body.messages(2, 4);
    if (messages instanceof UnreadField) return messages;
    const files: UploadedFile[] = [];
    for (const file of messages) {
      const fileId = file.text(1);
      if (fileId instanceof UnreadField) return fileId;
      const name = file.text(2);
      if (name instanceof UnreadField) return name;
      const id = ClaudePromptRequest.nonEmpty(fileId);
      if (name !== undefined && name !== "") files.push({ name, ...(id === undefined ? {} : { fileId: id }) });
    }
    return files;
  }

  /**
   * The files in `2.15`, in their order (ticket T38), or the cause. The class
   * reads the name, the size and the media type of each file, also of a file
   * with no name, and never the text in `2.15.4`. A file with no name is left
   * out. A media type that is absent or empty is not in the file. A file with
   * a name must have a size that a line can have: a whole number up to
   * `Number.MAX_SAFE_INTEGER`.
   */
  private static filesInside(body: ProtobufFields): FileInside[] | UnreadField {
    const messages = body.messages(2, 15);
    if (messages instanceof UnreadField) return messages;
    const files: FileInside[] = [];
    for (const file of messages) {
      const name = file.text(1);
      if (name instanceof UnreadField) return name;
      const size = file.number(2);
      if (size instanceof UnreadField) return size;
      const mediaType = file.text(3);
      if (mediaType instanceof UnreadField) return mediaType;
      if (name === undefined || name === "") continue;
      if (size === undefined) return ClaudePromptRequest.noFileSize;
      if (size > BigInt(Number.MAX_SAFE_INTEGER)) return ClaudePromptRequest.largeFileSize;
      const type = ClaudePromptRequest.nonEmpty(mediaType);
      files.push({ name, sizeBytes: Number(size), ...(type === undefined ? {} : { mediaType: type }) });
    }
    return files;
  }

  private static nonEmpty(value: string | undefined): string | undefined {
    return value === "" ? undefined : value;
  }
}

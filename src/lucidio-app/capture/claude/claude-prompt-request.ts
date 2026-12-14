import type { CaptureRecord } from "../../audit-log/capture-record.ts";
import type { RequestSent } from "../network-event.ts";
import { type ProtobufField, ProtobufMessage } from "../protobuf-message.ts";

/** One file of a prompt: its name, and its file ID when the request has one. */
type PromptFile = Extract<CaptureRecord, { type: "attachment" }>["files"][number];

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
     * The conversation ID in field 1.2, when the class can read it. It is the
     * thread ID of the error line of a failed change. A change of the model
     * needs no conversation ID.
     */
    readonly conversationId: string | undefined,
  ) {}
}

/** A body of `PerformAction` whose action is not a prompt, for example a stop or the settings of the draft. */
interface NotAPrompt {
  readonly notAPrompt: true;
}

/**
 * The fields of a protobuf message with no schema, read by the path of
 * their numbers, for example 2, 7, 2 for the model. Each method checks the
 * type of each field on the path. A field that the message does not have
 * gives undefined, as an absent field of protobuf. A field that is not a
 * list must have one value. An empty path names no field.
 */
class FieldPath {
  private constructor(
    private readonly message: ProtobufMessage,
    /** The path of the message in the body, for the causes. Empty for the body. */
    private readonly path: readonly number[],
  ) {}

  /** The fields of the body, or the cause when the bytes are not a protobuf message. */
  static read(bytes: Uint8Array): FieldPath | UnreadablePrompt {
    const message = ProtobufMessage.read(bytes);
    return message instanceof ProtobufMessage ? new FieldPath(message, []) : new UnreadablePrompt(`The body is not a protobuf message: ${message.cause}.`);
  }

  /** True when the message has the field with this number. */
  has(number: number): boolean {
    return this.message.field(number).length > 0;
  }

  /** The number of each field of the message, in the order of the message. */
  numbers(): number[] {
    return this.message.fields.map((field) => field.number);
  }

  /** The text at the path. */
  text(...path: readonly number[]): string | undefined | UnreadablePrompt {
    const field = this.one(path);
    if (field === undefined || field instanceof UnreadablePrompt) return field;
    const text = field.wireType === "length" ? ProtobufMessage.text(field.bytes) : undefined;
    return text ?? FieldPath.wrongType([...this.path, ...path], "a text");
  }

  /** Each value of the last field of the path, as a message, in the order of the message. */
  messages(...path: readonly number[]): FieldPath[] | UnreadablePrompt {
    const [number, ...rest] = path;
    if (number === undefined) return [];
    if (rest.length > 0) {
      const child = this.child(number);
      return child === undefined ? [] : child instanceof UnreadablePrompt ? child : child.messages(...rest);
    }
    const messages: FieldPath[] = [];
    for (const field of this.message.field(number)) {
      const message = this.asMessage(field);
      if (message instanceof UnreadablePrompt) return message;
      messages.push(message);
    }
    return messages;
  }

  /** The one value of the field at the path. */
  private one(path: readonly number[]): ProtobufField | undefined | UnreadablePrompt {
    const [number, ...rest] = path;
    if (number === undefined) return undefined;
    if (rest.length > 0) {
      const child = this.child(number);
      return child === undefined || child instanceof UnreadablePrompt ? child : child.one(rest);
    }
    const [field, ...others] = this.message.field(number);
    return others.length > 0 ? new UnreadablePrompt(`Field ${[...this.path, number].join(".")} has more than one value.`) : field;
  }

  /** The one value of the field with this number, as a message. */
  private child(number: number): FieldPath | undefined | UnreadablePrompt {
    const field = this.one([number]);
    return field === undefined || field instanceof UnreadablePrompt ? field : this.asMessage(field);
  }

  /** A field of this message, as a message. */
  private asMessage(field: ProtobufField): FieldPath | UnreadablePrompt {
    const path = [...this.path, field.number];
    const message = field.wireType === "length" ? ProtobufMessage.read(field.bytes) : undefined;
    return message instanceof ProtobufMessage ? new FieldPath(message, path) : FieldPath.wrongType(path, "a message");
  }

  private static wrongType(path: readonly number[], kind: string): UnreadablePrompt {
    return new UnreadablePrompt(`Field ${path.join(".")} is not ${kind}.`);
  }
}

/**
 * The facts of one prompt of Claude (plan of more AI products, rule 12, and
 * tickets T14, T19 and T31). The page sends each change of a conversation as
 * `POST …/ConversationService/PerformAction`, with one protobuf message as
 * its body. The class reads the body with no schema, by the field numbers of
 * the README of the fixtures of Claude. Field 1 is the head of each action,
 * and one more field tells the action: 2 a prompt, 3 a stop, 9 a setting of
 * the conversation, 15 the settings of the draft, and 27 a change of the
 * model inside a conversation. In a prompt:
 *
 * - `1.2` is the conversation ID;
 * - `2.1` is the ID of the prompt message;
 * - `2.3` is the text;
 * - `2.7.2` is the model, only in the first prompt of a new conversation;
 * - `2.4` is each file: `2.4.1` its file ID, and `2.4.2` its name.
 *
 * In a change of the model, `1.2` is the conversation ID, when the class can
 * read it, and `27.1.2` is the model (see `ModelChange`).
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
  /** The fields of the actions that are not a prompt: a stop, a setting of the conversation, and the settings of the draft. */
  private static readonly otherActions: ReadonlySet<number> = new Set([3, 9, 15]);
  private static readonly noBody = new UnreadablePrompt("The request has no body.");
  private static readonly noConversation = new UnreadablePrompt("The body has no conversation ID in field 1.2.");
  private static readonly noText = new UnreadablePrompt("The prompt has no text in field 2.3.");
  /** The cause of a change of the model with no model. It is a text, because the cause also has the conversation ID. */
  private static readonly noModel = "The change of the model has no model in field 27.1.2.";
  /** The cause of a body with no action. It is a text, because the cause also has the conversation ID. */
  private static readonly noAction = "The body has no action: it has only field 1.";

  private constructor(
    /** The conversation ID. It is the thread ID of the lines. */
    readonly conversationId: string,
    /** The ID of the prompt message. */
    readonly messageId: string | undefined,
    /** The model of the request. Only the first prompt of a new conversation has it. */
    readonly model: string | undefined,
    readonly text: string,
    /** The files of the prompt, in the order of the request. */
    readonly files: readonly PromptFile[],
  ) {}

  /**
   * Reads the bytes of the body of a request of `PerformAction`. Gives the
   * facts of the prompt, the `ModelChange` of a change of the model,
   * `notAPrompt` when the action is another action that the class knows, an
   * `UnknownAction` when the class does not know the action, or the cause
   * when the class cannot read the body: the request has no body or a body of
   * 0 bytes, the body is not a protobuf message, the body has only field 1,
   * the prompt has no conversation ID or no text, the change of the model
   * has no model, or a field that the class reads has the wrong type or more
   * than one value.
   *
   * The body has field 2: it is a prompt. Else the body has field 27: it is a
   * change of the model. A change of the model that the class cannot read
   * must give a cause, so field 27 comes before the fields 3, 9 and 15 (ticket
   * T31). Else a field 3, 9 or 15 tells another action that the class knows.
   * A field that the class does not know next to the field of a known action
   * does not change the action. An empty ID, model or name counts as absent.
   * A file with no name is left out.
   */
  static read(request: RequestSent): ClaudePromptRequest | ModelChange | NotAPrompt | UnknownAction | UnreadablePrompt {
    // A body of 0 bytes is a protobuf message with no field: it has no field 1 either.
    if (request.bytes === undefined || request.bytes.length === 0) return ClaudePromptRequest.noBody;
    const body = FieldPath.read(request.bytes);
    if (body instanceof UnreadablePrompt) return body;
    if (body.has(ClaudePromptRequest.promptField)) return ClaudePromptRequest.prompt(body);
    if (body.has(ClaudePromptRequest.modelChangeField)) return ClaudePromptRequest.modelChange(body);
    const actions = body.numbers().filter((number) => number !== 1);
    if (actions.some((number) => ClaudePromptRequest.otherActions.has(number))) return ClaudePromptRequest.notAPrompt;
    const conversationId = ClaudePromptRequest.conversationOf(body);
    const [unknown] = actions;
    return unknown === undefined ? new UnreadablePrompt(ClaudePromptRequest.noAction, conversationId) : new UnknownAction(unknown, conversationId);
  }

  /**
   * The change of the model in `27.1.2`, or the cause when the class cannot
   * read a model that is not empty. The change and the cause have the
   * conversation ID when the class can read it. The change of the model does
   * not need the conversation ID.
   */
  private static modelChange(body: FieldPath): ModelChange | UnreadablePrompt {
    const model = body.text(ClaudePromptRequest.modelChangeField, 1, 2);
    const conversationId = ClaudePromptRequest.conversationOf(body);
    if (typeof model === "string" && model !== "") return new ModelChange(model, conversationId);
    const cause = model instanceof UnreadablePrompt ? model.cause : ClaudePromptRequest.noModel;
    return new UnreadablePrompt(cause, conversationId);
  }

  /** The conversation ID in field 1.2, or undefined when the class cannot read it. */
  private static conversationOf(body: FieldPath): string | undefined {
    const conversationId = body.text(1, 2);
    return typeof conversationId === "string" ? ClaudePromptRequest.nonEmpty(conversationId) : undefined;
  }

  /** The facts of a prompt, or the cause. A cause after the class read field 1.2 has the conversation ID. */
  private static prompt(body: FieldPath): ClaudePromptRequest | UnreadablePrompt {
    const conversationId = body.text(1, 2);
    if (conversationId instanceof UnreadablePrompt) return conversationId;
    if (conversationId === undefined || conversationId === "") return ClaudePromptRequest.noConversation;
    const prompt = ClaudePromptRequest.promptIn(body, conversationId);
    return prompt instanceof UnreadablePrompt ? new UnreadablePrompt(prompt.cause, conversationId) : prompt;
  }

  /** The facts of a prompt in the conversation with this ID, or the cause. */
  private static promptIn(body: FieldPath, conversationId: string): ClaudePromptRequest | UnreadablePrompt {
    const text = body.text(2, 3);
    if (text instanceof UnreadablePrompt) return text;
    if (text === undefined || text === "") return ClaudePromptRequest.noText;
    const messageId = body.text(2, 1);
    if (messageId instanceof UnreadablePrompt) return messageId;
    const model = body.text(2, 7, 2);
    if (model instanceof UnreadablePrompt) return model;
    const files = ClaudePromptRequest.filesOf(body);
    if (files instanceof UnreadablePrompt) return files;
    return new ClaudePromptRequest(conversationId, ClaudePromptRequest.nonEmpty(messageId), ClaudePromptRequest.nonEmpty(model), text, files);
  }

  /** The files in `2.4`, in their order. A file with no name is left out. */
  private static filesOf(body: FieldPath): PromptFile[] | UnreadablePrompt {
    const messages = body.messages(2, 4);
    if (messages instanceof UnreadablePrompt) return messages;
    const files: PromptFile[] = [];
    for (const file of messages) {
      const fileId = file.text(1);
      if (fileId instanceof UnreadablePrompt) return fileId;
      const name = file.text(2);
      if (name instanceof UnreadablePrompt) return name;
      const id = ClaudePromptRequest.nonEmpty(fileId);
      if (name !== undefined && name !== "") files.push({ name, ...(id === undefined ? {} : { fileId: id }) });
    }
    return files;
  }

  private static nonEmpty(value: string | undefined): string | undefined {
    return value === "" ? undefined : value;
  }
}

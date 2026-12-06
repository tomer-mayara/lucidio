import type { CaptureRecord } from "../../audit-log/capture-record.ts";
import { JsonObject } from "../json-object.ts";
import type { RequestSent } from "../network-event.ts";
import { RequestGap } from "./chatgpt-exchange.ts";

/** One file of an attachment line. */
type AttachedFile = Extract<CaptureRecord, { type: "attachment" }>["files"][number];

/** The fields of the attachment line of a prompt. */
interface Attachment {
  /** The message ID of the prompt. */
  readonly messageId: string;
  readonly files: readonly [AttachedFile, ...AttachedFile[]];
}

/** A conversation request that the reader cannot read: its gap line, and the thread ID of its lines, if the body names one. */
interface UnreadableRequest {
  readonly gap: RequestGap;
  /** The `conversation_id` of the body, when it is a text. */
  readonly threadId: string | undefined;
}

/** The fields of a conversation request that the lines use. */
export class ConversationRequest {
  private static readonly noBody = ConversationRequest.unreadable("The request has no body.");
  private static readonly notObject = ConversationRequest.unreadable("The body is not a JSON object.");
  private static readonly noMessages = ConversationRequest.unreadable("The body has no messages.");
  private static readonly noParts = ConversationRequest.unreadable("The body has no messages[0].content.parts.");
  private static readonly noIds = ConversationRequest.unreadable("The body has no conversation_id and no messages[0].id.");

  private constructor(
    /** The method, the origin and the path of the request. */
    readonly endpoint: string,
    readonly conversationId: string | undefined,
    readonly messageId: string | undefined,
    readonly model: string | undefined,
    readonly text: string | undefined,
    /** The fields of the attachment line, when the prompt has one. */
    readonly attachment: Attachment | undefined,
  ) {}

  /**
   * Reads the JSON body. The prompt is in `messages[0].content.parts`, and
   * its text is the parts that are a text. A new answer to the same prompt
   * has no message. Another `action`, a second message, or a part that is
   * not a text, for example an image, is not a gap.
   *
   * Gives the gap line when the reader cannot read the request (plan, rule
   * 13): the body is missing or is not a JSON object, or it has no
   * `messages`, no `messages[0].content.parts`, or no `conversation_id` and
   * no `messages[0].id`. The message of the gap line names the first check
   * that failed.
   */
  static read(request: RequestSent): ConversationRequest | UnreadableRequest {
    if (request.body === undefined) return { gap: ConversationRequest.noBody, threadId: undefined };
    const body = JsonObject.parse(request.body);
    if (body === undefined) return { gap: ConversationRequest.notObject, threadId: undefined };
    const conversationId = body.text("conversation_id");
    const messages = body.array("messages");
    if (messages === undefined) return { gap: ConversationRequest.noMessages, threadId: conversationId };
    const message = JsonObject.from(messages[0]);
    const parts = message?.object("content")?.array("parts");
    if (messages.length > 0 && parts === undefined) return { gap: ConversationRequest.noParts, threadId: conversationId };
    const messageId = message?.text("id");
    if (conversationId === undefined && messageId === undefined) return { gap: ConversationRequest.noIds, threadId: undefined };
    const text = ConversationRequest.textOf(parts);
    const attachment = ConversationRequest.attachmentOf(messageId, message);
    return new ConversationRequest(`${request.method} ${request.url}`, conversationId, messageId, body.text("model"), text, attachment);
  }

  /**
   * The text of the prompt: the parts that are a text, joined in order with
   * nothing between them, as for a message in the answer stream. A part that
   * is not a text, for example an image, is left out. Undefined when no part
   * is a text.
   */
  private static textOf(parts: readonly unknown[] | undefined): string | undefined {
    const texts = parts?.filter((part) => typeof part === "string") ?? [];
    return texts.length === 0 ? undefined : texts.join("");
  }

  /**
   * The attachment line of the prompt: the files in
   * `messages[0].metadata.attachments`, in their order, each with its `name`,
   * and with its `id` as the file ID when it is a text. A file with no name
   * is left out. Undefined when the prompt has no message ID, or no file is
   * left.
   */
  private static attachmentOf(messageId: string | undefined, message: JsonObject | undefined): Attachment | undefined {
    const files = (message?.object("metadata")?.array("attachments") ?? []).flatMap((item) => {
      const file = JsonObject.from(item);
      const name = file?.text("name");
      const fileId = file?.text("id");
      return name === undefined ? [] : [{ name, ...(fileId === undefined ? {} : { fileId }) }];
    });
    const [first, ...others] = files;
    return messageId === undefined || first === undefined ? undefined : { messageId, files: [first, ...others] };
  }

  /** The gap line of a conversation request that the reader cannot read, with this message. */
  private static unreadable(message: string): RequestGap {
    return new RequestGap("unreadable-request", message);
  }
}

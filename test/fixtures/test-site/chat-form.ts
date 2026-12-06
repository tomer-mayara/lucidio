import { ChatBackend } from "./chat-backend.ts";

/** A change that the AI product can make to the form of its chat. See `ChatForm`. */
export type ChatChange = "request-form" | "request-address" | "answer-form";

/**
 * The form of the chat of the test AI product: the address and the form of
 * its conversation request, and the channel of its answer message. The
 * default is the form of ChatGPT in test/fixtures/chatgpt/. The AI product
 * can change the form, as ChatGPT can change its site. The page and the
 * backend operate as usual after each change, but the app cannot read the
 * changed request or answer:
 *
 * - `request-form`: the page sends the prompt in `messages[0].content.text`,
 *   with no `content.parts`.
 * - `request-address`: the page sends each prompt to
 *   `POST /backend-api/g/conversation`. The backend answers there in the same
 *   way, and no longer at the usual address.
 * - `answer-form`: the answer message comes on the channel `answer`, not on
 *   the channel `final`. The page shows the text of that channel.
 */
export class ChatForm {
  /** The path of the conversation request after the change `request-address`. */
  static readonly movedConversationPath = "/backend-api/g/conversation";
  private static readonly usualAnswerChannel = "final";
  private static readonly changedAnswerChannel = "answer";

  private readonly changes = new Set<ChatChange>();

  /** Makes the change. The page uses the form that it gets when it loads, so make the change before the page loads. */
  change(change: ChatChange): void {
    this.changes.add(change);
  }

  /** The path of the conversation request. */
  get conversationPath(): string {
    return this.changes.has("request-address") ? ChatForm.movedConversationPath : ChatBackend.conversationPath;
  }

  /** True when the page sends the prompt in `content.text`, with no `content.parts`. */
  get promptInText(): boolean {
    return this.changes.has("request-form");
  }

  /** The channel of the answer message. */
  get answerChannel(): string {
    return this.changes.has("answer-form") ? ChatForm.changedAnswerChannel : ChatForm.usualAnswerChannel;
  }
}

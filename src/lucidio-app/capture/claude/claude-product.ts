import type { RecordSink, SeqCounter } from "../../audit-log/capture-record.ts";
import type { NetworkReader } from "../network-event.ts";
import type { MessageCompression } from "../protobuf-message.ts";
import type { RecordingRules } from "../recording-rules.ts";
import type { WebProduct } from "../web-product.ts";
import { ClaudeReader } from "./claude-reader.ts";

/**
 * The declaration of the Claude web app (plan of more AI products, "The
 * product catalog"). It has no own requests: the sign-in of Claude is a
 * cookie, and the app sends no request of its own to Claude.
 */
export class ClaudeProduct implements WebProduct {
  readonly id = "claude-webapp";
  readonly name = "Claude";
  readonly startPage = new URL("https://claude.ai/");
  /**
   * On the disk, in the data folder of the app, and separate from the
   * employee's usual browser. The sign-in stays after a restart. It is not
   * the partition of ChatGPT, so the sign-in of one product does not sign in
   * the other (rule 4).
   */
  readonly partition = "persist:claude";
  /**
   * The hosts of the Google sign-in. "Continue with Google" goes to
   * accounts.google.com, and after 2-Step Verification to
   * accounts.youtube.com, as for ChatGPT. The owner's check before ticket T26
   * confirms these hosts. The sign-in with the link in an email is on the
   * host of Claude, so it needs no host here.
   */
  readonly signInHosts: readonly string[] = ["accounts.google.com", "accounts.youtube.com"];
  /**
   * The traffic recorder reads the bodies of these paths only (plan of more
   * AI products, rule 15, and the facts F2 to F10). The four RPC paths of
   * the chat have protobuf bodies. Claude lists only the response body of
   * the upload: the request body has the bytes of the file. Claude does not
   * list the account request (fact F7): its response has the name of the
   * account. In a prompt, `2.15.4` has all the text of a file that the page
   * sends inside the prompt, or of a pasted text, so the recorder leaves it
   * out (ticket ER01).
   */
  readonly recordingRules: RecordingRules = {
    pathsWithNoBody: [],
    pathsWithBody: [
      ...["PerformAction", "StreamTimeline", "GetNewConversationDefaults", "ReadConversation"].map((method) => ({
        path: `${ClaudeReader.conversationService}/${method}`,
        requestBody: "protobuf" as const,
        responseBody: "protobuf" as const,
        ...(method === "PerformAction" ? { requestFieldsLeftOut: ["2.15.4"] } : {}),
      })),
      { path: "/api/*/upload", responseBody: "text" },
      { path: "/api/organizations/*/model_selector_state/chat", requestBody: "text", responseBody: "text" },
      { path: "/api/auth/logout", requestBody: "text", responseBody: "text" },
    ],
  };
  /** A packaged app does not offer Claude (rule 3). Ticket T25 releases it. */
  readonly availability = "development";

  constructor(
    /**
     * Removes the compression of a compressed frame of the answer stream
     * (ticket T15). The catalog gives the class of `shell/`, because
     * `capture/` imports no module of Node.js.
     */
    private readonly compression: MessageCompression,
  ) {}

  reader(address: URL, sink: RecordSink, sequence: SeqCounter): NetworkReader {
    return new ClaudeReader(this.id, address, sink, sequence, this.compression);
  }
}

import type { RecordSink, SeqCounter } from "../../audit-log/capture-record.ts";
import type { NetworkReader } from "../network-event.ts";
import type { ProductRequests } from "../product-request.ts";
import type { RecordingRules } from "../recording-rules.ts";
import type { OwnRequests, WebProduct } from "../web-product.ts";
import { ChatGptReader } from "./chatgpt-reader.ts";

/** The declaration of the ChatGPT web app (plan of more AI products, "The product catalog"). */
export class ChatGptProduct implements WebProduct {
  readonly id = "chatgpt-webapp";
  readonly name = "ChatGPT";
  readonly startPage = new URL("https://chatgpt.com/");
  /**
   * On the disk, in the data folder of the app, and separate from the
   * employee's usual browser. The sign-in stays after a restart. The name is
   * the name of the earlier versions, so that the employee keeps the sign-in.
   */
  readonly partition = "persist:chatgpt";
  /**
   * The person who signs in to chatgpt.com in the app completes this list.
   * "Continue with Google" goes to accounts.google.com, and after 2-Step
   * Verification to accounts.youtube.com (seen on 1 December 2026).
   */
  readonly signInHosts: readonly string[] = ["auth.openai.com", "accounts.google.com", "accounts.youtube.com"];
  /**
   * The page sends its sign-in on its requests to `/backend-api/`: a Bearer
   * token in `authorization`, the `chatgpt-account-id` header and the `oai-*`
   * headers. The only address that the app requests itself is the final
   * response of a subagent (browser capture plan, rules 1 and 18). The page
   * tells its account on `GET /backend-api/me`: the reader checks the account
   * there.
   */
  readonly ownRequests: OwnRequests = {
    apiPath: "/backend-api/",
    paths: ["/backend-api/flora/subagent/thread/turns"],
    accountCheckPath: "/backend-api/me",
    tokenHeader: "authorization",
    signInHeaders: ["chatgpt-account-id"],
    signInHeaderStarts: ["oai-"],
  };
  /** The response body of `/api/auth/session` has the sign-in token of the page. */
  readonly recordingRules: RecordingRules = { pathsWithNoBody: ["/api/auth/session"] };
  /** A packaged app offers ChatGPT. */
  readonly availability = "released";

  reader(address: URL, sink: RecordSink, sequence: SeqCounter, requests: ProductRequests, reportError: (error: unknown) => void): NetworkReader {
    return new ChatGptReader(this.id, address, this.ownRequests.accountCheckPath, sink, sequence, requests, reportError);
  }
}

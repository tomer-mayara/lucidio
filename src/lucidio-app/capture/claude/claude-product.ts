import type { RecordSink, SeqCounter } from "../../audit-log/capture-record.ts";
import type { NetworkReader } from "../network-event.ts";
import type { RecordingRules, WebProduct } from "../web-product.ts";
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
   * No path yet. Ticket T28 gives Claude its recording rules. Until then, the
   * traffic recorder is not correct for Claude, and the owner does not record
   * Claude.
   */
  readonly recordingRules: RecordingRules = { pathsWithNoBody: [] };
  /** A packaged app does not offer Claude (rule 3). Ticket T25 releases it. */
  readonly availability = "development";

  reader(address: URL, sink: RecordSink, sequence: SeqCounter): NetworkReader {
    return new ClaudeReader(this.id, address, sink, sequence);
  }
}

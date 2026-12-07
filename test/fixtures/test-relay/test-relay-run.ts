import { randomBytes } from "node:crypto";
import { CallRecordFolder } from "./call-record-folder.ts";
import { ProgramProcess } from "./program-process.ts";
import { TestClient } from "./test-client.ts";

/**
 * The test relay and the laptop part of one scenario, from `dist/` (plan of
 * Phase 0 task 6, "Tests and CI"). The relay listens on 127.0.0.1, on a free
 * port. The laptop part links to it with a new test link key, and writes its
 * call record to a new temporary folder. `close()` stops both programs, and
 * deletes the folder.
 */
export class TestRelayRun {
  /** The start line of the relay has its address. */
  private static readonly startLine = /listens on (http:\/\/\S+) for/;

  private laptop: ProgramProcess | undefined;

  private constructor(
    private readonly relay: ProgramProcess,
    /** The address of the relay. */
    readonly relayUrl: URL,
    /** A test link key, new for each run. No step writes it. */
    private readonly linkKey: string,
    readonly callRecord: CallRecordFolder,
    /** The test client, which sends its requests to the relay. */
    readonly client: TestClient,
  ) {}

  /** Starts the relay. Resolves when the relay has written its address. */
  static async start(): Promise<TestRelayRun> {
    const linkKey = `test-link-key-${randomBytes(16).toString("hex")}`;
    const relay = ProgramProcess.start("relay-main", { PORT: "0", HOST: "127.0.0.1", TEST_RELAY_LINK_KEY: linkKey });
    try {
      const [, address = ""] = await relay.waitForLine(TestRelayRun.startLine, "the start line of the relay");
      const relayUrl = new URL(address);
      return new TestRelayRun(relay, relayUrl, linkKey, await CallRecordFolder.create(), new TestClient(relayUrl));
    } catch (error) {
      await relay.stop();
      throw error;
    }
  }

  /**
   * Starts the laptop part with the link key of the relay. Resolves when the
   * relay has accepted the link: the call record then has a link line with
   * the event `opened`.
   */
  async linkLaptop(): Promise<void> {
    const link = new URL(this.relayUrl);
    link.protocol = "ws:";
    const laptop = ProgramProcess.start("laptop-main", { TEST_RELAY_URL: link.href, TEST_RELAY_LINK_KEY: this.linkKey, LUCIDIO_CALL_RECORD: this.callRecord.path });
    this.laptop = laptop;
    await this.callRecord.waitFor("an opened link in the call record", (lines) => {
      if (lines.some((line) => line.kind === "link" && line.event === "opened")) return true;
      if (laptop.stopped) throw new Error(`The laptop part ended before the link opened. ${laptop.report}. ${this.relay.report}`);
      return undefined;
    });
  }

  /** The console of each program, for the message of a failed step. */
  get report(): string {
    return [this.relay.report, this.laptop?.report].filter((report) => report !== undefined).join(". ");
  }

  /** Stops the laptop part and the relay, and deletes the folder of the call record. */
  async close(): Promise<void> {
    try {
      await this.laptop?.stop();
      await this.relay.stop();
    } finally {
      await this.callRecord.remove();
    }
  }
}

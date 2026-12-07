import { randomBytes } from "node:crypto";
import { CallRecordFolder } from "./call-record-folder.ts";
import { ProgramProcess } from "./program-process.ts";
import { TestClient } from "./test-client.ts";

/**
 * The test relay and the laptop part of one scenario, from `dist/` (plan of
 * Phase 0 task 6, "Tests and CI"). The relay listens on 127.0.0.1, on a free
 * port. The laptop part links to it with a new test link key, and writes its
 * call record to a new temporary folder. A restart of the laptop part uses
 * the same key and the same folder. `close()` stops each program, and
 * deletes the folder.
 */
export class TestRelayRun {
  /** The start line of the relay has its address. */
  private static readonly startLine = /listens on (http:\/\/\S+) for/;

  /** Each laptop part that the run started, in their order. Only the last one can run. */
  private readonly laptops: ProgramProcess[] = [];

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
   * Starts a laptop part with the link key of the relay. Resolves when the
   * relay has accepted the link: the new file of the call record then has a
   * link line with the event `opened`. Each start writes a new file (plan,
   * rule 7), thus the lines of an earlier start do not count.
   */
  async linkLaptop(): Promise<void> {
    const earlierFiles = await this.callRecord.files();
    const link = new URL(this.relayUrl);
    link.protocol = "ws:";
    const laptop = ProgramProcess.start("laptop-main", { TEST_RELAY_URL: link.href, TEST_RELAY_LINK_KEY: this.linkKey, LUCIDIO_CALL_RECORD: this.callRecord.path });
    this.laptops.push(laptop);
    await this.callRecord.waitFor(
      "an opened link in the new file of the call record",
      (lines) => {
        if (lines.some((line) => line.kind === "link" && line.event === "opened")) return true;
        if (laptop.stopped) throw new Error(`The laptop part ended before the link opened. ${laptop.report}. ${this.relay.report}`);
        return undefined;
      },
      earlierFiles,
    );
  }

  /**
   * Stops the laptop part with SIGTERM, and waits for its end. Then starts a
   * new laptop part with the same link key and the same folder of the call
   * record, as a person does. Resolves when the relay has accepted the new
   * link.
   */
  async restartLaptop(): Promise<void> {
    const laptop = this.laptops.at(-1);
    if (laptop === undefined) throw new Error("The run did not start a laptop part.");
    await laptop.stop();
    await this.linkLaptop();
  }

  /** The lines of the console of the relay, in the order that they came. */
  get relayConsole(): readonly string[] {
    return this.relay.lines;
  }

  /**
   * True when the text has the link key of the run. Thus a step can look for
   * the key in a file or a console line, and no step gets the key or writes
   * it in a message.
   */
  hasLinkKey(text: string): boolean {
    return text.includes(this.linkKey);
  }

  /** The console of each program, for the message of a failed step. */
  get report(): string {
    return [this.relay, ...this.laptops].map((program) => program.report).join(". ");
  }

  /** Stops each laptop part and the relay, and deletes the folder of the call record. */
  async close(): Promise<void> {
    try {
      for (const laptop of this.laptops) await laptop.stop();
      await this.relay.stop();
    } finally {
      await this.callRecord.remove();
    }
  }
}

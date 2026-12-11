import { BufferedEventLog } from "../../../src/lucidio-app/audit-log/buffered-event-log.ts";
import type { CaptureRecord, RecordBase, SeqCounter, ThinkingKind } from "../../../src/lucidio-app/audit-log/capture-record.ts";

/** The time of each line of the check. It goes up by a fixed step at each call, so that the lines have different times. */
export class LineClock {
  private time: number;

  constructor(
    start: Date,
    /** The time between two lines, in ms. */
    private readonly stepMs = 100,
  ) {
    this.time = start.getTime();
  }

  /** The time of the next line. */
  next(): Date {
    const time = new Date(this.time);
    this.time += this.stepMs;
    return time;
  }
}

/**
 * The lines that the manual check with the OpenTelemetry Collector writes to
 * the send buffer (plan of the policy file and the OTEL records, item 7). The
 * lines have the form of the examples of `docs/spec/log-structure.md`, with
 * only fake values: the user is `alex@example.com` or `unknown`.
 *
 * Each line takes its seq from the counter of the app, and its time from the
 * clock. The log also takes the seq and the time of its gap lines from them.
 */
export class CollectorCheckLines {
  /** The turns of the first part, each of 10 lines. Thus the first part has more than 1 MiB of lines, in line files of 1000 lines. */
  private static readonly turns = 450;
  /** The first turns are of the user `unknown`: the app does not know the account yet. */
  private static readonly unknownTurns = 2;
  private static readonly email = "alex@example.com";
  private static readonly unknownUser = "unknown";
  private static readonly threadId = "11111111-1111-4111-8111-111111111111";
  private static readonly subagentThreadId = "66666666-6666-4666-8666-666666666601";
  private static readonly conversation = "POST https://chatgpt.com/backend-api/f/conversation";
  private static readonly policyId = "finance-2026-12-07";
  private static readonly rule = "finance-chatgpt-models";
  /** The limit of a new policy in the first part: 1 MiB, less than the lines in the send buffer. */
  private static readonly smallLimit = 1024 * 1024;

  /** The number of the next turn, for the IDs and the texts of its lines. */
  private turnNumber = 0;

  constructor(
    private readonly log: BufferedEventLog,
    /** The counter of seq of the log. */
    private readonly sequence: SeqCounter,
    /** The clock of the log. */
    private readonly clock: LineClock,
  ) {}

  /**
   * Writes the lines of the first part:
   *
   * 1. 450 turns of 10 lines, with each line type. The first 2 turns are of
   *    the user `unknown`.
   * 2. A new policy makes the limit 1 MiB, less than the lines in the send
   *    buffer: the log does not keep the next 3 lines. Then the policy makes
   *    the limit 100 MiB again: the log writes the gap line `log-full`
   *    before the next line.
   * 3. The gap line `refused-by-otel` for 2 lines of the user `unknown`, as
   *    the sender writes it after a partial success. The Collector does not
   *    refuse a correct request, so the check writes it.
   * 4. One more line.
   */
  writeFirstPart(): void {
    const { email, unknownUser } = CollectorCheckLines;
    for (let turn = 0; turn < CollectorCheckLines.turns; turn += 1) {
      this.writeAll(this.turn(turn < CollectorCheckLines.unknownTurns ? unknownUser : email));
    }
    this.log.useLimit(CollectorCheckLines.smallLimit);
    this.writeAll(this.exchange(email));
    this.log.useLimit(BufferedEventLog.defaultLimit);
    const turn = this.turnNumber++;
    this.log.write(this.prompt(turn, email));
    // The 2 lines that OTEL refused took their seq. The sender deleted them, and the gap line has the user of the last line.
    const refusedTurn = this.turnNumber++;
    const refused = [this.prompt(refusedTurn, unknownUser), this.response(refusedTurn, unknownUser)] as const;
    this.log.writeRefusedGap(refused.length, JSON.stringify(refused[1]));
    this.log.write(this.response(turn, email));
  }

  /** Writes the 3 lines of the second part: a prompt, a note and a response of `alex@example.com`. */
  writeSecondPart(): void {
    this.writeAll(this.exchange(CollectorCheckLines.email));
  }

  private writeAll(records: readonly CaptureRecord[]): void {
    for (const record of records) this.log.write(record);
  }

  /** The 10 lines of one turn: an upload, a prompt with the file, a web search, an answer, and an error or a gap. */
  private turn(user: string): CaptureRecord[] {
    const turn = this.turnNumber++;
    const { threadId } = CollectorCheckLines;
    const fileId = `file-AbC${turn}`;
    return [
      { ...this.base(user), type: "file-upload", fileId, name: "expenses.csv", sizeBytes: 2048 + turn, mediaType: "text/csv" },
      this.prompt(turn, user),
      { ...this.base(user), type: "attachment", threadId, messageId: CollectorCheckLines.messageId(turn), files: [{ name: "expenses.csv", fileId }, { name: "budget, final.xlsx" }] },
      this.thinking(user, "note", "I'll search the web for today's weather in Paris."),
      { ...this.base(user), type: "tool-call", threadId, tool: "web.run", input: `{"search_query":[{"q":"weather Paris, day ${turn + 1}"}]}` },
      { ...this.base(user), type: "tool-response", threadId, tool: "web.run", output: 'genui_run result of <WeatherLiveSource location "Paris, France" />:\n\nParis, France: cloudy, 7 °C (45 °F).' },
      this.thinking(user, "thought", "Searched for the weather in Paris"),
      this.thinking(user, "recap", "Worked for 4s"),
      this.response(turn, user),
      this.failure(turn, user, fileId),
    ];
  }

  /** A prompt, a note and a response of one turn. */
  private exchange(user: string): CaptureRecord[] {
    const turn = this.turnNumber++;
    return [this.prompt(turn, user), this.thinking(user, "note", "I'll compare the two files."), this.response(turn, user)];
  }

  /** The fields of each line, with the next time and the next seq. */
  private base(user: string): RecordBase {
    return { formatVersion: 2, time: this.clock.next().toISOString(), seq: this.sequence.next(), product: "chatgpt-webapp", source: "browser", user };
  }

  /** A prompt that the policy permits, or, at each fifth turn, a prompt that it would block, with no text. */
  private prompt(turn: number, user: string): CaptureRecord {
    const { threadId, rule, policyId } = CollectorCheckLines;
    const messageId = CollectorCheckLines.messageId(turn);
    if (turn % 5 === 4) {
      return { ...this.base(user), type: "prompt", threadId, messageId, model: "gpt-6-pro", policy: { decision: "would-block", rule, policyId }, textRemoved: true };
    }
    const text = `Question ${turn + 1}: what is the weather in Paris and in Zürich today? Answer in °C and in °F, and give the price of a coffee in €.`;
    return { ...this.base(user), type: "prompt", threadId, messageId, model: "gpt-6-2", text, policy: { decision: "permit", rule, policyId } };
  }

  private thinking(user: string, kind: ThinkingKind, text: string): CaptureRecord {
    return { ...this.base(user), type: "thinking", threadId: CollectorCheckLines.threadId, kind, text };
  }

  /** A complete answer, or, at each seventh turn, an answer that did not finish. */
  private response(turn: number, user: string): CaptureRecord {
    const text = `Answer ${turn + 1}: Paris is cloudy, at 7 °C (45 °F). Zürich is sunny, at 4 °C (39 °F). A coffee costs <b>3 €</b> & more — "it depends".`;
    return { ...this.base(user), type: "response", threadId: CollectorCheckLines.threadId, text, complete: turn % 7 !== 6 };
  }

  /** The last line of a turn: one of three errors or three gaps, in turn. */
  private failure(turn: number, user: string, fileId: string): CaptureRecord {
    const { threadId, conversation } = CollectorCheckLines;
    const base = this.base(user);
    switch (turn % 6) {
      case 0:
        return { ...base, type: "error", threadId, category: "auth", endpoint: conversation, httpStatus: 401 };
      case 1:
        return { ...base, type: "error", category: "network", endpoint: "PUT https://files.example.com/files/00000000-0000-4000-8000-000000000001/raw", detail: "net::ERR_CONNECTION_RESET", fileId };
      case 2:
        return { ...base, type: "gap", reason: "unreadable-request", message: "The body has no messages[0].content.parts.", threadId, endpoint: conversation };
      case 3:
        return { ...base, type: "gap", reason: "not-available", message: "ChatGPT does not give the task and the steps of a subagent to the browser.", threadId: CollectorCheckLines.subagentThreadId, parentThreadId: threadId };
      case 4:
        return { ...base, type: "error", threadId, category: "user-stopped", endpoint: conversation };
      default:
        return { ...base, type: "gap", reason: "capture-stopped", message: "The page crashed." };
    }
  }

  /** The ID of the prompt of a turn. */
  private static messageId(turn: number): string {
    return `22222222-2222-4222-8222-${String(turn).padStart(12, "0")}`;
  }
}

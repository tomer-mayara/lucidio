/** One event of a `text/event-stream`. */
export interface StreamEvent {
  /** The type of the event: the value of its last `event:` line, or "message" when it has none. */
  readonly name: string;
  /** The values of the `data:` lines, joined with line feeds. */
  readonly data: string;
}

/** The options of a parser. */
export interface EventStreamLimit {
  /**
   * The most characters of the lines of one event, with no line ends. Each
   * line of the event counts: its fields, also a data line with no text, its
   * comments, and the line with no line end yet. Absent: no limit.
   */
  readonly maxEventCharacters?: number;
}

/**
 * Splits a `text/event-stream` into its events while the pieces of the
 * stream come. For each event, it gives the name and the data. It ignores
 * the other fields and comments. See "Server-sent events" in the HTML
 * standard.
 *
 * With a limit, the parser stops when the lines of an event have more
 * characters than the limit, before it joins or gives the event. Then it
 * holds nothing, and gives no later event. The count of the lines is the
 * same for each cut of the pieces, thus the parser gives the same events for
 * each cut. The traffic recorder (ticket ER25) and the readers of the answer
 * streams (ticket ER28) give the limit of the app, `appLimit`. With no
 * limit, the parser holds each event until its end.
 */
export class EventStreamParser {
  /**
   * The limit of the app: 4 Mi characters for the lines of one event
   * (tickets ER25 and ER28). The traffic recorder also uses this number as
   * its limit of a body that it reads whole, in bytes.
   */
  static readonly appLimit: Required<EventStreamLimit> = { maxEventCharacters: 4_194_304 };
  /** The name of an event with no `event:` line. */
  private static readonly defaultName = "message";

  private readonly maxEventCharacters: number;
  /** The start of a line that has no line end yet. */
  private line = "";
  /** The value of the last `event:` line of an event that has no empty line yet. */
  private name = "";
  /** The data lines of an event that has no empty line yet. */
  private data: string[] = [];
  /** The count of the characters of the complete lines of the event that has no empty line yet, with no line ends. */
  private eventCharacters = 0;
  /** True when the last piece ended with a carriage return, which can be the first half of CRLF. */
  private afterCarriageReturn = false;
  private isStopped = false;

  constructor(limit: EventStreamLimit = {}) {
    this.maxEventCharacters = limit.maxEventCharacters ?? Number.POSITIVE_INFINITY;
  }

  /** True when the lines of an event had more characters than the limit. Then the parser holds nothing, and gives no later event. */
  get stopped(): boolean {
    return this.isStopped;
  }

  /** Takes the next piece of the stream. Gives each event that the piece completes, before the event that stops the parser. */
  push(piece: string): StreamEvent[] {
    const events: StreamEvent[] = [];
    if (this.isStopped) return events;
    let start = this.afterCarriageReturn && piece.startsWith("\n") ? 1 : 0;
    this.afterCarriageReturn = false;
    const lineEnd = /\r\n|\r|\n/g;
    lineEnd.lastIndex = start;
    for (let match = lineEnd.exec(piece); match !== null; match = lineEnd.exec(piece)) {
      const line = this.line + piece.slice(start, match.index);
      this.line = "";
      start = lineEnd.lastIndex;
      this.afterCarriageReturn = match[0] === "\r" && start === piece.length;
      this.eventCharacters += line.length;
      if (this.exceedsLimit(0)) return events;
      const event = this.endLine(line);
      if (event !== undefined) events.push(event);
    }
    this.line += piece.slice(start);
    this.exceedsLimit(this.line.length);
    return events;
  }

  /** True, and the parser stops, when the lines of the event and `more` characters are more than the limit. */
  private exceedsLimit(more: number): boolean {
    if (this.eventCharacters + more <= this.maxEventCharacters) return false;
    this.isStopped = true;
    this.line = "";
    this.name = "";
    this.data = [];
    return true;
  }

  /** Takes a complete line. Gives the event when the line ends an event. */
  private endLine(line: string): StreamEvent | undefined {
    if (line === "") return this.endEvent();
    // A line with no colon is a field with an empty value. A comment starts with a colon.
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    const rest = colon === -1 ? "" : line.slice(colon + 1);
    const value = rest.startsWith(" ") ? rest.slice(1) : rest;
    if (field === "event") this.name = value;
    if (field === "data") this.data.push(value);
    return undefined;
  }

  /** An empty line ends the event. Gives the event, if it has data. The next event starts with no name and no data. */
  private endEvent(): StreamEvent | undefined {
    const { name, data } = this;
    this.name = "";
    this.data = [];
    this.eventCharacters = 0;
    if (data.length === 0) return undefined;
    return { name: name === "" ? EventStreamParser.defaultName : name, data: data.join("\n") };
  }
}

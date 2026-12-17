/** One event of a `text/event-stream`. */
export interface StreamEvent {
  /** The type of the event: the value of its last `event:` line, or "message" when it has none. */
  readonly name: string;
  /** The values of the `data:` lines, joined with line feeds. */
  readonly data: string;
}

/**
 * Splits a `text/event-stream` into its events while the pieces of the
 * stream come. For each event, it gives the name and the data. It ignores
 * the other fields and comments. See "Server-sent events" in the HTML
 * standard.
 */
export class EventStreamParser {
  /** The name of an event with no `event:` line. */
  private static readonly defaultName = "message";

  /** The start of a line that has no line end yet. */
  private line = "";
  /** The value of the last `event:` line of an event that has no empty line yet. */
  private name = "";
  /** The data lines of an event that has no empty line yet. */
  private data: string[] = [];
  /** The count of the characters of `data`. */
  private dataCharacters = 0;
  /** True when the last piece ended with a carriage return, which can be the first half of CRLF. */
  private afterCarriageReturn = false;

  /**
   * The count of the characters that the parser holds of the event that is
   * not complete: its name, its data, and the line with no line end yet. The
   * traffic recorder uses it to limit its memory (ticket ER25). The count
   * does not change the events.
   */
  get heldCharacters(): number {
    return this.line.length + this.name.length + this.dataCharacters;
  }

  /** Takes the next piece of the stream. Gives each event that the piece completes. */
  push(piece: string): StreamEvent[] {
    const events: StreamEvent[] = [];
    let start = this.afterCarriageReturn && piece.startsWith("\n") ? 1 : 0;
    this.afterCarriageReturn = false;
    const lineEnd = /\r\n|\r|\n/g;
    lineEnd.lastIndex = start;
    for (let match = lineEnd.exec(piece); match !== null; match = lineEnd.exec(piece)) {
      const line = this.line + piece.slice(start, match.index);
      this.line = "";
      start = lineEnd.lastIndex;
      this.afterCarriageReturn = match[0] === "\r" && start === piece.length;
      const event = this.endLine(line);
      if (event !== undefined) events.push(event);
    }
    this.line += piece.slice(start);
    return events;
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
    if (field === "data") {
      this.data.push(value);
      this.dataCharacters += value.length;
    }
    return undefined;
  }

  /** An empty line ends the event. Gives the event, if it has data. The next event starts with no name and no data. */
  private endEvent(): StreamEvent | undefined {
    const { name, data } = this;
    this.name = "";
    this.data = [];
    this.dataCharacters = 0;
    if (data.length === 0) return undefined;
    return { name: name === "" ? EventStreamParser.defaultName : name, data: data.join("\n") };
  }
}

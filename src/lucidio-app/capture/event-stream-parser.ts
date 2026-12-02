/**
 * Splits a `text/event-stream` into its events while the pieces of the
 * stream come. For each event, it gives the data: the values of the `data:`
 * lines, joined with line feeds. It ignores the other fields and comments.
 * See "Server-sent events" in the HTML standard.
 */
export class EventStreamParser {
  /** The start of a line that has no line end yet. */
  private line = "";
  /** The data lines of an event that has no empty line yet. */
  private data: string[] = [];
  /** True when the last piece ended with a carriage return, which can be the first half of CRLF. */
  private afterCarriageReturn = false;

  /** Takes the next piece of the stream. Gives the data of each event that the piece completes. */
  push(piece: string): string[] {
    const events: string[] = [];
    let start = this.afterCarriageReturn && piece.startsWith("\n") ? 1 : 0;
    this.afterCarriageReturn = false;
    const lineEnd = /\r\n|\r|\n/g;
    lineEnd.lastIndex = start;
    for (let match = lineEnd.exec(piece); match !== null; match = lineEnd.exec(piece)) {
      const line = this.line + piece.slice(start, match.index);
      this.line = "";
      start = lineEnd.lastIndex;
      this.afterCarriageReturn = match[0] === "\r" && start === piece.length;
      const data = this.endLine(line);
      if (data !== undefined) events.push(data);
    }
    this.line += piece.slice(start);
    return events;
  }

  /** Takes a complete line. Gives the data of the event when the line ends an event. */
  private endLine(line: string): string | undefined {
    if (line === "") {
      if (this.data.length === 0) return undefined;
      const data = this.data.join("\n");
      this.data = [];
      return data;
    }
    // A line with no colon is a field with an empty value. A comment starts with a colon.
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    if (field !== "data") return undefined;
    const value = colon === -1 ? "" : line.slice(colon + 1);
    this.data.push(value.startsWith(" ") ? value.slice(1) : value);
    return undefined;
  }
}

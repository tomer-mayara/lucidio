/** What a test of the limit of an event (ticket ER28) gets after it sends an event over the limit in pieces. */
export interface OverLimit {
  /** The count of the lines of the reader after each of the three pieces. */
  readonly linesAfter: readonly number[];
  /** The time of the second piece: the character over the limit. */
  readonly over: string;
}

/**
 * The limit of the parser of the answer streams of the readers (tickets ER25 and ER28), and the pieces of an event
 * over it, for the tests of the readers. The limit counts the characters of the lines of one event, with no line
 * ends. The tests use the number itself, not the value of the app, so that they check it.
 */
export class EventLimitPieces {
  /** The limit of the parser: 4 Mi characters. */
  static readonly limit = 4 * 1_048_576;
  /** The message of the gap line of an event over the limit. */
  static readonly tooLarge = "An event of the answer stream is larger than 4 MiB.";

  /**
   * An event whose lines have one character more than the limit, for the test sites. It is one comment line, so that
   * it is cheap to make, and the pages ignore it. The parser counts a comment line (see `EventStreamLimit`).
   */
  static tooLargeEvent(): string {
    return `:${"x".repeat(EventLimitPieces.limit)}\n\n`;
  }

  /** The count of the characters of the lines of an event, with no line ends. */
  static lineCharacters(event: string): number {
    return event.replaceAll("\n", "").length;
  }

  /**
   * Sends an event whose lines have one character more than the limit, with `send`, in three pieces. The first piece
   * has the lines of the event up to the limit, with no line end at its end. The second piece has one more character,
   * and the third piece has the rest of the event and its end. `send` gives the time of a piece, and `lines` the count
   * of the lines of the reader.
   */
  static sendOverLimit(event: string, send: (piece: string) => string, lines: () => number): OverLimit {
    const { limit } = EventLimitPieces;
    if (EventLimitPieces.lineCharacters(event) !== limit + 1) throw new Error("The lines of the event do not have one character more than the limit.");
    let atLimit = limit;
    while (EventLimitPieces.lineCharacters(event.slice(0, atLimit)) < limit) atLimit += 1;
    send(event.slice(0, atLimit));
    const first = lines();
    const over = send(event.slice(atLimit, atLimit + 1));
    const second = lines();
    send(event.slice(atLimit + 1));
    return { linesAfter: [first, second, lines()], over };
  }
}

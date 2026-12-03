/**
 * ChatGPT's markers in the text of an answer, for example a citation. A
 * marker is the private-use character U+E200, a kind, one or more
 * references that each start with U+E202, and U+E201. Example:
 * `\ue200cite\ue202turn0search1\ue201`. The page of ChatGPT shows a marker as
 * a link, but most programs do not show these characters.
 */
export class ChatGptMarkers {
  private static readonly referenceStart = "\ue202";
  /** A complete marker. Its kind and each reference have one character or more, and none of the three characters of a marker. */
  private static readonly marker = /\ue200([^\ue200-\ue202]+)((?:\ue202[^\ue200-\ue202]+)+)\ue201/gu;

  /**
   * The text with each marker in a readable form: the kind and the
   * references in square brackets, for example `[cite: turn0search1,
   * turn0search3]`. All other text stays as it is, also a marker that is not
   * complete, and other markup such as `:::writing{…}`.
   */
  static readable(text: string): string {
    return text.replaceAll(ChatGptMarkers.marker, (_marker, kind: string, references: string) => {
      const list = references.split(ChatGptMarkers.referenceStart).slice(1);
      return `[${kind}: ${list.join(", ")}]`;
    });
  }
}

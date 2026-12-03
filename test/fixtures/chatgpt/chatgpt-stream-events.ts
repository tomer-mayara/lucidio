/**
 * Builds events of ChatGPT's answer stream, in the form that
 * test/fixtures/chatgpt/README.md describes, for tests and for the test site.
 * Each event ends with the empty line that ends an event.
 */
export class ChatGptStreamEvents {
  /** An event with this JSON data. */
  static data(event: object): string {
    return `data: ${JSON.stringify(event)}\n\n`;
  }

  /** A delta event of the delta encoding v1, with this JSON data. */
  static delta(event: object): string {
    return `event: delta\n${ChatGptStreamEvents.data(event)}`;
  }
}

import type { Actor, LineWriter } from "../line-writer.ts";
import type { BlockFact, PartFact } from "./claude-answer-stream.ts";

/** What an answer knows of one of its thinking blocks. */
interface ThinkingBlock {
  /** The time of the first event of the block. */
  readonly time: string;
  /**
   * The parts of the block so far: the parts of its last `.12`, and each
   * part `1.2.6.1` that came after it. No part is empty: the answer stream
   * leaves out an empty part.
   */
  parts: string[];
  /** True after an event made the block complete (`.4` = 1). */
  complete: boolean;
  /** True after the reader wrote the line of the block, or found that the block has no text at its end. */
  ended: boolean;
}

/**
 * The thinking lines of one answer of Claude (ticket T21, and "The thinking
 * lines (T21)" in the rules of the reader of Claude). The page shows the
 * thinking blocks of the answer, and each thinking block with text gives one
 * thinking line, with the kind `thought`. The parts of the block are the
 * parts of its last `.12`, and each part `1.2.6.1` that came after it, as
 * for the text of a text block. An empty part is no part. The text of the
 * line is the parts in their order, with one new line between two parts
 * (ticket T36): none before the first part, and none after the last part.
 * The text of an answer does not change: its parts are pieces of one text.
 *
 * The reader writes the line when the block is complete, and the line takes
 * its seq then (rules 6 and 10 of the browser capture plan). A block that is
 * not complete at the end of the answer gives its line then, with the parts
 * so far. The line has the time of the first event of the block, and names
 * the user of the prompt of the answer (ticket ER07). A block with no text
 * gives no line, and takes no seq. A later event of a block that has its
 * line gives no second line.
 *
 * In one event, the thinking comes first: the event that makes a thinking
 * block complete can also start a tool block, or give the first text of the
 * answer. Then the thinking line takes its seq before the other lines of the
 * event, as in the reader of ChatGPT. Thus `take()` must come before the
 * stamps of the other lines of the event.
 */
export class ClaudeThinkingLines {
  /** The character between two parts of a thinking line: U+000A (ticket T36). */
  private static readonly newLine = "\n";

  /** The thinking blocks of the answer, by their block ID, in the order of their first event. */
  private readonly blocks = new Map<string, ThinkingBlock>();

  constructor(
    /** The conversation ID: the thread ID of each thinking line. */
    private readonly threadId: string,
    private readonly lines: LineWriter,
    /** The user at the prompt of the answer. */
    private readonly actor: Actor,
  ) {}

  /**
   * An event at `time` has these blocks of the answer, and this part of a
   * block of the answer. The method takes the thinking of the thinking
   * blocks, then the part of the thinking, and then writes the line of each
   * block that is complete.
   */
  take(time: string, blocks: readonly BlockFact[], part: PartFact | undefined): void {
    for (const { id, thinking } of blocks) {
      if (thinking === undefined) continue;
      let block = this.blocks.get(id);
      if (block === undefined) {
        block = { time, parts: [], complete: false, ended: false };
        this.blocks.set(id, block);
      }
      if (thinking.parts !== undefined) block.parts = [...thinking.parts];
      if (thinking.complete) block.complete = true;
    }
    if (part?.thinking !== undefined) this.blocks.get(part.blockId)?.parts.push(part.thinking);
    for (const block of this.blocks.values()) if (block.complete) this.write(block);
  }

  /** The answer ended: writes the line of each block that has no line, with the parts so far, in the order of the blocks. */
  end(): void {
    for (const block of this.blocks.values()) this.write(block);
  }

  private write(block: ThinkingBlock): void {
    if (block.ended) return;
    block.ended = true;
    if (block.parts.length === 0) return;
    const text = block.parts.join(ClaudeThinkingLines.newLine);
    this.lines.write({ ...this.lines.stamp(block.time, this.actor), type: "thinking", threadId: this.threadId, kind: "thought", text });
  }
}

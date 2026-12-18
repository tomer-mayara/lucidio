import type { RecordBase } from "../../audit-log/capture-record.ts";
import type { Actor, LineWriter } from "../line-writer.ts";
import type { ToolFact, ToolOutputFact } from "./claude-answer-stream.ts";

/** What an answer knows of one of its tool blocks. */
interface ToolBlock {
  /** The name of the tool in the first event of the block. */
  readonly tool: string;
  /** The time of the first event of the block, and the seq that the line took then. Undefined after the reader wrote the tool-call line. */
  call: RecordBase | undefined;
  /** The time of the event that made the block done, and the seq that the line took then. Undefined before that event. */
  done: RecordBase | undefined;
  /** True after the reader wrote the tool-response line. */
  responded: boolean;
}

/**
 * The tool lines of one answer of Claude (ticket T20, and "The tool lines
 * (T20)" in the rules of the reader of Claude). Each tool block of the
 * answer gives one tool-call line, with the name of its tool in the first event
 * of the block, and its input.
 * The line has the time of the first event of the block, and takes its seq
 * then (rule 6 of the browser capture plan). The input can come after the
 * start of the block, so the reader writes the line at the first of three
 * events: the block has its input, the block is done, or the answer ends.
 *
 * A tool block that is done gives one tool-response line, with the name of
 * its tool and its output. The line takes its seq at the event that made the
 * block done. The reader writes it at the first event in which the block is
 * done and has its output, with the time of that event. When no output came,
 * the reader writes it at the end of the answer, with the time of the event
 * that made the block done. A block that is not done at the end of the
 * answer gives no tool-response line.
 *
 * The output follows the owner's decision 2 after T30: a list of pages
 * gives one line for each page, with the title, ` — ` and the address. A page
 * with no title gives its address, and a page with no address gives no line.
 * The output of a command is its text, as it is (ticket T39). Each other form
 * of the output, and a list with no line, gives no output.
 *
 * Each tool line names the user of the prompt of the answer (ticket ER07).
 */
export class ClaudeToolLines {
  /** The tool blocks of the answer, by their block ID, in the order of their first event. */
  private readonly blocks = new Map<string, ToolBlock>();

  constructor(
    /** The conversation ID: the thread ID of each tool line. */
    private readonly threadId: string,
    private readonly lines: LineWriter,
    /** The user at the prompt of the answer. */
    private readonly actor: Actor,
  ) {}

  /** An event at `time` has the tool block `blockId` of the answer, with these facts of its tool. */
  take(time: string, blockId: string, tool: ToolFact): void {
    let block = this.blocks.get(blockId);
    if (block === undefined) {
      block = { tool: tool.name, call: this.lines.stamp(time, this.actor), done: undefined, responded: false };
      this.blocks.set(blockId, block);
    }
    if (tool.done) block.done ??= this.lines.stamp(time, this.actor);
    if (tool.input !== undefined || tool.done) this.writeCall(block, tool.input);
    if (block.done !== undefined && tool.output !== undefined) this.writeResponse(block, { ...block.done, time }, tool.output);
  }

  /** The answer ended: writes the lines that wait in the order of the blocks. For each block, the tool-call line that waits, and then the tool-response line that waits when the block is done. */
  end(): void {
    for (const block of this.blocks.values()) {
      this.writeCall(block, undefined);
      if (block.done !== undefined) this.writeResponse(block, block.done, undefined);
    }
  }

  private writeCall(block: ToolBlock, input: string | undefined): void {
    if (block.call === undefined) return;
    this.lines.write({ ...block.call, type: "tool-call", threadId: this.threadId, tool: block.tool, ...(input === undefined ? {} : { input }) });
    block.call = undefined;
  }

  private writeResponse(block: ToolBlock, stamp: RecordBase, output: ToolOutputFact | undefined): void {
    if (block.responded) return;
    block.responded = true;
    const text = output === undefined ? undefined : ClaudeToolLines.outputText(output);
    this.lines.write({ ...stamp, type: "tool-response", threadId: this.threadId, tool: block.tool, ...(text === undefined ? {} : { output: text }) });
  }

  /**
   * The output of a command: its text (ticket T39). The output of a list of
   * pages: one line for each page with an address. Undefined for each other
   * form, and for a list with no line.
   */
  private static outputText({ pages = [], text }: ToolOutputFact): string | undefined {
    if (text !== undefined) return text;
    const lines = pages.flatMap(({ title, address }) => (address === undefined ? [] : [title === undefined ? address : `${title} — ${address}`]));
    return lines.length === 0 ? undefined : lines.join("\n");
  }
}

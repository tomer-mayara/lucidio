import { LiveRecord, type RecordFacts } from "./live-record.ts";

/** The holes in seq of a run: the ranges of seqs from 1 to the highest seq that no record has, and the number of these seqs. */
interface Holes {
  readonly ranges: readonly (readonly [first: number, last: number])[];
  readonly count: number;
}

/** Counts by name, in the order of the first count of each name. */
class Tally {
  private readonly counts = new Map<string, number>();

  add(name: string, count = 1): void {
    this.counts.set(name, (this.counts.get(name) ?? 0) + count);
  }

  get(name: string): number {
    return this.counts.get(name) ?? 0;
  }

  /** The names, in the order of their first count. */
  names(): string[] {
    return [...this.counts.keys()];
  }

  /** `a 1, b 2` with the names in the order of `first` and then in the order of their first count, or `none`. */
  text(first: readonly string[] = []): string {
    const names = [...first.filter((name) => this.counts.has(name)), ...this.names().filter((name) => !first.includes(name))];
    return names.length === 0 ? "none" : names.map((name) => `${name} ${this.get(name)}`).join(", ");
  }
}

/** The records of one run, as find lost lines of the log structure reads them. */
class RunRecords {
  /** The line types in the order of the log structure. */
  private static readonly typeOrder = ["prompt", "attachment", "response", "tool-call", "tool-response", "thinking", "file-upload", "error", "gap"];
  /** The gap reasons whose `lostLines` count lost lines, each a hole in seq. */
  private static readonly lostLineReasons: ReadonlySet<string> = new Set(["log-full", "refused-by-otel"]);
  /** The most ranges of holes and seqs that a line gives. */
  private static readonly mostItems = 10;

  records = 0;
  appVersion: string | undefined;
  textRemoved = 0;
  /** The sum of `lostLines` of the gap lines `log-full` and `refused-by-otel`. */
  lostLines = 0;
  /** The sum of `lostLines` of the gap lines `refused-by-otel`. They can count lines of an earlier run. */
  refusedLines = 0;
  private readonly types = new Tally();
  private readonly prompts = new Tally();
  private readonly gapLines = new Tally();
  private readonly gapLostLines = new Tally();
  /** The number of records of each seq. */
  private readonly seqs = new Map<number, number>();

  add(facts: RecordFacts): void {
    this.records += 1;
    this.appVersion ??= facts.appVersion;
    this.types.add(facts.type ?? "(no type)");
    if (facts.type === "prompt") this.prompts.add(`${facts.model ?? "(no model)"}/${facts.decision ?? "(no policy)"}`);
    if (facts.textRemoved) this.textRemoved += 1;
    if (facts.type === "gap") this.addGap(facts.reason ?? "(no reason)", facts.lostLines ?? 0);
    if (facts.seq !== undefined) this.seqs.set(facts.seq, (this.seqs.get(facts.seq) ?? 0) + 1);
  }

  /** The holes in seq from 1 to the highest seq. */
  holes(): Holes {
    return RunRecords.holesOf(this.sortedSeqs());
  }

  /** The lines of the run in the summary. `laterRuns` is the number of holes that a gap line of a later run explains. */
  lines(run: string, laterRuns: number): string[] {
    const records = this.records === 1 ? "1 record" : `${this.records} records`;
    const gaps = this.gapLines.names().map((reason) => {
      const lost = this.gapLostLines.get(reason);
      return `${reason} ${this.gapLines.get(reason)}${lost > 0 ? ` with lostLines ${lost}` : ""}`;
    });
    return [
      `Run ${run}, version ${this.appVersion ?? "?"}: ${records}.`,
      `  Records by type: ${this.types.text(RunRecords.typeOrder)}.`,
      `  Prompt lines by model and decision: ${this.prompts.text()}.`,
      `  Lines with textRemoved: ${this.textRemoved}.`,
      `  Gap lines by reason: ${gaps.length === 0 ? "none" : gaps.join(", ")}.`,
      `  Find lost lines: ${this.findLostLines(laterRuns)}`,
    ];
  }

  private addGap(reason: string, lostLines: number): void {
    this.gapLines.add(reason);
    this.gapLostLines.add(reason, lostLines);
    if (!RunRecords.lostLineReasons.has(reason)) return;
    this.lostLines += lostLines;
    if (reason === "refused-by-otel") this.refusedLines += lostLines;
  }

  /** The result of find lost lines of the log structure for the run. */
  private findLostLines(laterRuns: number): string {
    const seqs = this.sortedSeqs();
    const highest = seqs.at(-1);
    if (highest === undefined) return "no record of the run has a seq.";
    const holes = RunRecords.holesOf(seqs);
    const ownRun = Math.min(holes.count, this.lostLines);
    const twice = [...this.seqs.entries()].filter(([, count]) => count > 1).map(([seq]) => seq);
    const range = `seq 1 to ${highest}`;
    const rangeTexts = holes.ranges.map(([first, last]) => (first === last ? String(first) : `${first} to ${last}`));
    const holeText = holes.count === 0 ? `${range}, no hole.` : `${range}, ${holes.count === 1 ? "1 hole" : `${holes.count} holes`}: ${RunRecords.list(rangeTexts)}.`;
    const explained = [ownRun > 0 ? `of this run explain ${ownRun}` : undefined, laterRuns > 0 ? `of a later run ${ownRun > 0 ? "" : "explain "}${laterRuns}` : undefined].filter((part) => part !== undefined);
    const explainedText = explained.length === 0 ? "" : ` The lostLines of the gap lines ${explained.join(", and ")}.`;
    const twiceText = twice.length === 0 ? "0" : `${twice.length} (seq ${RunRecords.list(twice.map(String))})`;
    return `${holeText}${explainedText} Holes with no gap line: ${holes.count - ownRun - laterRuns}. Lines that came two times or more: ${twiceText}.`;
  }

  /** The seqs of the records, each one time, from the lowest. */
  private sortedSeqs(): number[] {
    return [...this.seqs.keys()].sort((first, second) => first - second);
  }

  /**
   * The holes from 1 to the last of `sortedSeqs`, from the steps between
   * the sorted seqs. Thus a very large seq gives one range, and not a list
   * of each seq that is not there. Each seq is 1 or more (`LiveRecord`).
   */
  private static holesOf(sortedSeqs: readonly number[]): Holes {
    const ranges: [number, number][] = [];
    let count = 0;
    let previous = 0;
    for (const seq of sortedSeqs) {
      if (seq > previous + 1) {
        ranges.push([previous + 1, seq - 1]);
        count += seq - 1 - previous;
      }
      previous = seq;
    }
    return { ranges, count };
  }

  /** At most 10 items, and then the number of the other items. */
  private static list(items: readonly string[]): string {
    const shown = items.slice(0, RunRecords.mostItems);
    const more = items.length - shown.length;
    return `${shown.join(", ")}${more > 0 ? `, and ${more} more` : ""}`;
  }
}

/**
 * The summary of the live helper of item 8 (plan of the policy file and the
 * OTEL records, item 8): for each run, the records by type, the prompt lines
 * by model and decision, the lines with `textRemoved`, the gap lines by
 * reason with their `lostLines`, and the result of "Find lost lines" of the
 * log structure:
 *
 * - The holes in seq from 1, that the `lostLines` of the gap lines `log-full`
 *   and `refused-by-otel` do not explain. A `refused-by-otel` gap line can
 *   count the lines of an earlier run: its `lostLines` that the holes of its
 *   own run do not use explain the holes of the earlier runs.
 * - The lines that came two times or more, with the same run and seq.
 *
 * The summary uses only the facts of `LiveRecord`, so it has no text of the
 * conversations.
 */
export class LiveSummary {
  /** The records of each run, by `service.instance.id`, in the order of the first record of each run. */
  private readonly runs = new Map<string, RunRecords>();
  private records = 0;
  /** The records that find lost lines cannot use: they have no run or no seq. */
  private unusable = 0;

  add(record: LiveRecord): void {
    const { facts } = record;
    this.records += 1;
    if (facts.run === undefined || facts.seq === undefined) this.unusable += 1;
    if (facts.run === undefined) return;
    const run = this.runs.get(facts.run) ?? new RunRecords();
    this.runs.set(facts.run, run);
    run.add(facts);
  }

  /** The lines of the summary. */
  lines(): string[] {
    if (this.records === 0) return ["Summary: the Collector got no record."];
    const runs = [...this.runs.entries()];
    const laterRuns = LiveSummary.explainedByLaterRuns(runs.map(([, run]) => run));
    const records = this.records === 1 ? "1 record" : `${this.records} records`;
    const count = runs.length === 1 ? "1 run" : `${runs.length} runs`;
    const unusable = this.unusable === 0 ? "" : ` ${this.unusable === 1 ? "1 record has" : `${this.unusable} records have`} no run or no seq, so find lost lines cannot use them.`;
    return [
      `Summary: ${records} of ${count}. A run is the start of its service.instance.id.${unusable}`,
      ...runs.flatMap(([id, run], index) => run.lines(LiveRecord.shortRun(id), laterRuns[index])),
    ];
  }

  /**
   * For each run, the number of its holes that the `refused-by-otel` gap
   * lines of later runs explain. The `lostLines` of a run first explain the
   * holes of the run itself.
   */
  private static explainedByLaterRuns(runs: readonly RunRecords[]): number[] {
    const holes = runs.map((run) => run.holes().count);
    const open = runs.map((run, index) => Math.max(0, holes[index] - run.lostLines));
    const later = runs.map(() => 0);
    runs.forEach((run, index) => {
      // The lostLines of refused-by-otel gap lines that the holes of this run do not use.
      let spare = Math.min(run.refusedLines, Math.max(0, run.lostLines - holes[index]));
      for (let earlier = 0; earlier < index && spare > 0; earlier += 1) {
        const taken = Math.min(spare, open[earlier] - later[earlier]);
        later[earlier] += taken;
        spare -= taken;
      }
    });
    return later;
  }
}

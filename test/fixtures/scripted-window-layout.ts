/** The height of the content of the window and of its product page in one measurement. */
interface Frame {
  readonly content: number;
  readonly page: number;
}

/** Measurements of the same product page before and after the Linux menu bar takes space. */
export class ScriptedWindowLayout {
  /** Before the first frame: the content has the full height of the window, and the page fills it. */
  static readonly beforeMenuBar: Frame = { content: 860, page: 824 };
  /** The menu bar has its place, but the app has not yet fitted the page to the shorter content. */
  static readonly beforePageFit: Frame = { content: 833, page: 824 };
  /** The last layout: the page fills the shorter content. */
  static readonly last: Frame = { content: 833, page: 797 };

  reads = 0;

  constructor(
    private readonly menuBarVisible: boolean,
    private readonly frames: readonly Frame[],
  ) {}

  async measure() {
    const frame = this.frames[this.reads++];
    if (frame === undefined) throw new Error("Unexpected layout measurement.");
    const bounds = { x: 0, y: 36, width: 1200, height: frame.page };
    return {
      heights: { menuBarVisible: this.menuBarVisible, window: 860, content: frame.content },
      layout: { id: 1, bounds, width: 1200, height: frame.content },
    };
  }

  /** The `[innerWidth, innerHeight]` of the document: it has the size of the page of the last measurement. */
  async document(): Promise<readonly number[]> {
    const frame = this.frames[this.reads - 1];
    if (frame === undefined) throw new Error("No layout measurement before the document.");
    return [1200, frame.page];
  }
}

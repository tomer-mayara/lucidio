/** Measurements of the same product page before and after the Linux menu bar takes space. */
export class ScriptedWindowLayout {
  reads = 0;

  constructor(private readonly menuBarVisible: boolean) {}

  async measure() {
    this.reads++;
    if (this.reads > (this.menuBarVisible ? 2 : 1)) throw new Error("Unexpected layout measurement.");
    const height = this.reads === 1 ? 860 : 833;
    const bounds = { x: 0, y: 36, width: 1200, height: height - 36 };
    return {
      heights: { menuBarVisible: this.menuBarVisible, window: 860, content: height },
      layout: { id: 1, bounds, width: 1200, height },
    };
  }
}

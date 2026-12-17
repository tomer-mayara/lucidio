/** The heights of a window of the app, in pixels, and if the window shows a menu bar. */
export interface WindowHeights {
  readonly menuBarVisible: boolean;
  readonly window: number;
  /** The height of the content of the window: the title bar and the pages of the app. */
  readonly content: number;
}

/**
 * The layout of a window of the app on screen. On Linux, the menu bar takes
 * the top of a window only at the first frame of the window. Then the
 * content of the window and its pages get shorter by the height of the menu
 * bar. The size of the window does not change. The first frame can come
 * after the pages of the window have loaded: on a new CI machine, the first
 * start of the GPU process of Electron can take seconds, and on other starts
 * the frame can come some milliseconds after a page that loads quickly.
 * Thus a test that measures a window or a page waits for the last layout.
 */
export class WindowLayout {
  /**
   * True when a window with `heights` has its last layout: on Linux, a
   * visible menu bar has its place. Before the first frame, the content of
   * the window has the full height of the window.
   */
  static isLast({ menuBarVisible, window, content }: WindowHeights): boolean {
    return process.platform !== "linux" || !menuBarVisible || content < window;
  }
}

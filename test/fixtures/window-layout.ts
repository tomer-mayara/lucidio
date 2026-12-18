import { isDeepStrictEqual } from "node:util";
import { Poll } from "./poll.ts";

/** The heights of an app window in pixels. */
export interface WindowHeights {
  /** True only when the Linux menu bar is visible. */
  readonly menuBarVisible: boolean;
  readonly window: number;
  /** The height of the content of the window: the title bar and the pages of the app. */
  readonly content: number;
}

/** The top and the height of a page in the content of its window. */
interface PageBounds {
  readonly y: number;
  readonly height: number;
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
   * Return the page bounds and dimensions from the first measurement with the
   * menu bar in place and the page fitted to the content. The app fits its
   * pages a short time after the content gets shorter. A measurement between
   * the two has the new content height, but the bottom of the page is still
   * below the content.
   */
  static waitForPage<T extends { readonly bounds: PageBounds }>(
    measure: () => Promise<{ heights: WindowHeights; layout: T }>,
    timeout: number,
  ): Promise<T> {
    return Poll.until(
      "last layout of the window",
      async () => {
        const { heights, layout } = await measure();
        const fitted = layout.bounds.y + layout.bounds.height === heights.content;
        return WindowLayout.isLast(heights) && fitted ? layout : undefined;
      },
      timeout,
    );
  }

  /**
   * Return the page layout from `waitForPage` when the document of the page
   * also has the size of the page. The document gets each new size a short
   * time after its page. `documentSize` gives `[innerWidth, innerHeight]` of
   * the document.
   */
  static async waitForDocument<T extends { readonly bounds: PageBounds & { readonly width: number } }>(
    measure: () => Promise<{ heights: WindowHeights; layout: T }>,
    documentSize: () => Promise<unknown>,
    timeout: number,
  ): Promise<T> {
    const layout = await WindowLayout.waitForPage(measure, timeout);
    const { width, height } = layout.bounds;
    await Poll.until(
      "document of the size of its page",
      async () => (isDeepStrictEqual(await documentSize(), [width, height]) ? true : undefined),
      timeout,
    );
    return layout;
  }

  /**
   * True when a window with `heights` has its last layout: on Linux, a
   * visible menu bar has its place. Before the first frame, the content of
   * the window has the full height of the window.
   */
  static isLast({ menuBarVisible, window, content }: WindowHeights): boolean {
    return !menuBarVisible || content < window;
  }
}

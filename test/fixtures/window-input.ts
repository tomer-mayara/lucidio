import { WebContentsView, type BaseWindow, type Point } from "electron";

/** Electron sends input to individual web contents. Hit-test the visible views from front to back for each window click. */
export class WindowInput {
  static click(window: BaseWindow, point: Point): void {
    for (const view of window.contentView.children.toReversed()) {
      if (!(view instanceof WebContentsView) || !view.getVisible()) continue;
      const bounds = view.getBounds();
      const x = point.x - bounds.x;
      const y = point.y - bounds.y;
      if (x < 0 || y < 0 || x >= bounds.width || y >= bounds.height) continue;
      for (const type of ["mouseDown", "mouseUp"] as const) view.webContents.sendInputEvent({ type, x, y, button: "left", clickCount: 1 });
      return;
    }
    throw new Error(`No visible view at (${point.x}, ${point.y}).`);
  }
}

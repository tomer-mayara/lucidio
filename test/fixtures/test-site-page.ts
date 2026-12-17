import { once } from "node:events";
import { isDeepStrictEqual } from "node:util";
import type { Point, Size, WebContents } from "electron";
import { Poll } from "./poll.ts";
import { ChatPage } from "./test-site/chat-page.ts";

/** Acts on a page of the app that shows the test site, as the employee does. Runs only in Electron. */
export class TestSitePage {
  constructor(private readonly contents: WebContents) {}

  /** Runs a script in the page, as if the employee started it. */
  runInPage(script: string): Promise<unknown> {
    return this.contents.executeJavaScript(script, true);
  }

  /** The state that the page gets when it queries a permission. */
  permissionState(name: string): Promise<unknown> {
    return this.runInPage(`navigator.permissions.query({ name: ${JSON.stringify(name)} }).then((status) => status.state)`);
  }

  /** Makes the page go to `url`, and waits until the page is there. */
  async navigate(url: URL): Promise<void> {
    const navigated = once(this.contents, "did-navigate");
    await this.startNavigation(url);
    await navigated;
  }

  /** Makes the page go to `url`, and does not wait. */
  async startNavigation(url: URL): Promise<void> {
    await this.runInPage(`location.href = ${JSON.stringify(url.href)}`);
  }

  /** Signs in with the sign-in form of the start page, and waits until the start page is there again. */
  async signIn(): Promise<void> {
    const loaded = once(this.contents, "did-finish-load");
    await this.runInPage(`document.querySelector('form[action="/sign-in"]').submit()`);
    await loaded;
  }

  /**
   * Waits until the document of the page has the size `size`. The view of
   * the page gets a new size at once, but its document gets the size a short
   * time later. Before that, a place in the document is not where a click on
   * the view arrives.
   */
  async waitForViewport({ width, height }: Size): Promise<void> {
    await Poll.until(`page document of ${width} by ${height}`, async () => {
      const viewport = await this.runInPage("[innerWidth, innerHeight]");
      return isDeepStrictEqual(viewport, [width, height]) ? true : undefined;
    });
  }

  /** Place the click target beyond the picker. Return its center in window coordinates. */
  async prepareDraft(text: string, origin: Point, target: "Send" | "draft"): Promise<Point> {
    const selector = target === "Send" ? "#composer button" : "textarea";
    await this.contents.insertCSS(`${selector} { position: fixed; right: 24px; bottom: 24px; }`);
    const point = await this.runInPage(`(() => {
      document.querySelector("textarea").value = ${JSON.stringify(text)};
      const element = document.querySelector("${selector}");
      const box = element.getBoundingClientRect();
      const x = Math.round(box.x + box.width / 2);
      const y = Math.round(box.y + box.height / 2);
      if (element.matches("button") && element.innerText !== "Send") throw new Error("Expected Send.");
      if (document.elementFromPoint(x, y) !== element) throw new Error("${target} is not visible.");
      return [x, y];
    })()`);
    if (!Array.isArray(point) || !point.every(Number.isInteger) || point.length !== 2) throw new Error(`Missing ${target} coordinates.`);
    return { x: origin.x + point[0], y: origin.y + point[1] };
  }

  draft(): Promise<unknown> {
    return this.runInPage('document.querySelector("textarea").value');
  }

  async typeInDraft(character: string, expected: string): Promise<void> {
    await Poll.until("draft focus", async () => (await this.runInPage('document.activeElement.matches("textarea")')) === true ? true : undefined);
    this.contents.sendInputEvent({ type: "char", keyCode: character });
    await Poll.until("edited draft", async () => (await this.draft()) === expected ? true : undefined);
  }

  /** Sends a prompt with the chat of the start page. */
  async sendPrompt(text: string): Promise<void> {
    await this.runInPage(
      `document.querySelector("textarea").value = ${JSON.stringify(text)};` +
        `document.querySelector("#composer").requestSubmit();`,
    );
  }

  /** Waits until the page shows this answer. */
  async waitForAnswer(text: string): Promise<void> {
    const script = `document.getElementById(${JSON.stringify(ChatPage.answerId)}).textContent`;
    await Poll.until(`answer "${text}" on the page`, async () => ((await this.runInPage(script)) === text ? true : undefined));
  }
}

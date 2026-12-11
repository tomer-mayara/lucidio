import { once } from "node:events";
import type { WebContents } from "electron";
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

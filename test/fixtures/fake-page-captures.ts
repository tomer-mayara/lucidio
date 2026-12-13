import type { PageCapture } from "../../src/lucidio-app/shell/app-capture.ts";
import type { PageCaptures } from "../../src/lucidio-app/shell/window-pages.ts";
import { FakePageCapture } from "./fake-capture-output.ts";

/**
 * The capture of the app, as the windows of a test use it: a fake session
 * for each page. A window ends the sessions of its pages when it closes
 * (plan of more AI products, rule 9, ticket T13). The test can hold these
 * ends, and can end the sessions itself, as a quit does.
 */
export class FakePageCaptures<Page> implements PageCaptures<Page> {
  /** The session of each page, in the order of the pages. */
  readonly sessions: FakePageCapture<Page>[] = [];
  /** True while the test holds the end of each session. */
  private holding = false;

  session(page: Page): PageCapture {
    const session = new FakePageCapture(page);
    if (this.holding) session.holdEnd();
    this.sessions.push(session);
    return session;
  }

  /** Ends each session of `pages` that did not end. Gives undefined when no such session is there. */
  endPages(pages: readonly Page[]): Promise<void> | undefined {
    const open = this.sessions.filter((session) => pages.includes(session.page) && !session.ended);
    if (open.length === 0) return undefined;
    return Promise.all(open.map((session) => session.end())).then(() => undefined);
  }

  /** The end of each session, also of a later session, is complete only after `releaseEnds()`. */
  holdEnds(): void {
    this.holding = true;
    for (const session of this.sessions) session.holdEnd();
  }

  releaseEnds(): void {
    this.holding = false;
    for (const session of this.sessions) session.releaseEnd();
  }

  /** Ends each session, as the quit of the app does before Electron closes the windows. Resolves when each end is complete. */
  async endAll(): Promise<void> {
    await this.endPages(this.sessions.map(({ page }) => page));
  }

  /** The number of ends of each session, in the order of the sessions. */
  ends(): number[] {
    return this.sessions.map(({ ends }) => ends);
  }

  /** True for each session whose end is complete, in the order of the sessions. */
  ended(): boolean[] {
    return this.sessions.map(({ ended }) => ended);
  }
}

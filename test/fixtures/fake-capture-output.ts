import type { CaptureOutput, PageCapture } from "../../src/lucidio-app/shell/app-capture.ts";

/** The capture of one page in a test. By default the page is a name. The test can hold the end. */
export class FakePageCapture<Page = string> implements PageCapture {
  /** The number of calls of `start()`. */
  starts = 0;
  /** The number of calls of `end()`. */
  ends = 0;
  /** True when the end is complete. */
  ended = false;
  /** The end waits for this promise. */
  private endWait: PromiseWithResolvers<void> | undefined;

  constructor(readonly page: Page) {}

  start(): Promise<void> {
    this.starts += 1;
    return Promise.resolve();
  }

  end(): Promise<void> {
    this.ends += 1;
    return (this.endWait?.promise ?? Promise.resolve()).then(() => {
      this.ended = true;
    });
  }

  /** The next end is complete only after `releaseEnd()`. */
  holdEnd(): void {
    this.endWait = Promise.withResolvers<void>();
  }

  releaseEnd(): void {
    this.endWait?.resolve();
  }
}

/**
 * The output of the capture in a test: the fake event log, and the fake
 * session of each page. It keeps how many sessions had ended when it
 * closed. The test can hold the close, make it fail, and refuse the session
 * of a page.
 */
export class FakeCaptureOutput implements CaptureOutput<string> {
  /** The session of each page, in the order of the pages. */
  readonly sessions: FakePageCapture[] = [];
  /** The number of calls of `close()`. */
  closes = 0;
  /** The number of sessions that had ended at the first close. Undefined while the output is open. */
  endedAtClose: number | undefined;
  /** True when the close is complete. */
  closed = false;
  /** The pages whose session cannot open. */
  private readonly refused = new Set<string>();
  /** The close waits for this promise, and fails with its error. */
  private closeWait: Promise<void> = Promise.resolve();

  session(page: string): PageCapture {
    if (this.refused.has(page)) throw new Error(`The test refused the session of ${page}.`);
    const session = new FakePageCapture(page);
    this.sessions.push(session);
    return session;
  }

  close(): Promise<void> {
    this.closes += 1;
    this.endedAtClose ??= this.sessions.filter(({ ended }) => ended).length;
    return this.closeWait.then(() => {
      this.closed = true;
    });
  }

  /** The session of `page` cannot open. */
  refuse(page: string): void {
    this.refused.add(page);
  }

  /** The close is complete only when the test calls the function that this method gives. */
  holdClose(): () => void {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.closeWait = promise;
    return () => resolve();
  }

  /** The close fails with `error`. */
  failClose(error: Error): void {
    this.closeWait = Promise.reject(error);
    // The close handles the failure later. Until then, it is not an unhandled rejection.
    this.closeWait.catch(() => {});
  }
}

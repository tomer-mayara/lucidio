import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import { type TestContext, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import type { CaptureRecord } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { OtlpLogExporter } from "../../src/lucidio-app/audit-log/otlp-log-exporter.ts";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import { ChatGptProduct } from "../../src/lucidio-app/capture/chatgpt/chatgpt-product.ts";
import type { ProductRequests, ProductResponse } from "../../src/lucidio-app/capture/product-request.ts";
import { type PageReaders, ProductSession } from "../../src/lucidio-app/shell/product-session.ts";
import { ProductStorage } from "../../src/lucidio-app/shell/product-storage.ts";
import type { ProductView } from "../../src/lucidio-app/shell/product-view.ts";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { DebuggerProbe } from "../fixtures/debugger-probe.ts";
import { FakeLogTransport } from "../fixtures/fake-log-transport.ts";
import { OtlpLogsJson } from "../fixtures/otlp-logs-json.ts";
import { Poll } from "../fixtures/poll.ts";
import { ProductPageHarness } from "../fixtures/product-page-harness.ts";
import { ProductWindow } from "../fixtures/product-window.ts";
import { RecordingRecordSink } from "../fixtures/recording-record-sink.ts";
import { FakeSignIn } from "../fixtures/fake-sign-in.ts";
import { HeldAnswers, RecordingServer, ServerAnswer, SignedInRequestsHarness } from "../fixtures/signed-in-requests-harness.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";

// The scenario "A closed window sends no more requests of its own" (ticket ER14, owner's decision 8 of 17 December
// 2026). When a window closes, the session of its page ends. Each lookup of the page that runs is not aborted: the end
// waits for it, and its line is written before the end resolves. A lookup that waits never goes, and gets no line of
// its own, as at the stop of the capture (ticket ER07). After the close starts, the page sends no new lookup. This is
// also true while the tap of the page waits for a body, before the stop of the capture comes to the reader. Another
// window of the same product goes on as before. A lookup is the app's own request for the result of a subagent of
// ChatGPT. The real page, tap, reader and own requests of each window run, as in the app.

const scenario = "A closed window sends no more requests of its own";
const alex = "alex@example.org";
const sam = "sam@example.org";
const { turnsPath } = SignedInRequestsHarness;
/** The body of the answer of the AI product to a lookup. */
const turns = ServerAnswer.json(200, ChatGptFixtures.text("subagent-thread-turns.response.json"));
/** The result of a lookup that the page does not send, because its capture ended. */
const notSent = { kind: "not-sent", reason: "capture-stopped" };
/** The thread of the subagent in conversation-subagent.response.sse. */
const subagentThread = "66666666-6666-4666-8666-666666666601";

/** The result with no time. */
function withoutTime(result: ProductResponse | "no result"): object | string {
  if (result === "no result") return result;
  const { time: _time, ...rest } = result;
  return rest;
}

/** The kind, the user and the product of a line. The result of a lookup is a response line in the thread of the subagent. */
function describe(line: CaptureRecord): string {
  const kind = line.type === "response" && line.parentThreadId !== undefined ? "result" : line.type === "gap" ? `gap ${line.reason}` : line.type;
  return `${kind} ${line.user} ${line.product}`;
}

/** The type, the user, the product and the seq of the OTEL record of each line, as the sender sends it. */
async function otelRecords(lines: readonly CaptureRecord[]): Promise<object[]> {
  const transport = new FakeLogTransport();
  const destination = { logsEndpoint: "https://otel.example.com/v1/logs", headers: {} };
  const batch = { run: { id: randomUUID(), appVersion: "0.0.0-test" }, lines: lines.map((line) => JSON.stringify(line)) };
  await new OtlpLogExporter(transport, "0.0.0-test").export(destination, batch, new AbortController().signal);
  return transport.requests.flatMap((request) =>
    OtlpLogsJson.fromGzip(request.body).records.map(({ attributes, body }) => {
      const seq: unknown = JSON.parse(body ?? "{}").seq;
      return { type: attributes["lucidio.type"], user: attributes["user.email"], product: attributes["lucidio.product"], seq };
    }),
  );
}

/**
 * A window of ChatGPT: its page, the probe on the debugger of its page, the session of its capture, and the own
 * requests that the session gives to the reader.
 */
class ChatGptWindow {
  constructor(
    readonly page: ProductView,
    private readonly probe: DebuggerProbe,
    readonly session: ProductSession,
    readonly requests: ProductRequests,
    readonly signIn: FakeSignIn,
  ) {}

  /** The page sends a prompt with its sign-in. The answer starts one subagent and ends: then the reader asks for the result of the subagent. */
  async ask(): Promise<void> {
    const headers = { ...this.signIn.headers(), "Content-Type": "application/json" };
    await ProductPageHarness.postFrom(this.page, ChatBackend.conversationPath, headers, ChatGptFixtures.text("conversation-follow-up.request.json"));
  }

  /**
   * Makes the tap of the page wait for a body. The page stops an answer that the reader does not know, with a Blob
   * body. The tap asks the browser for such a body with a command, and the browser holds that command. The tap handles
   * the events of the page in their order, so a stop of the capture waits behind the command. The reader writes no
   * line for this stop request. Resolves when the tap waits. Gives the release of the command.
   */
  async holdBody(): Promise<() => void> {
    const body = Promise.withResolvers<void>();
    this.probe.holdNext("Network.getRequestPostData", body.promise);
    const stop = JSON.stringify(JSON.stringify({ conversation_id: randomUUID() }));
    await this.page.webContents.executeJavaScript(`fetch(${JSON.stringify(ChatBackend.stopPath)}, { method: "POST", body: new Blob([${stop}]) }).then((response) => response.text())`, true);
    await Poll.until("the command of the tap for the body of the stop request", () => this.probe.commands.find(({ method }) => method === "Network.getRequestPostData"));
    return () => body.resolve();
  }

  /** An address of a lookup, as the reader asks for it. */
  lookupAddress(site: RecordingServer): string {
    const url = site.page(turnsPath);
    url.search = new URLSearchParams({ conversationId: randomUUID(), threadId: randomUUID(), limit: "1" }).toString();
    return url.href;
  }
}

/**
 * The capture of ChatGPT in the windows of the app, as `EventLogOutput` makes it: one sink and one seq counter for
 * all pages, and a `ProductSession` for the page of each window. The pages share the storage of the product. The AI
 * product is a local server. It tells the email of the sign-in of the account request, answers each prompt with an
 * answer that starts one subagent, and holds each lookup until the test releases it.
 */
class ChatGptCapture {
  readonly sink = new RecordingRecordSink();
  /** The errors that the capture reported. */
  readonly errors: unknown[] = [];
  readonly held = new HeldAnswers();
  private readonly sequence = new RecordSequence();
  private readonly product = new ChatGptProduct();
  private readonly storage: ProductStorage;
  /** The email of each sign-in. */
  private readonly accounts = new Map<FakeSignIn, string>();

  private constructor(
    private readonly t: TestContext,
    readonly site: RecordingServer,
  ) {
    this.storage = new ProductStorage(`closed-window-test-${randomUUID()}`, site.url);
    site.answer("/", (response) => ProductPageHarness.startPage(response));
    site.answer(ChatBackend.accountPath, (response, request) => ServerAnswer.json(200, JSON.stringify({ email: this.emailOf(request.headers) }))(response, request));
    // Each answer starts a new subagent, so that each lookup has its own address. In this test, the browser did not send
    // a second request to an address while the first request to it waited for its answer.
    site.answer(ChatBackend.conversationPath, (response) => {
      const answer = ChatGptFixtures.text("conversation-subagent.response.sse").replaceAll(subagentThread, randomUUID());
      response.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" }).end(answer);
    });
    site.answer(turnsPath, this.held.answer);
  }

  static async open(t: TestContext): Promise<ChatGptCapture> {
    return new ChatGptCapture(t, await RecordingServer.start(t));
  }

  /** Opens a new window of ChatGPT, with the capture of its page, and signs in to the account `email` on its page. */
  async window(email: string): Promise<ChatGptWindow> {
    const signIn = new FakeSignIn();
    this.accounts.set(signIn, email);
    const window = new ProductWindow(this.storage);
    // At once, so that the window also closes when the start of the test fails.
    this.t.after(() => window.close());
    const probe = new DebuggerProbe(window.page.webContents.debugger);
    // The capture of the page gets the debugger from the page. It gets the probe in its place.
    Object.defineProperty(window.page.webContents, "debugger", { value: probe.debugger });
    let given: ProductRequests | undefined;
    const readers: PageReaders = {
      sendOwnRequests: true,
      reader: (product, address, requests) => {
        given = requests;
        return product.reader(address, this.sink, this.sequence, requests, (error) => this.errors.push(error));
      },
    };
    const session = new ProductSession(window.page, this.product, this.site.url, readers, (message, error) => this.errors.push(error ?? message));
    this.t.after(() => session.end());
    assert.ok(given !== undefined, "The session gave no own requests to the reader.");
    await window.page.load(() => session.start());
    const account = JSON.stringify(ChatBackend.accountPath);
    await window.page.webContents.executeJavaScript(`fetch(${account}, { headers: ${JSON.stringify(signIn.headers())} }).then((response) => response.text())`, true);
    return new ChatGptWindow(window.page, probe, session, given, signIn);
  }

  /** The lines that name `user`, in the order of writing. */
  linesOf(user: string): CaptureRecord[] {
    return this.sink.records.filter((line) => line.user === user);
  }

  /** Waits until the lines of `user` have `count` lines of this kind (see `describe()`). */
  async waitForLines(user: string, kind: string, count: number): Promise<void> {
    const what = `${count} lines "${kind}" of ${user}`;
    await Poll.until(what, () => (this.linesOf(user).filter((line) => describe(line) === `${kind} ${user} chatgpt-webapp`).length >= count ? true : undefined));
  }

  /** The name of the sign-in of each lookup that the AI product received, in their order. */
  lookupsAtSite(signIns: Readonly<Record<string, FakeSignIn>>): string[] {
    return this.site.receivedAt(turnsPath).map(({ headers }) => FakeSignIn.nameIn(signIns, headers));
  }

  private emailOf(headers: IncomingHttpHeaders): string {
    return [...this.accounts].find(([signIn]) => signIn.isIn(headers))?.[1] ?? "";
  }
}

test(`${scenario}: the end of the session waits for the two lookups that run and writes their lines, the lookup that waits and each lookup after the start of the close never go, also while the tap waits for a body, and the other window of the product goes on`, async (t) => {
  // Given two windows of ChatGPT: alex signed in on the first, and sam on the second
  const capture = await ChatGptCapture.open(t);
  const first = await capture.window(alex);
  const second = await capture.window(sam);
  const signIns = { alex: first.signIn, sam: second.signIn };
  // And three answers of alex, each with one subagent: two lookups run, and the third waits
  for (let answer = 0; answer < 3; answer += 1) await first.ask();
  await capture.held.waitFor(2);
  await capture.waitForLines(alex, "response", 3);
  // And one answer of sam: its lookup runs
  await second.ask();
  await capture.held.waitFor(3);
  // And the tap of the first window waits for a body: the stop of the capture of its page waits behind it
  const releaseBody = await first.holdBody();
  t.after(releaseBody);
  const beforeClose = capture.linesOf(alex).length;

  // When the first window closes: the session of its page ends
  const ended = first.session.end().then(() => capture.linesOf(alex).slice(beforeClose));
  // And the reader of the page asks for a lookup after the start of the close
  const askedAtClose = first.requests.get(first.lookupAddress(capture.site));
  // And, while the tap waits for the body, one lookup of alex that runs ends, and its result line is written
  const askedWhileTapWaits = await Promise.race([askedAtClose, delay(300, "no result" as const)]);
  capture.held.releaseOf(first.signIn, turns);
  await capture.waitForLines(alex, "result", 1);
  // In this time, a lookup that waited would come
  await delay(300);
  // Then, while the tap waits for the body, the lookup after the start of the close gets its result at once, and the
  // end of a lookup that ran lets no other lookup of alex go
  assert.deepEqual(
    { askedAtClose: withoutTime(askedWhileTapWaits), lookupsAtSite: capture.lookupsAtSite(signIns) },
    { askedAtClose: notSent, lookupsAtSite: ["alex", "alex", "sam"] },
  );
  // When the tap gets the body: the stop of the capture comes to the reader
  releaseBody();
  const closing = await Promise.race([ended.then(() => "ended" as const), delay(300, "the end waits" as const)]);
  // And the other lookup of alex that runs ends
  capture.held.releaseOf(first.signIn, turns);
  const linesAtEnd = await ended;
  // And the reader asks for a lookup after the end
  const askedAfterEnd = await Promise.race([first.requests.get(first.lookupAddress(capture.site)), delay(300, "no result" as const)]);
  // In this time, a lookup that waited would come
  await delay(300);
  const linesAfterEnd = capture.linesOf(alex).slice(beforeClose + linesAtEnd.length);

  // And the lookup of sam that runs ends, and sam sends one more answer, whose lookup ends
  capture.held.releaseOf(second.signIn, turns);
  await second.ask();
  await Poll.until("the second lookup of sam", () => (capture.lookupsAtSite(signIns).filter((name) => name === "sam").length >= 2 ? true : undefined));
  capture.held.releaseOf(second.signIn, turns);
  await capture.waitForLines(sam, "result", 2);

  // Then the end waited for the lookups that ran, and their result lines are in the log before the end: no other line
  // of alex, no gap line for the lookup that waited, and no line after the end
  // And the lookup that waited, and each lookup after the start of the close, never reached the AI product
  // And the window of sam went on: both of its lookups went, and their result lines name sam
  assert.deepEqual(
    {
      closing,
      linesAtEnd: linesAtEnd.map(describe),
      linesAfterEnd: linesAfterEnd.map(describe),
      askedAtClose: withoutTime(await askedAtClose),
      askedAfterEnd: withoutTime(askedAfterEnd),
      lookupsAtSite: capture.lookupsAtSite(signIns),
      resultsOfSam: capture.linesOf(sam).filter((line) => describe(line).startsWith("result")).map(describe),
      errors: capture.errors,
    },
    {
      closing: "the end waits",
      linesAtEnd: [`result ${alex} chatgpt-webapp`, `result ${alex} chatgpt-webapp`],
      linesAfterEnd: [],
      askedAtClose: notSent,
      askedAfterEnd: notSent,
      lookupsAtSite: ["alex", "alex", "sam", "sam"],
      resultsOfSam: [`result ${sam} chatgpt-webapp`, `result ${sam} chatgpt-webapp`],
      errors: [],
    },
  );
  // And each line has its own seq, and a result line takes its seq when it is written, after each line before the close
  const seqs = capture.sink.records.map(({ seq }) => seq);
  assert.equal(new Set(seqs).size, seqs.length);
  const lastBeforeClose = Math.max(...capture.linesOf(alex).slice(0, beforeClose).map(({ seq }) => seq));
  assert.ok(
    linesAtEnd.every(({ seq }) => seq > lastBeforeClose),
    "A result line has a seq of a line before the close",
  );
  // And the OTEL record of each result line has its type, its user, its product and its seq
  assert.deepEqual(
    await otelRecords(linesAtEnd),
    linesAtEnd.map(({ seq }) => ({ type: "response", user: alex, product: "chatgpt-webapp", seq })),
  );
});

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { After, Given, Then, When, World, defineParameterType, setDefaultTimeout, setWorldConstructor } from "@cucumber/cucumber";
import type { Page } from "playwright";
import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { ClaudeChatPage } from "../fixtures/claude-test-site/claude-chat-page.ts";
import { ClaudeTestSite } from "../fixtures/claude-test-site/claude-test-site.ts";
import type { LogLine } from "../fixtures/event-log-file.ts";
import { LucidioAppDriver, type AppOptions, type AppWindowName } from "../fixtures/lucidio-app-driver.ts";
import type { ProductAddresses } from "../fixtures/product-settings.ts";
import type { AnswerDelivery, AnswerOptions } from "../fixtures/test-site/chat-backend.ts";
import type { ChatChange } from "../fixtures/test-site/chat-form.ts";
import { ChatPage } from "../fixtures/test-site/chat-page.ts";
import { SiteSignIn } from "../fixtures/test-site/site-sign-in.ts";
import { TestSite, type TestSiteOptions } from "../fixtures/test-site/test-site.ts";
import type { UploadFlow } from "../fixtures/test-site/upload-backend.ts";

// Electron needs some seconds to start, and more on a CI runner.
setDefaultTimeout(60_000);

/**
 * The ID of the AI product that a step names (plan of more AI products,
 * "How to do a ticket", "Step words"). In the scenarios of one AI product,
 * "the AI product" is the test site that acts as ChatGPT.
 */
const productIds: Readonly<Record<string, Product>> = { "the AI product": "chatgpt-webapp", ChatGPT: "chatgpt-webapp", Claude: "claude-webapp" };

/** The ID of the AI product with this name in a step. */
function productNamed(name: string): Product {
  const id = productIds[name];
  assert.ok(id !== undefined, `No AI product has the name ${name}`);
  return id;
}

defineParameterType({
  name: "product",
  regexp: /the AI product|ChatGPT|Claude/,
  transformer: productNamed,
});

/** The names of the windows in a step (plan of more AI products, ticket T12). "The new window" is the window that the employee opened last. */
const windowNames: Readonly<Record<string, AppWindowName>> = { "the first window": "first window", "the second window": "second window", "the new window": "new window" };

/** The window with this name in a step. */
function windowNamed(name: string): AppWindowName {
  const window = windowNames[name];
  assert.ok(window !== undefined, `No window has the name ${name}`);
  return window;
}

defineParameterType({
  name: "window",
  regexp: /the first window|the second window|the new window/,
  transformer: windowNamed,
});

/** The page of an AI product in a step: the product, and its window when the step names one. */
export interface ProductPage {
  readonly product: Product;
  /** The window of the page. When a step names no window, the app has one window. */
  readonly window?: AppWindowName;
}

// The page of an AI product: the name of the product, and the window when the app has more than one window (ticket
// T12), for example "ChatGPT in the new window". The regular expression has no capture group, so the transformer gets
// all of the text.
defineParameterType({
  name: "page",
  regexp: /(?:the AI product|ChatGPT|Claude)(?: in (?:the first window|the second window|the new window))?/,
  transformer: (text: string): ProductPage => {
    const [product = "", window] = text.split(" in ");
    return { product: productNamed(product), ...(window === undefined ? {} : { window: windowNamed(window) }) };
  },
});

/** The state of one scenario: the AI products, the app, and the log lines that a step found. */
export class BrowserCaptureWorld extends World {
  /** The AI product of the test site that has the chat: the test site of ChatGPT. Only this site answers a prompt. */
  static readonly chatProduct: Product = "chatgpt-webapp";
  /** A wait that is more than the 60 seconds in which the reader of ChatGPT waits for the topic of a hand-off, in ms. */
  static readonly topicWait = 60_500;
  /** The title and the first heading of the start page of the test site of each AI product. */
  static readonly startPages: Readonly<Record<Product, { readonly title: string; readonly heading: string }>> = {
    "chatgpt-webapp": { title: TestSite.startPageTitle, heading: TestSite.startPageText },
    "claude-webapp": { title: ClaudeTestSite.startPageTitle, heading: ClaudeTestSite.startPageText },
  };

  /** The test site that acts as ChatGPT. */
  site?: TestSite;
  /** The test site that acts as Claude. The app gets its address also when it does not offer Claude. */
  claudeSite?: ClaudeTestSite;
  app?: LucidioAppDriver;
  draft?: string;
  shortcutBounds?: Awaited<ReturnType<LucidioAppDriver["shortcutBounds"]>>;
  layoutBeforeOpening?: Awaited<ReturnType<LucidioAppDriver["pageLayout"]>>;
  /** The lines that the last "the event log has" step found, in their order. */
  lines?: LogLine[];
  /** The answer that the AI product sends now. It resolves when the AI product has ended the answer. */
  answering?: Promise<string>;
  /** The text of the last complete answer of the AI product. */
  lastAnswer?: string;
  /** The text of the last prompt that the employee sent. */
  lastPrompt?: string;
  /** The folder of the traffic recordings of the app, when a step asked the app to record the traffic. The scenario deletes it at its end. */
  trafficFolder?: string;
  /** How the driver starts the app. A step can set it before the app starts. */
  private appOptions: AppOptions = { products: ["chatgpt-webapp"] };
  /** How the AI product sends its answers. A step can set it before the AI product starts. */
  private delivery: AnswerDelivery = "conversation-stream";
  /** How the AI product uploads files. A step can set it before the AI product starts. */
  private uploadFlow: UploadFlow = "reservation";
  /** The changes of the form of the chat of the AI product. A step can make them before the AI product starts. */
  private readonly chatChanges: ChatChange[] = [];
  /** True when the AI product refuses each request for the work of a subagent. A step can set it before the AI product starts. */
  private refusingSubagentRequests = false;

  /** The app, which a step before must start. */
  get runningApp(): LucidioAppDriver {
    assert.ok(this.app, "The app did not start");
    return this.app;
  }

  /** The AI product, which a step before must start. */
  get runningSite(): TestSite {
    assert.ok(this.site, "The AI product did not start");
    return this.site;
  }

  /** The test site of Claude, which a step before must start. */
  get runningClaudeSite(): ClaudeTestSite {
    assert.ok(this.claudeSite, "The test site of Claude did not start");
    return this.claudeSite;
  }

  /** The ID of the AI product with this name, for example the name of a product in the title menu. */
  productNamed(name: string): Product {
    return productNamed(name);
  }

  /** Starts the AI products and the app, with the options of the app that the steps before set. */
  async start(options?: TestSiteOptions): Promise<void> {
    const site = await this.startSite(options);
    this.app = await LucidioAppDriver.start(await this.addresses(site), this.appOptions);
  }

  /**
   * Starts a new run of the app, with the options of the app that the steps
   * before set, and with the capture on or off (plan, item 8). If no step
   * started the AI products, they start first, and the test site of ChatGPT
   * keeps the requests that it receives. The world keeps the app as its app.
   */
  async startRun(capture: boolean): Promise<LucidioAppDriver> {
    const site = this.site ?? (await this.startSite({ keepReceived: true }));
    this.app = await LucidioAppDriver.start(await this.addresses(site), { ...this.appOptions, capture });
    return this.app;
  }

  /**
   * The address of the test site of each AI product: `chatGpt` for ChatGPT,
   * and the test site of Claude, which starts here if no step started it.
   * The driver gives each address to the app, also when the app does not
   * offer the product. Thus no scenario opens a real AI product.
   */
  async addresses(chatGpt: TestSite): Promise<ProductAddresses> {
    this.claudeSite ??= await ClaudeTestSite.start();
    return { "chatgpt-webapp": chatGpt.url, "claude-webapp": this.claudeSite.url };
  }

  async checkShownProduct(product: Product): Promise<void> {
    assert.deepEqual(await this.runningApp.shownProducts(), [product]);
    if (this.runningApp.offersMoreThanOneProduct) await this.runningApp.waitForClosedTitle(product);
  }

  /** The next start of the app offers `products`, in this order (plan of more AI products, rule 10). */
  offer(products?: readonly [Product, ...Product[]]): void {
    this.appOptions = { ...this.appOptions, products };
  }

  /**
   * The next start of the app records the traffic in a new temporary folder
   * (plan, item 12). The folder and its files go at the end of the scenario,
   * as the data folder of the app does. With `placeholderKey`, the
   * placeholders of the recording have keyed names (plan of Phase 0 task 6,
   * rule 10).
   */
  async recordTraffic(placeholderKey?: string): Promise<void> {
    this.trafficFolder ??= await mkdtemp(join(tmpdir(), "lucidio-traffic-test-"));
    this.appOptions = { ...this.appOptions, trafficRecord: this.trafficFolder, placeholderKey };
  }

  /**
   * Before the next start of the app, the driver writes this policy file,
   * as a JSON value (plan of the policy file and the OTEL records, rule 13).
   */
  usePolicyFile(document: unknown): void {
    this.appOptions = { ...this.appOptions, policyFile: document };
  }

  /**
   * Starts the AI product, with the answers, the uploads, the form of the
   * chat and the refusal of the requests for the work of a subagent that the
   * steps before set.
   */
  async startSite(options?: TestSiteOptions): Promise<TestSite> {
    this.site = await TestSite.start(options);
    this.site.sendAnswers(this.delivery);
    this.site.uploadFiles(this.uploadFlow);
    for (const change of this.chatChanges) this.site.changeChat(change);
    if (this.refusingSubagentRequests) this.site.refuseSubagentRequests();
    return this.site;
  }

  /** Sets how the AI product sends its answers, also when it has not started yet. */
  sendAnswers(delivery: AnswerDelivery): void {
    this.delivery = delivery;
    this.site?.sendAnswers(delivery);
  }

  /** Sets how the AI product uploads files, also when it has not started yet. The page uses the flow from its next load. */
  uploadFiles(flow: UploadFlow): void {
    this.uploadFlow = flow;
    this.site?.uploadFiles(flow);
  }

  /** Changes the form of the chat of the AI product, also when it has not started yet. The page uses the form from its next load. */
  changeChat(change: ChatChange): void {
    this.chatChanges.push(change);
    this.site?.changeChat(change);
  }

  /** The AI product refuses each next request for the work of a subagent, also when it has not started yet. */
  refuseSubagentRequests(): void {
    this.refusingSubagentRequests = true;
    this.site?.refuseSubagentRequests();
  }

  /**
   * The start page of `product` in `window`. With no `window`, in the one
   * window of the app. The default product is the product that the window
   * shows. If no step before started the AI products and the app, starts
   * them first.
   */
  async startPage(product?: Product, window?: AppWindowName): Promise<Page> {
    if (this.site === undefined) await this.start();
    return this.runningApp.startPage(product, window);
  }

  /**
   * The employee sends a prompt with the chat of the start page of
   * `product` in `window`, with web search on or off. The default product is
   * the product that the window shows. With no `window`, the page is in the
   * one window of the app. The chat of the test Claude has no web search,
   * and the step ends when the test Claude answered the request of the
   * prompt (ticket T14). The page is a page of Claude when it is on the
   * origin of the test Claude, also when the step names no product.
   */
  async sendPrompt(prompt: string, webSearch = false, { product, window }: Partial<ProductPage> = {}): Promise<void> {
    const page = await this.startPage(product, window);
    this.lastPrompt = prompt;
    if (new URL(page.url()).origin === this.claudeSite?.url.origin) {
      assert.equal(webSearch, false, "The test Claude has no web search");
      await ClaudeChatPage.sendPrompt(page, prompt);
      return;
    }
    await page.getByLabel(ChatPage.webSearchLabel).setChecked(webSearch);
    await page.getByLabel(ChatPage.promptLabel).fill(prompt);
    await page.getByRole("button", { name: ChatPage.sendButton }).click();
  }

  /**
   * Waits until the page of the AI product that answers shows this text of
   * the answer, also when the app shows another product. With no `window`,
   * the page is in the one window of the app.
   */
  async waitForAnswer(text: string, window?: AppWindowName): Promise<void> {
    const page = await this.runningApp.startPage(BrowserCaptureWorld.chatProduct, window);
    await page.getByText(text, { exact: true }).waitFor();
  }

  /**
   * `product` sends the first part of its answer to the prompt that the
   * employee sent, and then nothing more until the employee stops the
   * answer. Resolves when the page in `window` shows the first part. With no
   * `window`, the page is in the one window of the app. The page of the test
   * Claude does not show the answer: the step ends when that page has read
   * the events of the first part (ticket T17). Then the app has them before
   * a later stop request.
   */
  async sendFirstPart(product: Product, part: string, window?: AppWindowName): Promise<void> {
    if (product === "claude-webapp") {
      const events = await this.runningClaudeSite.startAnswer(part);
      await ClaudeChatPage.waitForStreamEvents(await this.runningApp.startPage(product, window), events);
      return;
    }
    assert.equal(product, BrowserCaptureWorld.chatProduct, "Only the test sites of ChatGPT and of Claude answer a prompt");
    const answering = this.runningSite.startAnswer(part);
    // A later step waits for the end of the answer. Until then, an error of the answer must not stop the test run.
    answering.catch(() => {});
    this.answering = answering;
    await this.waitForAnswer(part, window);
  }

  /**
   * The response line that the last "the event log has" step found. When no
   * such step ran, waits until the event log has a response line, and gives
   * the first one.
   */
  async responseLine(): Promise<LogLine> {
    if (this.lines !== undefined) return this.foundLine("response");
    const [response] = await this.runningApp.eventLog.waitForTypes(["response"]);
    assert.ok(response, "The event log has no response line");
    return response;
  }

  /** The AI product answers the prompt with the complete answer `text`. Resolves when the page shows it. */
  async answer(text: string, options?: AnswerOptions): Promise<void> {
    await this.runningSite.answer(text, options);
    this.lastAnswer = text;
    await this.waitForAnswer(text);
  }

  /** The employee clicks the Stop button of the page. Resolves when the AI product has answered the stop request. */
  async clickStop(): Promise<void> {
    const page = await this.runningApp.startPage();
    await page.getByRole("button", { name: ChatPage.stopButton }).click();
    await this.runningSite.stopRequested();
  }

  /**
   * Starts the AI products and the app, and signs the employee in to
   * `product`. The default product is the product that the app shows.
   * Resolves with the start page of the product.
   */
  async startSignedIn(options?: TestSiteOptions, product?: Product): Promise<Page> {
    await this.start(options);
    return BrowserCaptureWorld.signIn(await this.runningApp.startPage(product));
  }

  /**
   * Starts the AI products and the app, and signs the employee in to Claude.
   * From then on, the account request of the test Claude gives the email
   * `email` (ticket T16). The sign-in opens a new document, so it starts
   * only when the account request of the start page has ended: see
   * `ClaudeTestSite.waitForAccountRequest()`. Resolves with the start page
   * of Claude.
   */
  async startSignedInToClaude(email: string): Promise<Page> {
    this.claudeSite ??= await ClaudeTestSite.start();
    this.claudeSite.useAccount(email);
    await this.start();
    const page = await this.runningApp.startPage("claude-webapp");
    await ClaudeTestSite.waitForAccountRequest(page);
    return BrowserCaptureWorld.signIn(page);
  }

  /** The employee signs in on the start page `page` of a test site. Resolves with the page when it shows that the employee is signed in. */
  private static async signIn(page: Page): Promise<Page> {
    await page.getByRole("button", { name: TestSite.signInButton }).click();
    await page.getByText(TestSite.signedInText, { exact: true }).waitFor();
    return page;
  }

  /** The line of this type among the lines that the last "the event log has" step found. */
  foundLine(type: string): LogLine {
    const line = this.lines?.find((found) => found.type === type);
    assert.ok(line, `The scenario found no ${type} line`);
    return line;
  }

  /** The two lines that the last "the event log has" step found, in their order. */
  foundPair(): [LogLine, LogLine] {
    const [first, second, ...others] = this.lines ?? [];
    assert.ok(first && second && others.length === 0, "The scenario found no two lines");
    return [first, second];
  }

  /** Checks that the last "the event log has" step found `count` lines, and that they have the same thread ID. */
  checkSameThread(count: number): void {
    const lines = this.lines ?? [];
    assert.equal(lines.length, count, `The scenario found ${lines.length} lines, not ${count}`);
    const threadId = lines[0]?.threadId;
    assert.equal(typeof threadId, "string");
    assert.notEqual(threadId, "");
    for (const line of lines) assert.equal(line.threadId, threadId, `The ${line.type} line has another thread ID`);
  }
}

setWorldConstructor(BrowserCaptureWorld);

When("the employee starts the Lucidio app", async function (this: BrowserCaptureWorld) {
  await this.start();
});

Given("the employee signed in to {product} in the Lucidio app", async function (this: BrowserCaptureWorld, product: Product) {
  await this.startSignedIn(undefined, product);
});

When("the employee restarts the Lucidio app", async function (this: BrowserCaptureWorld) {
  await this.runningApp.restart();
});

Then("the app shows the start page of {product}", async function (this: BrowserCaptureWorld, product: Product) {
  const page = await this.runningApp.startPage(product);
  const { title, heading } = BrowserCaptureWorld.startPages[product];
  assert.equal(await page.title(), title);
  assert.equal(await page.locator("h1").textContent(), heading);
  assert.equal(await this.runningApp.visibleWindowCount(), 1);
  await this.checkShownProduct(product);
});

// Each test site has the same sign-in. Only the storage partition of each AI product keeps the sign-in of one product
// from the page of another product (plan of more AI products, rule 4). The pages of one product in two windows share
// the sign-in (ticket T12).
Then("{page} shows that the employee is signed {word}", async function (this: BrowserCaptureWorld, { product, window }: ProductPage, state: string) {
  const texts: Readonly<Record<string, string>> = { in: SiteSignIn.signedInText, out: SiteSignIn.signedOutText };
  const text = texts[state];
  assert.ok(text !== undefined, `The employee is signed in or signed out, not signed ${state}`);
  const page = await this.runningApp.startPage(product, window);
  assert.equal(await page.getByRole("status").textContent(), text);
});

// The test site of the product gives the email in its account request. The page shows the email when the account
// request is complete: GET /backend-api/me of ChatGPT, or GET /edge-api/bootstrap/<org>/app_start of Claude.
Given("the employee {string} is signed in to {product}", async function (this: BrowserCaptureWorld, email: string, product: Product) {
  const page = product === "claude-webapp" ? await this.startSignedInToClaude(email) : await this.startSignedIn({ account: email }, product);
  await page.getByText(email, { exact: true }).waitFor();
});

Given("the employee selected the model {string}", async function (this: BrowserCaptureWorld, model: string) {
  const page = await this.runningApp.startPage();
  await page.getByLabel(ChatPage.modelLabel).selectOption(model);
});

// The scenarios of stopped answers start with this step, before the AI product starts.
Given("the AI product sends its answers in the conversation stream", function (this: BrowserCaptureWorld) {
  this.sendAnswers("conversation-stream");
});

Given("the AI product sends its answers through a WebSocket, after a hand-off", function (this: BrowserCaptureWorld) {
  this.sendAnswers("handoff");
});

When("the employee sends/sent the prompt {string}", async function (this: BrowserCaptureWorld, prompt: string) {
  await this.sendPrompt(prompt);
});

When("the employee sends/sent the prompt {string} in {product}", async function (this: BrowserCaptureWorld, prompt: string, product: Product) {
  await this.sendPrompt(prompt, false, { product });
});

// The test Claude writes the answer to the stream of the conversation of the last prompt (ticket T15). The step ends
// when it has written the answer: its page does not show the answer.
When("{product} answers {string}", async function (this: BrowserCaptureWorld, product: Product, answer: string) {
  if (product === "claude-webapp") {
    await this.runningClaudeSite.answer(answer);
    return;
  }
  assert.equal(product, BrowserCaptureWorld.chatProduct, "Only the test sites of ChatGPT and of Claude answer a prompt");
  await this.answer(answer);
});

Given(
  "the AI product answered the prompt {string} with {string} and finished the answer",
  async function (this: BrowserCaptureWorld, prompt: string, answer: string) {
    await this.sendPrompt(prompt);
    await this.answer(answer);
  },
);

Given("{product} started to answer the prompt {string}", async function (this: BrowserCaptureWorld, product: Product, prompt: string) {
  await this.sendPrompt(prompt, false, { product });
});

// The AI product sends nothing more until the employee stops the answer.
Given("{product} sent the first part {string}", async function (this: BrowserCaptureWorld, product: Product, part: string) {
  await this.sendFirstPart(product, part);
});

When("the employee stops the answer", async function (this: BrowserCaptureWorld) {
  await this.clickStop();
  // The AI product ends the answer after the stop request. After a hand-off, the page then unsubscribes from the topic.
  assert.ok(this.answering, "The AI product did not start to answer");
  await this.answering;
});

When("the page sends the stop request for that answer", async function (this: BrowserCaptureWorld) {
  await this.clickStop();
});

// Ticket ER11: the page of the AI product loads a new document. The capture does not stop.
When("the employee reloads the page", async function (this: BrowserCaptureWorld) {
  await this.runningApp.reloadPage();
});

// The page of the test site does not know the topic after a reload, so it does not subscribe again. The reader waits 60
// seconds for the topic after the reload, and the next event after that time ends the answer.
When("the page does not subscribe to the topic of the answer again in 60 seconds", { timeout: 90_000 }, async function () {
  await delay(BrowserCaptureWorld.topicWait);
});

Then("the seqs of these lines follow with no hole", function (this: BrowserCaptureWorld) {
  const seqs = (this.lines ?? []).map((line) => line.seq);
  const [first = 0] = seqs;
  assert.deepEqual(
    seqs,
    seqs.map((_, index) => first + index),
  );
});

Then(
  "the event log has a/an {word} line and a/an {word} line, in this order",
  async function (this: BrowserCaptureWorld, first: string, second: string) {
    this.lines = await this.runningApp.eventLog.waitForTypes([first, second]);
  },
);

Then(
  "the event log has a/an {word} line, a/an {word} line and a/an {word} line, in this order",
  async function (this: BrowserCaptureWorld, first: string, second: string, third: string) {
    this.lines = await this.runningApp.eventLog.waitForTypes([first, second, third]);
  },
);

Then(
  "the event log has a/an {word} line, a/an {word} line, a/an {word} line and a/an {word} line, in this order",
  async function (this: BrowserCaptureWorld, first: string, second: string, third: string, fourth: string) {
    this.lines = await this.runningApp.eventLog.waitForTypes([first, second, third, fourth]);
  },
);

Then("the event log has a prompt line and a complete response line, in this order", async function (this: BrowserCaptureWorld) {
  this.lines = await this.runningApp.eventLog.waitForTypes(["prompt", "response"]);
  assert.equal(this.foundLine("response").complete, true);
});

Then("both lines have the same thread ID", function (this: BrowserCaptureWorld) {
  this.checkSameThread(2);
});

Then("the three lines have the same thread ID", function (this: BrowserCaptureWorld) {
  this.checkSameThread(3);
});

Then("the four lines have the same thread ID", function (this: BrowserCaptureWorld) {
  this.checkSameThread(4);
});

Then("the five lines have the same thread ID", function (this: BrowserCaptureWorld) {
  this.checkSameThread(5);
});

Then("both lines name the user {string}", function (this: BrowserCaptureWorld, email: string) {
  for (const line of this.foundPair()) assert.equal(line.user, email, `The ${line.type} line names another user`);
});

Then(
  "the prompt line has the model {string} and the text {string}",
  function (this: BrowserCaptureWorld, model: string, text: string) {
    const prompt = this.foundLine("prompt");
    assert.equal(prompt.model, model);
    assert.equal(prompt.text, text);
  },
);

Then(
  "the prompt line has the product {string} and the format version {int}",
  async function (this: BrowserCaptureWorld, product: string, formatVersion: number) {
    const [prompt] = await this.runningApp.eventLog.waitForTypes(["prompt"]);
    assert.deepEqual([prompt.product, prompt.formatVersion], [product, formatVersion]);
  },
);

// A step before can find the lines, for example "the event log has a prompt line and a response line, in this order".
// Else the step waits for the response line.
Then("the response line has the complete text {string}", async function (this: BrowserCaptureWorld, text: string) {
  const response = await this.responseLine();
  assert.equal(response.text, text);
  assert.equal(response.complete, true);
});

// A step before can find the lines, as for the step above. Else the step waits for the response line.
Then("the response line has the text {string} and is not complete", async function (this: BrowserCaptureWorld, text: string) {
  const response = await this.responseLine();
  assert.equal(response.text, text);
  assert.equal(response.complete, false);
});

Then("the error line has the category {string}", function (this: BrowserCaptureWorld, category: string) {
  assert.equal(this.foundLine("error").category, category);
});

Then("the event log has only one response line", async function (this: BrowserCaptureWorld) {
  const lines = await this.runningApp.eventLog.lines();
  assert.equal(lines.filter((line) => line.type === "response").length, 1);
});

Then("the event log has no {word} line", async function (this: BrowserCaptureWorld, type: string) {
  const lines = await this.runningApp.eventLog.lines();
  assert.deepEqual(
    lines.filter((line) => line.type === type),
    [],
  );
});

After(async function (this: BrowserCaptureWorld) {
  try {
    await this.app?.close();
    await Promise.all([this.site?.close(), this.claudeSite?.close()]);
  } finally {
    if (this.trafficFolder !== undefined) await rm(this.trafficFolder, { recursive: true, force: true });
  }
});

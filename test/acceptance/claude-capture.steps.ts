import assert from "node:assert/strict";
import { Given, Then, When } from "@cucumber/cucumber";
import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { JsonObject } from "../../src/lucidio-app/capture/json-object.ts";
import { ClaudeChatPage } from "../fixtures/claude-test-site/claude-chat-page.ts";
import { ClaudeTestSite, type PromptFailure } from "../fixtures/claude-test-site/claude-test-site.ts";
import type { LogLine } from "../fixtures/event-log-file.ts";
import { RequestText } from "../fixtures/request-text.ts";
import { TestFile } from "../fixtures/test-file.ts";
import type { ReceivedRequest } from "../fixtures/test-site/received-requests.ts";
import { SiteSignIn } from "../fixtures/test-site/site-sign-in.ts";
import { GapScenario } from "./browser-capture-gaps.steps.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

// The capture of Claude (plan of more AI products, tickets T07, T14 to T23, T31, T32, T36 to T39 and T42). The test site of
// Claude acts as Claude.

/** The state of a scenario of Claude. */
interface ClaudeWorld extends BrowserCaptureWorld {
  /** What the test Claude received in the run of the app with the capture on, and with the capture off. */
  claudeRuns?: Partial<Record<"on" | "off", readonly ReceivedRequest[]>>;
  /** The title of the conversation that the test Claude had before the page opened (ticket T15). */
  claudeConversation?: string;
  /** The two parts of the thinking that the test Claude showed before its answer (ticket T36). */
  thinkingParts?: readonly [string, string];
  /** The files that the page kept for the next prompt, in their order (ticket T38). */
  keptFiles?: readonly TestFile[];
  /** The texts that the employee pasted into the prompt box, which the page kept for the next prompt, in their order (ticket T42). */
  pastedTexts?: readonly string[];
}

/** Only the test site of Claude acts as Claude. */
function assertClaude(product: Product): void {
  assert.equal(product, "claude-webapp", "Only the test site of Claude acts as Claude");
}

// If no step before started the AI products and the app, the start page starts them.
When("the page of {product} sends a request that the app does not know", async function (this: BrowserCaptureWorld, product: Product) {
  assertClaude(product);
  const page = await this.startPage(product);
  await page.getByRole("button", { name: ClaudeTestSite.sendButton }).click();
});

// The page sends POST /v1/toolbox/shttp/mcp/<connector ID>, with a fake ID (ticket T32). If no step before started the AI
// products and the app, the start page starts them.
When("the page of {product} sends a request to a connector", async function (this: BrowserCaptureWorld, product: Product) {
  assertClaude(product);
  const page = await this.startPage(product);
  await page.getByRole("button", { name: ClaudeTestSite.connectorButton }).click();
});

// The page shows the end of the stream. Then the step waits until the event log has not changed for a short time, so
// that a later "the event log has no … line" step is meaningful: the app read the response (ticket T32).
When("{product} answers the request with a stream", async function (this: BrowserCaptureWorld, product: Product) {
  assertClaude(product);
  await this.runningClaudeSite.answerWithStream();
  const page = await this.runningApp.startPage(product);
  await page.getByText(ClaudeTestSite.streamEndedText, { exact: true }).waitFor();
  await GapScenario.waitForQuietLog(this.runningApp.eventLog);
});

// The page of Claude sends the change of the model (ticket T14). The step ends when the test Claude saved it. If no step
// before started the AI products and the app, the start page starts them.
When("the employee selects/selected the model {string} in {product}", async function (this: BrowserCaptureWorld, model: string, product: Product) {
  assertClaude(product);
  await ClaudeChatPage.selectModel(await this.startPage(product), model);
});

/**
 * The employee selects `model` in Claude, and sends a prompt. Before the
 * first prompt of a new conversation, the page of Claude sends the `PATCH`
 * of the model, and the prompt has the model. If no step before started the
 * AI products and the app, the start page starts them.
 */
async function sendPromptWithModel(world: BrowserCaptureWorld, model: string): Promise<void> {
  await ClaudeChatPage.selectModel(await world.startPage("claude-webapp"), model);
  await world.sendPrompt("Say hello in one short sentence.", false, { product: "claude-webapp" });
}

// The page of Claude starts with no conversation, so its first prompt starts a new conversation.
Given(
  "the employee sent a prompt with the model {string} in a new conversation of {product}",
  async function (this: BrowserCaptureWorld, model: string, product: Product) {
    assertClaude(product);
    await sendPromptWithModel(this, model);
  },
);

// The page of Claude starts a new conversation with the next prompt (ticket T15).
Given(
  "the employee sent a prompt with the model {string} in a second new conversation of {product}",
  async function (this: BrowserCaptureWorld, model: string, product: Product) {
    assertClaude(product);
    await ClaudeChatPage.startNewConversation(await this.startPage(product));
    await sendPromptWithModel(this, model);
  },
);

// The page lists the conversations in their order, so the first new conversation has the first title (ticket T15).
// The page opens its stream again, with a position.
When("the employee goes back to the first conversation in {product}", async function (this: BrowserCaptureWorld, product: Product) {
  assertClaude(product);
  await ClaudeChatPage.openConversation(await this.startPage(product), ClaudeChatPage.conversationTitle(1));
});

// The test Claude has the conversation before the page opens, so the page lists it (ticket T15). The test site starts
// here if no step before started it.
Given("{product} has a conversation with the model {string}", async function (this: ClaudeWorld, product: Product, model: string) {
  assertClaude(product);
  this.claudeSite ??= await ClaudeTestSite.start();
  this.claudeConversation = this.claudeSite.addConversation(model);
});

// The page opens the stream of the conversation with no position, which lists its messages with its model, and ends
// (ticket T37). Then the page opens the stream with the position of the list. If no step before started the AI products
// and the app, the start page starts them.
When("the employee opens that conversation in {product}", async function (this: ClaudeWorld, product: Product) {
  assertClaude(product);
  const title = this.claudeConversation;
  assert.ok(title !== undefined, "The test Claude has no conversation before the page opens");
  await ClaudeChatPage.openConversation(await this.startPage(product), title);
});

// The page loads at the address of the conversation, as Claude after a load of the page (ticket T37). Its first stream has
// no position, and the test Claude answers it with the type application/connect+proto. If no step before started the AI
// products and the app, the start page starts them. The load starts only when the account request of the start page has
// ended: see `ClaudeTestSite.waitForAccountRequest()`.
When("the employee loads the page of {product} at that conversation", async function (this: ClaudeWorld, product: Product) {
  assertClaude(product);
  const title = this.claudeConversation;
  assert.ok(this.claudeSite !== undefined && title !== undefined, "The test Claude has no conversation before the page opens");
  const page = await this.startPage(product);
  await ClaudeTestSite.waitForAccountRequest(page);
  await ClaudeChatPage.loadAt(page, this.claudeSite.conversationAddress(title), title);
});

When("the employee sends a prompt with the model {string} in {product}", async function (this: BrowserCaptureWorld, model: string, product: Product) {
  assertClaude(product);
  await ClaudeChatPage.selectModel(await this.startPage(product), model);
  await this.sendPrompt("Summarize the expense report", false, { product });
});

// The test Claude answers the prompt with a web search for `query` before the text of the answer (ticket T20). The answer
// comes in the step "Claude answers". If no step before started the AI products and the app, the start page starts them.
When(
  "the employee sends a prompt in {product} that makes {product} search the web for {string}",
  async function (this: BrowserCaptureWorld, product: Product, searching: Product, query: string) {
    assertClaude(product);
    assert.equal(searching, product, "The AI product of the page answers the prompt");
    await this.startPage(product);
    this.runningClaudeSite.searchWeb(query);
    await this.sendPrompt(`Search the web for ${query}.`, false, { product });
  },
);

// The web search of the prompt before finds this page (ticket T20).
When("the search finds the page {string} at {string}", function (this: BrowserCaptureWorld, title: string, address: string) {
  this.runningClaudeSite.findPage(title, address);
});

// The test Claude answers the prompt with the command `command` before the text of the answer (ticket T39), in the form of
// answer-command.response.events.json. The answer comes in the step "Claude answers". If no step before started the AI
// products and the app, the start page starts them.
When(
  "the employee sends a prompt in {product} that makes {product} run the command {string}",
  async function (this: BrowserCaptureWorld, product: Product, running: Product, command: string) {
    assertClaude(product);
    assert.equal(running, product, "The AI product of the page answers the prompt");
    await this.startPage(product);
    this.runningClaudeSite.runCommand(command);
    await this.sendPrompt(`Run the command ${command}.`, false, { product });
  },
);

// The command of the prompt before gives this output, as one text (ticket T39).
When("the command gives the output {string}", function (this: BrowserCaptureWorld, output: string) {
  this.runningClaudeSite.giveOutput(output);
});

// The test Claude shows the thinking before the text of the answer of the last prompt (ticket T21). The step ends when it
// has written the answer: its page does not show the answer.
When(
  "{product} shows its thinking {string} and then answers {string}",
  async function (this: BrowserCaptureWorld, product: Product, thinking: string, answer: string) {
    assertClaude(product);
    this.runningClaudeSite.showThinking([thinking]);
    await this.runningClaudeSite.answer(answer);
  },
);

// The test Claude shows the thinking in two parts before the text of the answer of the last prompt (ticket T36): one part
// 1.2.6.1 for each part, and then the complete block with the two parts in .12. The step ends when it has written the
// answer.
When(
  "{product} shows its thinking in the parts {string} and {string}, and then answers {string}",
  async function (this: ClaudeWorld, product: Product, first: string, second: string, answer: string) {
    assertClaude(product);
    this.thinkingParts = [first, second];
    this.runningClaudeSite.showThinking(this.thinkingParts);
    await this.runningClaudeSite.answer(answer);
  },
);

// The thinking line that the last "the event log has" step found (ticket T36). The step also looks at all thinking lines of
// the log, so that a thinking line for each part fails the step.
Then("the text of the thinking line is the first part, one new line, and the second part", async function (this: ClaudeWorld) {
  assert.ok(this.thinkingParts !== undefined, "No step before gave the parts of the thinking");
  const [first, second] = this.thinkingParts;
  const text = `${first}\n${second}`;
  assert.equal(this.foundLine("thinking").text, text);
  const texts = (await this.runningApp.eventLog.lines()).flatMap((line) => (line.type === "thinking" ? [line.text] : []));
  assert.deepEqual(texts, [text], "The event log has one thinking line");
});

// The page of Claude sends a prompt with no field 2.3 (ticket T19). If no step before started the AI products and the
// app, the start page starts them. The step ends when the test Claude answered the request of the prompt.
When("the page of {product} sends a prompt request with no text", async function (this: BrowserCaptureWorld, product: Product) {
  assertClaude(product);
  await ClaudeChatPage.sendPromptWithNoText(await this.startPage(product));
});

// The page of Claude sends each next prompt to the conversation of its first prompt.
When("the employee sends the prompt {string} in the same conversation", async function (this: BrowserCaptureWorld, prompt: string) {
  await this.sendPrompt(prompt, false, { product: "claude-webapp" });
});

// The page of Claude sends the prompt to the conversation that it shows (ticket T15).
When("the employee sends the prompt {string} in that conversation", async function (this: BrowserCaptureWorld, prompt: string) {
  await this.sendPrompt(prompt, false, { product: "claude-webapp" });
});

// The employee stops the answer of the last prompt (ticket T17): the page sends the action of field 3. The step ends when
// the test Claude answered the stop. Before that, the test Claude wrote the events after a stop to the stream.
When("the employee stops the answer in {product}", async function (this: BrowserCaptureWorld, product: Product) {
  assertClaude(product);
  await ClaudeChatPage.stop(await this.startPage(product));
});

// The test Claude sends the last part of the answer that it started, and the event that ends the answer (ticket T17).
When("{product} sends the last part {string} and ends the answer", async function (this: BrowserCaptureWorld, product: Product, part: string) {
  assertClaude(product);
  await this.runningClaudeSite.endAnswer(part);
});

// The step ends when the page has read the events of the answer: then the app has them before a later stop request.
Given(
  "{product} answered the prompt {string} with {string} and ended the answer",
  async function (this: BrowserCaptureWorld, product: Product, prompt: string, answer: string) {
    assertClaude(product);
    await this.sendPrompt(prompt, false, { product });
    const events = await this.runningClaudeSite.answer(answer);
    await ClaudeChatPage.waitForStreamEvents(await this.startPage(product), events);
  },
);

// The page sends the stop of the answer of the last prompt (ticket T17). The step then waits until the event log has not
// changed for a short time, so that a later "the event log has no … line" step is meaningful: the app read the stop.
When("the page of {product} sends the stop request for that answer", async function (this: BrowserCaptureWorld, product: Product) {
  assertClaude(product);
  await ClaudeChatPage.stop(await this.startPage(product));
  await GapScenario.waitForQuietLog(this.runningApp.eventLog);
});

/**
 * The page of Claude uploads the file, and then sends the action that
 * attaches it to the draft (ticket T22). The next prompt names the file
 * (ticket T23). If no step before started the AI products and the app, the
 * start page starts them. Resolves when the test Claude answered that action.
 */
async function attachFile(world: BrowserCaptureWorld, product: Product, file: TestFile): Promise<void> {
  assertClaude(product);
  await ClaudeChatPage.attachFiles(await world.startPage(product), [file.payload]);
}

When(
  "the employee attaches the file {string} of {int} bytes in {product}",
  async function (this: BrowserCaptureWorld, name: string, size: number, product: Product) {
    await attachFile(this, product, new TestFile(name, size));
  },
);

Given("the employee attached the file {string} in {product}", async function (this: BrowserCaptureWorld, name: string, product: Product) {
  await attachFile(this, product, new TestFile(name));
});

// The page of the test Claude keeps a file whose name ends with ".md" for the next prompt (ticket T38). It sends no upload
// request and no action of field 15 for that file. The next prompt has the file in 2.15, with all its text.
Given(
  "the employee attached the file {string} of {int} bytes in {product}, which the page keeps for the prompt",
  async function (this: ClaudeWorld, name: string, size: number, product: Product) {
    assert.ok(name.endsWith(".md"), "The page of the test Claude keeps only a file whose name ends with .md for the prompt");
    const file = new TestFile(name, size);
    await attachFile(this, product, file);
    this.keptFiles = [...(this.keptFiles ?? []), file];
  },
);

// The page of the test Claude keeps each pasted text for the next prompt, as a file with no name (ticket T42). It sends
// no upload request and no action of field 15 for it. The next prompt has the text in 2.15, as in
// prompt-pasted-text.request.message.json. If no step before started the AI products and the app, the start page starts
// them.
Given(
  "the employee pasted the text {string} into the prompt box of {product}, which the page keeps as a file with no name",
  async function (this: ClaudeWorld, text: string, product: Product) {
    assertClaude(product);
    await ClaudeChatPage.pasteText(await this.startPage(product), text);
    this.pastedTexts = [...(this.pastedTexts ?? []), text];
  },
);

/** The policy file of the scenarios of Claude, and its model rule. */
const claudePolicy = { id: "finance-2026-12-12", rule: "finance-claude-models" } as const;

// The policy file has a model rule for Claude. The app uses it from its start.
Given("the policy permits only the model {string} in {product}", function (this: BrowserCaptureWorld, model: string, product: Product) {
  this.usePolicyFile({
    formatVersion: 1,
    id: claudePolicy.id,
    // An OTEL address on the laptop that accepts no connection: the app keeps its lines in the send buffer.
    otel: { logsEndpoint: "http://127.0.0.1:9/v1/logs" },
    rules: [{ id: claudePolicy.rule, product, models: [model] }],
  });
});

Then("the event log has a prompt line with the product {string}", async function (this: BrowserCaptureWorld, product: string) {
  this.lines = await this.runningApp.eventLog.waitForLines(`prompt line of ${product}`, [(line) => line.type === "prompt" && line.product === product]);
});

/** The prompt line of the last prompt that the employee sent. It must be the last prompt line of the event log. */
async function lastPromptLine(world: BrowserCaptureWorld): Promise<LogLine> {
  const text = world.lastPrompt;
  assert.ok(text !== undefined, "The employee sent no prompt");
  const [line] = await world.runningApp.eventLog.waitForLines(`prompt line with the text "${text}"`, [(found) => found.type === "prompt" && found.text === text]);
  assert.ok(line);
  const prompts = (await world.runningApp.eventLog.lines()).filter((found) => found.type === "prompt");
  assert.deepEqual(prompts.at(-1), line, "The prompt line of the last prompt is not the last prompt line");
  return line;
}

Then("the last prompt line has the model {string}", async function (this: BrowserCaptureWorld, model: string) {
  assert.equal((await lastPromptLine(this)).model, model);
});

Then("the prompt line has the decision {string}", async function (this: BrowserCaptureWorld, decision: string) {
  assert.deepEqual((await lastPromptLine(this)).policy, { decision, rule: claudePolicy.rule, policyId: claudePolicy.id });
});

Then("the prompt line names the user {string}", async function (this: BrowserCaptureWorld, email: string) {
  assert.equal((await lastPromptLine(this)).user, email);
});

// The test Claude fails the account request of the page after the sign-out. Thus only the response of the sign-out
// can tell the app that the employee signed out (review of ticket ER06).
Given("{product} fails the account request after the sign-out", function (this: BrowserCaptureWorld, product: Product) {
  assertClaude(product);
  this.runningClaudeSite.failAccountAfterSignOut();
});

// The page of Claude sends the sign-out, and opens the start page again as soon as the response starts, as Claude does.
// The browser then has no body of the sign-out for the app: the body is lost when the page starts to open the new
// document, before the app can ask for it. This does not depend on the time of the server: the body was also lost when
// the site sent the new document 1.5 s later, or held the body of the sign-out until then. A page that does not open a
// new document gives the body. The step ends when the page shows that the employee is signed out.
When("the employee signs out of {product}", async function (this: BrowserCaptureWorld, product: Product) {
  assertClaude(product);
  const page = await this.startPage(product);
  await page.getByRole("button", { name: ClaudeTestSite.signOutButton }).click();
  await page.getByText(SiteSignIn.signedOutText, { exact: true }).waitFor();
});

Then(
  "the gap line is the only gap line, for the sign-out of {product}, and names the user {string}",
  async function (this: BrowserCaptureWorld, product: Product, email: string) {
    assertClaude(product);
    const gap = this.foundLine("gap");
    assert.equal(new URL(String(gap.endpoint).replace(/^POST /, "")).pathname, ClaudeTestSite.logoutPath);
    assert.equal(gap.user, email);
    const gaps = (await this.runningApp.eventLog.lines()).filter((line) => line.type === "gap");
    assert.equal(gaps.length, 1, `The event log has ${gaps.length} gap lines`);
  },
);

/**
 * The employee sends a prompt in `product`, and `answering` fails the prompt
 * request (ticket T18). If no step before started the AI products and the
 * app, the start page starts them. The step ends when the page shows that
 * the request failed.
 */
async function sendFailedPrompt(world: BrowserCaptureWorld, product: Product, answering: Product, failure: PromptFailure): Promise<void> {
  assertClaude(product);
  assert.equal(answering, product, "The AI product of the page answers the prompt");
  const page = await world.startPage(product);
  world.runningClaudeSite.failPrompts(failure);
  await ClaudeChatPage.sendFailedPrompt(page, "Hello");
}

When(
  "the employee sends a prompt in {product}, and {product} answers with the status {int}",
  async function (this: BrowserCaptureWorld, product: Product, answering: Product, status: number) {
    await sendFailedPrompt(this, product, answering, { status });
  },
);

When(
  "the employee sends a prompt in {product}, and {product} answers with a closed connection",
  async function (this: BrowserCaptureWorld, product: Product, answering: Product) {
    await sendFailedPrompt(this, product, answering, "close-connection");
  },
);

// All file-upload lines of the log, so that a second line for the file fails the step.
Then("the event log has a file-upload line with the name {string} and the size {int}", async function (this: BrowserCaptureWorld, name: string, size: number) {
  const { eventLog } = this.runningApp;
  await eventLog.waitForTypes(["file-upload"]);
  this.lines = (await eventLog.lines()).filter((line) => line.type === "file-upload");
  assert.deepEqual(
    this.lines.map((line) => [line.name, line.sizeBytes]),
    [[name, size]],
  );
});

/**
 * The attachment line of the last prompt (tickets T23 and T38). It comes
 * right after the prompt line, with the next seq, and with the time, the
 * thread ID and the message ID of the prompt line. Thus a file of the line
 * cannot point to another prompt. The function looks at all attachment lines
 * of the log, so that a second line fails the step. The prompt line and the
 * attachment line are then the lines that the step found.
 */
async function attachmentOfLastPrompt(world: BrowserCaptureWorld): Promise<LogLine> {
  const { eventLog } = world.runningApp;
  const text = world.lastPrompt;
  assert.ok(text !== undefined, "The employee sent no prompt");
  world.lines = await eventLog.waitForLines(`prompt line with the text "${text}", and an attachment line`, [
    (line) => line.type === "prompt" && line.text === text,
    (line) => line.type === "attachment",
  ]);
  const [prompt, attachment] = world.foundPair();
  assert.equal(typeof prompt.messageId, "string", "The prompt line has no message ID");
  assert.deepEqual(
    [attachment.seq, attachment.time, attachment.threadId, attachment.messageId],
    [prompt.seq + 1, prompt.time, prompt.threadId, prompt.messageId],
    "The attachment line does not have the next seq, and the time, the thread ID and the message ID of the prompt line",
  );
  const attachments = (await eventLog.lines()).filter((line) => line.type === "attachment");
  assert.equal(attachments.length, 1, `The event log has ${attachments.length} attachment lines, not one`);
  return attachment;
}

// The attachment line of the last prompt (ticket T23): see attachmentOfLastPrompt(). The file ID links the file to its
// file-upload line.
Then("the event log has a prompt line and an attachment line with the file {string}", async function (this: BrowserCaptureWorld, name: string) {
  const attachment = await attachmentOfLastPrompt(this);
  const [upload] = await this.runningApp.eventLog.waitForLines(`file-upload line with the name "${name}"`, [(line) => line.type === "file-upload" && line.name === name]);
  assert.ok(upload !== undefined && typeof upload.fileId === "string", `The file-upload line of ${name} has no file ID`);
  assert.deepEqual(attachment.files, [{ name, fileId: upload.fileId }]);
});

// The file-upload lines of the file, so that a second line for the file fails the step (ticket T38).
Then(
  "the event log has a file-upload line of the file {string} with the size {int}, the media type {string} and no file ID",
  async function (this: ClaudeWorld, name: string, size: number, mediaType: string) {
    const { eventLog } = this.runningApp;
    const ofFile = (line: LogLine): boolean => line.type === "file-upload" && line.name === name;
    await eventLog.waitForLines(`file-upload line of the file "${name}"`, [ofFile]);
    const uploads = (await eventLog.lines()).filter(ofFile);
    assert.deepEqual(
      uploads.map((line) => [line.sizeBytes, line.mediaType, "fileId" in line]),
      [[size, mediaType, false]],
    );
  },
);

/** The name and the file ID of a file of an attachment line. */
function attachedFile(file: unknown): readonly [string | undefined, string | undefined] {
  const object = JsonObject.from(file);
  return [object?.string("name"), object?.string("fileId")];
}

// The attachment line of the last prompt (ticket T38): see attachmentOfLastPrompt(). Each file has the file ID of its
// file-upload line, or no file ID when its file-upload line has none.
Then(
  "the event log has an attachment line with the files {string} and {string}, in this order",
  async function (this: ClaudeWorld, first: string, second: string) {
    const { files } = await attachmentOfLastPrompt(this);
    assert.ok(Array.isArray(files), "The attachment line has no list of files");
    const lines = await this.runningApp.eventLog.lines();
    const uploads = new Map(lines.flatMap((line) => (line.type === "file-upload" && typeof line.name === "string" ? [[line.name, line.fileId] as const] : [])));
    assert.deepEqual(
      files.map((file: unknown) => attachedFile(file)),
      [first, second].map((name) => [name, uploads.get(name)]),
    );
    assert.ok(uploads.has(first) && uploads.has(second), "A file of the attachment line has no file-upload line");
  },
);

// The attachment line is the line that the step before found (ticket T38). The log sorts its lines by time and then by
// seq, so the line right after the attachment line has its next seq.
Then(
  "the file-upload line of the file {string} comes right after the attachment line, with the time of the prompt line",
  async function (this: ClaudeWorld, name: string) {
    const attachment = this.foundLine("attachment");
    const prompt = await lastPromptLine(this);
    const lines = await this.runningApp.eventLog.lines();
    const next = lines[lines.findIndex((line) => line.seq === attachment.seq) + 1];
    assert.ok(next !== undefined, "No line comes after the attachment line");
    assert.deepEqual([next.seq, next.type, next.name, next.time], [attachment.seq + 1, "file-upload", name, prompt.time]);
  },
);

// The page sent all the text of the file inside the prompt request, in 2.15.4, so the text was in the traffic of the page
// (ticket T38). No other request of the page had the text: the page sent no upload of the file.
Then("no line of the event log has the text of the file {string}", async function (this: ClaudeWorld, name: string) {
  const file = this.keptFiles?.find((kept) => kept.name === name);
  assert.ok(file !== undefined, `The page did not keep the file ${name} for the prompt`);
  const received = await this.runningClaudeSite.takeReceivedRequests();
  const withText = received.filter(({ body }) => body.includes(file.marker));
  assert.deepEqual(
    withText.map(({ method, target }) => `${method} ${target}`),
    [`POST ${ClaudeTestSite.performActionPath}`],
    `The test Claude did not receive the text of ${name} only in one request of PerformAction`,
  );
  const inside = (ClaudeTestSite.filesInsidePrompt(withText[0]?.body ?? new Uint8Array()) ?? []).filter((entry) => entry.name === name);
  assert.deepEqual(
    inside.map(({ content }) => (content === undefined ? undefined : Buffer.from(content).toString("latin1"))),
    [file.payload.buffer.toString("latin1")],
    `The prompt request does not have one file ${name} in 2.15, with all the text of the file in 2.15.4`,
  );
  const log = await this.runningApp.eventLog.text();
  assert.ok(!log.includes(file.marker), `The event log has the text of ${name}`);
});

// The prompt line of the prompt that the employee sent after the paste (ticket T42). First the step checks that the page
// sent the pasted text as the fifth sample shows: no upload request, also a failed one, which gives no line, and the
// one prompt request has one file of 2.15 with no name, the size of the text in UTF-8 bytes in 2.15.2, the word "txt" in
// 2.15.3 and the text in 2.15.4. The step looks at all prompt lines of the log, so that a second prompt line fails the
// step.
Then("the text of the prompt line is the typed text, one new line, and the pasted text", async function (this: ClaudeWorld) {
  const typed = this.lastPrompt;
  const [pasted, ...others] = this.pastedTexts ?? [];
  assert.ok(typed !== undefined && pasted !== undefined && others.length === 0, "The employee did not paste one text and then send a prompt");
  const received = await this.runningClaudeSite.takeReceivedRequests();
  assert.deepEqual(
    received.flatMap(({ method, target }) => (target === ClaudeTestSite.uploadPath ? [`${method} ${target}`] : [])),
    [],
    "The test Claude received an upload request",
  );
  const prompts = received.flatMap(({ method, target, body }) => {
    const inside = method === "POST" && target === ClaudeTestSite.performActionPath ? ClaudeTestSite.filesInsidePrompt(body) : undefined;
    return inside === undefined ? [] : [inside.map(({ content, ...fields }) => ({ ...fields, text: content === undefined ? undefined : Buffer.from(content).toString("utf8") }))];
  });
  assert.deepEqual(
    prompts,
    [[{ name: undefined, size: BigInt(Buffer.byteLength(pasted, "utf8")), type: "txt", text: pasted }]],
    "The test Claude did not receive one prompt request with the pasted text as one file of 2.15 with no name, its size in UTF-8 bytes and the word txt",
  );
  const { eventLog } = this.runningApp;
  this.lines = await eventLog.waitForLines("prompt line of Claude", [(line) => line.type === "prompt" && line.product === "claude-webapp"]);
  const texts = (await eventLog.lines()).flatMap((line) => (line.type === "prompt" ? [line.text] : []));
  assert.deepEqual(texts, [`${typed}\n${pasted}`], "The event log does not have one prompt line with the typed text, one new line and the pasted text");
});

// The step waits until the event log has not changed for a short time, so that it does not pass only because the app
// has not written these lines yet (ticket T42).
Then("the event log has no file-upload line and no attachment line", async function (this: BrowserCaptureWorld) {
  const { eventLog } = this.runningApp;
  await GapScenario.waitForQuietLog(eventLog);
  assert.deepEqual(
    (await eventLog.lines()).filter((line) => line.type === "file-upload" || line.type === "attachment"),
    [],
  );
});

Then("the event log has an error line with the category {string}", async function (this: BrowserCaptureWorld, category: string) {
  this.lines = await this.runningApp.eventLog.waitForLines(`error line with the category "${category}"`, [(line) => line.type === "error" && line.category === category]);
});

/**
 * One run of the app with only Claude, and with the capture on or off: a new
 * start with a new data folder, one prompt, and a clean quit. Each run of a
 * scenario uses the same test site of Claude. Resolves with what the test
 * Claude received in the run. With the capture on, the run waits for the
 * prompt line first: then the reader has read the body of the prompt
 * request.
 */
async function claudeRun(world: ClaudeWorld, prompt: string, capture: boolean): Promise<readonly ReceivedRequest[]> {
  const app = await world.startRun(capture);
  await world.sendPrompt(prompt, false, { product: "claude-webapp" });
  if (capture) await app.eventLog.waitForLines("prompt line of Claude", [(line) => line.type === "prompt" && line.product === "claude-webapp"]);
  await app.quit();
  await app.close();
  world.app = undefined;
  return world.runningClaudeSite.takeReceivedRequests();
}

When(
  "the employee sends the prompt {string} in {product} with the capture {word}",
  async function (this: ClaudeWorld, prompt: string, product: Product, setting: string) {
    assertClaude(product);
    assert.ok(setting === "on" || setting === "off", `The capture is on or off, not ${setting}`);
    this.claudeRuns = { ...this.claudeRuns, [setting]: await claudeRun(this, prompt, setting === "on") };
  },
);

// Each run must have the start page and the actions of the prompt, so that two runs that received nothing do not pass.
Then("{product} received the same requests both times, apart from IDs and times", function (this: ClaudeWorld, product: Product) {
  assertClaude(product);
  const texts = (["on", "off"] as const).map((setting) => {
    const received = this.claudeRuns?.[setting];
    assert.ok(received !== undefined, `The scenario did not send a prompt with the capture ${setting}`);
    const actions = received.filter(({ method, target }) => method === "POST" && target === ClaudeTestSite.performActionPath);
    assert.ok(received.some(({ method, target }) => method === "GET" && target === "/"), `With the capture ${setting}, the test Claude did not receive GET /`);
    assert.equal(actions.length, 2, `With the capture ${setting}, the test Claude did not receive the settings of the draft and the prompt`);
    return RequestText.of(received, []);
  });
  assert.equal(texts[0], texts[1], "With the capture on, the test Claude received other requests than with the capture off");
});

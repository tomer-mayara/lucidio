import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Given, Then, When } from "@cucumber/cucumber";
import { JsonObject } from "../../src/lucidio-app/capture/json-object.ts";
import { ChatPage } from "../fixtures/test-site/chat-page.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

/** The state of a scenario with files: the files that the employee attached, in their order. */
export interface UploadWorld extends BrowserCaptureWorld {
  attachedFiles?: TestFile[];
}

/**
 * A file that the employee attaches: text of an exact size in bytes, with a
 * marker that no other file has, so that a step can search for the content.
 * The media type comes from the extension of the name.
 */
class TestFile {
  /** The size of a file when the scenario does not give one. */
  private static readonly defaultSize = 2048;
  private static readonly mediaTypes: ReadonlyMap<string, string> = new Map([
    ["csv", "text/csv"],
    ["xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  ]);

  /** A text that only the content of this file has. */
  readonly marker = `Lucidio test file ${randomUUID()}`;
  /** The content. It is ASCII, so each character is one byte. */
  readonly content: string;
  readonly mimeType: string;

  constructor(
    readonly name: string,
    size = TestFile.defaultSize,
  ) {
    const mimeType = TestFile.mediaTypes.get(name.slice(name.lastIndexOf(".") + 1));
    assert.ok(mimeType !== undefined, `The test has no media type for ${name}`);
    const start = `${this.marker}\n`;
    assert.ok(size >= start.length, `${name} must have ${start.length} bytes or more, for its marker`);
    this.mimeType = mimeType;
    this.content = start.padEnd(size, "x");
  }

  /**
   * The employee attaches the files in one selection, with the file input of
   * the start page. Resolves when the AI product has the whole upload of
   * each file: the claim of its reservation, or its process request.
   */
  static async attach(world: UploadWorld, files: readonly TestFile[]): Promise<void> {
    const page = await world.startPage();
    const payloads = files.map(({ name, mimeType, content }) => ({ name, mimeType, buffer: Buffer.from(content, "ascii") }));
    await page.getByLabel(ChatPage.attachLabel).setInputFiles(payloads);
    world.attachedFiles = [...(world.attachedFiles ?? []), ...files];
    await Promise.all(files.map((file) => world.runningSite.uploaded(file.name)));
  }
}

Given("the AI product uploads files with a reservation", function (this: UploadWorld) {
  this.uploadFiles("reservation");
});

Given("the AI product uploads files with a create request", function (this: UploadWorld) {
  this.uploadFiles("create");
});

When("the employee attaches/attached the file {string} of {int} bytes", async function (this: UploadWorld, name: string, size: number) {
  await TestFile.attach(this, [new TestFile(name, size)]);
});

Given("the employee attached the files {string} and {string}", async function (this: UploadWorld, first: string, second: string) {
  await TestFile.attach(this, [new TestFile(first), new TestFile(second)]);
});

// All file-upload lines of the log, so that a second line for the file fails the step.
Then(
  "the event log has one file-upload line with the name {string}, the size {int} and the media type {string}",
  async function (this: UploadWorld, name: string, size: number, mediaType: string) {
    const { eventLog } = this.runningApp;
    await eventLog.waitForTypes(["file-upload"]);
    this.lines = (await eventLog.lines()).filter((line) => line.type === "file-upload");
    const [line, ...others] = this.lines;
    assert.ok(line !== undefined && others.length === 0, `The event log has ${this.lines.length} file-upload lines, not one`);
    assert.deepEqual([line.name, line.sizeBytes, line.mediaType], [name, size, mediaType]);
  },
);

Then("the file-upload line has the file ID that the AI product gave to the file", async function (this: UploadWorld) {
  const [file, ...others] = this.attachedFiles ?? [];
  assert.ok(file !== undefined && others.length === 0, "The employee did not attach one file");
  assert.equal(this.foundLine("file-upload").fileId, await this.runningSite.uploaded(file.name));
});

// The file went to the AI product, so its content was in the traffic of the page.
Then("no line has the content of the file", async function (this: UploadWorld) {
  const files = this.attachedFiles ?? [];
  assert.ok(files.length > 0, "The employee attached no file");
  const log = await this.runningApp.eventLog.text();
  for (const file of files) {
    const received = this.runningSite.receivedFile(await this.runningSite.uploaded(file.name));
    assert.equal(received?.toString("ascii"), file.content, `The AI product did not receive the content of ${file.name}`);
    assert.ok(!log.includes(file.marker), `The event log has the content of ${file.name}`);
  }
});

// The page sent the PUT of the file to its upload address, with the signed query. Thus the address was in the traffic of the page.
// The test site is also on 127.0.0.1, on a different port. The step looks for the origin of the storage host, with its port.
Then("no line has the upload address of the file or its signed query", async function (this: UploadWorld) {
  const files = this.attachedFiles ?? [];
  assert.ok(files.length > 0, "The employee attached no file");
  const log = await this.runningApp.eventLog.text();
  assert.doesNotMatch(log, /sig=/u, "The event log has a signed query (sig=)");
  for (const file of files) {
    const fileId = await this.runningSite.uploaded(file.name);
    // The storage host keeps only the bytes of a PUT with the signature of the upload address.
    assert.ok(this.runningSite.receivedFile(fileId) !== undefined, `The storage host got no PUT of ${file.name} with the signed query`);
    const { origin, pathname, searchParams } = this.runningSite.uploadUrl(fileId);
    const signature = searchParams.get("sig");
    assert.ok(signature !== null && signature !== "", `The upload address of ${file.name} has no signature`);
    assert.ok(!log.includes(origin), `The event log has the origin of the storage host, ${origin}`);
    assert.ok(!log.includes(pathname), `The event log has the path of the upload address of ${file.name}, ${pathname}`);
    assert.ok(!log.includes(signature), `The event log has the signature of the upload address of ${file.name}`);
  }
});

Then("the two lines have the same thread ID and message ID", function (this: UploadWorld) {
  this.checkSameThread(2);
  const [first, second] = this.foundPair();
  assert.equal(typeof first.messageId, "string");
  assert.notEqual(first.messageId, "");
  assert.equal(second.messageId, first.messageId, `The ${second.type} line has another message ID`);
});

Then("the attachment line lists {string} and {string}, in this order", function (this: UploadWorld, first: string, second: string) {
  const { files } = this.foundLine("attachment");
  assert.ok(Array.isArray(files), "The attachment line has no list of files");
  assert.deepEqual(
    files.map((file: unknown) => JsonObject.from(file)?.string("name")),
    [first, second],
  );
});

// The file ID links a file of the attachment line to its file-upload line, and it is the ID that the AI product gave to the file.
// The names can be different: on chatgpt.com, the prompt can name a file `minutes(1).txt` when the library of the account already has `minutes.txt`.
Then("each file in the attachment line has the file ID of its file-upload line", async function (this: UploadWorld) {
  const { files } = this.foundLine("attachment");
  assert.ok(Array.isArray(files) && files.length > 0, "The attachment line lists no file");
  const lines = await this.runningApp.eventLog.lines();
  const uploadedIds = new Set(lines.flatMap((line) => (line.type === "file-upload" ? [line.fileId] : [])));
  for (const file of files) {
    const name = JsonObject.from(file)?.string("name") ?? "";
    const fileId = JsonObject.from(file)?.string("fileId");
    assert.ok(fileId !== undefined && uploadedIds.has(fileId), `No file-upload line has the file ID of ${name} in the attachment line`);
    assert.equal(fileId, await this.runningSite.uploaded(name), `${name} has another file ID than the AI product gave`);
  }
});

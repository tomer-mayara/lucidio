import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { BrowserWindow } from "electron";
import { ClaudeChatPage } from "../fixtures/claude-test-site/claude-chat-page.ts";
import { ClaudeTestSite } from "../fixtures/claude-test-site/claude-test-site.ts";
import { Poll } from "../fixtures/poll.ts";
import { TestSitePage } from "../fixtures/test-site-page.ts";

// The chat of the test Claude keeps a file whose name ends with ".md" for the next prompt (ticket T38). It reads each
// such file when the employee selects it, and the next prompt has the files in 2.15, in the order of the selection.
// The test needs a browser for the script of the page, so it runs in Electron, with a hidden window that shows no
// window and takes no focus. It needs no part of the app.

/** The start page of a new test Claude, in a hidden window. */
async function openChat(t: TestContext): Promise<{ readonly site: ClaudeTestSite; readonly page: TestSitePage }> {
  const site = await ClaudeTestSite.start();
  t.after(() => site.close());
  const window = new BrowserWindow({ show: false, webPreferences: { partition: "claude-chat-page-test" } });
  t.after(() => window.destroy());
  await window.loadURL(site.url.href);
  return { site, page: new TestSitePage(window.webContents) };
}

/** Waits until the page shows `text` in the element with the ID `id`. */
async function waitForText(page: TestSitePage, id: string, text: string): Promise<void> {
  const script = `document.getElementById(${JSON.stringify(id)}).textContent`;
  await Poll.until(`"${text}" on the page`, async () => (String(await page.runInPage(script)).includes(text) ? true : undefined));
}

/** Types the prompt `text`, and presses the send button. Does not wait for the response. */
function submit(page: TestSitePage, text: string): Promise<unknown> {
  return page.runInPage(`document.querySelector("textarea[name=prompt]").value = ${JSON.stringify(text)}; document.getElementById("composer").requestSubmit();`);
}

test("the files of 2.15 are in the order of the selection when the second read ends first, and a prompt that the employee sends before the end of a read waits for it", async (t) => {
  const { site, page } = await openChat(t);
  // The read of A.md waits until the test releases it. The read of B.md does not wait.
  await page.runInPage(`{
    const read = File.prototype.text;
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    window.releaseFirstRead = release;
    File.prototype.text = function () { return this.name === "A.md" ? held.then(() => read.call(this)) : read.call(this); };
    const input = document.getElementById("files");
    const transfer = new DataTransfer();
    for (const name of ["A.md", "B.md"]) transfer.items.add(new File([\`# \${name}\\n\`], name, { type: "text/markdown" }));
    input.files = transfer.files;
    input.dispatchEvent(new Event("change"));
  }`);
  await waitForText(page, "files-state", ClaudeChatPage.fileAttachedText("B.md"));
  assert.ok(!String(await page.runInPage(`document.getElementById("files-state").textContent`)).includes("A.md"), "The read of A.md ended before the read of B.md");

  await submit(page, "First");
  await page.runInPage("window.releaseFirstRead()");
  await waitForText(page, "files-state", ClaudeChatPage.fileAttachedText("A.md"));
  await waitForText(page, "chat-state", ClaudeChatPage.promptSentText("First"));
  await submit(page, "Second");
  await waitForText(page, "chat-state", ClaudeChatPage.promptSentText("Second"));

  const prompts = (await site.takeReceivedRequests()).flatMap(({ target, body }) => {
    const files = target === ClaudeTestSite.performActionPath ? ClaudeTestSite.filesInsidePrompt(body) : undefined;
    return files === undefined ? [] : [files.map(({ name }) => name)];
  });
  assert.deepEqual(prompts, [["A.md", "B.md"], []], "The files of 2.15 of the first prompt and of the second prompt");
});

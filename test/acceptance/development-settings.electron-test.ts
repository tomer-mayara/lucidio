import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { AppProcess } from "../fixtures/app-process.ts";
import { ClaudeTestSite } from "../fixtures/claude-test-site/claude-test-site.ts";
import { TestSite } from "../fixtures/test-site/test-site.ts";

// The development settings of the AI products (plan of more AI products,
// rule 10, ticket T02). The user of these settings is a developer, so the
// two scenarios of the ticket are a specification in Electron. Each test
// starts the built app, as a developer starts it, because the app reads the
// settings in its main process.

/**
 * Starts the test sites and the app, with a new data folder and the
 * development settings that `settings` gives for the address of the test
 * site of ChatGPT. At the end of the test, the app stops first, then the
 * sites, and then the data folder goes. A kill stops the main process of the app, but the child
 * processes of Chromium can write to the data folder for a short time after
 * it. Thus the removal tries again.
 */
async function startApp(t: TestContext, settings: (site: URL) => Readonly<Record<string, string>>): Promise<AppProcess> {
  const [site, claude] = await Promise.all([TestSite.start(), ClaudeTestSite.start()]);
  const dataFolder = mkdtempSync(join(tmpdir(), "lucidio-settings-test-"));
  const app = AppProcess.start({ "chatgpt-webapp": site.url, "claude-webapp": claude.url }, dataFolder, settings(site.url));
  t.after(async () => {
    try {
      await app.kill();
      await Promise.all([site.close(), claude.close()]);
    } finally {
      rmSync(dataFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
  return app;
}

/** The app did not start: it wrote one console error, which names `setting`, and stopped with exit code 1. */
async function assertStopped(app: AppProcess, setting: string): Promise<void> {
  assert.equal(await app.exit(), "exit code 1", app.report);
  assert.equal(app.errorLines.length, 1, app.report);
  assert.match(app.errorLines[0], /^Lucidio did not start\. /, app.report);
  assert.ok(app.errorLines[0].includes(setting), app.report);
}

test("The earlier address setting stops the start: with LUCIDIO_PRODUCT_URL, the app stops with exit code 1, and its error message names LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP", async (t) => {
  const app = await startApp(t, (site) => ({ LUCIDIO_PRODUCT_URL: site.href }));

  await assertStopped(app, "LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP");
});

test('A product ID that the app does not know stops the start: with LUCIDIO_PRODUCTS="chatgpt-webapp,other-webapp", the app stops with exit code 1, and its error message names LUCIDIO_PRODUCTS', async (t) => {
  const app = await startApp(t, () => ({ LUCIDIO_PRODUCTS: "chatgpt-webapp,other-webapp" }));

  await assertStopped(app, "LUCIDIO_PRODUCTS");
});

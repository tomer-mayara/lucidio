import assert from "node:assert/strict";
import { test } from "node:test";
import { ClaudeTestSite } from "../fixtures/claude-test-site/claude-test-site.ts";
import { ControlledMacApp } from "../fixtures/controlled-mac-app.ts";
import { LucidioAppDriver } from "../fixtures/lucidio-app-driver.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";
import { ChatPage } from "../fixtures/test-site/chat-page.ts";
import { TestSite } from "../fixtures/test-site/test-site.ts";

test("Bring an installed app to the front from Lucidio", { skip: process.platform !== "darwin" }, async (t) => {
  const chatGpt = await TestSite.start();
  t.after(() => chatGpt.close());
  const claude = await ClaudeTestSite.start();
  t.after(() => claude.close());
  const agent = await ControlledMacApp.install(TemporaryFolder.create(t));
  try {
    const lucidio = await LucidioAppDriver.start(
      { "chatgpt-webapp": chatGpt.url, "claude-webapp": claude.url },
      { products: ["chatgpt-webapp", "claude-webapp"], capture: false, macApp: agent },
    );
    try {
      const page = await lucidio.startPage();
      const draft = page.getByLabel(ChatPage.promptLabel);
      await draft.fill("Hello");
      await lucidio.waitForWindowFocus(true);
      const layout = await lucidio.pageLayout();
      const bar = (await lucidio.openTitleMenu()).page();
      const apps = bar.getByRole("navigation", { name: "Mac apps", exact: true });
      const link = { name: `Open ${agent.identity.name}, Mac app`, exact: true };
      assert.equal(agent.focusCount(), 0);
      assert.equal(agent.runningPid(), undefined);
      assert.ok(await apps.getByRole("link", link).isVisible(), `Mac apps should offer ${agent.identity.name}`);

      // Lucidio cancels navigation for both Mac app links. Wait for Test Agent to gain focus after each click.
      await apps.getByRole("link", link).click({ noWaitAfter: true });

      const first = await agent.waitForFocus();
      assert.equal(first.pid, await agent.waitForLaunch());
      await lucidio.waitForWindowFocus(false);
      await lucidio.returnToWebPage();
      await lucidio.waitForClosedTitle("chatgpt-webapp");
      assert.deepEqual(await lucidio.pageLayout(), layout);
      assert.equal(await draft.inputValue(), "Hello");
      await page.keyboard.press("!");
      assert.equal(await draft.inputValue(), "Hello!");

      await lucidio.pinTitleMenu();
      const beforeClick = agent.focusCount();
      await bar.getByRole("group", { name: "Pinned Mac apps" }).getByRole("link", link).click({ noWaitAfter: true });
      const second = await agent.waitForFocus(beforeClick);
      assert.equal(second.pid, first.pid);
      await lucidio.waitForWindowFocus(false);
      await lucidio.returnToWebPage();
      await page.keyboard.press("?");
      assert.equal(await draft.inputValue(), "Hello!?");

      await agent.stop();
      await lucidio.restart();
      await lucidio.startPage();
      await lucidio.waitForClosedTitle("chatgpt-webapp");
      assert.equal(agent.runningPid(), undefined);
      assert.equal(agent.focusCount(), second.count);
    } finally {
      await lucidio.close();
    }
  } finally {
    await agent.stop();
  }
});

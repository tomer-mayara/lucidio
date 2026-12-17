import assert from "node:assert/strict";
import { test } from "node:test";
import { MacAppLaunch } from "../../src/lucidio-app/shell/mac-app-launch.ts";
import { FakeMacApps } from "../fixtures/fake-mac-apps.ts";

const id = "claude-mac";

test("only the accepted choice runs beforeOpen, even if it triggers another choice", async () => {
  const apps = new FakeMacApps();
  const events: string[] = [];
  const first = MacAppLaunch.request(apps, id, () => {
    assert.deepEqual(apps.opened, []);
    events.push("accepted");
    void MacAppLaunch.request(apps, id, () => events.push("repeat"));
  });
  assert.deepEqual(events, ["accepted"]);
  assert.deepEqual(apps.opened, [id]);
  assert.equal(await first, undefined);
});

test("a repeat does not wait for or receive the pending request's failure", async () => {
  const apps = new FakeMacApps();
  const held = apps.holdNext();
  const first = MacAppLaunch.request(apps, id);

  assert.equal(await MacAppLaunch.request(apps, id), undefined);
  assert.deepEqual(apps.opened, [id]);
  held.resolve("failed");
  assert.deepEqual(await first, { id, reason: "failed" });
});

test("a pending request leaves other apps and launchers available", async () => {
  const other = { id: "chatgpt-mac", name: "ChatGPT" };
  const separate = new FakeMacApps();
  const apps = new FakeMacApps([...separate.offered, other]);
  const held = apps.holdNext();
  const first = MacAppLaunch.request(apps, id);

  await MacAppLaunch.request(apps, other.id);
  await MacAppLaunch.request(separate, id);
  assert.deepEqual(apps.opened, [id, other.id]);
  assert.deepEqual(separate.opened, [id]);
  held.resolve("opened");
  await first;
});

for (const reason of ["unavailable", "failed"] as const) {
  test(`a Mac app that reports ${reason} returns only the offered ID and reason`, async () => {
    const apps = new FakeMacApps();
    apps.result = reason;

    assert.deepEqual(await MacAppLaunch.request(apps, id), { id, reason });
    apps.result = "opened";
    assert.equal(await MacAppLaunch.request(apps, id), undefined);
    assert.deepEqual(apps.opened, [id, id]);
  });
}

test("an opened Mac app can be requested again immediately", async () => {
  const apps = new FakeMacApps();

  assert.equal(await MacAppLaunch.request(apps, id), undefined);
  assert.equal(await MacAppLaunch.request(apps, id), undefined);
  assert.deepEqual(apps.opened, [id, id]);
});

test("an unoffered ID cannot reach the launcher or a failure message", async () => {
  const apps = new FakeMacApps();

  const failure = await MacAppLaunch.request(apps, "/private/path", () => assert.fail());
  assert.equal(failure, undefined);
  assert.deepEqual(apps.opened, []);
});

for (const [name, open] of [
  ["throws", () => { throw new Error("/private/path"); }],
  ["rejects", () => Promise.reject(new Error("/private/path"))],
  ["returns an unknown result", () => Promise.resolve("/private/path")],
] as const) {
  test(`a Mac launcher that ${name} hides private details and allows retry`, async (t) => {
    const apps = new FakeMacApps();
    t.mock.method(apps, "open", open, { times: 1 });

    assert.deepEqual(await MacAppLaunch.request(apps, id), { id, reason: "failed" });
    assert.equal(await MacAppLaunch.request(apps, id), undefined);
    assert.deepEqual(apps.opened, [id]);
  });
}

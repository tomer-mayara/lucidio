import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import type { WebContents } from "electron";
import { NavigationRule } from "../../src/lucidio-app/shell/navigation-rule.ts";

/** A navigation as the test gives it: a top-level navigation by default. */
interface TestNavigation {
  readonly event?: "will-navigate" | "will-redirect";
  readonly isMainFrame?: boolean;
}

/** A page that gives its navigations and redirects to a rule, as the events of Electron do. */
class FakeNavigations {
  private readonly events = new EventEmitter();
  /** The addresses that the rule stopped, in their order. */
  readonly stopped: string[] = [];

  constructor(rule: NavigationRule) {
    rule.apply(this.events as unknown as WebContents, (address) => this.stopped.push(address));
  }

  /** Gives a navigation to `url`. True when the rule stopped it. */
  navigate(url: string, { event = "will-navigate", isMainFrame = true }: TestNavigation = {}): boolean {
    let prevented = false;
    const preventDefault = (): void => {
      prevented = true;
    };
    this.events.emit(event, { url, isMainFrame, preventDefault });
    return prevented;
  }
}

const rule = new NavigationRule(["Accounts.Google.com", "127.0.0.1:8080"]);

test("allows an http or https address on one of its hosts, also with capital letters", () => {
  for (const address of ["https://accounts.google.com/o/oauth2/auth?state=1", "http://ACCOUNTS.google.com/", "http://127.0.0.1:8080/sign-in"]) {
    assert.equal(rule.allows(address), true, address);
  }
});

test("does not allow another host, another port, another subdomain, or an address that is not http or https", () => {
  const addresses = [
    "https://claude.ai/login",
    "http://127.0.0.1:8081/sign-in",
    "http://127.0.0.1/sign-in",
    "https://evil.accounts.google.com/",
    "https://accounts.google.com.evil.example/",
    "https://accounts.google.com@evil.example/",
    "wss://accounts.google.com/",
    "javascript:alert(1)",
    "about:blank",
    "not an address",
  ];
  for (const address of addresses) assert.equal(rule.allows(address), false, address);
});

test("stops a top-level navigation and a top-level redirect to a host that it does not allow, and gives their addresses", () => {
  const page = new FakeNavigations(rule);

  const stops = [
    page.navigate("https://claude.ai/?code=one-time-code"),
    page.navigate("https://evil.example/", { event: "will-redirect" }),
  ];

  assert.deepEqual(stops, [true, true]);
  assert.deepEqual(page.stopped, ["https://claude.ai/?code=one-time-code", "https://evil.example/"]);
});

test("lets a top-level navigation and a top-level redirect to one of its hosts go", () => {
  const page = new FakeNavigations(rule);

  const stops = [page.navigate("https://accounts.google.com/"), page.navigate("http://127.0.0.1:8080/", { event: "will-redirect" })];

  assert.deepEqual(stops, [false, false]);
  assert.deepEqual(page.stopped, []);
});

test("lets a navigation and a redirect in a frame go, to each host", () => {
  const page = new FakeNavigations(rule);

  const stops = [
    page.navigate("https://evil.example/", { isMainFrame: false }),
    page.navigate("https://evil.example/", { event: "will-redirect", isMainFrame: false }),
  ];

  assert.deepEqual(stops, [false, false]);
  assert.deepEqual(page.stopped, []);
});

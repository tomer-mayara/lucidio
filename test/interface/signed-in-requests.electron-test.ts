import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { type TestContext, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { inspect } from "node:util";
import type { ProductResponse } from "../../src/lucidio-app/capture/product-request.ts";
import type { OwnRequests } from "../../src/lucidio-app/capture/web-product.ts";
import { SignedInRequests } from "../../src/lucidio-app/shell/signed-in-requests.ts";
import { ProductWindow } from "../fixtures/product-window.ts";
import { FakeSignIn, HeldAnswers, HeldFetches, ServerAnswer, SignedInRequestsHarness } from "../fixtures/signed-in-requests-harness.ts";

// A failed check must show no token, header value, cookie or query, so the checks compare names and numbers.

const { turnsPath, accountPath } = SignedInRequestsHarness;
/** The fields of each kind of result. A result has no other field, thus no header and no address. */
const fieldsOf: Readonly<Record<ProductResponse["kind"], readonly string[]>> = {
  response: ["body", "kind", "status", "time"],
  failed: ["errorText", "kind", "time"],
  "not-sent": ["kind", "reason", "time"],
};
/** The format of the time of a result: UTC, with milliseconds. */
const utcTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const noSignIn = { kind: "not-sent", reason: "no-sign-in" };
const notAllowed = { kind: "not-sent", reason: "not-allowed" };
const failed = (errorText: string) => ({ kind: "failed", errorText });
const turns = ServerAnswer.json(200, SignedInRequestsHarness.turns);
const refusal = ServerAnswer.json(401, '{"detail":"Unauthorized"}');
/** The path that the app may request in a product other than ChatGPT. */
const ownPath = "/api/v2/own";
/** The own requests of a product other than ChatGPT: another start of the API paths, other header names and another path. */
const otherOwnRequests: OwnRequests = { apiPath: "/api/v2/", paths: [ownPath], tokenHeader: "x-api-token", signInHeaders: ["x-api-account"], signInHeaderStarts: ["api-"] };
/** The headers of the sign-in of that product, as its page writes them. */
const otherHeaderNames = { token: "X-Api-Token", account: "X-Api-Account", device: "Api-Device" };

/**
 * Opens the harness. The page of the account sends the sign-in `first`, and
 * the server holds each request for the turns. Gives the page of the account,
 * the sign-ins `first` and `newer`, and the held requests.
 */
async function holdTurns(t: TestContext) {
  const harness = await SignedInRequestsHarness.open(t);
  const account = harness.product.page(accountPath);
  const [first, newer] = [new FakeSignIn(), new FakeSignIn()];
  await harness.sendFromPage(account, first.headers());
  const held = new HeldAnswers();
  harness.product.answer(turnsPath, held.answer);
  return { harness, account, first, newer, held };
}

/** The result with no time, after a check of the format of the time. */
function withoutTime(result: ProductResponse): object {
  const { time, ...rest } = result;
  assert.match(time, utcTime);
  return rest;
}

/** The results with no time, or "still waiting" when a result does not come in 1 second. */
async function soonResults(results: readonly Promise<ProductResponse>[]): Promise<object[] | "still waiting"> {
  const settled = await Promise.race([Promise.all(results), delay(1_000, "still waiting" as const)]);
  return settled === "still waiting" ? settled : settled.map(withoutTime);
}

/** The result of each of two requests that waited when the capture of the page stopped or ended. */
const twoCaptureStopped = [
  { kind: "not-sent", reason: "capture-stopped" },
  { kind: "not-sent", reason: "capture-stopped" },
];

test("sends GET with the sign-in and the cookie of the page, and gives the status and the body", async (t) => {
  const harness = await SignedInRequestsHarness.open(t);
  const signIn = new FakeSignIn();
  // The page of ChatGPT sends more headers. The app does not copy them.
  await harness.sendFromPage(harness.product.page(accountPath), { ...signIn.headers(), "X-OpenAI-Target-Path": accountPath });
  const address = harness.turnsAddress();

  const before = Date.now();
  const result = await harness.requests.get(address.href);

  assert.deepEqual(withoutTime(result), { kind: "response", status: 200, body: SignedInRequestsHarness.turns });
  const time = Date.parse(result.time);
  assert.ok(time >= before && time <= Date.now(), `${result.time} is not the end of the request`);
  const sent = harness.product.receivedAt(turnsPath);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.method, "GET");
  assert.ok(sent[0]?.path === `${address.pathname}${address.search}`, "The request does not have the path and the query of the address");
  assert.deepEqual(harness.signInsOfRequests({ signIn }), ["signIn"]);
  const headers = sent[0]?.headers ?? {};
  assert.equal(headers["x-openai-target-path"], undefined);
  assert.ok(headers.cookie === harness.cookie, "The request does not have the cookie of the page");
  const [page] = harness.product.receivedAt(accountPath);
  assert.ok(page !== undefined, "The page sent no request");
  assert.ok(headers["user-agent"] === page.headers["user-agent"], "The request does not have the user agent of the page");
});

test("sends nothing before the page sends a request with a Bearer token", async (t) => {
  const harness = await SignedInRequestsHarness.open(t);
  const address = harness.turnsAddress().href;
  const results = [await harness.requests.get(address)];

  // Requests of the page to the API of the AI product, with no Bearer token.
  const account = harness.product.page(accountPath);
  await harness.sendFromPage(account, { "OAI-Device-Id": randomUUID() });
  await harness.sendFromPage(account, { Authorization: `Basic ${randomUUID()}`, "OAI-Device-Id": randomUUID() });
  results.push(await harness.requests.get(address));

  assert.deepEqual(results.map(withoutTime), [noSignIn, noSignIn]);
  assert.equal(harness.product.receivedAt(turnsPath).length, 0);
});

test("refuses an address of another origin or another path, also a path with .., or with a user name, a password or a fragment, and sends nothing", async (t) => {
  const harness = await SignedInRequestsHarness.open(t);
  await harness.sendFromPage(harness.product.page(accountPath), new FakeSignIn().headers());
  const allowed = harness.turnsAddress();
  const withUser = new URL(allowed);
  withUser.username = "alex";
  withUser.password = "secret";
  const addresses = [
    harness.otherHost.page(`${turnsPath}${allowed.search}`).href,
    harness.product.page(`/backend-api/conversations${allowed.search}`).href,
    harness.product.page(`${turnsPath}/${allowed.search}`).href,
    // The path of these two addresses is /backend-api/flora/subagent/thread/me.
    `${allowed.origin}${turnsPath}/../me${allowed.search}`,
    `${allowed.origin}${turnsPath}/%2e%2e/me${allowed.search}`,
    withUser.href,
    `${allowed.href}#turn`,
    `${allowed.href}#`,
    // An address with no origin.
    `${turnsPath}${allowed.search}`,
  ];
  const received = harness.product.received.length;

  const results: ProductResponse[] = [];
  for (const address of addresses) results.push(await harness.requests.get(address));

  assert.deepEqual(
    results.map(withoutTime),
    addresses.map(() => notAllowed),
  );
  assert.equal(harness.product.received.length, received);
  assert.equal(harness.otherHost.received.length, 0);
  // The app has the sign-in, so it sends the allowed address.
  assert.equal((await harness.requests.get(allowed.href)).kind, "response");
});

test("refuses a redirect, so that the sign-in does not go to another host", async (t) => {
  const harness = await SignedInRequestsHarness.open(t);
  await harness.sendFromPage(harness.product.page(accountPath), new FakeSignIn().headers());
  const address = harness.turnsAddress();
  harness.product.answer(turnsPath, ServerAnswer.redirect(harness.otherHost.page(`${turnsPath}${address.search}`)));

  const result = await harness.requests.get(address.href);

  assert.deepEqual(withoutTime(result), failed("net::ERR_FAILED"));
  assert.equal(harness.product.receivedAt(turnsPath).length, 1);
  assert.equal(harness.otherHost.received.length, 0);
});

test("refuses a redirect to another path of the AI product, so that the sign-in does not go to that path", async (t) => {
  const harness = await SignedInRequestsHarness.open(t);
  await harness.sendFromPage(harness.product.page(accountPath), new FakeSignIn().headers());
  const otherPath = "/backend-api/conversations";
  // A 307 redirect keeps the method. A redirect to the same origin keeps the authorization header.
  harness.product.answer(turnsPath, ServerAnswer.redirect(harness.product.page(otherPath), 307));

  const result = await harness.requests.get(harness.turnsAddress().href);

  assert.deepEqual(withoutTime(result), failed("net::ERR_FAILED"));
  assert.equal(harness.product.receivedAt(turnsPath).length, 1);
  assert.equal(harness.product.receivedAt(otherPath).length, 0);
});

test("gives the status of an HTTP error with an empty body", async (t) => {
  const harness = await SignedInRequestsHarness.open(t);
  await harness.sendFromPage(harness.product.page(accountPath), new FakeSignIn().headers());
  harness.product.answer(turnsPath, refusal);

  const result = await harness.requests.get(harness.turnsAddress().href);

  assert.deepEqual(withoutTime(result), { kind: "response", status: 401, body: "" });
});

test("ends a request with net::ERR_TIMED_OUT when the answer or its body does not come in the time limit", async (t) => {
  const harness = await SignedInRequestsHarness.open(t, { timeLimit: 300 });
  await harness.sendFromPage(harness.product.page(accountPath), new FakeSignIn().headers());

  const results: ProductResponse[] = [];
  for (const answer of [ServerAnswer.none, ServerAnswer.stalledBody]) {
    harness.product.answer(turnsPath, answer);
    results.push(await harness.requests.get(harness.turnsAddress().href));
  }

  assert.deepEqual(results.map(withoutTime), [failed("net::ERR_TIMED_OUT"), failed("net::ERR_TIMED_OUT")]);
  assert.equal(harness.product.receivedAt(turnsPath).length, 2);
});

test("the time limit does not keep the event loop open", async (t) => {
  const harness = await SignedInRequestsHarness.open(t, { timeLimit: 300 });
  await harness.sendFromPage(harness.product.page(accountPath), new FakeSignIn().headers());
  harness.product.answer(turnsPath, ServerAnswer.none);
  // Node lists a timer here only when the timer keeps the event loop open.
  const timers = (): number => process.getActiveResourcesInfo().filter((resource) => resource === "Timeout").length;
  const before = timers();

  // No other request is open, so the request goes, and its time limit starts, before get() returns.
  const result = harness.requests.get(harness.turnsAddress().href);
  const during = timers();

  assert.equal(during, before);
  assert.deepEqual(withoutTime(await result), failed("net::ERR_TIMED_OUT"));
});

test("the latest request of the page with a Bearer token replaces all of the kept sign-in", async (t) => {
  const harness = await SignedInRequestsHarness.open(t);
  const [first, second] = [new FakeSignIn(), new FakeSignIn()];
  const account = harness.product.page(accountPath);
  await harness.sendFromPage(account, { ...first.headers(), "OAI-Language": "en-US" });
  await harness.sendFromPage(account, second.headers());

  await harness.requests.get(harness.turnsAddress().href);

  assert.deepEqual(harness.signInsOfRequests({ first, second }), ["second"]);
  assert.equal(harness.product.receivedAt(turnsPath)[0]?.headers["oai-language"], undefined);
});

test("keeps the sign-in when a later request of the page has a Bearer value with no token, or with white space in the token", async (t) => {
  const harness = await SignedInRequestsHarness.open(t);
  const kept = new FakeSignIn();
  const account = harness.product.page(accountPath);
  await harness.sendFromPage(account, kept.headers());
  const other = new FakeSignIn().headers();
  // The browser removes the space at the end of the value, so the page sends "Bearer".
  await harness.sendFromPage(account, { ...other, Authorization: "Bearer " });
  await harness.sendFromPage(account, { ...other, Authorization: "Bearer token with spaces" });
  // CDP can give a value that the page cannot send.
  harness.emitRequestEvent(account, { ...other, Authorization: "Bearer " });

  await harness.requests.get(harness.turnsAddress().href);

  assert.deepEqual(harness.signInsOfRequests({ kept }), ["kept"]);
});

test("keeps no sign-in of a request to another origin, or to a path outside /backend-api/", async (t) => {
  const harness = await SignedInRequestsHarness.open(t);
  const kept = new FakeSignIn();
  await harness.sendFromPage(harness.product.page(accountPath), kept.headers());
  const otherAddresses = [
    harness.otherHost.page(accountPath),
    harness.product.page("/api/me"),
    harness.product.page("/backend-api"),
    harness.product.page("/backend-apis/me"),
  ];
  for (const address of otherAddresses) await harness.sendFromPage(address, new FakeSignIn().headers());

  await harness.requests.get(harness.turnsAddress().href);

  assert.deepEqual(harness.signInsOfRequests({ kept }), ["kept"]);
});

test("with another start of the API paths, other header names and another request path, the request has these headers", async (t) => {
  const harness = await SignedInRequestsHarness.open(t, { declaration: { ownRequests: otherOwnRequests } });
  const [kept, other] = [new FakeSignIn(otherHeaderNames), new FakeSignIn(otherHeaderNames)];
  const chatGpt = new FakeSignIn();
  await harness.sendFromPage(harness.product.page("/api/v2/me"), { ...chatGpt.headers(), ...kept.headers() });
  // A request to the API of ChatGPT is not a request to the API of this product.
  await harness.sendFromPage(harness.product.page(accountPath), { ...chatGpt.headers(), ...other.headers() });
  const own = harness.product.page(`${ownPath}?thread=1`);

  const results = [await harness.requests.get(own.href), await harness.requests.get(harness.turnsAddress().href)];

  assert.deepEqual(results.map(withoutTime), [{ kind: "response", status: 200, body: "{}" }, notAllowed]);
  assert.deepEqual(harness.signInsOfRequests({ kept, other }, ownPath), ["kept"]);
  const allNames = [...kept.headerNames(), ...chatGpt.headerNames()];
  const sentNames = harness.product.receivedAt(ownPath).map(({ headers }) => Object.keys(headers).filter((name) => allNames.includes(name)).toSorted());
  assert.deepEqual(sentNames, [kept.headerNames()]);
});

// The owner's decision of 17 December 2026: a request that waits when the capture of the page stops does not go.
test("after the reader tells a stop of the capture, a waiting request does not go, also while the reader checks the account, the request that went ends as usual, and a later request goes", async (t) => {
  const { harness, first, held } = await holdTurns(t);
  const one = harness.requests.get(harness.turnsAddress().href);
  await held.waitFor(1);
  const endCheck = harness.requests.startAccountCheck();
  // The check holds the second request, and the third waits after it in the queue.
  const waiting = [harness.requests.get(harness.turnsAddress().href), harness.requests.get(harness.turnsAddress().href)];

  harness.requests.captureStopped();
  endCheck();

  assert.deepEqual(await soonResults(waiting), twoCaptureStopped);
  held.release(turns);
  assert.equal((await one).kind, "response");
  // In this time, a request that waited would come.
  await delay(200);
  assert.equal(harness.product.receivedAt(turnsPath).length, 1);
  harness.product.answer(turnsPath, turns);
  assert.equal((await harness.requests.get(harness.turnsAddress().href)).kind, "response");
  assert.deepEqual(harness.signInsOfRequests({ first }), ["first", "first"]);
});

// Ticket ER14, owner's decision 8 of 17 December 2026: the shell stops the own requests of a page when the capture of
// the page ends for good, at the close of its window or at the quit. A request that went is not aborted.
test("A closed window sends no more requests of its own: after the stop, a waiting request and each new request do not go, the app keeps no sign-in of the page, and the stop resolves after the requests that went and the code that the caller chained to their results", async (t) => {
  const { harness, account, first, newer, held } = await holdTurns(t);
  const chained: string[] = [];
  const [one, two, waiting] = [1, 2, 3].map((call) => {
    const result = harness.requests.get(harness.turnsAddress().href);
    void result.then(() => chained.push(`result ${call}`));
    return result;
  });
  await held.waitFor(2);

  const stopped = harness.requests.stop().then(() => chained.push("stopped"));
  const later = harness.requests.get(harness.turnsAddress().href);
  // The page still sends requests until it closes.
  await harness.sendFromPage(account, newer.headers());

  assert.deepEqual(await soonResults([waiting, later]), twoCaptureStopped);
  assert.equal(await Promise.race([stopped.then(() => "stopped"), delay(200, "open")]), "open");
  assert.equal(harness.debuggerListeners, 0);
  held.release(turns);
  held.release(turns);
  await stopped;
  assert.deepEqual(
    (await Promise.all([one, two])).map(({ kind }) => kind),
    ["response", "response"],
  );
  assert.deepEqual([chained[0], chained.slice(1, 3).toSorted(), chained[3]], ["result 3", ["result 1", "result 2"], "stopped"]);
  // In this time, a request that waited would come.
  await delay(200);
  assert.deepEqual(harness.signInsOfRequests({ first, newer }), ["first", "first"]);
  // A second stop resolves at once.
  assert.equal(await Promise.race([harness.requests.stop().then(() => "stopped"), delay(200, "open")]), "stopped");
});

test("A closed window sends no more requests of its own: a product with no own requests: the app keeps no header of the page, each request gives not-sent with the reason not-allowed, after the stop with the reason capture-stopped, and the app sends nothing", async (t) => {
  const fetches = new HeldFetches();
  const harness = await SignedInRequestsHarness.open(t, { declaration: {}, session: fetches.session });
  await harness.sendFromPage(harness.product.page(accountPath), new FakeSignIn().headers());
  const addresses = [harness.turnsAddress().href, harness.product.page("/api/me").href];

  const results = await Promise.all(addresses.map((address) => harness.requests.get(address)));
  await harness.requests.stop();
  const afterStop = await Promise.all(addresses.map((address) => harness.requests.get(address)));

  assert.equal(harness.debuggerListeners, 0);
  assert.deepEqual(results.map(withoutTime), [notAllowed, notAllowed]);
  // A reader gives a gap line for not-allowed, and no line for capture-stopped (see `PageRequests.stop()`).
  assert.deepEqual(afterStop.map(withoutTime), twoCaptureStopped);
  assert.equal(fetches.count, 0);
  assert.equal(harness.product.receivedAt(turnsPath).length, 0);
});

const declaredHeaders: readonly { readonly name: string; readonly ownRequests: OwnRequests }[] = [
  { name: "an empty start of a header name names no header", ownRequests: { ...otherOwnRequests, signInHeaderStarts: ["", "api-"] } },
  {
    name: "the declared header names can have capital letters",
    ownRequests: { ...otherOwnRequests, tokenHeader: "X-Api-Token", signInHeaders: ["X-Api-Account"], signInHeaderStarts: ["Api-"] },
  },
];
for (const { name, ownRequests } of declaredHeaders) {
  test(`${name}: the request has the declared headers, and no other header of the page`, async (t) => {
    const harness = await SignedInRequestsHarness.open(t, { declaration: { ownRequests } });
    const signIn = new FakeSignIn(otherHeaderNames);
    // A header that the declaration does not name.
    await harness.sendFromPage(harness.product.page("/api/v2/me"), { ...signIn.headers(), "X-Page-Language": "en-US" });

    const result = await harness.requests.get(harness.product.page(`${ownPath}?thread=1`).href);

    assert.equal(result.kind, "response");
    const names = [...signIn.headerNames(), "x-page-language"];
    const sent = harness.product.receivedAt(ownPath).map(({ headers }) => Object.keys(headers).filter((name) => names.includes(name)).toSorted());
    assert.deepEqual(sent, [signIn.headerNames()]);
  });
}

test("refuses a declaration with an empty token header, or with an API path or a path that does not start with /, and does not listen to the debugger", (t) => {
  const product = new URL("http://127.0.0.1/");
  const window = new ProductWindow(ProductWindow.newStorage(product));
  t.after(() => window.close());
  const { debugger: pageDebugger, session } = window.page.webContents;
  const wrongValues: readonly Partial<OwnRequests>[] = [{ tokenHeader: "" }, { apiPath: "" }, { apiPath: "api/v2/" }, { paths: [ownPath, "api/v2/own"] }, { paths: [""] }];

  for (const wrong of wrongValues) {
    const ownRequests = { ...otherOwnRequests, ...wrong };
    assert.throws(() => SignedInRequests.forPage(pageDebugger, session, { product, ownRequests }), /own requests/, `${Object.keys(wrong).join()} is not refused`);
  }

  assert.equal(pageDebugger.listenerCount("message"), 0);
});

test("forgets a sign-in that the AI product refuses with HTTP 401 or 403, until the page sends a token again", async (t) => {
  const harness = await SignedInRequestsHarness.open(t);
  const account = harness.product.page(accountPath);
  const [first, second, third] = [new FakeSignIn(), new FakeSignIn(), new FakeSignIn()];
  // The AI product refuses the first sign-in with HTTP 401, and the second sign-in with HTTP 403.
  for (const [signIn, status] of [
    [first, 401],
    [second, 403],
  ] as const) {
    await harness.sendFromPage(account, signIn.headers());
    harness.product.answer(turnsPath, ServerAnswer.json(status, '{"detail":"Refused"}'));

    const results = [await harness.requests.get(harness.turnsAddress().href), await harness.requests.get(harness.turnsAddress().href)];

    assert.deepEqual(results.map(withoutTime), [{ kind: "response", status, body: "" }, noSignIn]);
  }
  await harness.sendFromPage(account, third.headers());
  harness.product.answer(turnsPath, turns);

  const result = await harness.requests.get(harness.turnsAddress().href);

  assert.deepEqual(withoutTime(result), { kind: "response", status: 200, body: SignedInRequestsHarness.turns });
  // The calls with no sign-in sent no request.
  assert.deepEqual(harness.signInsOfRequests({ first, second, third }), ["first", "second", "third"]);
});

test("keeps a newer sign-in of the page when the AI product refuses the sign-in of an open request", async (t) => {
  const harness = await SignedInRequestsHarness.open(t);
  const account = harness.product.page(accountPath);
  const [refused, newer] = [new FakeSignIn(), new FakeSignIn()];
  await harness.sendFromPage(account, refused.headers());
  const held = new HeldAnswers();
  harness.product.answer(turnsPath, held.answer);
  const open = harness.requests.get(harness.turnsAddress().href);
  await held.waitFor(1);
  await harness.sendFromPage(account, newer.headers());

  held.release(refusal);
  const results = [await open];
  harness.product.answer(turnsPath, turns);
  results.push(await harness.requests.get(harness.turnsAddress().href));

  assert.deepEqual(results.map(withoutTime), [
    { kind: "response", status: 401, body: "" },
    { kind: "response", status: 200, body: SignedInRequestsHarness.turns },
  ]);
  assert.deepEqual(harness.signInsOfRequests({ refused, newer }), ["refused", "newer"]);
});

test("sends at most two requests at the same time, and the other requests wait in the order of their calls", async (t) => {
  const harness = await SignedInRequestsHarness.open(t);
  await harness.sendFromPage(harness.product.page(accountPath), new FakeSignIn().headers());
  const held = new HeldAnswers();
  harness.product.answer(turnsPath, held.answer);
  const addresses = Array.from({ length: 4 }, () => harness.turnsAddress());
  const targets = addresses.map(({ pathname, search }) => `${pathname}${search}`);
  // The body of each answer is the number of the call, from 1.
  const numbered = ServerAnswer.numberIn(targets);

  const results = Promise.all(addresses.map((address) => harness.requests.get(address.href)));
  await held.waitFor(2);
  // In this time, a third request would come.
  await delay(200);
  assert.equal(harness.product.receivedAt(turnsPath).length, 2);
  // An address that the app may not request does not wait.
  assert.deepEqual(withoutTime(await harness.requests.get(harness.otherHost.page(turnsPath).href)), notAllowed);
  // When a request ends, the next request goes: first the third, then the fourth.
  held.release(numbered);
  await held.waitFor(2);
  held.release(numbered);
  await held.waitFor(2);
  held.release(numbered);
  held.release(numbered);

  assert.deepEqual(
    (await results).map(withoutTime),
    ["1", "2", "3", "4"].map((body) => ({ kind: "response", status: 200, body })),
  );
  assert.equal(held.most, 2);
  const calls = harness.product.receivedAt(turnsPath).map(({ path }) => targets.indexOf(path) + 1);
  // The first two requests go at the same time, so they can come in either order.
  assert.deepEqual([...calls.slice(0, 2).toSorted((a, b) => a - b), ...calls.slice(2)], [1, 2, 3, 4]);
  assert.equal(harness.otherHost.received.length, 0);
});

test("a waiting request goes with the sign-in that the app has when the request goes", async (t) => {
  const { harness, account, first, newer, held } = await holdTurns(t);

  const results = Promise.all([1, 2, 3].map(() => harness.requests.get(harness.turnsAddress().href)));
  await held.waitFor(2);
  // The third request waits. The page sends a newer sign-in.
  await harness.sendFromPage(account, newer.headers());
  held.release(turns);
  await held.waitFor(2);
  held.release(turns);
  held.release(turns);

  assert.deepEqual(
    (await results).map(({ kind }) => kind),
    ["response", "response", "response"],
  );
  assert.deepEqual(harness.signInsOfRequests({ first, newer }), ["first", "first", "newer"]);
});

// Ticket ER07: the shell cannot tell a change of the account from a newer sign-in of the same account (the test before),
// so only the reader starts the cancel.
test("after the reader tells a change of the account, a waiting request does not go, and the requests that went end as usual", async (t) => {
  const { harness, account, first, newer, held } = await holdTurns(t);

  const [one, two, waiting] = [1, 2, 3].map(() => harness.requests.get(harness.turnsAddress().href));
  await held.waitFor(2);
  // The page signs in to another account, and the reader sees the change.
  await harness.sendFromPage(account, newer.headers());
  harness.requests.accountChanged();

  const cancelled = await Promise.race([waiting, delay(1_000, "still waiting" as const)]);
  assert.deepEqual(cancelled === "still waiting" ? cancelled : withoutTime(cancelled), { kind: "not-sent", reason: "account-changed" });
  held.release(turns);
  held.release(turns);
  assert.deepEqual(
    (await Promise.all([one, two])).map(({ kind }) => kind),
    ["response", "response"],
  );
  // In this time, the request that waited would come.
  await delay(200);
  assert.deepEqual(harness.signInsOfRequests({ first, newer }), ["first", "first"]);
  // A request after the change goes, with the newer sign-in.
  harness.product.answer(turnsPath, turns);
  assert.equal((await harness.requests.get(harness.turnsAddress().href)).kind, "response");
  assert.deepEqual(harness.signInsOfRequests({ first, newer }), ["first", "first", "newer"]);
});

// The review of PR 124: the shell keeps the sign-in of the account request of the page at once, but only the reader
// knows when the response tells the account.
test("while the reader checks the account, no request goes, also when fewer than two requests are open, and after the end of the check the requests go with the newest sign-in", async (t) => {
  const { harness, account, first, newer, held } = await holdTurns(t);
  const endCheck = harness.requests.startAccountCheck();

  const one = harness.requests.get(harness.turnsAddress().href);
  await harness.sendFromPage(account, newer.headers());
  // In this time, the request would come.
  await delay(200);
  assert.equal(harness.product.receivedAt(turnsPath).length, 0);
  // A second call of the end changes nothing: the next check still holds the requests, and its end lets them go.
  endCheck();
  endCheck();
  await held.waitFor(1);
  const endNext = harness.requests.startAccountCheck();
  const [two, three] = [harness.requests.get(harness.turnsAddress().href), harness.requests.get(harness.turnsAddress().href)];
  await delay(200);
  assert.equal(harness.product.receivedAt(turnsPath).length, 1);
  endNext();
  // The first request is open, so only the second request goes. The third goes when the first ends.
  await held.waitFor(2);
  held.release(turns);
  await held.waitFor(2);
  held.release(turns);
  held.release(turns);

  assert.deepEqual(
    (await Promise.all([one, two, three])).map(({ kind }) => kind),
    ["response", "response", "response"],
  );
  assert.equal(held.most, 2);
  assert.deepEqual(harness.signInsOfRequests({ first, newer }), ["newer", "newer", "newer"]);
});

test("the time limit of a waiting request starts when the request goes", async (t) => {
  const timeLimit = 400;
  const harness = await SignedInRequestsHarness.open(t, { timeLimit });
  await harness.sendFromPage(harness.product.page(accountPath), new FakeSignIn().headers());
  harness.product.answer(turnsPath, ServerAnswer.none);
  const start = Date.now();

  // The first two requests end at their time limit. Then the third request goes.
  const results = await Promise.all([1, 2, 3].map(() => harness.requests.get(harness.turnsAddress().href)));

  assert.deepEqual(
    results.map(withoutTime),
    [1, 2, 3].map(() => failed("net::ERR_TIMED_OUT")),
  );
  const third = Date.parse(results[2]?.time ?? "") - start;
  assert.ok(third >= 1.5 * timeLimit, `The third request ended after ${third} ms, before the end of its own time limit`);
  assert.equal(harness.product.receivedAt(turnsPath).length, 3);
});

test("gives no token, no header value, no cookie, no address and no query in a result", async (t) => {
  const harness = await SignedInRequestsHarness.open(t, { timeLimit: 1_000 });
  const signIn = new FakeSignIn();
  const address = harness.turnsAddress();
  const elsewhere = harness.otherHost.page(`${turnsPath}${address.search}&token=${signIn.token}`);
  const results = [await harness.requests.get(address.href)];
  await harness.sendFromPage(harness.product.page(accountPath), signIn.headers());
  results.push(await harness.requests.get(address.href), await harness.requests.get(elsewhere.href));
  // The refusal is the last answer, because the app then forgets the sign-in.
  for (const answer of [ServerAnswer.redirect(elsewhere), ServerAnswer.none, refusal]) {
    harness.product.answer(turnsPath, answer);
    results.push(await harness.requests.get(address.href));
  }

  const secrets = {
    token: signIn.token,
    "device ID": signIn.deviceId,
    "account ID": signIn.accountId,
    "word Bearer": "Bearer",
    cookie: harness.cookie,
    "conversation ID": address.searchParams.get("conversationId") ?? "",
    "thread ID": address.searchParams.get("threadId") ?? "",
    host: address.host,
  };
  for (const result of results) {
    const text = JSON.stringify(result);
    for (const [name, secret] of Object.entries(secrets)) assert.ok(!text.includes(secret), `A ${result.kind} result has the ${name}`);
    assert.deepEqual(Object.keys(result).toSorted(), fieldsOf[result.kind]);
  }
  assert.deepEqual(results.map(withoutTime), [
    noSignIn,
    { kind: "response", status: 200, body: SignedInRequestsHarness.turns },
    notAllowed,
    failed("net::ERR_FAILED"),
    failed("net::ERR_TIMED_OUT"),
    { kind: "response", status: 401, body: "" },
  ]);
});

test("keeps the sign-in out of each property, so that a log of the requests has no token", async (t) => {
  const harness = await SignedInRequestsHarness.open(t);
  const signIn = new FakeSignIn();
  await harness.sendFromPage(harness.product.page(accountPath), signIn.headers());

  const log = inspect(harness.requests, { showHidden: true, depth: Infinity });

  const secrets = { token: signIn.token, "device ID": signIn.deviceId, "account ID": signIn.accountId };
  for (const [name, secret] of Object.entries(secrets)) assert.ok(!log.includes(secret), `The log has the ${name}`);
  // The requests have the sign-in.
  assert.equal((await harness.requests.get(harness.turnsAddress().href)).kind, "response");
});

test("gives the browser's error text when the connection fails", async (t) => {
  const harness = await SignedInRequestsHarness.open(t);
  await harness.sendFromPage(harness.product.page(accountPath), new FakeSignIn().headers());
  await harness.product.close();

  const result = await harness.requests.get(harness.turnsAddress().href);

  assert.deepEqual(withoutTime(result), failed("net::ERR_CONNECTION_REFUSED"));
});

test("gives net::ERR_FAILED for an error with no browser error text, and never net::ERR_ABORTED", async (t) => {
  const signIn = new FakeSignIn();
  // The reader ignores net::ERR_ABORTED, the page's own abort. The message of a header error has the value of the header.
  const errors = [new Error("net::ERR_ABORTED"), new TypeError(`Headers.append: "Bearer ${signIn.token}" is an invalid header value.`)];
  const harness = await SignedInRequestsHarness.open(t, { session: { fetch: () => Promise.reject(errors.shift()) } });
  await harness.sendFromPage(harness.product.page(accountPath), signIn.headers());
  const address = harness.turnsAddress().href;

  const results = [await harness.requests.get(address), await harness.requests.get(address)];

  assert.ok(!JSON.stringify(results).includes(signIn.token), "A result has the token");
  assert.deepEqual(results.map(withoutTime), [failed("net::ERR_FAILED"), failed("net::ERR_FAILED")]);
});

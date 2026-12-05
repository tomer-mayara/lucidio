import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { inspect } from "node:util";
import type { ProductResponse } from "../../src/lucidio-app/capture/product-request.ts";
import { FakeSignIn, ServerAnswer, SignedInRequestsHarness } from "../fixtures/signed-in-requests-harness.ts";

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

/** The result with no time, after a check of the format of the time. */
function withoutTime(result: ProductResponse): object {
  const { time, ...rest } = result;
  assert.match(time, utcTime);
  return rest;
}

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
  assert.deepEqual(
    sent.map(({ method, path }) => [method, path]),
    [["GET", `${address.pathname}${address.search}`]],
  );
  const headers = sent[0]?.headers;
  assert.equal(headers?.authorization, `Bearer ${signIn.token}`);
  assert.equal(headers["oai-device-id"], signIn.deviceId);
  assert.equal(headers["chatgpt-account-id"], signIn.accountId);
  assert.equal(headers["x-openai-target-path"], undefined);
  assert.equal(headers.cookie, harness.cookie);
  const [page] = harness.product.receivedAt(accountPath);
  assert.ok(page !== undefined, "The page sent no request");
  assert.equal(headers["user-agent"], page.headers["user-agent"]);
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
  assert.deepEqual(harness.product.receivedAt(turnsPath), []);
});

test("refuses an address of another origin or another path, or with a user name, a password or a fragment, and sends nothing", async (t) => {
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
    withUser.href,
    `${allowed.href}#turn`,
    `${allowed.href}#`,
    // An address with no origin.
    `${turnsPath}${allowed.search}`,
  ];

  const results: ProductResponse[] = [];
  for (const address of addresses) results.push(await harness.requests.get(address));

  assert.deepEqual(
    results.map(withoutTime),
    addresses.map(() => notAllowed),
  );
  assert.deepEqual(harness.product.receivedAt(turnsPath), []);
  assert.deepEqual(harness.product.receivedAt(`${turnsPath}/`), []);
  assert.deepEqual(harness.product.receivedAt("/backend-api/conversations"), []);
  assert.deepEqual(harness.otherHost.received, []);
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
  assert.deepEqual(harness.otherHost.received, []);
});

test("gives the status of an HTTP error with an empty body", async (t) => {
  const harness = await SignedInRequestsHarness.open(t);
  await harness.sendFromPage(harness.product.page(accountPath), new FakeSignIn().headers());
  harness.product.answer(turnsPath, ServerAnswer.json(401, '{"detail":"Unauthorized"}'));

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

test("the latest request of the page with a Bearer token replaces all of the kept sign-in", async (t) => {
  const harness = await SignedInRequestsHarness.open(t);
  const [first, second] = [new FakeSignIn(), new FakeSignIn()];
  const account = harness.product.page(accountPath);
  await harness.sendFromPage(account, { ...first.headers(), "OAI-Language": "en-US" });
  await harness.sendFromPage(account, second.headers());

  await harness.requests.get(harness.turnsAddress().href);

  const headers = harness.product.receivedAt(turnsPath)[0]?.headers;
  assert.equal(headers?.authorization, `Bearer ${second.token}`);
  assert.equal(headers["oai-device-id"], second.deviceId);
  assert.equal(headers["chatgpt-account-id"], second.accountId);
  assert.equal(headers["oai-language"], undefined);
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

  const headers = harness.product.receivedAt(turnsPath)[0]?.headers;
  assert.equal(headers?.authorization, `Bearer ${kept.token}`);
  assert.equal(headers["oai-device-id"], kept.deviceId);
  assert.equal(headers["chatgpt-account-id"], kept.accountId);
});

test("gives no token, no header value, no cookie, no address and no query in a result", async (t) => {
  const harness = await SignedInRequestsHarness.open(t, { timeLimit: 1_000 });
  const signIn = new FakeSignIn();
  const address = harness.turnsAddress();
  const elsewhere = harness.otherHost.page(`${turnsPath}${address.search}&token=${signIn.token}`);
  const results = [await harness.requests.get(address.href)];
  await harness.sendFromPage(harness.product.page(accountPath), signIn.headers());
  results.push(await harness.requests.get(address.href), await harness.requests.get(elsewhere.href));
  for (const answer of [ServerAnswer.json(401, '{"detail":"Unauthorized"}'), ServerAnswer.redirect(elsewhere), ServerAnswer.none]) {
    harness.product.answer(turnsPath, answer);
    results.push(await harness.requests.get(address.href));
  }

  assert.deepEqual(results.map(withoutTime), [
    noSignIn,
    { kind: "response", status: 200, body: SignedInRequestsHarness.turns },
    notAllowed,
    { kind: "response", status: 401, body: "" },
    failed("net::ERR_FAILED"),
    failed("net::ERR_TIMED_OUT"),
  ]);
  const secrets = [
    signIn.token,
    signIn.deviceId,
    signIn.accountId,
    "Bearer",
    harness.cookie,
    address.searchParams.get("conversationId") ?? "",
    address.searchParams.get("threadId") ?? "",
    address.host,
  ];
  for (const result of results) {
    assert.deepEqual(Object.keys(result).toSorted(), fieldsOf[result.kind]);
    const text = JSON.stringify(result);
    for (const secret of secrets) assert.ok(!text.includes(secret), `A ${result.kind} result has ${secret}`);
  }
});

test("keeps the sign-in out of each property, so that a log of the requests has no token", async (t) => {
  const harness = await SignedInRequestsHarness.open(t);
  const signIn = new FakeSignIn();
  await harness.sendFromPage(harness.product.page(accountPath), signIn.headers());

  const log = inspect(harness.requests, { showHidden: true, depth: Infinity });

  for (const secret of [signIn.token, signIn.deviceId, signIn.accountId]) assert.ok(!log.includes(secret), `The log has ${secret}`);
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

  assert.deepEqual(results.map(withoutTime), [failed("net::ERR_FAILED"), failed("net::ERR_FAILED")]);
  assert.ok(!JSON.stringify(results).includes(signIn.token), "A result has the token");
});

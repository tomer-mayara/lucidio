import assert from "node:assert/strict";
import { test } from "node:test";
import { ErrorConsole } from "../../src/lucidio-app/shell/error-console.ts";
import { type PageReaders, ProductSession } from "../../src/lucidio-app/shell/product-session.ts";
import { ProductStorage } from "../../src/lucidio-app/shell/product-storage.ts";
import { DebuggerProbe } from "../fixtures/debugger-probe.ts";
import { ProductPageHarness } from "../fixtures/product-page-harness.ts";
import { ProductWindow } from "../fixtures/product-window.ts";
import { RecordingNetworkReader } from "../fixtures/recording-network-reader.ts";
import { RecordingServer } from "../fixtures/signed-in-requests-harness.ts";
import { TestWebProduct } from "../fixtures/test-web-product.ts";

// A gap line of a lost body tells the correct cause (ticket ER22). The tap gives the error of the browser for a lost body
// to its error callback as it is, and the error of the browser can have data of the body. The console of the app must
// not print it (ticket ER24). This test follows the error from the tap through the real callback of `ProductSession` to
// the line of `ErrorConsole`, as the app prints it.

/** The path of the POST of the page. The reader reads its request body. */
const postPath = "/lost-body";
/** The text of the request body. The browser refuses the body with an error that has this text. */
const bodyText = "Expense note 7c2d9a";

test("A gap line of a lost body tells the correct cause: when the browser refuses a request body with an error that has the text of the body, the console line of the app names the product and the name of the error, and has no text of the body", async (t) => {
  const site = await RecordingServer.start(t);
  site.answer("/", (response) => ProductPageHarness.startPage(response));
  const product = new TestWebProduct("claude-webapp", "Claude", site.url.href);
  const window = new ProductWindow(new ProductStorage(product.partition, site.url));
  // At once, so that the window also closes when the start of the test fails: the tests after it share the Electron app.
  t.after(() => window.close());
  const probe = new DebuggerProbe(window.page.webContents.debugger);
  // The session gets the debugger from the page. It gets the probe in its place.
  Object.defineProperty(window.page.webContents, "debugger", { value: probe.debugger });
  const reader = new RecordingNetworkReader(site.url, [`POST ${postPath}`], [], { [`POST ${postPath}`]: { requestBody: true, responseBody: false } });
  const readers: PageReaders = { sendOwnRequests: false, reader: () => reader };
  const lines: string[] = [];
  const session = new ProductSession(window.page, product, site.url, readers, new ErrorConsole({ error: (text) => lines.push(text) }).report);
  t.after(() => session.end());
  await window.page.load(() => session.start());
  probe.refuseNext("Network.getRequestPostData", new Error(bodyText));

  // The request event of a Blob has no body, so the tap asks the browser for it.
  await window.page.webContents.executeJavaScript(`fetch(${JSON.stringify(postPath)}, { method: "POST", body: new Blob([${JSON.stringify(bodyText)}]) }).then((response) => response.text())`, true);

  const [sent] = await reader.waitForRequests(postPath, 1);
  const events = await reader.waitForEnds(sent?.requestId ?? "", 1);
  assert.deepEqual(
    events.flatMap((event) => (event.kind === "lost" ? [[event.body, event.cause]] : [])),
    [["request", "browser"]],
  );
  assert.deepEqual(lines, ["Lucidio could not read the network traffic. product=claude-webapp name=Error"]);
  assert.doesNotMatch(lines.join("\n"), /7c2d9a/);
});

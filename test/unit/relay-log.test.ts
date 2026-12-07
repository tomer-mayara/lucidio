import assert from "node:assert/strict";
import { test } from "node:test";
import { RelayLog } from "../../src/test-relay/relay/relay-log.ts";
import { RecordingConsole } from "../fixtures/test-relay/recording-console.ts";

// The console lines of the relay (plan of Phase 0 task 6, rule 4). All values here are fake.

const came = new Date("2026-12-07T10:15:30.123Z");

/** The console line of a request with this path and status. */
function requestLine(path: string, status: number | undefined): string | undefined {
  const relayConsole = new RecordingConsole();
  new RelayLog(relayConsole).request({ number: 7, came, method: "POST", path, status, ms: 12.3456 });
  assert.equal(relayConsole.lines.length, 1);
  return relayConsole.lines[0];
}

test("writes one line for a request: the time it came, the number, the method, the path, the status and the duration in ms", () => {
  assert.equal(requestLine("/mcp", 200), "2026-12-07T10:15:30.123Z request 7 POST /mcp 200 12.346 ms");
});

test("gives only the paths /mcp and /link, and other for each other path", () => {
  const paths = ["/mcp", "/link", "/", "/mcp/", "/MCP", "/link/test-path-value", "/.well-known/oauth-protected-resource"];

  assert.deepEqual(
    paths.map((path) => requestLine(path, 404)?.split(" ")[4]),
    ["/mcp", "/link", "other", "other", "other", "other", "other"],
  );
});

test("gives the status - when the client went away before the answer", () => {
  assert.equal(requestLine("/mcp", undefined), "2026-12-07T10:15:30.123Z request 7 POST /mcp - 12.346 ms");
});

test("writes one line for each event of a link: the time, the number of the link and the event", () => {
  const relayConsole = new RecordingConsole();
  const log = new RelayLog(relayConsole);

  for (const [index, event] of (["accepted", "replaced", "refused", "closed"] as const).entries()) log.link(index + 1, event, came);

  assert.deepEqual(relayConsole.lines, [
    "2026-12-07T10:15:30.123Z link 1 accepted",
    "2026-12-07T10:15:30.123Z link 2 replaced",
    "2026-12-07T10:15:30.123Z link 3 refused",
    "2026-12-07T10:15:30.123Z link 4 closed",
  ]);
});

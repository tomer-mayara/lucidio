import assert from "node:assert/strict";
import { test } from "node:test";
import { WebAddress } from "../../src/lucidio-app/shell/web-address.ts";

test("gives a URL for an http or https address", () => {
  assert.equal(WebAddress.parse("https://chatgpt.com/backend-api/me?x=1")?.href, "https://chatgpt.com/backend-api/me?x=1");
  assert.equal(WebAddress.parse("http://127.0.0.1:8080/")?.href, "http://127.0.0.1:8080/");
});

test("gives undefined for an address that is not http or https, and for no address", () => {
  for (const address of [undefined, "", "not an address", "file:///etc/hosts", "javascript:alert(1)", "about:blank", "data:text/plain,x"]) {
    assert.equal(WebAddress.parse(address), undefined, String(address));
  }
});

test("gives a URL for a ws or wss address of a WebSocket", () => {
  assert.equal(WebAddress.parseSocket("wss://ws.chatgpt.com/ws/user/user-FAKE?x=1")?.href, "wss://ws.chatgpt.com/ws/user/user-FAKE?x=1");
  assert.equal(WebAddress.parseSocket("ws://127.0.0.1:8080/ws")?.href, "ws://127.0.0.1:8080/ws");
});

test("gives undefined for a WebSocket address that is not ws or wss, and for no address", () => {
  for (const address of [undefined, "", "not an address", "https://ws.chatgpt.com/ws", "http://127.0.0.1:8080/ws", "about:blank"]) {
    assert.equal(WebAddress.parseSocket(address), undefined, String(address));
  }
});

test("gives the host of an http or https address for a message, with its port, and never its user, path, query or fragment", () => {
  const cases = [
    ["https://user:secret@Accounts.Google.com:8443/o/oauth2/auth?state=one-time-state#code=one-time-code", "accounts.google.com:8443"],
    ["http://127.0.0.1:8080/?code=one-time-code", "127.0.0.1:8080"],
    ["https://claude.ai:443/login?code=one-time-code", "claude.ai"],
  ];
  for (const [address, host] of cases) assert.equal(WebAddress.hostForMessage(address), host, address);
});

test("gives a phrase for a message when the address is not http or https", () => {
  for (const address of ["", "not an address", "file:///etc/hosts", "javascript:alert(1)", "about:blank", "data:text/plain,x", "wss://ws.chatgpt.com/ws"]) {
    assert.equal(WebAddress.hostForMessage(address), "an address that is not http or https", address);
  }
});

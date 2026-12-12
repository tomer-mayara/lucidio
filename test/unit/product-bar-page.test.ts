import assert from "node:assert/strict";
import { test } from "node:test";
import { ProductBarPage } from "../../src/lucidio-app/shell/product-bar-page.ts";

// The page of the product bar (plan of more AI products, rule 7): one link
// for each product that the app offers, in their order. It marks the selected
// product. It has no script, and it loads nothing from the network.

const chatGpt = { id: "chatgpt-webapp", name: "ChatGPT" } as const;
const claude = { id: "claude-webapp", name: "Claude" } as const;

/** A link of the HTML of a page: the text of its address, the text of its name, and true when it marks the selected product. */
interface Link {
  readonly href: string;
  readonly name: string;
  readonly selected: boolean;
}

/** The links of `html`, in their order. A link of the bar has no element in it. */
function linksOf(html: string): Link[] {
  return [...html.matchAll(/<a\b([^>]*)>([^<]*)<\/a>/g)].map(([, attributes = "", name = ""]) => ({
    href: /\bhref="([^"]*)"/.exec(attributes)?.[1] ?? "",
    name,
    selected: /\baria-current="page"/.test(attributes),
  }));
}

test("the page has one link for each product, in the order of the list, and marks the selected product", () => {
  const page = new ProductBarPage([chatGpt, claude]);

  for (const selected of [chatGpt, claude]) {
    const links = linksOf(page.html(selected.id));

    assert.deepEqual(
      links.map(({ name, selected: marked }) => [name, marked]),
      [
        ["ChatGPT", selected === chatGpt],
        ["Claude", selected === claude],
      ],
    );
  }
  assert.deepEqual(
    linksOf(new ProductBarPage([claude, chatGpt]).html("chatgpt-webapp")).map(({ name }) => name),
    ["Claude", "ChatGPT"],
  );
});

test("each link has an address of its own, and the page gives the product of each link address", () => {
  const page = new ProductBarPage([chatGpt, claude]);

  const [first, second] = linksOf(page.html("chatgpt-webapp")).map(({ href }) => href);

  assert.ok(first !== undefined && second !== undefined);
  assert.notEqual(first, second);
  // A link with only a # part goes to a place in the same page. Electron gives no will-navigate for such a link.
  for (const href of [first, second]) assert.doesNotMatch(href, /^#/);
  assert.equal(page.productOf(first), "chatgpt-webapp");
  assert.equal(page.productOf(second), "claude-webapp");
});

test("an address that is not a link of the bar gives no product", () => {
  const page = new ProductBarPage([chatGpt]);
  const [link] = linksOf(page.html("chatgpt-webapp")).map(({ href }) => href);
  assert.ok(link !== undefined);

  for (const address of ["https://chatgpt.com/", `${link}x`, link.replace("chatgpt-webapp", "claude-webapp"), page.address("chatgpt-webapp"), "", "not an address"]) {
    assert.equal(page.productOf(address), undefined, address);
  }
});

test("the page writes a name with < and & as text", () => {
  const page = new ProductBarPage([{ id: "chatgpt-webapp", name: `<b onclick="x()">Chat</b> & 'GPT'` }]);

  const html = page.html("chatgpt-webapp");

  assert.deepEqual(
    linksOf(html).map(({ name }) => name),
    ["&lt;b onclick=&quot;x()&quot;&gt;Chat&lt;/b&gt; &amp; &#39;GPT&#39;"],
  );
  assert.doesNotMatch(html, /<b\b/);
});

test("the page has no script and no address of the network", () => {
  const html = new ProductBarPage([chatGpt, claude]).html("claude-webapp");

  assert.doesNotMatch(html, /<script/i);
  // An attribute such as onclick runs a script.
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
  assert.doesNotMatch(html, /javascript:/i);
  assert.doesNotMatch(html, /(https?|wss?|ftp|file):|\/\//i);
  assert.doesNotMatch(html, /\b(src|srcset|action|formaction|poster|background)\s*=|url\(|@import/i);
  // A rule of the page itself: it loads nothing, also when a later change adds an address by mistake.
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">/);
});

test("the address of the page is a data: address with its HTML, so that it loads nothing from the network", () => {
  const page = new ProductBarPage([chatGpt, claude]);

  const address = page.address("claude-webapp");

  const prefix = "data:text/html;charset=utf-8,";
  assert.ok(address.startsWith(prefix), address);
  assert.equal(decodeURIComponent(address.slice(prefix.length)), page.html("claude-webapp"));
});

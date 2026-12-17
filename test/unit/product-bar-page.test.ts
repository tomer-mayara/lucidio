import assert from "node:assert/strict";
import { test } from "node:test";
import { ProductBarPage } from "../../src/lucidio-app/shell/product-bar-page.ts";

const chatGpt = { id: "chatgpt-webapp", name: "ChatGPT" } as const;
const claude = { id: "claude-webapp", name: "Claude" } as const;
const states = [{}, { open: true }, { pinned: true }, { open: true, pinned: true }];

test("the picker requires a Web page, at least two destinations and no traffic recording", () => {
  assert.equal(ProductBarPage.hasPicker(0, 2), false);
  assert.equal(ProductBarPage.hasPicker(1), false);
  assert.equal(ProductBarPage.hasPicker(2), true);
  assert.equal(ProductBarPage.hasPicker(1, 1), true);
  assert.equal(ProductBarPage.hasPicker(2, 1, true), false);
});

/** Read the link attributes separately from the inline artwork and text. */
function linksOf(html: string) {
  return [...html.matchAll(/<a\b([^>]*)>(.*?)<\/a>/gs)].map(([, attributes = "", content = ""]) => ({
    href: /\bhref="([^"]*)"/.exec(attributes)?.[1],
    label: /\baria-label="([^"]*)"/.exec(attributes)?.[1],
    tooltip: /\btitle="([^"]*)"/.exec(attributes)?.[1],
    expanded: /\baria-expanded="([^"]*)"/.exec(attributes)?.[1],
    current: /\baria-current="page"/.test(attributes),
    autofocus: /\bautofocus\b/.test(attributes),
    hidden: /\baria-hidden="true"/.test(attributes),
    tabIndex: /\btabindex="([^"]*)"/.exec(attributes)?.[1],
    content,
  }));
}

function linksIn(html: string, region: "header" | "section" | "Web" | "Mac apps" | "Pinned Web" | "Pinned Mac apps") {
  const regions = {
    header: /<header\b[^>]*>(.*?)<\/header>/s,
    section: /<section\b[^>]*>(.*?)<\/section>/s,
    Web: /<nav aria-label="Web"[^>]*>(.*?)<\/nav>/s,
    "Mac apps": /<nav aria-label="Mac apps"[^>]*>(.*?)<\/nav>/s,
    "Pinned Web": /<div\b[^>]*role="group" aria-label="Pinned Web"[^>]*>(.*?)<\/div>/s,
    "Pinned Mac apps": /<div\b[^>]*role="group" aria-label="Pinned Mac apps"[^>]*>(.*?)<\/div>/s,
  };
  return linksOf(regions[region].exec(html)?.[1] ?? "");
}

/** Each control starts with its service mark, before the name and other artwork. */
function serviceIcon(content: string): string | undefined {
  return /^\s*(<(svg|span)\b[^>]*class="service-icon\b[^"]*"[^>]*>.*?<\/\2>)/s.exec(content)?.[1];
}

test("the pinned row shows the title, Web shortcuts in offer order and a separate filled unpin control", () => {
  for (const products of [[chatGpt, claude], [claude, chatGpt]]) {
    const page = new ProductBarPage(products);
    for (const selected of products) {
      const html = page.html(selected.id, { pinned: true });
      const shortcuts = linksIn(html, "Pinned Web");
      assert.deepEqual(shortcuts.map(({ label }) => label), products.map(({ name }) => `${name}, Web`));
      const header = linksIn(html, "header");
      const [title] = header;
      const unpin = header.at(-1);
      assert.equal(title.label, `${selected.name}, Web`);
      assert.equal(title.tooltip, title.label);
      assert.equal(title.expanded, "false");
      assert.match(title.content, /class="chevron"/);
      assert.deepEqual(header.slice(1, -1), shortcuts);
      assert.equal(header.filter(({ current }) => current).length, 1);
      for (const shortcut of shortcuts) {
        assert.equal(shortcut.tooltip, shortcut.label);
        assert.equal(shortcut.current, shortcut.label === title.label);
        assert.equal(shortcut.content, serviceIcon(shortcut.content));
      }
      assert.equal(unpin?.label, "Unpin menu");
      assert.equal(unpin.tooltip, unpin.label);
      assert.match(unpin.content, /<svg\b[^>]*fill="currentColor"/);
      assert.deepEqual(linksIn(html, "section"), []);
      assert.doesNotMatch(html, /\bautofocus\b/);
    }
  }
});

test("the picker starts with Pin menu or Unpin menu, followed by the Web choices", () => {
  const page = new ProductBarPage([chatGpt, claude]);
  for (const pinned of [false, true]) {
    const html = page.html(claude.id, { open: true, pinned });
    const [control, ...choices] = linksIn(html, "section");
    assert.equal(control.label, pinned ? "Unpin menu" : "Pin menu");
    assert.equal(control.tooltip, control.label);
    assert.ok(control.content.includes(control.label));
    assert.match(control.content, /<svg\b[^>]*aria-hidden="true"/);
    assert.equal(control.content.includes('fill="currentColor"'), pinned);
    assert.deepEqual(choices, linksIn(html, "Web"));
    assert.deepEqual(choices.map(({ current }) => current), [false, true]);
    const shortcuts = linksIn(html, "Pinned Web");
    assert.equal(shortcuts.length, pinned ? 2 : 0);
    if (pinned) {
      assert.equal(linksIn(html, "header").at(-1)?.href, control.href);
      for (const [index, shortcut] of shortcuts.entries()) {
        assert.equal(shortcut.href, choices[index].href);
        assert.equal(shortcut.content, serviceIcon(choices[index].content));
        assert.equal(shortcut.current, choices[index].current);
      }
    }
  }
});

test("the bar accepts only the pin or unpin action visible in this state", () => {
  const page = new ProductBarPage([chatGpt, claude]);
  const pin = linksIn(page.html(chatGpt.id, { open: true }), "section")[0].href;
  const unpin = linksIn(page.html(chatGpt.id, { pinned: true }), "header").at(-1)?.href;
  assert.ok(pin && unpin);
  for (const state of states) {
    assert.deepEqual(page.actionOf(pin, state), state.open && !state.pinned ? { kind: "pin", pinned: true } : undefined);
    assert.deepEqual(page.actionOf(unpin, state), state.pinned ? { kind: "pin", pinned: false } : undefined);
    for (const href of [pin, unpin]) {
      assert.equal(page.actionOf(`${href}#other`, state), undefined);
      assert.equal(page.actionOf(`${href}?selected=claude`, state), undefined);
    }
  }
});

test("ChatGPT and Claude have distinct bundled logos in the title and the Web choices", () => {
  const page = new ProductBarPage([chatGpt, claude]);
  const html = page.html(chatGpt.id, { open: true });
  const [title] = linksIn(html, "header");
  const [first, second] = linksIn(html, "Web");
  const [chatLogo, claudeLogo] = [serviceIcon(first.content), serviceIcon(second.content)];
  assert.ok(chatLogo && claudeLogo);
  for (const logo of [chatLogo, claudeLogo]) {
    assert.match(logo, /^<svg\b[^>]*aria-hidden="true"[^>]*><path d="[^"]+"/);
  }
  assert.notEqual(chatLogo, claudeLogo);
  assert.equal(serviceIcon(title.content), chatLogo);
  assert.equal(serviceIcon(linksIn(page.html(claude.id), "header")[0].content), claudeLogo);
});

test("a known icon key chooses artwork without changing the offered ID", () => {
  const page = new ProductBarPage([{ ...chatGpt, icon: claude.id }, claude]);
  const html = page.html(chatGpt.id, { open: true });
  const [title] = linksIn(html, "header");
  const [first, second] = linksIn(html, "Web");
  const logo = serviceIcon(second.content);
  assert.ok(logo && first.href);
  assert.equal(serviceIcon(title.content), logo);
  assert.equal(serviceIcon(first.content), logo);
  assert.deepEqual(page.actionOf(first.href, { open: true }), { kind: "web", id: chatGpt.id });
});

test("missing artwork uses the first two initials as escaped text in the title and choice", () => {
  const icon = '"><img src="https://example.test/">';
  for (const [name, initials] of [
    ["Claude", "C"],
    ["ßeta Wide", "SW"],
    ["  éclair   café   test", "ÉC"],
    ["𐐨bc 東京", "𐐀東"],
    ["<b> &more", "&lt;&amp;"],
    ["   ", "?"],
  ]) {
    const page = new ProductBarPage([{ ...claude, name, icon }]);
    const html = page.html(claude.id, { open: true, pinned: true });
    const [title] = linksIn(html, "header");
    const [choice] = linksIn(html, "Web");
    const mark = serviceIcon(title.content);
    assert.ok(mark);
    assert.equal(/^<span\b[^>]*aria-hidden="true">([^<]*)<\/span>$/.exec(mark)?.[1], initials);
    assert.equal(serviceIcon(choice.content), mark);
    assert.equal(linksIn(html, "Pinned Web")[0].content, mark);
    assert.doesNotMatch(html, /<b>|<img\b|example\.test/);
  }
});

test("the closed unpinned bar has only the active Web title link", () => {
  const page = new ProductBarPage([chatGpt, claude]);
  for (const { id, name } of [chatGpt, claude]) {
    const html = page.html(id);
    const [title, ...others] = linksOf(html);
    assert.equal(title.label, `${name}, Web`);
    assert.equal(title.tooltip, title.label);
    assert.equal(title.expanded, "false");
    assert.ok(title.href);
    assert.match(title.content, new RegExp(`>${name}<`));
    assert.match(title.content, />Web</);
    assert.deepEqual(others, []);
    assert.doesNotMatch(html, /<nav\b/);
    assert.doesNotMatch(html, /\bautofocus\b/);
  }
});

test("the open title lists Web products in offer order with a check beside the selected product", () => {
  for (const products of [[chatGpt, claude], [claude, chatGpt]]) {
    const page = new ProductBarPage(products);
    for (const selected of products) {
      const html = page.html(selected.id, { open: true });
      const [title] = linksIn(html, "header");
      const choices = linksIn(html, "Web");
      assert.equal(title.label, `${selected.name}, Web`);
      assert.equal(title.expanded, "true");
      assert.match(html, /<h1>Switch agent<\/h1>/);
      assert.deepEqual(choices.map(({ label }) => label), products.map(({ name }) => `${name}, Web`));
      for (const { label, content, current, tooltip } of choices) {
        assert.equal(tooltip, label);
        assert.equal(current, label === `${selected.name}, Web`);
        assert.equal(/aria-hidden="true">✓</.test(content), current);
      }
    }
  }
});

test("only the open picker accepts the outside link, which adds no keyboard or screen reader stop", () => {
  const page = new ProductBarPage([chatGpt, claude]);
  const hidden = linksOf(page.html(chatGpt.id, { open: true })).filter((link) => link.hidden);
  assert.equal(hidden.length, 1);
  const [outside] = hidden;
  assert.equal(outside.tabIndex, "-1");
  assert.equal(outside.content, "");
  assert.ok(outside.href);
  for (const state of states) {
    assert.deepEqual(page.actionOf(outside.href, state), state.open ? { kind: "dismiss" } : undefined);
    assert.equal(page.actionOf(`${outside.href}#other`, state), undefined);
  }
});

test("the title toggles in both states and unpinned Web actions require the open picker", () => {
  const page = new ProductBarPage([chatGpt, claude]);
  const html = page.html(chatGpt.id, { open: true });
  const title = linksIn(html, "header")[0].href;
  const [first, second] = linksIn(html, "Web").map(({ href }) => href);

  assert.ok(title && first && second);
  // Electron does not give will-navigate for a link to a fragment of the same page.
  for (const href of [title, first, second]) assert.doesNotMatch(href, /^#/);
  for (const state of states) assert.deepEqual(page.actionOf(title, state), { kind: "toggle" });
  assert.deepEqual(page.actionOf(first, { open: true }), { kind: "web", id: "chatgpt-webapp" });
  assert.deepEqual(page.actionOf(second, { open: true }), { kind: "web", id: "claude-webapp" });
  assert.equal(page.actionOf(first, { open: false }), undefined);
  assert.equal(page.actionOf(second, { open: false }), undefined);
});

test("each pinned shortcut selects its offered Web product with the picker closed or open", () => {
  const page = new ProductBarPage([chatGpt, claude]);
  const shortcuts = linksIn(page.html(chatGpt.id, { pinned: true }), "Pinned Web");
  const [first, second] = shortcuts.map(({ href }) => href);
  assert.ok(first && second);
  for (const open of [false, true]) {
    const state = { open, pinned: true };
    assert.deepEqual(page.actionOf(first, state), { kind: "web", id: chatGpt.id });
    assert.deepEqual(page.actionOf(second, state), { kind: "web", id: claude.id });
  }
});

test("the bar rejects unknown products and forged addresses in every state", () => {
  const page = new ProductBarPage([chatGpt]);
  const link = linksIn(page.html(chatGpt.id, { open: true }), "Web")[0].href;
  assert.ok(link);

  const unoffered = link.replace(chatGpt.id, claude.id);
  for (const address of ["https://chatgpt.com/", `${link}x`, `${link}#other`, `${link}?id=claude`, unoffered, page.address(chatGpt.id), "", "not an address"]) {
    for (const state of states) assert.equal(page.actionOf(address, state), undefined, address);
  }
});

test("the same name and ID in both groups resolve to different actions", () => {
  const agent = { id: "claude/#1", name: "Claude" };
  const page = new ProductBarPage([agent], true, [agent]);
  for (const state of states) {
    for (const kind of ["web", "mac"]) {
      const link = `lucidio-product-bar:${kind}/claude%2F%231`;
      assert.deepEqual(page.actionOf(link, state), state.open || state.pinned ? { kind, id: agent.id } : undefined);
    }
  }
});

test("the picker and pinned row list Mac apps after Web and mark only the current Web page", () => {
  const page = new ProductBarPage([claude], true, [claude, { id: "extra", name: 'Other <app> & "Co"' }]);
  const state = { open: true, pinned: true };
  const html = page.html(claude.id, state);
  const escaped = "Other &lt;app&gt; &amp; &quot;Co&quot;";
  const labels = ["Open Claude, Mac app", `Open ${escaped}, Mac app`];
  const apps = linksIn(html, "Mac apps");
  const shortcuts = linksIn(html, "Pinned Mac apps");
  assert.deepEqual(apps.map(({ label }) => label), labels);
  assert.deepEqual(shortcuts.map(({ label }) => label), labels);
  assert.ok(apps[1].content.includes(escaped));
  assert.doesNotMatch(html, /<app>/);
  for (const [index, app] of apps.entries()) {
    const shortcut = shortcuts[index];
    assert.equal(shortcut.href, app.href);
    assert.equal(shortcut.content, serviceIcon(app.content));
    assert.match(app.content, /aria-hidden="true">↗</);
    assert.doesNotMatch(app.content, /✓/);
    for (const link of [app, shortcut]) {
      assert.equal(link.tooltip, link.label);
      assert.equal(link.current, false);
      assert.equal(link.autofocus, false);
    }
  }
  for (const region of ["header", "section"] as const) {
    const choices = linksIn(html, region).filter(({ href }) => href?.includes(":web/") || href?.includes(":mac/"));
    assert.deepEqual(choices.map(({ label }) => label), ["Claude, Web", ...labels]);
    assert.equal(choices[0].current, true);
  }
});

test("Mac links require an exact encoded ID offered in the Mac group", () => {
  const page = new ProductBarPage([claude], true, [{ id: "app/1", name: "Claude" }]);
  for (const state of states) {
    for (const path of ["mac/claude-webapp", "web/app%2F1", "mac/app/1", "mac/app%2f1", "mac/app%2F1#other", "mac/app%2F1?x", "mac/%", "mac/"]) {
      assert.equal(page.actionOf(`lucidio-product-bar:${path}`, state), undefined);
    }
  }
});

test("an unavailable Mac app replaces the picker with a labelled alert and keeps the title and pins", () => {
  const page = new ProductBarPage([chatGpt], true, [claude]);
  const failure = { id: claude.id, reason: "unavailable" } as const;
  for (const pinned of [false, true]) {
    const html = page.html(chatGpt.id, { pinned, failure, focusTitle: true });
    const alert = /<section\b[^>]*role="alertdialog"[^>]*>(.*?)<\/section>/s.exec(html)?.[0];
    assert.ok(alert);
    assert.deepEqual(linksIn(html, "header"), linksIn(page.html(chatGpt.id, { pinned }), "header"));
    assert.doesNotMatch(html, /<nav\b/);
    const title = /aria-labelledby="([^"]+)"/.exec(alert)?.[1];
    const description = /aria-describedby="([^"]+)"/.exec(alert)?.[1];
    assert.ok(alert.includes(`<h1 id="${title}" title="Couldn’t open Claude for Mac">Couldn’t open Claude for Mac</h1>`));
    assert.ok(alert.includes(`<p id="${description}">Check that the app is installed.</p>`));
    const icon = serviceIcon(linksIn(page.html(chatGpt.id, { open: true }), "Mac apps")[0].content);
    assert.ok(icon && alert.includes(icon));
    const actions = linksOf(alert);
    assert.deepEqual(actions.map(({ content }) => content), ["Dismiss", "Try again"]);
    assert.deepEqual(linksOf(html).filter(({ autofocus }) => autofocus), [actions[0]]);
    const outside = linksOf(html).filter(({ hidden }) => hidden);
    assert.equal(outside.length, 1);
    assert.equal(outside[0].tabIndex, "-1");
    assert.equal(outside[0].href, actions[0].href);
  }
});

test("an unknown Mac ID or an open picker suppresses a stale launch alert", () => {
  const page = new ProductBarPage([chatGpt], true, [claude]);
  for (const id of ["removed", chatGpt.id, claude.id]) {
    const failure = { id, reason: "unavailable" } as const;
    for (const state of states) {
      if (id === claude.id && !state.open) continue;
      assert.equal(page.html(chatGpt.id, { ...state, failure }), page.html(chatGpt.id, state));
      assert.equal(page.actionOf("lucidio-product-bar:retry", { ...state, failure }), undefined);
      if (!state.open) assert.equal(page.actionOf("lucidio-product-bar:dismiss", { ...state, failure }), undefined);
    }
  }
});

test("only a visible alert can retry and the target comes from the failed Mac offer", () => {
  const page = new ProductBarPage([chatGpt], true, [chatGpt, claude]);
  const retry = "lucidio-product-bar:retry";
  const dismiss = "lucidio-product-bar:dismiss";
  for (const state of states) assert.equal(page.actionOf(retry, state), undefined);
  for (const { id } of [claude, chatGpt]) {
    const failure = { id, reason: "unavailable" } as const;
    const state = { failure };
    const html = page.html(chatGpt.id, state);
    assert.deepEqual(linksIn(html, "section").map(({ href }) => href), [dismiss, retry]);
    assert.deepEqual(page.actionOf(dismiss, state), { kind: "dismiss" });
    assert.deepEqual(page.actionOf(retry, state), { kind: "mac", id });
    assert.deepEqual(page.actionOf("lucidio-product-bar:toggle", state), { kind: "toggle" });
    for (const path of ["retry/claude", "retry?id=other", "retry#id", "dismiss#other", "pin", `web/${chatGpt.id}`, `mac/${id}`]) {
      assert.equal(page.actionOf(`lucidio-product-bar:${path}`, state), undefined, path);
    }
    const pinned = { failure, pinned: true };
    assert.deepEqual(page.actionOf("lucidio-product-bar:unpin", pinned), { kind: "pin", pinned: false });
    assert.deepEqual(page.actionOf(`lucidio-product-bar:mac/${id}`, pinned), { kind: "mac", id });
    const narrow = { ...pinned, width: 320 };
    assert.equal(page.actionOf(`lucidio-product-bar:mac/${id}`, narrow), undefined);
    assert.deepEqual(page.actionOf(retry, narrow), { kind: "mac", id });
  }
});

test("a failed activation shows only the escaped Mac name and safe advice", () => {
  const app = { id: chatGpt.id, name: 'Other <script> & "Co"' };
  const page = new ProductBarPage([chatGpt], true, [app]);
  const failure = { id: app.id, reason: "failed", error: "/private/app" } as const;
  const html = page.html(chatGpt.id, { failure });
  assert.match(html, /Try again or open the app from Applications\.<\/p>/);
  assert.match(html, /Couldn’t open Other &lt;script&gt; &amp; &quot;Co&quot; for Mac<\/h1>/);
  assert.doesNotMatch(html, /<script>|\/private\/app/);
});

test("the page escapes product names in labels and visible text", () => {
  const page = new ProductBarPage([{ id: "chatgpt-webapp", name: `<b onclick="x()">Chat</b> & 'GPT'` }]);
  const escaped = "&lt;b onclick=&quot;x()&quot;&gt;Chat&lt;/b&gt; &amp; &#39;GPT&#39;";

  const html = page.html("chatgpt-webapp", { open: true });
  const [title] = linksIn(html, "header");
  const [choice] = linksIn(html, "Web");
  assert.equal(title.label, `${escaped}, Web`);
  assert.equal(choice.label, `${escaped}, Web`);
  assert.equal(choice.tooltip, choice.label);
  for (const { content } of [title, choice]) assert.ok(content.includes(escaped));
  assert.doesNotMatch(html, /<b\b/);
});

test("the page has no script and no address of the network", () => {
  const page = new ProductBarPage([chatGpt, claude]);
  for (const state of states) {
    const html = page.html("claude-webapp", state);
    assert.doesNotMatch(html, /<script/i);
    assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
    assert.doesNotMatch(html, /javascript:/i);
    assert.doesNotMatch(html, /(https?|wss?|ftp|file):|\/\//i);
    assert.doesNotMatch(html, /\b(src|srcset|action|formaction|poster|background)\s*=|url\(|@import/i);
    assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">/);
  }
});

test("the data address contains only the requested state of the bar", () => {
  const page = new ProductBarPage([chatGpt, claude]);
  const prefix = "data:text/html;charset=utf-8,";
  for (const state of states) {
    const address = page.address("claude-webapp", state);
    assert.ok(address.startsWith(prefix), address);
    assert.equal(decodeURIComponent(address.slice(prefix.length)), page.html("claude-webapp", state));
  }
});

test("display keys cannot activate shell controls or add markup", () => {
  const keys = ["pin", "toggle", "dismiss", "overflow/6", '"><img>'];
  const page = new ProductBarPage(keys.map((id) => ({ id, name: id })));
  const html = page.html("pin", { open: true });
  assert.doesNotMatch(html, /<img>/);
  for (const [index, { href }] of linksIn(html, "Web").entries()) {
    assert.ok(href);
    assert.deepEqual(page.actionOf(href, { open: true }), { kind: "web", id: keys[index] });
  }
});

test("only shortcuts that fit beside the count work when the picker is closed", () => {
  const agents = Array.from({ length: 8 }, (_, i) => ({ id: String(i), name: `Agent ${i}` }));
  for (const mac of [true, false]) {
    const page = new ProductBarPage(agents, mac);
    const pinned = { pinned: true };
    const links = linksIn(page.html("4", pinned), "Pinned Web");
    const base = mac ? 247 : 177;
    for (const slots of [2, 3, 4, 5, 6, 7, 8]) {
      for (const delta of [-1, 0, 1]) {
        const width = base + slots * 34 + delta;
        const available = delta < 0 ? slots - 1 : slots;
        const visible = available === 8 ? 8 : available - 1;
        for (const [index, { href }] of links.entries()) {
          assert.ok(href);
          const choice = { kind: "web", id: agents[index].id };
          assert.deepEqual(page.actionOf(href, { ...pinned, width }), index < visible ? choice : undefined, `width ${width}, choice ${index}`);
          assert.deepEqual(page.actionOf(href, { ...pinned, open: true, width }), choice);
        }
      }
    }
  }
});

test("one Web shortcut fits beside +1 before the Mac label and shortcut fit", () => {
  const page = new ProductBarPage([claude], true, [claude]);
  const header = linksIn(page.html(claude.id, { pinned: true }), "header");
  const count = header.find(({ content }) => content === "+1");
  assert.equal(count?.label, "Show 1 more agent");
  assert.equal(count.tooltip, count.label);
  for (const [width, labels] of [
    [314, []],
    [315, ["Claude, Web", count.label]],
    [404, ["Claude, Web", count.label]],
    [405, ["Claude, Web", "Open Claude, Mac app"]],
  ] as const) {
    const shortcuts = header.slice(1, -1).filter(({ href }) => href && page.actionOf(href, { pinned: true, width }));
    assert.deepEqual(shortcuts.map(({ label }) => label), labels, `width ${width}`);
  }
});

test("overflow counts both groups and reserves the Mac label only with the first Mac icon", () => {
  const agents = Array.from({ length: 8 }, (_, i) => ({ id: String(i), name: `Agent ${i}` }));
  const page = new ProductBarPage(agents.slice(0, 5), true, agents.slice(5));
  const html = page.html("4", { pinned: true });
  const links = [...linksIn(html, "Pinned Web"), ...linksIn(html, "Pinned Mac apps")];
  const counts = linksIn(html, "header").filter(({ content }) => content.startsWith("+"));
  assert.equal(links.length, 8);
  for (const [width, visible] of [[348, 1], [349, 2], [450, 4], [451, 5], [574, 5], [575, 6], [608, 6], [609, 8]]) {
    const state = { pinned: true, width };
    const active = counts.filter(({ href }) => href && page.actionOf(href, state));
    assert.deepEqual(active.map(({ content }) => content), visible === 8 ? [] : [`+${8 - visible}`], `width ${width}`);
    for (const [index, { href }] of links.entries()) {
      assert.ok(href);
      const action = { kind: index < 5 ? "web" : "mac", id: String(index) };
      assert.deepEqual(page.actionOf(href, state), index < visible ? action : undefined, `width ${width}, choice ${index}`);
      assert.deepEqual(page.actionOf(href, { ...state, open: true }), action);
    }
  }
});

test("only the current overflow count toggles the full picker", () => {
  const agents = Array.from({ length: 12 }, (_, i) => ({ id: String(i), name: `Agent ${i}` }));
  for (const mac of [true, false]) {
    const page = new ProductBarPage(agents, mac);
    const width = mac ? 349 : 279;
    for (const open of [true, false]) {
      const state = { pinned: true, open, width };
      const html = page.html("4", state);
      const counts = linksIn(html, "header").filter(({ content }) => content.startsWith("+"));
      const count = counts.find(({ content }) => content === "+10");
      assert.ok(count?.href);
      assert.equal(count.label, "Show 10 more agents");
      assert.equal(count.tooltip, count.label);
      assert.equal(count.expanded, String(open));
      assert.equal(page.actionOf(count.href, { open, width }), undefined);
      assert.equal(page.actionOf(count.href + "#other", state), undefined);
      for (const delta of [-35, -1, 0, 1, 34, 306]) {
        const active = counts.filter(({ href }) => href && page.actionOf(href, { ...state, width: width + delta }));
        const expected = new Map([[-1, "+11"], [0, "+10"], [1, "+10"], [34, "+9"]]).get(delta);
        assert.deepEqual(active.map(({ content }) => content), expected ? [expected] : []);
      }
      assert.deepEqual(page.actionOf(count.href, state), { kind: "overflow" });
    }
  }
});

test("Escape restores the visible count or the title if the count no longer fits", () => {
  const page = new ProductBarPage(Array.from({ length: 8 }, (_, i) => ({ id: String(i), name: `Agent ${i}` })), true);
  for (const width of [314, 360, 519]) {
    const html = page.html("4", { pinned: true, focusOverflow: true, width });
    const focused = linksOf(html).filter(({ autofocus }) => autofocus);
    assert.deepEqual(focused.map(({ label }) => label), [width === 360 ? "Show 6 more agents" : "Agent 4, Web"]);
  }
});

test("the pinned row gives each shortcut the same fixed width used to fit the count", () => {
  const page = new ProductBarPage([chatGpt, claude]);
  const html = page.html(chatGpt.id, { pinned: true });
  assert.match(html, /\.shortcuts a \{[^}]*width: 34px;/);
});

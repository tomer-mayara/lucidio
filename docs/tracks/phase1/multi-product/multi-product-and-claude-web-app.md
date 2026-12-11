# More than one AI product in the Lucidio app, and the Claude web app

Plan · Version 9 · 11 December 2026 · The owner decided M1 to M12. One point is open: the addresses of the Google sign-in window (see T26). Version 9 changed no code. It added two manual scenarios to `claude-capture.feature`, and one sentence to rule 15 of the browser capture plan.

Today the Lucidio app records the ChatGPT web app. This plan adds the Claude web app, a product bar to go between the AI products, and more than one window. It also gives the structure for the next web apps. It builds recording only. Blocking and local apps come later, and the plan names where they connect.

## Contents

- [Outcomes](#outcomes)
- [Scope](#scope)
- [Decisions](#decisions)
- [What the code has today](#what-the-code-has-today)
- [Design](#design)
- [Rules](#rules)
- [The contract](#the-contract)
- [The Claude web app: what we know](#the-claude-web-app-what-we-know)
- [The four constraints](#the-four-constraints)
- [Work](#work)
- [Risks](#risks)
- [Sources](#sources)
- [Changes since version 5](#changes-since-version-5)
- [Appendix: Tickets](#appendix-tickets)

## Outcomes

1. **The employee selects the AI product.** Each window has a product bar with ChatGPT and Claude. Each product keeps its page, its sign-in and its conversation while another product shows. The employee can open more windows, and thus see two products at the same time.
2. **The app records Claude as it records ChatGPT.** The event log has the same line types for the two products. Each line names its product.
3. **The next web app is a small change.** It needs one product folder, one line in the catalog, one value in the contract, and the documents.
4. **Later work has a place.** Blocking and local apps connect at the places that [this plan names](#room-for-later-work).

## Scope

| Topic | In this plan | Not in this plan |
|---|---|---|
| AI products | The ChatGPT web app, as today. The Claude web app (`claude.ai`), with personal accounts of the owner's team. | WRITER. It uses the catalog of this plan. Claude work accounts. |
| Kinds of app | Web apps in the Lucidio app. | Local apps and desktop agents. |
| Mode | Recording. | Blocking. |
| Lines | The line types of today. | New line types. Detections. |
| Policy | A model rule can name Claude. | A list of the permitted products in the policy file (M6). |
| Windows | A product bar, a menu, and more than one window. A sign-in window (M12). | Tabs. A page for settings. To open the windows of the last run again. |
| Legal | — | Legal, compliance and consent, with the notice to the team. The owner does this work outside of this plan (M11). |

**Claude is not a product of the brief.** The [product brief](../../../brief/product-brief.md) names ChatGPT Enterprise and WRITER. Thus this plan is an extra step for the owner's team, as the [internal pre-MVP release](../internal-pre-mvp/internal-pre-mvp-release.md) is (M1). It closes no item of the [phase 1 checklist](../checklist.md).

## Decisions

The owner decided M1 to M11 on 10 December 2026. The owner decided M12 on 11 December 2026, after the sign-in check of G1.

| # | Topic | Decision |
|---|---|---|
| M1 | The place of this work | An extra step for the owner's team, with personal Claude accounts. The brief does not change. |
| M2 | How the employee selects a product | A product bar in the window, and a menu with shortcuts. |
| M3 | The storage of the pages | One storage partition for each product. |
| M4 | When a page loads | When the employee first selects its product. The app starts with the product that the employee used last. |
| M5 | The product IDs | The ID of a web app ends in `-webapp`: `chatgpt-webapp` and `claude-webapp`. The value `chatgpt` is gone. A later local app gets an ID of its own. |
| M6 | Which products the app offers | Each released product of the catalog. The policy file has no list of products. |
| M7 | The account for the traffic sample | A Claude account that the owner makes for the test, with test prompts and test files only. |
| M8 | More than one window | The employee can open more than one window, to use more than one AI product at the same time. The details are below the table. |
| M9 | The format version of the lines | `2`, because M5 changes a value that version 0.2.0 writes. |
| M10 | The format version of the policy file | It stays `1`. The app refuses a policy file with another version, and each person installs that file with `sudo`. |
| M11 | Legal, compliance and consent | Outside of this plan. The owner handles them. Thus this plan has no rule about the notice, and it does not change the [notice](../../../../release/notice.md), which names only ChatGPT today. |
| M12 | A sign-in in a new window | The app allows a sign-in window: a new window that the page of a product opens on a sign-in host of that product. The Google sign-in of Claude needs it. The app still refuses each other new window, and opens its link in the default browser. |

**The details of M8.** The owner confirmed them:

- Each window has its own product bar and its own pages. A window is not for one product only.
- Two windows can show the same product. They use one sign-in.
- A closed window stops only the capture of its own pages. The app quits when the last window closes.
- The app starts with one window. The windows of the last run do not open again.
- The app has no limit for the number of windows.

## What the code has today

Most of the app is already general: the network tap, the capture session, the policy check and the sender know nothing about ChatGPT. These places are for ChatGPT only, or for one product only:

| Place | What it has today | The change |
|---|---|---|
| `shell/main.ts` | The sign-in hosts, the path of the app's own request, the partition `persist:chatgpt`, and `new ChatGptReader(…)`. One window. One capture session, which also closes the event log. The app quits when its window closes. | The facts go to the product. `main.ts` reads the catalog. A closed window ends only the capture of its pages. |
| `shell/launch-settings.ts` | The address of ChatGPT. `LUCIDIO_PRODUCT_URL` is for one product. | Settings for each product (rule 10). |
| `shell/vendor-window.ts` | One class is the window and the page. It also sets the permission rule on the storage of the page. | Three classes: a window, a page, and the storage of one product. |
| `shell/signed-in-requests.ts` | `/backend-api/`, and the headers `authorization`, `chatgpt-account-id` and `oai-*`. | The product gives these values. |
| `capture/chatgpt/chatgpt-exchange.ts` | The file has six general classes and one general interface, and no other code. One class, `LineWriter`, writes `product: "chatgpt"`. | The six classes and the interface go to `capture/`, and the file goes. `LineWriter` gets the product ID. |
| The [line contract](../../../../contracts/lucidio-app/capture-record.tsp) and `audit-log/capture-record.ts` | `product` has one value, `chatgpt`. `formatVersion` is `1`. | See [The contract](#the-contract). |
| `audit-log/buffered-event-log.ts` | A `refused-by-otel` gap line always has `product: "chatgpt"`. | It has the product of the last line that OTEL refused. |
| `policy/policy-file-check.ts` | Its own list of products. | It uses the one list of `capture-record.ts`. |
| `traffic-record/traffic-recorder.ts` | `/api/auth/session` is the only path with no body. | The product gives these paths. |
| The tests | The test site acts as ChatGPT. The driver gives one address, and finds one page. | A second test site. The driver names the products that the app offers, and finds each window and each page. |
| The documents | The log structure, the policy file document, the README and the team guide name only ChatGPT. | T01 and T24. |

## Design

### The product ID

A line has two fields that tell where it comes from:

- `product` is the AI product and the kind of app: `chatgpt-webapp` or `claude-webapp` (M5).
- `source` is where the app saw the event. Today it is always `browser`.

A later local app gets an ID of its own. Thus a line, a model rule and a query in the log tool can tell the web app of a vendor from its local app. A model rule names one ID, so a rule for `claude-webapp` does not apply to a later local app of Claude.

The ID is not the name of a folder, of a class or of a storage partition. The folder `capture/chatgpt/`, the class `ChatGptReader` and the partition `persist:chatgpt` keep their names. Thus the team keeps its ChatGPT sign-in.

### The product catalog

Each web app has a folder in `capture/`, with a class that implements `WebProduct`. The class has only values, and one function that makes the reader. It has no Electron code. One file, `shell/product-catalog.ts`, lists the products.

| Member | ChatGPT | Claude | Who uses it |
|---|---|---|---|
| `id` | `chatgpt-webapp` | `claude-webapp` | Each line, the model rules, the settings |
| `name` | ChatGPT | Claude | The product bar, the menu, the window title |
| `startPage` | `https://chatgpt.com/` | `https://claude.ai/` | The page |
| `partition` | `persist:chatgpt`, as today | `persist:claude` | The storage of the product |
| `signInHosts` | `auth.openai.com`, `accounts.google.com`, `accounts.youtube.com` | The hosts that the sign-in check finds (G1) | The page, the traffic recorder |
| `reader(…)` | A `ChatGptReader` | A `ClaudeReader` | The capture of a page |
| `ownRequests` (optional) | The start of the API paths (`/backend-api/`), the path of the subagent request, and the names of the sign-in headers | None | `SignedInRequests` |
| `recordingRules` | No body of `/api/auth/session` | The paths that the traffic sample shows (G1) | The traffic recorder |
| `availability` | `released` | `development`, until T25 | The catalog (rule 3) |

The shell does the work with these values. No code outside a product folder asks "is this product Claude?".

Each reader has its own code for the traffic of its product. The readers share code only through the general classes of `capture/`, and they get no parent class. When the reader of Claude needs code that `ChatGptReader` has, the ticket moves that code to `capture/`. It does not copy the code, because `bun run duplication` fails on a copy.

### Windows, the product bar and pages

```text
┌──────────────────────────────────────────────┐
│ [ ChatGPT ]  [ Claude ]                      │  ← the product bar
├──────────────────────────────────────────────┤
│                                              │
│   the page of the selected product           │  ← one page for each product that the
│                                              │     employee selected in this window.
└──────────────────────────────────────────────┘     Only one page is visible.
```

- **A page** is one product in one window. It has its own debugger. It uses the storage partition of its product.
- **The product bar** is a page of Lucidio with one link for each product. It has no script, and it has a session of its own, which the app keeps in memory only. Each link has an address of its own. The shell reads a click on a link as a navigation, stops the navigation, and shows the product. A click with Cmd or with the middle button asks for a new window: the shell stops it, and shows the product in the same way. After each selection, the app loads the bar again, to mark the selected product. Thus the bar needs no message channel to the main process. A test in Electron must show that this works (T08). If it does not, the bar gets a preload with one message.
- **The menu** has "New Window" (Cmd+N), and one item for each product (Cmd+1, Cmd+2 and so on). A product item changes the window in front: the window that had the focus last. The app has the default menu of Electron today. The new menu keeps the items that the employee uses there: Quit, Close Window (Cmd+W), the Edit items, Reload, the zoom items and the Window items. It has no item for developer tools. In the code, each shortcut is `CommandOrControl`: Cmd on macOS, and Ctrl on Linux, where CI runs the tests in Electron.
- **More than one window (M8).** Each window has its own bar and its own pages. Two windows can show the same product, as two tabs of a browser do: they share its sign-in. The title of a window names its product.
- **A sign-in window (M12).** The Google sign-in of Claude asks for a new window. G1 showed that a sign-in in the default browser does not sign in the page in the app. Thus the app allows one kind of new window: a small window on a sign-in host of the product of the page. The window uses the storage of the product. It shows only the sign-in hosts, and it has no bar and no capture. Rule 13 has the details.
- **An app that offers one product shows no bar.** Then a window is as it is today.

### Capture

```text
page of ChatGPT → NetworkTap → ChatGptReader ─┐
                                              ├→ policy check → event log → OTEL sender
page of Claude  → NetworkTap → ClaudeReader  ─┘
```

- Each page has its own tap and its own reader. A crash or a detach of one page stops and starts only the capture of that page.
- All readers write to one policy check and one event log, and take each `seq` from one counter. Thus "sort by `time`, and then by `seq`" still gives the order of the events.
- Each reader keeps its own user: the account that its page shows.
- A page that is not visible keeps its capture. The employee can send a prompt in ChatGPT, go to Claude, and the app still records the answer of ChatGPT.
- When the employee closes a window, the app first ends the capture of its pages, as at quit, and then closes the pages. Each reader writes the lines that it holds, and no gap line for the stop. The event log stays open for the other windows.

### The parts

The folders of `src/lucidio-app/` stay.

| Part | Class | What it does |
|---|---|---|
| `capture/` | `WebProduct` (new) | What each web app declares. |
| `capture/` | `LineWriter`, `Exchange` and the other general classes (moved from `capture/chatgpt/`) | `LineWriter` gets the product ID, and writes it on each line. |
| `capture/chatgpt/` | `ChatGptProduct` (new) | The declaration of ChatGPT. The reader does not change. |
| `capture/claude/` | `ClaudeProduct`, `ClaudeReader` (new) | The declaration and the reader of Claude. |
| `shell/` | `ProductCatalog` (new) | The list of the products, in the order of the bar. |
| `shell/` | `ProductStorage` (from `VendorWindow`) | The storage of one product: the session of its partition, with the permission rule. There is one for each product, because Electron keeps the permission rule on the session, and each page of a product uses that session. |
| `shell/` | `ProductView` (from `VendorWindow`) | One page. It has the navigation rule and the load. |
| `shell/` | `SignInWindow` (new) | A sign-in window of one page (rule 13). The page opens it, and closes it. It has the window rules for the sign-in hosts of the product, and no capture. |
| `shell/` | `AppWindow` (from `VendorWindow`) | One window. It has the bar at the top, and shows the page of the selected product below it. |
| `shell/` | `AppWindows` (new) | The windows of the app. It opens each window, and knows the window in front. It quits the app with a function that `main.ts` gives, when the last window closes. |
| `shell/` | `ProductBar`, `ProductBarPage` (new) | The bar. `ProductBarPage` makes its HTML from the catalog, with no input or output. |
| `shell/` | `AppMenu` (new) | The menu of the app. |
| `shell/` | `AppState` (new) | A small file in the data folder with the product that the employee selected last. |
| `shell/` | `ProductSession` (new) | The capture of one page: its tap, its reader, its `SignedInRequests` if the product has own requests, and its `CaptureSession`. |
| `shell/` | `AppCapture` (new, from functions of `main.ts`) | The parts that all pages share: the seq counter, the policy, the event log and the sender. It makes the `ProductSession` of each page. It ends the sessions of a closed window. At quit, it ends each session, and then closes the event log one time. |
| `shell/` | `CaptureSession` (changed) | It keeps the capture of one page on, as today. It does not close the event log. |
| `shell/` | `SignedInRequests`, `LaunchSettings` (changed) | They get the values of the product. |

### What is shared, and what each product has

| Topic | Shared by all products | For each product |
|---|---|---|
| Windows and pages | The window, the bar, the menu, the page rules, the sign-in window | The name, the start page, the sign-in hosts, the partition |
| Reading the traffic | The tap, the capture session | Which requests and bodies the reader names |
| From traffic to lines | `LineWriter`, `Exchange`, the gap classes, `RequestFailure`, `EventStreamParser` | The reader: the form of the requests, the answer stream, the tools, the uploads and the account |
| The app's own requests | `SignedInRequests`: the queue and the limits | The paths and the header names, or none |
| Lines, policy and output | The line contract, the policy file, the event log, the sender | The product ID on each line and in each model rule. The notes of the product in the log structure. |
| Traffic recording | The recorder and the redaction | The paths with no body |
| Tests | The driver, and the steps that read the event log | The test site and the fixtures of the product |

### Room for later work

This plan builds none of this. It only keeps the place for it.

**Blocking.** Today the policy check runs on a line, after the event. A check in the path needs the facts of a request before the request goes. It connects at three places:

1. `ProductSession` gets one more part next to the tap. The part holds a request, on the same debugger. All products share it.
2. `WebProduct` gets one optional member. It names the requests to hold, reads a held request into facts, and tells how to refuse it. Rule 12 keeps the code that reads a request in a class with no state, so that this member can use it.
3. The product bar is the place for the message to the employee.

**Local apps.** A local app is not a page. It has no page and no link in the bar. It is another source of lines: it writes to the same policy check and event log, with a product ID of its own. `AppCapture` ends each source at quit, so a local source needs only an end.

## Rules

1. **One catalog.** `shell/product-catalog.ts` lists the products, in the order of the bar. In `src/`, only this file imports a product folder from outside `capture/`. A product folder imports no other product folder. A test can import a product folder.
2. **A product declares, and the shell acts.** A host, a path or a header name of a product is in its product folder, and nowhere else in `src/`. The product IDs are in the contract and in the one list of `capture-record.ts`.
3. **The offered products.** A product is `released` or `development`. The app offers the released products. Only a development build can offer another list, with `LUCIDIO_PRODUCTS` (rule 10). Claude is `development` until T25. Thus a release from `main` offers only ChatGPT until then.
4. **One storage partition for each product.** Each page of a product, in each window, uses the partition of its product. Thus the windows share the sign-in of a product, and the sign-in of one product does not sign in another product. An employee who uses Google sign-in for the two products signs in to Google two times.
5. **A page starts when the employee first selects its product in a window.** Then it stays until its window closes. The first window, and each new window, shows the product that the employee selected last. At the first start, this is the first product that the app offers. Thus a product that the employee never uses gets no request.
6. **One event log.** All pages use one event log, one seq counter and one policy. A page that is not visible keeps its capture.
7. **The product bar.** Each window has one, when the app offers more than one product. It is a page of Lucidio with no script and no preload. It has a session of its own, in memory only. It loads nothing from the network, gets no permission, opens no window, and has no developer tools. If its page stops, the app loads it again. The page of a product cannot open it or change it.
8. **The window rules apply to each page.** Rule 15 of the [browser capture plan](../browser-capture/lucidio-app-browser-capture.md) applies to each page, with the hosts of its product. It has one exception: a sign-in window (rule 13). A link from the page of one product to another product opens in the default browser, as each other link does.
9. **A closed window, quit, and a new version.**
   - When the employee closes a window, the app first ends the capture of its pages, as at quit. Then it closes the pages. The event log stays open.
   - The app quits when the last window closes, as today.
   - At quit, the app ends the capture of each page, and then closes the event log one time. A quit waits for a window that still ends its capture. A quit with more than one window open ends the app: no window stops it.
   - The start of a new version ends the capture as a quit does. The new version opens one window.
   - A second app with the same data folder still stops, as today.
10. **The development settings.** A packaged app ignores them, as today. A wrong value stops the start, as today.
    - `LUCIDIO_PRODUCTS` is a list of product IDs with commas, for example `chatgpt-webapp,claude-webapp`. The app offers these products, in this order. The default is the released products.
    - `LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP` and `LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP` set another address for one product. The name has the ID in capital letters, with `_` for `-`. The tests use these settings for the test sites. An address that is not http or https stops the start, also for a product that the app does not offer. A name of this form with an ID that the catalog does not have also stops the start, for example `LUCIDIO_PRODUCT_URL_CHATGPT`. Thus a wrong name does not open the real AI product in the place of a test site.
    - `LUCIDIO_PRODUCT_URL` is gone. When it is set, the start stops, and the message names the new settings. Without this stop, an old command opens the real `chatgpt.com`, not a test site.
    - `LUCIDIO_CAPTURE=off` turns off the capture of each page.
    - `LUCIDIO_TRAFFIC_RECORD` records the traffic of one page. With it, the app must offer exactly one product, or the start stops. The app then opens no second window.
11. **The reader of Claude follows the capture rules.** Rules 1 to 14 of the browser capture plan apply to it, as they apply to the reader of ChatGPT. It never reads the body of a sign-in request. A rule can be only about ChatGPT, or the traffic of Claude can make a rule impossible. Then the README of the Claude fixtures and the log structure tell the difference.
12. **The code that reads one request has no state.** Each product reads a prompt request in a class of its own. The class gets the request and gives the facts. ChatGPT has `ConversationRequest`. Claude gets the same kind of class.
13. **A sign-in window (M12).** The page of a product can ask for one kind of new window: a window for an http or https address on a sign-in host of its product. The app opens it as a sign-in window. The app refuses each other new window, as today, also a new window for the host of the product.
    - **Storage.** The window uses the storage of the product, with its permission rule. Thus a cookie that the sign-in sets is also a cookie of the page. The window has no developer tools, no preload and no bar.
    - **Addresses.** The window shows only the sign-in hosts of the product. It does not show the host of the product. The app stops each other navigation and each other redirect of the window. It does not open that address in the default browser: the address at the end of a sign-in can have a one-time code or a token. A development build writes a console line with the host only. The app refuses each new window that the sign-in window asks for, and opens its link in the default browser, as a page does. Such a link is for example the privacy text of the sign-in host.
    - **No capture.** The app attaches no debugger to the window, and writes no line for it. The window shows no AI product, so the app has nothing to record there. The traffic recorder does not record it.
    - **The end.** The window closes when its own page closes it, and when the employee closes it. A page can have more than one sign-in window. Each of them closes when the page closes, and when the window of the page starts to close. A sign-in window never stops its close or a quit, also when its page has a `beforeunload` listener.
    - **Not a window with pages.** The rules 5, 9 and 10 are about windows with pages. A sign-in window is not one of them: the app does not count it as the last window, and a product item of the menu does not change it.

## The contract

T01 makes these changes in one ticket.

- **The product IDs.** `product` has the values `chatgpt-webapp` and `claude-webapp`. The value `chatgpt` is gone from the line contract and from the model rules of the policy file. The app refuses a model rule with `chatgpt`, as it refuses a rule for a product that it does not know.
- **Format version 2 of the lines** (M9). The [log structure](../../../spec/log-structure.md) says that a format version that changes a meaning changes `formatVersion`. Format version 2 has the same fields and the same line types as version 1. It has two changes: the values of `product`, and the next point.
- **A product that a program does not know.** A later version of the app can add a value of `product`, with no new format version. The JSON Schema of a release has the products of that release. Thus a program that reads the log has two options. It checks a line with the schema of the release that wrote the line. Or it accepts a product that it does not know.
- **The policy file keeps its own `formatVersion` 1** (M10). The release list of the macOS release has a third `formatVersion`. It does not change.
- **The lines of the earlier versions.** The versions up to 0.2.0 write format version 1, with `chatgpt`. The sender does not change the `formatVersion` or the `product` of a line of the send buffer. Thus the log tool has lines of the two format versions. In an OTEL record, the `formatVersion` is in the body. The attribute `lucidio.product` and the resource attribute `service.version` also tell the two forms apart.
- **A gap line of the send buffer** (`log-full` and `refused-by-otel`) has the product of the last line that it counts. When the app lost lines of two products, the gap line names only one of them. A line of format version 1 with `chatgpt` counts as `chatgpt-webapp`. When the app cannot read the product of a line, the gap line has the first product of the list.

## The Claude web app: what we know

We did not read the traffic of `claude.ai`. These facts come from documents and from programs of other people, read on 10 December 2026. G1 replaces them with facts from the app. The owner did the sign-in check of G1 on 11 December 2026: its result is below the table.

| # | Fact | Source | Status |
|---|---|---|---|
| C1 | The sign-in of `claude.ai` is Google sign-in or a link in an email. When a person opens the link on another device, the page gives a code, and the person types it where the sign-in started. | Anthropic's help center (S1) | G1: the link in an email works in the app. The Google sign-in asks for a new window, which the app of today refuses. |
| C2 | Programs of other people send a prompt to a path of the form `organizations/<organization ID>/chat_conversations/<conversation ID>/completion`, and ask for an event stream. | An unofficial client (S2) | Not tested. It can be old. |
| C3 | The sign-in is a session cookie. The organization ID is in the path, and in a cookie. | An unofficial client (S3) | Not tested |
| C4 | One project says that Claude refuses traffic to this API that does not come from a browser. | An unofficial client (S4) | Possibly old |
| C5 | We found no source for the form of the answer stream of the web app. Anthropic's public API sends named events (S5). The web app can be different. | — | The traffic sample decides |

What these facts change in the design:

- **IDs in the path (C2).** The reader of Claude names its requests by the form of the path, not by a fixed address.
- **A cookie sign-in (C3).** The tap already drops each header and each cookie. The first reader of Claude sends no request of its own.
- **The sign-in is on the host of the product (C1).** ChatGPT signs in on other hosts. For Claude, the reader names no sign-in request.
- **The link in the email (C1)** opens in the default browser, not in the app. The person then types the code in the app.
- **A sign-in in a new window, or on a host that we do not know.** The window rules refuse a new window, and send an address of a host that they do not know to the default browser. Then the sign-in fails because of the app, not because of Claude. G1 tells the two causes apart: the console of a development build shows each address that the app refused. G1 showed the first case for the Google sign-in.

**The result of the sign-in check (G1), 11 December 2026.** The owner used a development build of `main`, with the address of Claude and with the capture off.

- **Claude loads in the app.** Claude did not refuse the app's browser for the start page or for the sign-in.
- **The link in an email works,** as C1 says. The link opens in the default browser and gives a code. The owner types the code in the app.
- **The Google sign-in fails because of the app.** "Continue with Google" asks for a new window. The app refused the window, and the default browser opened its address. Then the page of Claude showed an error for the sign-in. M12 and T26 are the answer.
- **We did not see the addresses of the Google window,** because the app refused it. This is the open point of T26.
- **G1 has no result for the sign-in after a restart.** Only the Google scenario has this step, and it failed before the restart. G2 checks it, with the partition `persist:claude`.

## The four constraints

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | Three new feature files: the product bar, the windows, and the capture of Claude. T01 adds one scenario to `browser-capture.feature` and one example to `policy-and-otel.feature`, and changes one step of today. Each new scenario has the tag `@wip` until its ticket starts. The other scenarios of today stay, and pass after each ticket. | `test/acceptance/product-switch.feature`, `app-windows.feature` and `claude-capture.feature`. The [tickets](#appendix-tickets) have each scenario. | `bun run test:acceptance` |
| Observability | The event log is the signal. Each line names its product, and the OTLP attribute `lucidio.product` lets the log tool count the lines and the gap lines of each product. A gap line `unknown-request` or `unreadable-response` with `claude-webapp` shows that `claude.ai` changed. No service objective: the app has no service. | The line contract and the log structure | The specification "Two pages write to one event log" (T05). The live run (G2). |
| Architecture | Two new rules for `src/`: a product folder imports no other product folder, and only `shell/product-catalog.ts` imports a product folder from outside `capture/`. The rules of today stay. | [.dependency-cruiser.json](../../../../.dependency-cruiser.json) (T02). The [component map](../../../../src/lucidio-app/component.yaml) gets this plan and the three feature files (P0). | `bun run boundaries`. T02 sees each new rule fail one time. |
| Interface | See [The contract](#the-contract). `WebProduct` stays inside the app, as `NetworkReader` does, so it has no TypeSpec contract. The fixtures in `test/fixtures/claude/` are the contract for the traffic of Claude. | `capture-record.tsp`, `policy-file.tsp`, `audit-log/capture-record.ts`, the log structure, the [policy file document](../../../spec/policy-file.md) (T01) | `bun run contracts`. The interface tests of the lines and of the policy file. A new test: the list of products in the code is the list of the contract. |

The sign-in window (M12, T26) has its own decisions:

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | A test site cannot act as a host of Google. Thus the specification of T26 is a test in Electron, with a test product whose sign-in host is a second local server. The acceptance tests are two manual scenarios of G2: the sign-in, and the sign-in after a restart. | `test/interface/sign-in-window.electron-test.ts` (T26). `claude-capture.feature` has the manual scenarios. | `bun run test:electron`. The live run (G2). |
| Observability | The event log gets no line: the app records no sign-in. A development build writes a console line when it opens a sign-in window. It also writes one when it refuses a window or stops a navigation, as today. Each message has the host only. | — | The tests of T26 read these messages. |
| Architecture | No new rule. `SignInWindow` is in `shell/`, and gets the sign-in hosts from the page. Thus no file outside a product folder names a host (rule 2). | [.dependency-cruiser.json](../../../../.dependency-cruiser.json), with no change | `bun run boundaries` |
| Interface | No change. A sign-in window gives no line, and the policy file has no value for it. | — | — |

## Work

The [tickets](#appendix-tickets) are the work. Each ticket starts with its acceptance test, and then has its TDD steps. `bun run check` passes after each ticket. The manager gives one ticket to one worker and reviews the result. The manager writes no code: a worker does P0 and each ticket. At most four workers work at the same time ([AGENTS.md](../../../../AGENTS.md)).

**The owner does the steps G1 to G3.** An agent never signs in to an account, and never starts the app with a real account.

| Step | Outcome | Who | Needs |
|---|---|---|---|
| G1 | The owner signs in to Claude in the app of today, and records a traffic sample | Owner | — |
| P0 | The feature files exist, each new scenario with `@wip` | Worker | — |
| T01 | The lines name the web app, with format version 2 | Worker | P0 |
| T02 | The development settings name each AI product | Worker | T01 |
| T03 | The facts of ChatGPT are in its product folder | Worker | T02 |
| T04 | A window shows one of its pages | Worker | T03 |
| T05 | All pages write to one event log | Worker | T04 |
| T06 | The fixtures of Claude have fake values only | Worker | G1 |
| T07 | Claude is an AI product of a development build | Worker | T05, T06 |
| T08 | The app shows a bar with each AI product | Worker | T07 |
| T09 | The employee selects another AI product | Worker | T08 |
| T10 | The app starts with the product that the employee used last | Worker | T09 |
| T11 | The employee selects an AI product in the menu | Worker | T09 |
| T12 | The employee opens a second window | Worker | T10, T11 |
| T13 | A closed window stops only its own capture | Worker | T12 |
| T26 | The employee signs in with Google in a sign-in window | Worker | T13 |
| T14 | A prompt in Claude is recorded | Worker | T07 |
| T15 | The answer of Claude is recorded and linked to its prompt | Worker | T14 |
| T16 | The lines of Claude name the user | Worker | T14 |
| T17 | A stopped answer in Claude is recorded as not complete | Worker | T15 |
| T18 | A failed request to Claude is recorded as an error line | Worker | T14 |
| T19 | A request or an answer of Claude that the app cannot read is a gap | Worker | T15 |
| T20 | A tool call and the tool response in Claude are recorded | Worker | T15 |
| T21 | The thinking that the page of Claude shows is recorded | Worker | T15 |
| T22 | A file that goes to Claude is recorded | Worker | T14 |
| T23 | The files of a prompt in Claude are in an attachment line | Worker | T22 |
| G2 | The owner does the live run with a development build | Owner | T26, T16 to T23 |
| T24 | The documents tell what the app records in Claude | Worker, then owner | G2 |
| T25 | The packaged app offers Claude | Worker | T24 |
| G3 | The owner makes the release | Owner | T25 |

**The order.**

- **G1 comes first.** It needs no code, because the app of today can open another address. It tests the largest risk: that Claude does not work in the app. It also gives the facts of the traffic before the work on the reader starts.
- **T01 to T05 go one after the other.** T06 changes only test files, so it can run at the same time.
- **After T07, two lines of work run at the same time.** T08 to T13, and then T26, change `shell/` and the driver. T14 to T23 change `capture/claude/` and the test site of Claude.
- **T26 comes after T13.** A sign-in window must not change the rules of the windows with pages, and T13 is the last ticket that builds these rules. Until T26, a person signs in to Claude with the link in an email.
- **In each line, the tickets go one after the other.** Each ticket of T14 to T23 changes `claude-reader.ts`, so two of them at the same time give conflicts.
- **The owner can make a release from `main` at each time.** Until T25, it offers only ChatGPT. After T01, it writes format version 2, and the notes of the release say so.

## Risks

- **The sign-in of `claude.ai` in the app.** G1 came first for this risk. It showed that Claude loads in the app, that the link in an email works, and that the Google sign-in needs a new window (M12, T26). Until T26, a person signs in to Claude with the link in an email.
- **The Google sign-in window.** We did not see its addresses. If the window must show a page of `claude.ai` to end the sign-in, rule 13 stops that page, and the sign-in fails. The owner's check before T26 answers this. Google can also refuse a sign-in in the browser of an app. Only the manual scenario of G2 shows this. The Google sign-in can still fail after T26. Then the link in an email stays the way to sign in, and the team guide says so.
- **A window with no capture.** A sign-in window has no tap. Rule 13 keeps the AI product out of it: it shows only the sign-in hosts. The tests of T26 check that it does not show the host of the product.
- **The traffic of `claude.ai` has no contract.** It can change on each day. Then the app writes gap lines, and a person must change the reader and the fixtures. Each new product adds this work.
- **T03, T04 and T05 change the structure of the capture of ChatGPT.** They change no behavior for the employee. The scenarios of today must pass with no change. T05 changes two tests of `CaptureSession`, because the session no longer closes the event log.
- **A page in the background.** Chromium can slow the timers of a page that is not visible, or of a window behind another window. The capture reads the network, so it does not use these timers, but the page of the product can act differently. T04 tests it, and the live run checks a long answer in the background. If they show a problem, the page gets the web preference `backgroundThrottling` off.
- **Memory.** Each page is a set of Chromium processes, and each window has its own pages. A page starts only when the employee selects its product. The app has no limit for the number of windows.
- **The same product in two windows.** A sign-out in one window signs out the other. Each page has its own `SignedInRequests`, with its own limit of two open requests.
- **Two format versions in the log tool.** The log tool already has lines of format version 1 with `chatgpt`. Thus a query that counts ChatGPT must accept `chatgpt` and `chatgpt-webapp`. The log structure says so (T01).
- **A policy file with a model rule, during an update.** No such file is correct for version 0.2.0 and for the new app: version 0.2.0 refuses the new IDs, and the new app refuses `chatgpt`. An app that refuses the file keeps the last policy that it read. With no policy, it keeps the lines in the send buffer and sends none. The policy template of the team has no rules, so this applies only to a person who added a rule. A group that uses model rules must update each laptop before it changes the file. T01 writes this in the [policy file document](../../../spec/policy-file.md), in a new section "Product IDs and earlier versions of the app".
- **A go back to version 0.2.0.** The lines of format version 2 in the send buffer still go to OTEL. The sign-in of Claude stays in the data folder, and version 0.2.0 does not show it.
- **A value that the line contract does not have.** The traffic of Claude can need one, for example a kind of thinking. T06 shows this early. Then the manager and the owner decide: a value of today, or a change of the contract. After a release with format version 2, such a change can need format version 3. Thus G1 and T06 come before T01 when that is possible.
- **The next product and the policy file.** An app refuses a policy file with a model rule for a product that it does not know. Thus a rule for the next product stops the policy of each earlier app. The plan of the next product must decide this.
- **Three numbers have the name `formatVersion`:** the line, the policy file and the release list. Only the number of the line changes.
- **The product bar with no script.** The test of T08 can show that a click does not work this way. Then the bar gets a preload with one message, which adds a small surface. The manager changes rule 7 first.
- **More records.** A second product gives more lines to the team's log sink.

## Sources

Read on 10 December 2026.

- S1: Anthropic's help center, [Log in to your Claude account](https://support.claude.com/en/articles/13189465-log-in-to-your-claude-account).
- S2: The source of the unofficial Rust client [toast-api](https://docs.rs/crate/toast-api/0.1.9/source/src/api.rs).
- S3: The unofficial Python client [claude-webapi](https://pypi.org/project/claude-webapi/).
- S4: The unofficial JavaScript client [claude-unofficial-api](https://github.com/Explosion-Scratch/claude-unofficial-api).
- S5: Anthropic's API documents, [Streaming](https://platform.claude.com/docs/en/api/streaming).
- The types of Electron 45.5.0 in `node_modules/electron/electron.d.ts`.
- `gh release list` on 10 December 2026: the release `v0.2.0` is published. The repository does not record who installed it.
- The code, the tests and the plans of this repository, at commit `f8231f1`.
- G1: the sign-in check of the owner on 11 December 2026, with `main` at commit `9b2fd4d`. For version 9, also `shell/product-view.ts` at that commit.

## Changes since version 5

Version 6 is the result of a review of version 5 against the code and the other plans. Version 7 has the answers of the owner to version 6: the owner confirmed the details of M8, and legal, compliance and consent are outside of this plan (M11). Thus the rule about the notice and the step G0 are gone. Version 8 has the changes from the review of the pull request of step P0:

- T12 needs T10, because a new window shows the product that the employee selected last.
- `chatgpt-exchange.ts` has six general classes, and T03 deletes the file. `ownRequests` has the start of the API paths.
- T08, T11 and T13 name three facts of Electron. A link in the bar needs an address of its own, and the bar has a session of its own. The menu keeps Close Window, Reload and the zoom items, and uses `CommandOrControl`. A window does not stop its close at a quit.
- Two risks that said the same thing are one risk.
- Rule 10: a wrong name of an address setting stops the start, and the app checks the address of each product of the catalog. This came from the review of the pull request of T02.

Version 9 has the result of the sign-in check of G1, and the decision M12:

- The Google sign-in of Claude asks for a new window, and the app refuses each new window. Thus the owner decided M12: the app allows a sign-in window.
- Rule 13 is new, and rule 8 names it. `SignInWindow` is a new part.
- T26 is a new ticket, after T13. G2 needs it, and has two more manual scenarios.
- T06 takes the sign-in hosts of Claude from the console lines of G1. T24 tells the two ways to sign in to Claude.
- One point is open: the addresses of the Google sign-in window. The owner's check before T26 closes it.
- From the review of the pull request of version 9:
  - A sign-in window does not open a stopped address in the default browser, because the address can have a one-time code.
  - The check before T26 also reads the console line, which has the first host of the window.
  - The sign-in hosts of Claude get `accounts.youtube.com` with `accounts.google.com`.
  - T26 names the presentation, the permission rule, more than one sign-in window, and a `beforeunload` listener.
  - G2 checks the sign-in after a restart.

The changes of version 6:

Mistakes that version 6 corrects:

- **The order of the last steps.** The live run needed a packaged app that offers Claude, before the ticket that lets a packaged app offer Claude. Now the live run uses a development build (G2). Then T25 comes, and then the release (G3).
- **The gap line of the send buffer.** Only the `refused-by-otel` gap line has a fixed product. The `log-full` gap line already has the product of the lost line. The change is now in T01, and the ticket "Each line names its AI product, also a gap line for lost lines" is gone.
- **`LUCIDIO_PRODUCT_URL` in other places.** The test of the single-instance lock, the install check and the README also use this setting. T02 changes each place.
- **A quit and gap lines.** A quit gives no gap line for the stop. It can still give a `capture-stopped` gap line for a file that no prompt used.
- **A closed window.** The app must end the capture of a window before it closes the pages of the window.
- **The window in front.** It is the window that had the focus last. The tests start the app in the background, where no window has the focus.
- **Shared code.** `bun run duplication` fails on a copy. Thus shared code goes to `capture/` at its second use, not at its third.
- **The release.** `bun run release:mac` does not exist yet. The release follows the owner's steps of an internal release.
- **The dependency rules** apply to `src/` only, because tests import the folder of ChatGPT.
- **A product that a program does not know.** The JSON Schema of a release has only the products of that release. The contract now tells how a program checks a line of a later release.
- **Small facts.** `chatgpt-exchange.ts` has six general classes and one interface. The policy samples that change are those with a model rule. T05 changes two tests of today.

What is simpler:

- **One description of the work.** The section with the scenarios and the table of 13 work items are gone. The tickets have each scenario, and one table in [Work](#work) has the order.
- **25 tickets, not 27.** "Claude is an AI product of a development build" and its first reader are one ticket.
- **The sign-in check and the traffic sample come first.** The owner does them with the app of today. Thus the largest risk has its test before the work, and the facts of Claude are in the plan before the reader work starts.
- **16 rules became 12.** The contract has its own short section.
- **The tickets of the reader of Claude go one after the other.**

## Appendix: Tickets

Each ticket gives one outcome. The table in [Work](#work) has the order, the owner of each step and what each step needs.

### How to do a ticket

Each ticket follows the [coding principles](../../../engineering-guidelines/coding-principles.md), in three steps:

1. **Write the acceptance test first.** Each ticket starts with one or more Given-When-Then scenarios. Remove the tag `@wip` from the scenario, and write the step code. Run the test. It must fail, and for the reason that the ticket gives.
2. **Then do TDD, one row of the table at a time.** Write the test of the row, and see it fail (red). Make the smallest change that makes it pass (green). Then make the code simple again, with the tests green (refactor).
3. **Finish.** Run the acceptance test and `bun run check`. The two must pass.

These rules apply to each ticket:

- **A ticket with no outcome for the employee** changes only the structure. Its scenario is a specification. Write it as a test of Node.js or of Electron, with the title of the scenario in the name of the test. `test/acceptance/single-instance-lock.electron-test.ts` is an example.
- **The test levels** are those of the coding principles: unit in `test/unit/`, interface in `test/interface/`, integration in `test/integration/`. "Electron" means a file `*.electron-test.ts`. "New" means that the test file does not exist today.
- **A guard** is a test that passes at once, because an earlier ticket gave the behavior. See each guard fail one time: make a wrong change in the code, run the test, and remove the change.
- **A "driver" row** changes only test code: the driver or a test site. The acceptance test of the ticket uses it.
- **Step words.** A step that names a product has the words of the step of today, with the name of the product in the place of "the AI product". Write one step definition with a parameter for the product. Do not write a second step for the same check.
- **A ticket that is too large.** Divide it between two rows of its table. Each part starts with its own scenario or specification, and `bun run check` passes after each part.
- **A changed constraint.** If a ticket needs another rule, contract or scenario, the manager changes this plan first.

### The first step, and the steps of the owner

**P0 · The feature files.** A worker writes `product-switch.feature`, `app-windows.feature` and `claude-capture.feature`, with the scenarios of this appendix and with the tag `@wip`. The worker also adds the new scenario of T01 to `browser-capture.feature`. The scenarios of T14 to T23 come into `claude-capture.feature` after T06, with their final words. The worker adds this plan and the three new files to the component map, and adds one line for this extra step to the checklist. P0 has no red test, because it writes the tests. `bun run check` must pass.

**G1 · The sign-in check and the traffic sample of Claude.** The owner does G1 with the app of today, so G1 needs no ticket. The app of today can open another address, and its traffic recorder replaces each token, each email and each ID in a body. The owner uses the test account of M7, and test prompts and test files only.

```gherkin
  @manual @wip
  Scenario: The owner signs in to Claude in the Lucidio app with Google
    Given the owner started a development build with the address of Claude, with the capture off
    When the owner signs in to the test account of Claude with Google
    And the owner restarts the app
    Then Claude shows that the owner is signed in

  @manual @wip
  Scenario: The owner signs in to Claude with the link in an email
    Given the owner started a development build with the address of Claude, with the capture off
    When the owner asks Claude for the sign-in email
    And the owner opens the link in the default browser, and types the code in the app
    Then Claude shows that the owner is signed in

  @manual @wip
  Scenario: The owner records a traffic sample of Claude
    Given the owner is signed in to the test account of Claude
    And the owner started a development build with the address of Claude, with the traffic recorder on
    When the owner does each step of the sample list
    Then the traffic file has the requests of each step
    And the traffic file has no token, no cookie and no email of a real person
```

The commands, in the folder of the repository. The data folder is new, so the check does not change the data of the installed app. The address setting of ChatGPT gives the address of Claude, so the app opens Claude in the place of ChatGPT. A build from before T02 has the setting `LUCIDIO_PRODUCT_URL` in its place:

```bash
LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP=https://claude.ai/ LUCIDIO_CAPTURE=off LUCIDIO_DATA_DIR="$HOME/lucidio-claude-check" bun run app
```

```bash
LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP=https://claude.ai/ LUCIDIO_TRAFFIC_RECORD="$HOME/lucidio-claude-check/traffic" LUCIDIO_DATA_DIR="$HOME/lucidio-claude-check" bun run app
```

The sample list:

1. The page loads, with the owner signed in.
2. A prompt and its complete answer, in a new conversation.
3. A second prompt in the same conversation.
4. A prompt with another model.
5. An answer that the owner stops.
6. A prompt that makes Claude search the web.
7. A prompt with the thinking on.
8. A prompt with a CSV file, and a prompt with an image.
9. A prompt while the network is off.
10. The sign-out.

Rules for G1:

- The owner signs in before the recording starts. The sign-in of Claude is on the host of the product, and the recorder of today has no rule for these requests.
- If a sign-in scenario fails, the owner copies the lines of the console. They show each address that the app refused. If the app refused an address or a new window, the manager adds a ticket for it, and the work goes on. If Claude refuses the app, the work on Claude stops, and the manager writes the result in this plan. T01 to T05 can still go on, because the next web app needs them.
- The owner gives the traffic file only to the worker of T06, and deletes it after T06.

**The result of the sign-in scenarios.** The owner did them on 11 December 2026. The first failed because of the app, and the second passed: see [The Claude web app: what we know](#the-claude-web-app-what-we-know). G2 has a new scenario for the Google sign-in, after T26.

**G2 · The live run.** The owner starts a development build that offers ChatGPT and Claude, and does these scenarios by hand. In Claude, the owner uses the test account of M7. If a scenario fails, the manager writes a ticket for the cause. The owner also gives each gap line of the run to the manager: a gap line shows a request that the reader does not read.

```bash
LUCIDIO_PRODUCTS=chatgpt-webapp,claude-webapp bun run app
```

```gherkin
  @manual @wip
  Scenario: The owner signs in to Claude with Google in a sign-in window
    Given the owner started a development build that offers ChatGPT and Claude
    And Claude shows that the owner is signed out
    When the owner presses "Continue with Google" in Claude
    And the owner signs in to the test account in the window that opens
    Then the window closes
    And Claude shows that the owner is signed in

  @manual @wip
  Scenario: The sign-in to Claude stays after a restart
    Given the owner signed in to Claude with Google in a sign-in window
    When the owner restarts the app
    Then Claude shows that the owner is signed in

  @manual @wip
  Scenario: The log sink gets the lines of the two AI products
    Given the owner is signed in to ChatGPT in one window and to Claude in a second window
    When the owner does each step of the sample list in Claude
    And the owner sends the prompt "Hello" in ChatGPT
    Then the log sink gets the lines of each step, with the product "claude-webapp"
    And the log sink gets a prompt line and a response line with the product "chatgpt-webapp"

  @manual @wip
  Scenario: A long answer is recorded while the owner uses the other AI product
    Given the owner sent a prompt for a long answer in ChatGPT
    When the owner selects Claude in the same window before the answer ends, and waits
    Then the log sink gets the response line of ChatGPT with the complete text

  @manual @wip
  Scenario: Two windows with the same AI product record a prompt one time
    Given two windows show ChatGPT
    When the owner sends the prompt "Hello" in the second window
    Then the log sink gets one prompt line with the text "Hello"
```

**G3 · The release.** The owner follows the [owner's steps](../../../../release/owner-steps.md) of an internal release. Those steps let an agent do the build and write the notes. The owner does this scenario by hand before the team gets the link of the release:

```gherkin
  @macos @manual @wip
  Scenario: The installed app offers the two AI products
    Given the owner installed the package of the release on the owner's Mac
    When the owner sends the prompt "Hello" in ChatGPT and in Claude
    Then the log sink gets a prompt line for each AI product, with format version 2
```

### The contract and the structure

#### T01 · The lines name the web app, with format version 2

**Outcome.** Each line has the product `chatgpt-webapp` and `formatVersion` 2. A model rule names `chatgpt-webapp`. The app refuses a model rule with `chatgpt`. See [The contract](#the-contract).

**Acceptance test first.** One new scenario in `browser-capture.feature`, and two changes in `policy-and-otel.feature`:

```gherkin
  Scenario: A line names the web app of ChatGPT and format version 2
    Given the employee "alex@example.com" is signed in to the AI product
    When the employee sends the prompt "Hello"
    Then the prompt line has the product "chatgpt-webapp" and the format version 2
```

- In the scenario "The app sends each line to the company's OTEL…", the step about the attributes names the AI product `chatgpt-webapp`.
- The outline "The app keeps its policy when the new policy file is not correct" gets one more example: a model rule for the product `chatgpt`.

They fail first because a line has `chatgpt` and format version 1, and because the app accepts the model rule.

This ticket is one change, and it is the largest ticket. The line contract and the policy contract use the same `Product`, so `bun run check` cannot pass between its parts. Most of the change is the same two values in about 60 files.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Interface | `capture-record.test.ts`: the JSON Schema accepts `chatgpt-webapp` and `claude-webapp` with format version 2. It refuses `chatgpt`, and it refuses format version 1. | Change `capture-record.tsp`. Run `bun run contracts`. |
| 2 | Interface | The test of today "each JSON example of the log structure matches the JSON Schema" is red after row 1. | Change the log structure: format version 2, each example, and a section with the changes from format version 1. |
| 3 | Interface | `capture-record.test.ts`, new test: the list of products of the code is the list of the schema. | `audit-log/capture-record.ts` exports one list of products. |
| 4 | Unit | `chatgpt-reader.test.ts`: each line of the reader has `chatgpt-webapp` and format version 2. | `LineWriter`. The other tests and fixtures of the lines get the two new values. |
| 5 | Interface | `buffered-event-log.test.ts`: each gap line of the send buffer has format version 2. A `refused-by-otel` gap line has the product of the last line that OTEL refused. A line of format version 1 with `chatgpt` counts as `chatgpt-webapp`. When the app cannot read the product of the line, the gap line has the first product of the list. Guard, a test of today: a `log-full` gap line has the product of the last lost line. | `buffered-event-log.ts` reads the product of the refused line. Today it always writes `chatgpt` for it. |
| 6 | Interface | `policy-file.test.ts` and the policy samples: each sample with a model rule names `chatgpt-webapp`, in each folder of the samples. A new sample in `refused/` has a model rule with `chatgpt`. A policy file with `formatVersion` 2 stays refused (M10). | `policy-file-check.ts` uses the list of row 3. Change `policy-file.tsp` and the policy file document. The document gets a section "Product IDs and earlier versions of the app". |
| 7 | — | No test: a person reads the text. | The log structure tells that a query must accept `chatgpt` and `chatgpt-webapp`. The template of the release notes in `release/owner-steps.md` names the change: format version 2, and the value `chatgpt-webapp`. Thus a release from `main` after this ticket has correct notes. |
| 8 | Unit and integration | The tests of the policy and of the OTEL records get the new values. Guard: a line of format version 1 with `chatgpt` in the send buffer goes to OTEL as it is. Guard: a line of `claude-webapp` goes to OTEL with the attribute `lucidio.product` `claude-webapp`. | The values in the tests. `Policy` and the sender need no change. |

**Refactor.** `policy/` and `audit-log/` have no second list of products.

**Done when** the `formatVersion` of the policy file and of the release list did not change.

#### T02 · The development settings name each AI product

**Outcome.** A developer sets the address of each product, and the list of the products (rule 10). The earlier setting stops the start. The catalog exists, with ChatGPT.

**Specification first.** The user of these settings is a developer, so the two scenarios are a test in Electron: `test/acceptance/development-settings.electron-test.ts` (new). It starts the built app, as the test of the single-instance lock does.

```gherkin
  Scenario: The earlier address setting stops the start
    Given the development setting LUCIDIO_PRODUCT_URL has the address of a test site
    When a developer starts the Lucidio app
    Then the app does not start
    And the error message names the setting LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP

  Scenario: A product ID that the app does not know stops the start
    Given the development setting LUCIDIO_PRODUCTS has the value "chatgpt-webapp,other-webapp"
    When a developer starts the Lucidio app
    Then the app does not start
    And the error message names the setting LUCIDIO_PRODUCTS
```

They fail first because the app starts with `LUCIDIO_PRODUCT_URL`, and does not read `LUCIDIO_PRODUCTS`.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Architecture | Add the two rules of [the four constraints](#the-four-constraints) to `.dependency-cruiser.json`, for the files of `src/` only. `bun run boundaries` is red, because `shell/main.ts` imports `capture/chatgpt/`. | Row 4 makes it green. |
| 2 | Unit | `product-catalog.test.ts` (new): the catalog gives ChatGPT with the ID `chatgpt-webapp`, the name, the start page and its reader. Each ID is in the catalog one time. | `capture/web-product.ts`, `capture/chatgpt/chatgpt-product.ts` with `reader()`, and `shell/product-catalog.ts` |
| 3 | Unit | `launch-settings.test.ts`: the setting of a product gives its address. `LUCIDIO_PRODUCTS` gives the products in its order. An ID that the catalog does not have, an empty ID or the same ID two times stops the start. `LUCIDIO_PRODUCT_URL` stops the start, and the message names the new setting. A packaged app ignores each of these settings. | `LaunchSettings` |
| 4 | Driver | Each place that sets `LUCIDIO_PRODUCT_URL` today sets the new setting: the driver, `test/fixtures/app-process.ts`, and the development settings of the install check with their test. The driver also sets `LUCIDIO_PRODUCTS`. Its default is only ChatGPT. Thus the scenarios of today do not change when the app gets a second product. The driver does not give a setting of the shell of the developer to the app, if its name starts with `LUCIDIO_PRODUCT`. The install check starts the packaged app with the new settings also, to show that it ignores them. | `main.ts` takes the product from the catalog. Now row 1 and the scenarios of today are green. |
| 5 | — | No test: a person reads the text. | The README names the new settings, and not `LUCIDIO_PRODUCT_URL`. |

**Refactor.** `LaunchSettings` has no address of ChatGPT.

**Done when** each new dependency rule failed one time with a temporary import.

#### T03 · The facts of ChatGPT are in its product folder

**Outcome.** No change for the employee. The shell and the traffic recorder get each fact of a product from its declaration (rule 2).

**Specification first.** An integration test in Electron, `test/integration/product-facts.electron-test.ts` (new), with a test product in `test/fixtures/`. The test product has the ID `claude-webapp`, because the contract has no other ID.

```gherkin
  Scenario: The capture uses the facts that a product declares
    Given a test product with its own ID, API path, sign-in header names and own request path
    When the page of the test product sends a prompt
    And the reader of the test product asks for an own request
    Then each line has the ID of the test product
    And the own request has the sign-in headers of the test product

  Scenario: The traffic recorder uses the paths that a product declares
    Given a test product that names a path with no body
    When the page of the test product sends a request to that path, with the traffic recorder on
    Then the traffic file has no body for that request
```

It fails first because `LineWriter` always writes the ID of ChatGPT, and because `SignedInRequests` and `TrafficRecorder` have the values of ChatGPT in their code.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `line-writer.test.ts` (new): a `LineWriter` with the product `claude-webapp` writes it on each line. | Move the six general classes (`LineWriter` and five others) and the interface `Exchange` from `chatgpt-exchange.ts` to `capture/`. Delete `chatgpt-exchange.ts`: it has no other code. `ChatGptReader` gets its ID from `ChatGptProduct`. |
| 2 | Interface (Electron) | `signed-in-requests.electron-test.ts`: with another start of the API paths, other header names and another request path, the request has these headers. | `SignedInRequests` gets the values of `ownRequests`. |
| 3 | Unit | `traffic-recorder.test.ts`: the recorder drops the body of each path of `recordingRules`. It keeps the body of `/api/auth/session` for a product that does not name this path. | `TrafficRecorder` |
| 4 | Unit | `chatgpt-product.test.ts` (new): the declaration of ChatGPT has the values of today: the sign-in hosts, the partition `persist:chatgpt`, the start of the API paths `/backend-api/`, the subagent path, the sign-in headers and the path with no body. | `ChatGptProduct` gets these members. `main.ts` reads them. |

**Refactor.** `chatgpt-exchange.ts` is gone. Search `shell/` and `traffic-record/` for a host, a path or a header name of ChatGPT: there is none.

**Guard.** The scenarios of today pass with no change of their steps.

#### T04 · A window shows one of its pages

**Outcome.** No change for the employee. `VendorWindow` becomes `AppWindow`, `ProductView` and `ProductStorage`.

**Specification first.** An interface test in Electron, `test/interface/app-window.electron-test.ts` (new):

```gherkin
  Scenario: A window shows one page and hides the other
    Given a window with the pages of two AI products
    When the window shows the page of the second product
    Then the page of the second product is visible and fills the window
    And the page of the first product is not visible, and keeps its document

  Scenario: Two pages of one AI product use one storage
    Given two windows, each with a page of the same AI product
    When the first page gets a sign-in cookie
    Then the second page sends this cookie with its next request
    And each page has the permission rule of today
```

They fail first because the three classes do not exist, and a `VendorWindow` has one page.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Guard | The tests of `vendor-window.electron-test.ts` pass before this ticket. They move to `product-view.electron-test.ts`, and pass after it with the same expected results. | — |
| 2 | Interface (Electron) | `product-storage.electron-test.ts` (new): a product has one session for its partition, with the permission rule. Two pages get the same session. | `shell/product-storage.ts` |
| 3 | Interface (Electron) | `product-view.electron-test.ts`: a page loads its product, and keeps the navigation rule and the window rules, with the hosts of its product. | `shell/product-view.ts` |
| 4 | Interface (Electron) | `app-window.electron-test.ts`: the two scenarios. After a change of the size of the window, the visible page fills the window. A closed window closes each of its pages. A page that is not visible still gets a streamed answer. | `shell/app-window.ts` |

**Refactor.** `vendor-window.ts` and its harness are gone. `CaptureSession` gets a `ProductView`. `main.ts` uses the three classes, and the app still shows one window and one product.

#### T05 · All pages write to one event log

**Outcome.** No change for the employee. `AppCapture` has the parts that all pages share, and makes a `ProductSession` for each page (rule 6).

**Specification first.** An integration test in Electron, `test/integration/app-capture.electron-test.ts` (new):

```gherkin
  Scenario: Two pages write to one event log
    Given the app captures the pages of two test products
    When each page sends a prompt
    Then the event log has the lines of the two pages
    And each line has the product and the user of its page
    And no two lines have the same seq

  Scenario: The quit ends each capture, and then closes the event log one time
    Given the app captures the pages of two test products
    When the employee quits the app
    Then each reader gets one quit stop
    And the event log closes one time, after the last stop
```

They fail first because `AppCapture` and `ProductSession` do not exist, and each `CaptureSession` closes the event log.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Interface (Electron) | `capture-session.electron-test.ts`: the tests of today about the quit change. A session ends with one quit stop, and does not close the event log. | `CaptureSession` |
| 2 | Unit | `app-capture.test.ts` (new), with fake sessions and a fake event log: the quit ends each session, and then closes the log one time. A second quit does nothing. The app does not quit before the log is closed. | `shell/app-capture.ts` |
| 3 | Integration (Electron) | The two scenarios, with the real tap, two readers, the real policy and the real event log. | `shell/product-session.ts` |

**Refactor.** `main.ts` has no function for the capture.

**Guard.** The scenario "An answer that has not ended is recorded when the employee quits", and the test of the single-instance lock.

### Claude enters the catalog

#### T06 · The fixtures of Claude have fake values only

**Outcome.** `test/fixtures/claude/` has the samples of the traffic of Claude, and a README with the facts. They are the contract for the reader of Claude. T06 changes only test files, so it can run at the same time as T01 to T05.

**Specification first.** A unit test, `test/unit/claude-fixtures.test.ts` (new):

```gherkin
  Scenario: The samples of Claude have fake values only
    Given the files of the folder of the fixtures of Claude
    When the check reads each file
    Then each JSON file and each stream file has a correct form
    And each email is at "example.com" or "example.org"
    And no file has a request header, a cookie or a token
    And the README names each file, and the fact that it shows
```

It fails first because the folder does not exist.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | The specification. | The worker writes each sample from the recording of G1, with fake values. The README tells the facts: the sign-in hosts, the paths, the form of each request and of the answer stream, and the paths whose body the recorder must not keep. The sign-in hosts come from the console lines of G1: the recording has no Google sign-in, because the app refused its window. G1 shows only the first host of the Google sign-in. Thus, with `accounts.google.com`, the sign-in hosts also have `accounts.youtube.com`: Google goes there after 2-Step Verification, as the declaration of ChatGPT says. |
| 2 | Unit | `claude-fixtures.test.ts`: the loader gives each sample by its name, as the loader of the ChatGPT fixtures does. | `test/fixtures/claude/claude-fixtures.ts` |

**Done when** the owner deleted the recording. Then the manager does three things:

1. The manager replaces the facts C1 to C5 of this plan with the facts of the README.
2. The manager compares the facts with the line contract. If Claude needs a value that the contract does not have, the manager and the owner decide before a ticket uses it (see [Risks](#risks)).
3. The manager writes the final words of the scenarios of T14 to T23 into `claude-capture.feature`.

#### T07 · Claude is an AI product of a development build

**Outcome.** A development build can open Claude. A packaged app offers only ChatGPT (rule 3). The first reader of Claude reads no request: it tells in the event log that the app did not read an answer.

**Acceptance test first.** One scenario in `product-switch.feature`, and one in `claude-capture.feature`:

```gherkin
  Scenario: A development build with only Claude opens Claude
    Given the Lucidio app offers only Claude
    When the employee starts the Lucidio app
    Then the app shows the start page of Claude

  Scenario: A streamed answer of Claude to a request that the app does not know is recorded as a gap
    Given the Lucidio app offers only Claude
    When the page of Claude sends a request that the app does not know
    And Claude answers the request with a stream
    Then the event log has a gap line with the reason "unknown-request" and the product "claude-webapp"
```

They fail first because the catalog does not have `claude-webapp`, so the start stops.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `claude-product.test.ts` (new): the ID `claude-webapp`, the name, the start page `https://claude.ai/`, the partition `persist:claude`, no own requests, the availability `development`, and the sign-in hosts and the recording rules of the README of the fixtures. | `capture/claude/claude-product.ts` |
| 2 | Unit | `product-catalog.test.ts`: the catalog has ChatGPT and Claude, in this order. A packaged app gets only ChatGPT. With no setting, a development build gets only ChatGPT. With the traffic recorder and two offered products, the start stops (rule 10). | `WebProduct` gets `availability`. `shell/product-catalog.ts` and `LaunchSettings` |
| 3 | Unit | `claude-reader.test.ts` (new): the reader names each `POST` to the origin of Claude, with no body. A streamed answer to such a request gives one `unknown-request` gap line, with the endpoint and with no text of the body. An answer that does not stream gives no line. | `capture/claude/claude-reader.ts`, with the general class `UnknownRequest` |
| 4 | Unit | `claude-reader.test.ts`: a stop of the capture with the cause crash, detach or enable gives a `capture-stopped` gap line with `claude-webapp`. A quit gives no gap line for the stop. | `ClaudeReader` |
| 5 | Driver | A second test site acts as Claude, with a start page, a sign-in and a path that answers with a stream. It uses the server code of the first test site. The driver gives an address to each product. | `LaunchSettings` reads `LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP`. Until T08, the app shows the first product of the list. |

**Refactor.** The two readers share only the general classes of `capture/`. If the reader of Claude needs code that `ChatGptReader` has, for example for the stops, move that code to `capture/`. Do not copy it, and do not make a parent class.

### The product bar

#### T08 · The app shows a bar with each AI product

**Outcome.** A window has a bar with the names of the products. An app with one product has no bar (rule 7).

**Acceptance test first.** In `product-switch.feature`:

```gherkin
  Scenario: The app shows a bar with each AI product
    Given the Lucidio app offers ChatGPT and Claude
    When the employee starts the Lucidio app
    Then the product bar shows "ChatGPT" and "Claude"
    And the app shows the start page of ChatGPT

  Scenario: An app with one AI product shows no product bar
    Given the Lucidio app offers only ChatGPT
    When the employee starts the Lucidio app
    Then the app shows no product bar
```

The first scenario fails first because a window has no bar. The second scenario is a guard. This ticket tests the click first, in row 2, because the bar with no script is the largest risk of the bar.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `product-bar-page.test.ts` (new): the HTML has one link for each product, in the order of the catalog, and marks the selected product. It writes a name with `<` as text. It has no script and no address of the network. | `shell/product-bar-page.ts` |
| 2 | Interface (Electron) | `product-bar.electron-test.ts` (new): the bar loads its page with `javascript` off and with no preload, in a session of its own. This session is not the default session, and it is not on disk. It sends no request to the network, refuses each permission, opens no window and has no developer tools. A click on a link gives one selection with the ID of the product, and the page of the bar does not go to another address. A click with Cmd, and a click with the middle button, do the same, and open no window. After a selection, the bar marks the selected product. | `shell/product-bar.ts`. Each link has an address of its own, and not only a `#` part: Electron sends no `will-navigate` for a navigation inside the page. The bar stops the navigation in `will-navigate`, and the new window in the window-open handler. It loads its page again after each selection. If Electron cannot give the click with no script, stop. The manager changes rule 7 to a preload with one message first. |
| 3 | Interface (Electron) | `app-window.electron-test.ts`: with two products, the bar is at the top and the page is below it, also after a change of the size of the window. With one product, the window has no bar. | `AppWindow` |
| 4 | Driver | The driver reads the names in the bar. First, check that Playwright can read and click a page with `javascript` off. If it cannot, the driver reads the bar and sends the click through the main process. It finds the page of a product by its address. Thus each method of the driver that uses a page uses the page of a product, and not the bar. | `main.ts` gives the offered products to the window. |

#### T09 · The employee selects another AI product

**Outcome.** A click on a name in the bar shows that product. Each product has its own page, its own sign-in and its own capture (rules 4, 5 and 6).

**Acceptance test first.** Five scenarios in `product-switch.feature`. Each starts with `Given the Lucidio app offers ChatGPT and Claude`:

```gherkin
  Scenario: The employee selects another AI product
    Given the Lucidio app shows ChatGPT
    When the employee selects "Claude" in the product bar
    Then the app shows the start page of Claude

  Scenario: The app does not load a product before the employee selects it
    When the employee starts the Lucidio app
    Then Claude received no request

  Scenario: A product keeps its page while the employee uses another product
    Given the employee typed the draft "Hello" in ChatGPT
    And the employee selected "Claude" in the product bar
    When the employee selects "ChatGPT" in the product bar
    Then ChatGPT still shows the draft "Hello"

  Scenario: The sign-in of one product does not sign in the other
    Given the employee signed in to ChatGPT in the Lucidio app
    When the employee selects "Claude" in the product bar
    Then Claude shows that the employee is signed out

  Scenario: An answer that comes while the employee uses another product is recorded
    Given the employee sent the prompt "Write a story" in ChatGPT
    And the employee selected "Claude" in the product bar
    When ChatGPT answers "Once upon a time."
    Then the event log has a response line with the product "chatgpt-webapp" and the complete text "Once upon a time."
```

Four scenarios fail first because the window does nothing with a selection. The second scenario is a guard: it must still pass after this ticket.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `app-window-selection.test.ts` (new), with fake pages: the first selection of a product makes its session, attaches the capture and then loads the page. A later selection only shows the page. A window has one page for each product. | The selection in `AppWindow`. `AppCapture` makes the session. |
| 2 | Integration (Electron) | `app-capture.electron-test.ts`: a session that starts after the start of the app writes to the same event log. A page that is not visible still gives the events of its answer to its reader. | `ProductSession` |
| 3 | Interface (Electron) | `product-view.electron-test.ts`: a link from the page of one product to the host of another product opens in the default browser (rule 8). | `ProductView` |
| 4 | Driver | The driver selects a product in the bar. | — |

#### T10 · The app starts with the product that the employee used last

**Acceptance test first.** In `product-switch.feature`:

```gherkin
  Scenario: The app starts with the product that the employee used last
    Given the Lucidio app offers ChatGPT and Claude
    And the employee selected "Claude" in the product bar
    When the employee restarts the Lucidio app
    Then the Lucidio app shows Claude
```

It fails first because the app shows the first product that it offers after a restart.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Interface | `app-state.test.ts` (new), in a temporary folder: the state file keeps the last product, with the mode `0600`. The result is the first product that the app offers in three cases: no file, a file that is not correct, and an ID that the app does not offer. | `shell/app-state.ts` |
| 2 | Unit | `app-window-selection.test.ts`: each selection saves the product. A window starts with the saved product. | `AppWindow` and `AppState` |

#### T11 · The employee selects an AI product in the menu

**Acceptance test first.** In `product-switch.feature`:

```gherkin
  Scenario: The employee selects an AI product in the menu
    Given the Lucidio app offers ChatGPT and Claude
    And the Lucidio app shows ChatGPT
    When the employee selects "Claude" in the menu of the app
    Then the app shows the start page of Claude
```

It fails first because the menu has no item for a product.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `app-menu.test.ts` (new): the menu has one item for each offered product, with the shortcuts `CommandOrControl+1`, `CommandOrControl+2` and so on: Cmd on macOS, and Ctrl on Linux. The app sets no menu today, so it has the default menu of Electron. The new menu keeps Quit (Cmd+Q), Close Window (Cmd+W, the role `close`), the Edit items, Reload, the zoom items and the Window items. It has no item for developer tools. With one product, it has no product item. | `shell/app-menu.ts` |
| 2 | Unit | `app-windows.test.ts` (new), with fake windows: the window in front is the window that had the focus last. When no window had the focus, it is the newest window. The tests start the app in the background, so no window has the focus there. | `shell/app-windows.ts` |
| 3 | Interface (Electron) | `app-menu.electron-test.ts` (new): the app has this menu. A click on a product item selects the product in the window in front. | `AppMenu` and `AppWindows` |
| 4 | Driver | The driver selects a menu item. | — |

### More than one window

#### T12 · The employee opens a second window

**Outcome.** "New Window" opens a window with its own bar and its own pages (M8).

**Acceptance test first.** Three scenarios in `app-windows.feature`. Each starts with `Given the Lucidio app offers ChatGPT and Claude`:

```gherkin
  Scenario: Two windows show two AI products at the same time
    Given the Lucidio app shows ChatGPT
    And the employee opened a new window
    When the employee selects "Claude" in the product bar of the new window
    Then one window shows ChatGPT and the other window shows Claude

  Scenario: A new window uses the sign-in of its AI product
    Given the employee signed in to ChatGPT in the Lucidio app
    When the employee opens a new window
    Then ChatGPT in the new window shows that the employee is signed in

  Scenario: A prompt in one of two windows is recorded one time
    Given two windows show ChatGPT
    When the employee sends the prompt "Hello" in the second window
    Then the event log has one prompt line with the text "Hello"
```

They fail first because the menu has no "New Window".

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `app-menu.test.ts`: the menu has "New Window" with the shortcut `CommandOrControl+N`. With the traffic recorder on, it does not have this item (rule 10). | `AppMenu` |
| 2 | Unit | `app-windows.test.ts`, with fake windows: a new window shows the product that the employee selected last. It opens as the first window did, in the background or not. When the last window closes, `AppWindows` calls the quit function that `main.ts` gave. Thus a test does not quit the test run. | `AppWindows` |
| 3 | Interface (Electron) | `app-window.electron-test.ts`: the title of a window names its product. | `AppWindow` |
| 4 | Integration (Electron) | `app-capture.electron-test.ts`: two pages of the same product have two sessions. A prompt on one page gives its lines one time. | `AppCapture` |
| 5 | Driver | The driver opens a window with the menu item, finds each window, and tells two pages of the same product apart. | — |

#### T13 · A closed window stops only its own capture

**Outcome.** When a window closes, its readers write the lines that they hold. The app still records the other windows (rule 9).

**Acceptance test first.** Two scenarios in `app-windows.feature`, with the same first step. The steps read the event log while the app runs: the second window is still open.

```gherkin
  Scenario: An answer that has not ended is recorded when the employee closes its window
    Given two windows show ChatGPT
    And ChatGPT started to answer the prompt "Write a long story" in the first window
    And ChatGPT sent the first part "Once upon a time" in the first window
    When the employee closes the first window
    Then the response line has the text "Once upon a time" and is not complete
    And the event log has no gap line

  Scenario: The app records the other windows after the employee closes a window
    Given two windows show ChatGPT
    And the employee closed the first window
    When the employee sends the prompt "Hello" in the second window
    Then the event log has one prompt line with the text "Hello"
```

The first scenario fails first because a closed window is not a stop today: the reader writes its lines only at the quit. The second scenario is a guard.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Interface (Electron) | `app-window.electron-test.ts`: when the employee closes a window, the window goes out of view, its sessions end, and then its pages close. The window stops its close one time only, while its sessions still end. It does not stop the close after its sessions ended: in Electron, a window that stops its close also stops the quit of the app. `capture-session.electron-test.ts`: the session gives one quit stop to its reader, and no detach stop. The tap can still read the bodies from the page. Nothing starts the capture again. | `AppWindow` and `CaptureSession` |
| 2 | Unit | `app-capture.test.ts`: a closed window ends only the sessions of that window. The event log stays open. A later quit ends the other sessions, and closes the log one time. No session ends two times. A quit that starts while a window ends its capture waits for that window. | `AppCapture` |
| 3 | Integration (Electron) | `app-capture.electron-test.ts`: one of two windows closes while its page gets an answer. The response line that is not complete is in the log before the quit, and the other page is still recorded. | `AppWindows` tells `AppCapture`. |
| 4 | Integration (Electron) | `app-capture.electron-test.ts`: the employee quits with two windows open. The app ends. Each session ended one time, and the event log closed one time. | At a quit, `AppCapture` ends each session first. Then no window stops its close. |

**Guard.** The scenario "An answer that has not ended is recorded when the employee quits".

### The sign-in window

#### T26 · The employee signs in with Google in a sign-in window

**Outcome.** The employee signs in to Claude with Google in the app (M12). The Google sign-in opens in a small window of the app. Each other new window still opens in the default browser.

**Before T26 starts: the open point.** The app of today refuses the Google window, so we did not see its addresses. The owner does this check with the app of today:

1. The owner presses "Continue with Google" in Claude. The default browser opens the address of the Google window.
2. The owner copies the console line of the development build for this window: `Lucidio refused a new window for <host>, and sent the link to the default browser.` The line has the host only.
3. The owner reads the value of `redirect_uri` in the address of the default browser, and gives the manager only this value. The value has no token and no name of an account.

The console line tells where the window starts. Claude can ask for a window on `claude.ai` that then goes to Google, and the default browser shows only the last address. The value of `redirect_uri` tells where the window goes after the sign-in.

The start or the end can be an address of `claude.ai`, or of a host that is not a sign-in host. Then rule 13 refuses the window, or stops its last page. In this case the manager changes rule 13 or the sign-in hosts first. Else rule 13 stays.

**A fact of Electron.** Electron makes a `BrowserWindow` for a new window that the app allows. `AppWindow` is a `BaseWindow` with views. Thus the rows below name the presentation and the close of the sign-in window: they do not come from `AppWindow`.

**Specification first.** A test site cannot act as a host of Google. Thus the specification is an interface test in Electron, `test/interface/sign-in-window.electron-test.ts` (new). Its test product has a second local server as its sign-in host. The acceptance test is the manual scenario "The owner signs in to Claude with Google in a sign-in window" of G2. The scenario after it checks the sign-in after a restart.

```gherkin
  Scenario: A page signs in with a sign-in window
    Given a page of a test product, whose sign-in page is on a sign-in host
    When the page asks for a new window with its sign-in page
    And the sign-in page gives the result to the page, and closes its window
    Then the page shows that the employee is signed in
    And the app has no sign-in window

  Scenario: A sign-in window shows only the sign-in hosts
    Given a page of a test product with an open sign-in window
    When the sign-in window goes to an address of the AI product
    Then the sign-in window still shows the sign-in page
    And the default browser gets no address
```

They fail first because a page refuses each new window.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Interface (Electron) | The first scenario. The sign-in window uses the session of the product: a cookie that the sign-in page sets goes with the next request of the page. The sign-in page can send a message to the page that opened it. The window has no developer tools and no preload. The sign-in page gets no permission. The page of the product still has its clipboard writing after the sign-in window opens: the sign-in window does not change the permission rule of the session. A development build writes one console line for the window, with the host only. | `shell/sign-in-window.ts` (new). `ProductView` allows the window. |
| 2 | Interface (Electron) | The window opens with the presentation of the app: `hidden` in the tests in Electron, `background` with `LUCIDIO_WINDOW=background`, and `normal` in other cases. Thus a test shows no window and takes no focus. | `ProductView` gets the presentation, and gives it to the sign-in window. |
| 3 | Interface (Electron) | The second scenario. The address of the AI product has a code in the test, and the default browser gets no address. The same result for a navigation and for a redirect to a host that is not a sign-in host. A development build writes a console line with the host only. The app refuses a new window that the sign-in window asks for, and the default browser gets its link. The app attaches no debugger to the sign-in window. | `SignInWindow` |
| 4 | Interface (Electron) | A page with two open sign-in windows closes: the two windows close. When the window of a page starts to close, the sign-in windows of its pages close at once, before the capture of the pages ends (T13). | `ProductView` keeps the sign-in windows that it opened, and closes them. `AppWindow` tells its pages when it starts to close. |
| 5 | Interface (Electron) | The test sign-in page has a `beforeunload` listener. The sign-in window still closes, with no dialog. Thus it does not stop a quit: in Electron, a window that stops its close also stops the quit of the app. | `SignInWindow` stops the event `will-prevent-unload` of its page. |

**Refactor.** A page and a sign-in window use one class for the navigation rule, with the hosts as its input. Do not copy the rule.

**Guard.**

- `product-view.electron-test.ts`: the page still refuses a new window for a host that is not a sign-in host, and a new window for the host of the product. The default browser gets the link.
- `app-windows.test.ts` and `app-menu.electron-test.ts`: with a sign-in window in front, a product item of the menu changes the window with pages that had the focus last. The app quits when the last window with pages closes.
- The scenario "A new window uses the sign-in of its AI product".

### The reader of Claude

These rules apply to T14 to T23:

- The scenarios are in `claude-capture.feature`. Each starts with `Given the Lucidio app offers only Claude`.
- The scenarios are drafts until T06 is done. Then the manager writes their final words from the fixtures, before a worker starts.
- The tickets go one after the other, in their order. Each ticket changes `claude-reader.ts`.
- Each ticket adds its part of the chat to the test site of Claude, in the form of the fixtures (a driver row).
- Each ticket follows rule 11.

#### T14 · A prompt in Claude is recorded

```gherkin
  Scenario: A prompt in Claude is recorded
    Given the employee selected the model "claude-a" in Claude
    When the employee sends the prompt "Summarize the expense report" in Claude
    Then the event log has a prompt line with the product "claude-webapp"
    And the prompt line has the model "claude-a" and the text "Summarize the expense report"

  Scenario: A model rule for Claude applies to a prompt in Claude
    Given the policy permits only the model "claude-a" in Claude
    When the employee sends a prompt with the model "claude-b" in Claude
    Then the prompt line has the decision "would-block"

  Scenario: The capture does not change what Claude receives
    When the employee sends the prompt "Hello" in Claude with the capture on
    And the employee sends the prompt "Hello" in Claude with the capture off
    Then Claude received the same requests both times, apart from IDs and times
```

The first two scenarios fail first because the app writes an `unknown-request` gap line for the prompt request, and no prompt line. The third scenario is a guard.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `claude-prompt-request.test.ts` (new): the class reads each prompt request of the fixtures, and gives the text, the model, the conversation ID and the files. For a body with no text, it gives the cause. | A class with no state in `capture/claude/` (rule 12). |
| 2 | Unit | `claude-reader.test.ts`: the reader names the prompt request by the form of its path, with its body. It writes a prompt line with the time of the request, and with the conversation ID as the thread ID. | `ClaudeReader` |

#### T15 · The answer of Claude is recorded and linked to its prompt

```gherkin
  Scenario: The answer of Claude is recorded and linked to its prompt
    When the employee sends the prompt "Summarize the expense report" in Claude
    And Claude answers "Expenses rose by 4 percent."
    Then the event log has a prompt line and a response line, in this order
    And both lines have the same thread ID
    And the response line has the complete text "Expenses rose by 4 percent."
```

It fails first because the app writes no response line for Claude.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `claude-answer-stream.test.ts` (new): the class reads each answer stream of the fixtures, and gives the parts of the text and the end of the answer. | A class in `capture/claude/`, with the general `EventStreamParser`. |
| 2 | Unit | `claude-reader.test.ts`: at the end of the stream, the reader writes one response line with the complete text and the thread ID of its prompt. | `ClaudeReader`, with the general `Exchange`. |

#### T16 · The lines of Claude name the user

```gherkin
  Scenario: The lines of Claude name the user
    Given the employee "alex@example.org" is signed in to Claude
    When the employee sends the prompt "Hello" in Claude
    Then the prompt line names the user "alex@example.org"
```

It fails first because the lines of Claude have the user "unknown".

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `claude-reader.test.ts`: the reader reads the account email from the request that the README of the fixtures names. The next lines have this user. Before that request, and after a sign-out, the lines have "unknown". | `ClaudeReader` |

#### T17 · A stopped answer in Claude is recorded as not complete

```gherkin
  Scenario: A stopped answer in Claude is recorded as not complete
    Given Claude started to answer the prompt "Write a long story"
    And Claude sent the first part "Once upon a time"
    When the employee stops the answer
    Then the response line has the text "Once upon a time" and is not complete
    And the event log has an error line with the category "user-stopped"
```

It fails first because the reader writes a response line only at the end of a stream.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `claude-reader.test.ts`: the stop that the fixtures show gives a response line that is not complete, and then a `user-stopped` error line, with the same thread ID. A stop after the end of the answer gives no error line. | `ClaudeReader` |

#### T18 · A failed request to Claude is recorded as an error line

```gherkin
  Scenario Outline: A failed request to Claude is recorded as an error line
    When the employee sends a prompt in Claude, and Claude answers with <failure>
    Then the event log has an error line with the category "<category>"

    Examples:
      | failure             | category |
      | the status 401      | auth     |
      | a closed connection | network  |
```

It fails first because the reader writes no error line.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `claude-reader.test.ts`: a prompt request with an error status, and a prompt request whose connection closes, each give one error line with the endpoint and the category. | `ClaudeReader`, with the general `RequestFailure`. |

#### T19 · A request or an answer of Claude that the app cannot read is a gap

```gherkin
  Scenario: A prompt request of Claude that the app cannot read is recorded as a gap
    When the page of Claude sends a prompt request with no text
    Then the event log has a gap line with the reason "unreadable-request"
    And the event log has no prompt line

  Scenario: An answer of Claude that the app cannot read is recorded as a gap
    When Claude answers a prompt with a stream in a form that the app does not know
    Then the event log has a prompt line, and a gap line with the reason "unreadable-response"
```

They fail first because the reader ignores a body that it cannot read.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `claude-reader.test.ts`: the cause from the prompt request class gives an `unreadable-request` gap line with the cause as its message, and no prompt line. | `ClaudeReader`, with the general `RequestGap`. |
| 2 | Unit | `claude-answer-stream.test.ts` and `claude-reader.test.ts`: a stream with no part that the class knows gives an `unreadable-response` gap line, and no response line. | The answer stream class and `ClaudeReader`. |

#### T20 · A tool call and the tool response in Claude are recorded

```gherkin
  Scenario: A tool call and the tool response in Claude are recorded as separate lines
    When the employee sends a prompt in Claude that makes Claude search the web
    Then the event log has a prompt line, a tool-call line, a tool-response line and a response line, in this order
    And the tool-call line and the tool-response line name the same tool
```

It fails first because the reader writes no tool line.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `claude-answer-stream.test.ts`: the stream of the web search fixture gives the start of the tool, its name and its output. | The answer stream class. |
| 2 | Unit | `claude-reader.test.ts`: the reader writes the tool-call line and the tool-response line at the times of their events, with the thread ID of the prompt. | `ClaudeReader` |

#### T21 · The thinking that the page of Claude shows is recorded

```gherkin
  Scenario: The thinking that the page of Claude shows is recorded
    When Claude shows its thinking "I compare the two files." before the answer
    Then the event log has a thinking line with the text "I compare the two files."
```

It fails first because the reader writes no thinking line.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `claude-answer-stream.test.ts` and `claude-reader.test.ts`: the thinking of the fixture gives a thinking line, with a `kind` that the line contract has. The reader writes no thinking that the page does not show. | The answer stream class and `ClaudeReader`. |

#### T22 · A file that goes to Claude is recorded

```gherkin
  Scenario: A file that goes to Claude is recorded
    When the employee attaches the file "expenses.csv" of 2048 bytes in Claude
    Then the event log has a file-upload line with the name "expenses.csv" and the size 2048
```

It fails first because the reader names no upload request.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `claude-uploads.test.ts` (new): the upload requests of the fixtures give the file ID, the name, the size and the media type. The reader never reads the bytes of the file. | A class in `capture/claude/`, and `ClaudeReader`. |

#### T23 · The files of a prompt in Claude are in an attachment line

```gherkin
  Scenario: The files of a prompt in Claude are recorded in an attachment line
    Given the employee attached the file "expenses.csv" in Claude
    When the employee sends the prompt "Compare these files" in Claude
    Then the event log has a prompt line and an attachment line with the file "expenses.csv"
```

It fails first because the reader writes no attachment line.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `claude-reader.test.ts`: a prompt with files gives an attachment line after the prompt line, with the name and the file ID of each file. A prompt with no file gives no attachment line. | `ClaudeReader` |

### The documents and the release

#### T24 · The documents tell what the app records in Claude

**Outcome.** The log structure, the README and the team guide agree with the app. This ticket does not change the notice (M11).

**Specification first.** A test of the documents, in `test/interface/capture-record.test.ts`:

```gherkin
  Scenario: The log structure has an example line of each product
    Given the log structure and the products of the line contract
    When the check reads the JSON examples of the log structure
    Then each product has one example line or more
    And each example matches the JSON Schema
```

It fails first because the log structure has no example of `claude-webapp`.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Interface | The scenario. | The log structure gets the notes of Claude: its example lines, tool names, thread IDs and model IDs, and the differences from ChatGPT. |
| 2 | — | No test: a person reads these texts. | The README tells about the product bar and the windows. The team guide tells the two ways to sign in to Claude: with Google in the sign-in window, and with the link in an email. It also tells how to use the product bar and the windows (its parts 6 to 8). The owner approves the text. |

#### T25 · The packaged app offers Claude

**Specification first.** In `test/unit/product-catalog.test.ts`:

```gherkin
  Scenario: The packaged app offers ChatGPT and Claude
    Given the catalog of the release
    When a packaged app asks for its products
    Then the products are ChatGPT and Claude, in this order
```

It fails first because Claude has the availability `development`.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `product-catalog.test.ts` and `claude-product.test.ts`: the scenario. The test of T07 "a packaged app gets only ChatGPT" changes to this test. | `ClaudeProduct` has the availability `released`. |
| 2 | Guard | `bun run test:macos` on a Mac: the packaged app still passes its checks. | — |

**After T25**, the owner does G3. The version of the release follows the rule of the internal pre-MVP release.

# More than one AI product in the Lucidio app, and the Claude web app

Plan · Version 31 · Status updated 18 December 2026 through PR #231

Lucidio can record ChatGPT Web and Claude Web, in the packaged app and in development. The packaged app offers the two web products since T25. Both builds skip the two disabled Mac apps before discovery. This plan covers recording in Lucidio's browser. Blocking and desktop capture are future work.

## Current status

- **Windows.** The [title menu](title-bar-agent-switcher.md#which-destinations-appear) replaced the separate product row in PR #105. Since PR #111, development offers ChatGPT Web first and Claude Web second by default. The first window opens the last selected product if available. Opening the picker alone loads no other page.
- **Claude capture.** The fourth sample supplied the fixtures in T35 (#104), and the fifth sample in T41 (#112). The reader now ignores connector requests matching `POST /v1/toolbox/shttp/mcp/<one nonempty segment>` (T32, #107) and separates thinking parts with one line feed (T36, #110). It records a file that the page sends inside a prompt (T38, #114). The development traffic recorder reads binary Connect streams (T40, #108). The prompt line has a text that a person pastes (T42, #220). A stream that lists the messages of a conversation gives no gap line, and the reader also reads a binary Connect stream (T37, #224). The output of a command is in its tool-response line (T39, #225).
- **Remaining work.** The [live checks](#g2) of the owner after T36, T37, T38, T39 and T42 passed on 18 December 2026 (UTC). The documents (T24) are on `main` (#226). The packaged app offers Claude (T25, #228), and pull request 229 has the changes of its review. The next step is the release of the owner ([G3](#g3)). The samples of a resume are on `main` (T33, #231). The ChatGPT resume issue ([T34](#t34--an-answer-of-chatgpt-that-goes-on-after-a-broken-stream-is-recorded)) has its rules since version 31, and can start. It can also follow the release. See [Work](#work) for the full order. The [Lucidio board](https://github.com/users/tomer-mayara/projects/1/views/1) has the status of each ticket.
- **Engineering review.** The [tickets of the review of 16 December 2026](../engineering-review/tickets-2026-12-16.md) are ER01 to ER29. Version 28 puts the rules of the merged ER tickets into this plan. The [change history](#changes-since-version-5) lists them.
- **Before recording.** A local traffic file can contain personal information. Since ER01 (#117), the recorder leaves out the text of a file or a pasted text that the page of Claude sends inside a prompt. Since ER02 (#119), it removes the query and the fragment of each http, https, ws or wss address inside a body. Read the [recording precautions](#recording-precautions) before using the recorder.

The [decision log](#decisions) covers M1 to M12. The [change history](#changes-since-version-5) and the ticket reviews describe earlier builds.

## Contents

- [Current status](#current-status)
- [Recording precautions](#recording-precautions)
- [Outcomes](#outcomes)
- [Scope](#scope)
- [Decisions](#decisions)
- [Starting point before T01](#starting-point-before-t01)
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

1. **The employee selects the AI product.** With two web products, the title menu switches between pages. With one, Lucidio keeps the native title. Each product keeps its page, sign-in and conversation when the employee switches. Opening another window lets the employee see both products at once.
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
| Windows | The title menu, pinned shortcuts, application menu, multiple windows and a sign-in window (M12). | Tabs, a settings page and restoring all windows from the previous run. |
| Legal | — | Legal, compliance and consent, with the notice to the team. The owner does this work outside of this plan (M11). |

**Claude is not a product of the brief.** The [product brief](../../../brief/product-brief.md) names ChatGPT Enterprise and WRITER. Thus this plan is an extra step for the owner's team, as the [internal pre-MVP release](../internal-pre-mvp/internal-pre-mvp-release.md) is (M1). It closes no item of the [phase 1 checklist](../checklist.md).

## Decisions

The owner decided M1 to M11 on 10 December 2026 and M12 on 11 December after G1. The owner changed M7 on 12 December after the second traffic sample. On 16 December the owner revised M2, M5 and M6 for the title menu, web defaults and pause on Mac apps.

| # | Topic | Decision |
|---|---|---|
| M1 | The place of this work | An extra step for the owner's team, with personal Claude accounts. The brief does not change. |
| M2 | How the employee selects a product | The [title menu](title-bar-agent-switcher.md#tb01-switch-web-agents-from-the-window-title) replaces the separate row. The application menu keeps its shortcuts. |
| M3 | The storage of the pages | One storage partition for each product. |
| M4 | When a page loads | When the employee first selects its product. The app starts with the product that the employee used last. |
| M5 | The product IDs | The web products are `chatgpt-webapp` and `claude-webapp`. The launcher reserves `chatgpt-mac` and `claude-mac` for separate Mac apps. |
| M6 | Which products the app offers | A [development build](title-bar-agent-switcher.md#development-defaults) defaults to ChatGPT Web and Claude Web. A packaged build offers released web products only. Both entries in the [Mac catalog](../../../../src/lucidio-app/shell/mac-app-catalog.ts) are disabled. The policy file has no list of products. |
| M7 | The account for the traffic sample | The Claude account that the owner has in use, with test prompts and test files only. Until 12 December 2026, M7 was a new account for the test. The details are below the table. |
| M8 | More than one window | The employee can open more than one window, to use more than one AI product at the same time. The details are below the table. |
| M9 | The format version of the lines | `2`, because M5 changes a value that version 0.2.0 writes. |
| M10 | The format version of the policy file | It stays `1`. The app refuses a policy file with another version, and each person installs that file with `sudo`. |
| M11 | Legal, compliance and consent | Outside of this plan. The owner handles them. Thus this plan has no rule about the notice, and it does not change the [notice](../../../../release/notice.md), which names only ChatGPT today. |
| M12 | A sign-in in a new window | The app allows a sign-in window: a new window that the page of a product opens on a sign-in host of that product. The Google sign-in of Claude needs it. The app still refuses each other new window, and opens its link in the default browser. |

### Recording precautions

**M7 applies to the owner's Claude samples.** After the second sample included personal data, the owner allowed the existing account for the planned checks. Use only synthetic prompts, files and pasted text. A test conversation can still load account data.

**Review recommendation.** Use a test profile with synthetic data until checks show that the recorder omits inline file text and removes complete queries and fragments from URLs inside bodies. On 17 December 2026, ER01 (#117) and ER02 (#119) added these two rules to the recorder, with unit tests. Keep existing recordings private. The traffic recorder replaces normal capture, so the policy setting `records.text: false` does not protect these files.

The owner's handling rules apply to every sample.

- The recorder reads a body only of the paths that Claude lists (rule 15). The request with the account is not one of them.
- A recording can include names, device details, connector tools, file contents and URL parameters. Use invented values in fixtures and examples. Never copy recorded values into tests, documents, notes or reports.
- A recording stays on the owner's laptop. Only the worker of the fixtures reads it, where it is.
- The owner deletes a recording after the review of its fixtures.

**The details of M8.** The owner confirmed them:

- Each window has its own pages. The title menu appears when there is more than one web product.
- Two windows can show the same product. They use one sign-in.
- A closed window stops only the capture of its own pages. The app quits when the last window closes.
- The app starts with one window. The windows of the last run do not open again.
- The app has no limit for the number of windows.

## Starting point before T01

This table compares the original ChatGPT-only build with the work in this plan. It records the old identifiers, files and settings for reference. Use the [current rules](#rules) to configure a build.

| Place | Before T01 | Planned change |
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
| `traffic-record/` | The recorder keeps each body as text, and its rules replace values in a text. It keeps a response body only of JSON, of an event stream and of plain text. | The recorder writes a protobuf body as a tree, and a product can list its paths with a body (T28). |
| `shell/network-tap.ts` and `capture/network-event.ts` | The tap gives each body as text. Two different binary request bodies can give the same text. | A reader can ask for the bytes of the bodies (T27). |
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
| `signInHosts` | `auth.openai.com`, `accounts.google.com`, `accounts.youtube.com` | `accounts.google.com`, `accounts.youtube.com`. The owner signed in with Google with these hosts on 13 December 2026 (T26). | The page, the traffic recorder |
| `reader(…)` | A `ChatGptReader` | A `ClaudeReader` | The capture of a page |
| `ownRequests` (optional) | The start of the API paths (`/backend-api/`), the path of the subagent request, the path of the account check (`/backend-api/me`, ticket ER29) and the names of the sign-in headers | None | `SignedInRequests` |
| `recordingRules` | No body of `/api/auth/session` | A body only of the paths that Claude lists (rule 15) | The traffic recorder |
| `availability` | `released` | `released`, since T25 | The catalog (rule 3) |

The shell does the work with these values. No code outside a product folder asks "is this product Claude?".

Each reader has its own code for the traffic of its product. The readers share code only through the general classes of `capture/`, and they get no parent class. When the reader of Claude needs code that `ChatGptReader` has, the ticket moves that code to `capture/`. It does not copy the code, because `bun run duplication` fails on a copy.

### Windows, the product bar and pages

The [title menu](title-bar-agent-switcher.md#what-the-employee-sees)
opens over the page. Pinning adds shortcuts in the same row. Opening the
picker, pinning and unpinning preserve the page bounds.

- **A page** belongs to one web product in one window. It has its own debugger and uses the product’s storage partition.
- **The product bar** is the title menu. It is a page of Lucidio with no script and no preload, and it has a session of its own, in memory only (rule 7). Each link has an address of its own. Lucidio stops the navigation of each link, also a Cmd-click or a middle click, and acts on it. After each change, Lucidio loads the bar again with the new state, so the bar needs no message channel to the main process. A Web choice selects a page.
- **The menu** has "New Window" (Cmd+N). When a window has the bar, the View menu also has "Switch Agent…" and one item for each web product, with Cmd+1 to Cmd+9 for the first nine. These items act on the window in front: the window that had the focus last and that is still open. A window that closes is not the window in front (T13). The menu keeps the items that the employee used in the default menu of Electron: Quit, Close Window (Cmd+W), the Edit items, Reload, the zoom items and the Window items. It has no item for developer tools. After the quit starts, the menu items and the bar do nothing (ER15, #155). In the code, each shortcut is `CommandOrControl`: Cmd on macOS, and Ctrl on Linux, where CI runs the tests in Electron.
- **Each window** has its own pages and its own pin choice. Two windows can show the same product, as two tabs of a browser do: they share its sign-in. The title of a window names its web product. A new window starts with the last web product and the last pin choice that the employee selected.
- **A sign-in window (M12).** The Google sign-in of Claude asks for a new window. G1 showed that a sign-in in the default browser does not sign in the page in the app. Thus the app allows one kind of new window: a small window on a sign-in host of the product of the page. The window uses the storage of the product. It shows only the sign-in hosts, and it has no bar and no capture. Rule 13 has the details.
- **A window with one web product** keeps the native title and shows no bar (rule 7).

### Capture

```text
page of ChatGPT → NetworkTap → ChatGptReader ─┐
                                              ├→ policy check → event log → OTEL sender
page of Claude  → NetworkTap → ClaudeReader  ─┘
```

- Each page has its own tap and its own reader. A crash or a detach of one page stops and starts only the capture of that page.
- All readers write to one policy check and one event log, and take each `seq` from one counter. Thus "sort by `time`, and then by `seq`" still gives the order of the events.
- Each reader keeps its own user: the account that its page shows. An account response sets the user only when no newer account request of the page set the user before (ER06, #116). A line of delayed work names the user at the start of the work (ER07, #124).
- **A ChatGPT lookup at a change of account (ER07, #124).** A lookup that waits when the account of the page changes does not go. It gets one `not-available` gap line. A sign-out is always a change. The first account that a page shows is not a change.
- A page that is not visible keeps its capture. The employee can send a prompt in ChatGPT, go to Claude, and the app still records the answer of ChatGPT.
- When the employee closes a window, the app first ends the capture of its pages, as at quit, and then closes the pages. Each reader writes the lines that it holds, and no gap line for the stop. The event log stays open for the other windows. The window asks its pages for this end, and `AppCapture` ends the sessions of these pages (T13).
- **The chat of Claude is binary.** The page of Claude sends a prompt as a protobuf message. It gets the answer as protobuf messages in an event stream (see [the first traffic sample](#the-claude-web-app-what-we-know)). Thus a reader can ask the tap for the bytes of a body (rule 14). `capture/` gets two general classes, in one file. `ProtobufMessage` reads the fields of a message with no schema. `ProtobufFrame` reads a frame: 1 flag byte, 4 bytes of length, and a message. The reader of Claude reads a field by its number. The traffic recorder uses the same two classes (rule 15). Some frames have a compressed message. A class in `shell/` removes the compression, because `capture/` imports no module of Node.js. The traffic recorder gets this class, and the reader of Claude gets it later (T29, T15).

### The parts

The folders of `src/lucidio-app/` stay.

| Part | Class | What it does |
|---|---|---|
| `capture/` | `WebProduct` (new) | What each web app declares. |
| `capture/` | `LineWriter`, `Exchange` and the other general classes (moved from `capture/chatgpt/`) | `LineWriter` gets the product ID, and writes it on each line. |
| `capture/` | `ProtobufMessage` and `ProtobufFrame` (new) | `ProtobufMessage` reads the fields of a protobuf message from its bytes, with no schema. `ProtobufFrame` reads the flag and the message of a frame. The reader of Claude and the traffic recorder use them. |
| `capture/chatgpt/` | `ChatGptProduct` (new) | The declaration of ChatGPT. The reader does not change. |
| `capture/claude/` | `ClaudeProduct`, `ClaudeReader` (new) | The declaration and the reader of Claude. |
| `shell/` | `ProductCatalog` (new) | The list of the products, in the order of the bar. |
| `shell/` | `ProductStorage` (from `VendorWindow`) | The storage of one product: the session of its partition, with the permission rule. There is one for each product, because Electron keeps the permission rule on the session, and each page of a product uses that session. |
| `shell/` | `ProductView` (from `VendorWindow`) | One page. It has the navigation rule and the load. |
| `shell/` | `SignInWindow` (new) | A sign-in window of one page (rule 13). The page opens it, and closes it. It has the window rules for the sign-in hosts of the product, and no capture. |
| `shell/` | `NavigationRule` (new) | The navigation rule for a list of hosts. A page uses it with the host of its product and its sign-in hosts. A sign-in window uses it with the sign-in hosts only (T26). |
| `shell/` | `ScreenPresentation` (new) | How a new window shows: `normal`, `hidden` or `background`. A window with pages and a sign-in window use it (T26). |
| `shell/` | `AppWindow` (from `VendorWindow`) | One window. It has the bar at the top, and shows the page of the selected product below it. |
| `shell/` | `AppWindows` (new) | The windows of the app. It opens each window, and knows the window in front. It quits the app with a function that `main.ts` gives, when the last window closes. After the quit starts, it hides each window and opens no new window (`AppShutdown`, ER15, #155). |
| `shell/` | `ProductBar`, `ProductBarPage` (new) | The bar. `ProductBarPage` makes its HTML from the catalog, with no input or output. |
| `shell/` | `AppMenu` (new) | The menu of the app. |
| `shell/` | `AppState` (new) | A small file in the data folder with the product that the employee selected last. |
| `shell/` | `ProductSession` (new) | The capture of one page: its tap, its reader, its `SignedInRequests` if the product has own requests, and its `CaptureSession`. |
| `shell/` | `AppCapture` (new, from functions of `main.ts`) | The parts that all pages share: the seq counter, the policy, the event log and the sender. It makes the `ProductSession` of each page. It ends the sessions of a closed window. At quit, it ends each session, and then closes the event log one time. |
| `shell/` | `CaptureSession` (changed) | It keeps the capture of one page on, as today. It does not close the event log. |
| `shell/` | `SignedInRequests`, `LaunchSettings` (changed) | They get the values of the product. |
| `shell/` | `NetworkTap` (changed) | It gives the bytes of the bodies to a reader that asks for them (rule 14). |
| `shell/` | `ZlibMessageCompression` (new) | It removes the compression of the message of a frame: gzip, zstd or brotli (rule 15). It is the `MessageCompression` of `capture/protobuf-message.ts`. The traffic recorder gets it (T29), and the reader of Claude gets it from T15. |
| `traffic-record/` | `TrafficRecorder` (changed) | For a product that lists its paths with a body, it reads a body only of these paths. It writes a protobuf body as a tree (rule 15). |

### What is shared, and what each product has

| Topic | Shared by all products | For each product |
|---|---|---|
| Windows and pages | The window, the bar, the menu, the page rules, the sign-in window | The name, the start page, the sign-in hosts, the partition |
| Reading the traffic | The tap, the capture session | Which requests and bodies the reader names, and if it reads a body as text or as bytes |
| From traffic to lines | `LineWriter`, `Exchange`, the gap classes, `RequestFailure`, `EventStreamParser`, `ProtobufMessage`, `ProtobufFrame` | The reader: the form of the requests, the answer stream, the tools, the uploads and the account |
| The app's own requests | `SignedInRequests`: the queue and the limits | The paths and the header names, or none |
| Lines, policy and output | The line contract, the policy file, the event log, the sender | The product ID on each line and in each model rule. The notes of the product in the log structure. |
| Traffic recording | The recorder and the redaction | The paths with no body, or the paths with a body and the form of each body |
| Tests | The driver, and the steps that read the event log | The test site and the fixtures of the product |

### Room for later work

This plan builds none of this. It only keeps the place for it.

**Blocking.** Today the policy check runs on a line, after the event. A check in the path needs the facts of a request before the request goes. It connects at three places:

1. `ProductSession` gets one more part next to the tap. The part holds a request, on the same debugger. All products share it.
2. `WebProduct` gets one optional member. It names the requests to hold, reads a held request into facts, and tells how to refuse it. Rule 12 keeps the code that reads a request in a class with no state, so that this member can use it.
3. The product bar is the place for the message to the employee.

**Desktop capture.** The [Mac app action](title-bar-agent-switcher.md#3-launch-mac-apps-separately)
only opens or activates an app. A later desktop capture source would need
its own product ID, policy checks and event log records.

## Rules

1. **One web catalog.** `shell/product-catalog.ts` defines web products in display order. Only this file can import a product folder from outside `capture/` in `src/`. Product folders cannot import each other. Tests can import product folders.
2. **A product declares, and the shell acts.** A host, a path or a header name of a product is in its product folder, and nowhere else in `src/`. The product IDs are in the contract and in the one list of `capture-record.ts`.
3. **Web eligibility.** The packaged app offers released web products. Development builds offer the full web catalog by default (rule 10). Since T25, Claude Web is a released product. Both builds skip `disabled` Mac entries before discovery.
4. **One storage partition for each product.** Each page of a product, in each window, uses the partition of its product. Thus the windows share the sign-in of a product, and the sign-in of one product does not sign in another product. An employee who uses Google sign-in for the two products signs in to Google two times.
5. **Load a product on first selection in each window.** A window starts with the last selected product if the build still offers it. Otherwise it starts with the first product in the list. The page stays open until the window closes. A product that the employee never selects receives no request.
6. **One event log.** All pages use one event log, one seq counter and one policy. A page that is not visible keeps its capture.
7. **The product bar.** Show it when a window offers at least two web products. Omit it during traffic recording and in sign-in windows. The bar has an in-memory session, no script or preload, no network access or permissions and no developer tools. It cannot create windows. If its page stops, Lucidio reloads it. Product pages cannot open or change the bar.
8. **The window rules apply to each page.** Rule 15 of the [browser capture plan](../browser-capture/lucidio-app-browser-capture.md) applies to each page, with the hosts of its product. It has one exception: a sign-in window (rule 13). A link from the page of one product to another product opens in the default browser, as each other link does. From the start of the quit, or of the close of the window of the page, no link goes to the default browser (ER15, #155).
9. **A closed window, quit, and a new version.**
   - When the employee closes a window, the app first ends the capture of its pages, as at quit. Then it closes the pages. The event log stays open.
   - The app quits when the last window closes, as today.
   - At quit, the app ends the capture of each page, and then closes the event log one time. A quit waits for a window that still ends its capture. A quit with more than one window open ends the app: no window stops it.
   - The start of a new version ends the capture as a quit does. The new version opens one window.
   - A second app with the same data folder still stops, as today.
   - **The pages of a window that closes (ER15, #155).** From the start of the close, each page keeps its document: no navigation, no link to the default browser and no new load of the AI product. Its sign-in windows close.
   - **After the quit starts (ER15).** Each window hides, and no window opens. No command of the menu or of the bar acts. Each page keeps its document, as at the close of its window. The start of a new version does the same.
   - **The lookups of a window that closes (ER14, #209).** The owner's decision 8 of the [engineering review](../engineering-review/tickets-2026-12-16.md#owner-steps-and-decisions) applies. At the close, the lookups that run end and write their lines, and the lookups that wait are cancelled. This also applies at the quit. A lookup asked for after the close starts is refused with no line. Each lookup has a limit of 30 seconds, so a close or a quit can wait up to 30 seconds for a lookup.
10. **The development settings.** A packaged app ignores them, as today. A wrong value stops the start, as today.
    - When `LUCIDIO_PRODUCTS` is missing or empty, the app offers every web product in catalog order. A comma-separated list of IDs replaces the default in the given order. For example, `LUCIDIO_PRODUCTS=claude-webapp` offers only Claude.
    - `LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP` and `LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP` set another address for one product. The name has the ID in capital letters, with `_` for `-`. The tests use these settings for the test sites. An address that is not http or https stops the start, also for a product that the app does not offer. A name of this form with an ID that the catalog does not have also stops the start, for example `LUCIDIO_PRODUCT_URL_CHATGPT`. Thus a wrong name does not open the real AI product in the place of a test site.
    - A nonempty `LUCIDIO_PRODUCT_URL` stops startup. The error lists the current per-product settings so an obsolete test command cannot silently open a real site.
    - `LUCIDIO_CAPTURE=off` turns off the capture of each page.
    - `LUCIDIO_TRAFFIC_RECORD` requires capture on and exactly one product in `LUCIDIO_PRODUCTS`. Select the product whose site you intend to record. The app uses that product’s recording rules even if its URL changes. Recording replaces the event log and OTEL output. The menu omits New Window and the switcher.
11. **The reader of Claude follows the capture rules.** Rules 1 to 14 of the browser capture plan apply to it, as they apply to the reader of ChatGPT. It never reads the body of a sign-in request. A rule can be only about ChatGPT, or the traffic of Claude can make a rule impossible. Then the README of the Claude fixtures and the log structure tell the difference.
12. **The code that reads one request has no state.** Each product reads a prompt request in a class of its own. The class gets the request and gives the facts. ChatGPT has `ConversationRequest`. Claude gets the same kind of class.
13. **A sign-in window (M12).** The page of a product can ask for one kind of new window: a window for an http or https address on a sign-in host of its product. The app opens it as a sign-in window. The app refuses each other new window, as today, also a new window for the host of the product.
    - **Storage.** The window uses the storage of the product, with its permission rule. Thus a cookie that the sign-in sets is also a cookie of the page. The window has no developer tools, no preload and no bar.
    - **The options of the window.** The page can name options of the window when it asks for it. The app sets these options itself, after the options of the page: the window has a frame with a title bar. The employee can close, move, focus and minimize it. It shows in the taskbar and in Mission Control. It is not transparent, not modal and not always in front. The presentation of the app decides if the window shows, as for a window with pages. The page can still set the other options that Electron lets a page name, for example the size, the place and the title. The list of these options is from Electron 45.5.0: a person reads it again after an update of Electron.
    - **Addresses.** The window shows only the sign-in hosts of the product. It does not show the host of the product. The app stops each other navigation and each other redirect of the window, also a redirect of its first address. It does not open that address in the default browser: the address at the end of a sign-in can have a one-time code or a token. A development build writes a console line with the host only. The app refuses each new window that the sign-in window asks for, and opens its link in the default browser, as a page does. Such a link is for example the privacy text of the sign-in host.
    - **No capture.** The app attaches no debugger to the window, and writes no line for it. The window shows no AI product, so the app has nothing to record there. The traffic recorder does not record it.
    - **The end.** The window closes when its own page closes it, and when the employee closes it. A page can have more than one sign-in window. Each of them closes when the page closes, when the window of the page starts to close, and when the quit starts (ER15, #155). From then on, the page opens no sign-in window. It refuses the request, and it does not open the address in the default browser: the address of a sign-in can have the state of the sign-in. A development build writes a console line with the host only. A sign-in window never stops its close or a quit, also when its page has a `beforeunload` listener.
    - **Not a window with pages.** The rules 5, 9 and 10 are about windows with pages. A sign-in window is not one of them: the app does not count it as the last window, and a product item of the menu does not change it.
14. **A reader can ask for the bytes of a body (T27).** A reader names the bodies that it reads. It can also ask for them as bytes. Then the tap gives the exact bytes of the request body and of the response data, and no text. A reader that does not ask gets text, as today. Thus nothing changes for the reader of ChatGPT.
    - **The events.** For a reader that asks for bytes, the request event has `bytes` in the place of `body`. Each piece of the response comes in a new event, `bytes`, in the place of the `data` event. The `data` event does not change: it always has text.
    - **A request body with gzip.** For such a reader, the tap reads one request header, `Content-Encoding`. CDP gives the name of a header as the page wrote it. Thus the tap compares the name and the value with no regard to capital letters. When the value is `gzip`, the tap gives the bytes after it removes this encoding. A request with no such header, or with the value `identity`, has no encoding. The tap does this work because it is in `shell/`. `capture/` and `traffic-record/` have no input or output, and import no module of Node.js.
    - **A limit for gzip.** The bytes come from the page, and a small gzip body can become very large. Thus the tap uses the asynchronous `gunzip` of `node:zlib`, with a `maxOutputLength` of 16 MiB. The main process does not wait for it, and such a body cannot fill the memory.
    - **A body that the tap cannot give.** Three bodies are lost bodies: a body with another content encoding, a body with gzip that is not correct, and a body of more than 16 MiB after the tap removes gzip. The tap gives the `lost` event, as today.
    - The tap still gives no header, no cookie and no body of an HTTP error.
15. **The traffic recorder reads only the listed paths of Claude (T28).** A product can list its paths with a body. Then the recorder reads a body only of a request to one of these paths, on the host of the product. Each other request gets its lines with no body. Claude lists its paths. ChatGPT lists none, so the recorder reads ChatGPT as today.
    - **A listed path.** It can have `*` in the place of one part of the path, for an ID. It names the bodies that the recorder reads: the request body, the response body, or the two. It says if they are text or protobuf.
    - **Files.** Claude lists only the response body for the upload endpoint. It also sends some files inside a `PerformAction` request. Field `2.15.4` can contain the entire file text (F33). Claude lists `2.15.4` as a field that the recorder leaves out: the line has only its byte count, and a value that holds it has no text reading (ticket ER01, #117). History: in the review of 16 December 2026, a traffic file could contain this text. T38 concerns the missing metadata in the normal event log. It does not change recording.
    - **A text body** is recorded as today.
    - **A protobuf body** appears as a tree in `protobuf`. Each message has one key per field number. Without a schema, the recorder can interpret the same bytes as both text and a nested message. It checks both readings for detected tokens and IDs, and compares the bytes that each reading removes in a query or a fragment (ticket ER02, #119). It can keep both readings. If neither reading passes, or the value is neither text nor a message, it stores only the byte count. Text passes through the same redaction rules as a JSON string.
    - **Each form in a tree has one meaning.** A JSON number is a varint, a JSON string is a text, and an object with field numbers is a message. Each other form is an object with a key that is a word, for example `{ "bytes": 32 }`. A word is never a field number. Thus the test code of T06 can make the bytes of a message from a tree. T28 has the table of the forms.
    - **The forms of a protobuf body.** A request body is one message, or one frame: 1 flag byte, 4 bytes of length, and the message. A response is one message (`application/proto`), or an event stream in which each `data` is base64 of a frame. For a stream, `protobuf` is the list of the trees, in the order of the events. From T40, a response of the type `application/connect+proto` is a third form: its body is the bytes of the frames, one after the other. Its `protobuf` is the list of the trees, in the order of the frames. A frame that the recorder cannot read stays in its place in that list, as an event of a stream does. Bytes at the end of the body that are not a complete frame are the last item of the list. A response of JSON on a protobuf path is recorded as text, as today.
    - **A message or a frame.** No field has the number 0, so a correct message never starts with a byte from 0 to 7. A frame of the Connect protocol has a flag from 0 to 3, so it starts with such a byte. Thus the recorder reads a body as a message first. It reads the body as a frame only when the body is not a correct message.
    - **The flag of a frame.** In the Connect protocol, the flag is a set of bits. The first bit tells that the message is compressed. The second bit tells that the frame ends a response stream. Thus the flag 0 is a message, the flag 1 is a compressed message, and the flags 2 and 3 end a stream. The recorder reads the message of a frame with the flag 0 or 1. For each other flag, it writes only the flag and the size of the frame. The frame that ends a stream can have the trailers of the response, and a recording has no header.
    - **A compressed message (T29).** The second sample has frames with the flag 1 in each answer stream. The protocol names the compression of a stream in the header `Connect-Content-Encoding`, and the recorder gets no header. The protocol lists three compressions: `gzip`, `br` and `zstd`. Thus the recorder tries gzip, then zstd, then brotli, and uses the first that gives bytes with no error. Brotli is the last, because only the bytes of gzip and of zstd have a fixed start. Each frame has its own compression: the protocol keeps no state between two messages. Then the recorder reads the bytes as a message, as for a frame with the flag 0. The tree names the compression: `{ "compressed": "gzip", "message": … }`. Thus T30 can write a fixture with the same compression.
    - **Where the compression is removed.** `shell/` removes it, as it removes gzip from a request body (rule 14). `capture/` and `traffic-record/` import no module of Node.js. The recorder reads each event when the event is complete, and keeps the order of the events. Thus the code uses the synchronous functions of `node:zlib`, with a limit of 4 MiB for the message after the removal. With this limit, a small frame cannot fill the memory, and the main process waits only some milliseconds.
    - **An event of a stream that the recorder cannot read.** It stays in its place in the list, as `{ "unread": cause, "bytes": count }`. Examples are a frame that ends a stream, base64 that is not correct, and a frame whose message is not correct. For a compressed message, examples are bytes with none of the three compressions, and a message of more than 4 MiB. The other events of the stream stay in the recording.
    - **A body of one message or one frame that the recorder cannot read.** The line has the size of the body, and the cause in the field `unread`. It has no part of the body.
    - **A frame of a WebSocket.** A listed path names the bodies of a request. It names no WebSocket. Thus, for a product that lists its paths, the line of a frame has the size of the frame, and no part of its text. For a product that lists no path, the line of a frame is as today.
    - **Limits of redaction.** The rules can miss names and short tokens. An address with no origin, for example `/path?sig=…#part`, keeps its query and its fragment. The tap strips queries and fragments from the request address itself. See [recording precautions](#recording-precautions) and [the limits of today](../browser-capture/lucidio-app-browser-capture.md#item-12-the-traffic-recorder) in step 4 of item 12. History: in the review of 16 December 2026, a token placeholder could interrupt recognition of a URL in a body, and leave later parameters visible. A fragment removed in one protobuf reading could remain visible in the other. Ticket ER02 (#119) fixed the two.

## The contract

T01 makes these changes in one ticket.

- **The product IDs.** `product` has the values `chatgpt-webapp` and `claude-webapp`. The value `chatgpt` is gone from the line contract and from the model rules of the policy file. The app refuses a model rule with `chatgpt`, as it refuses a rule for a product that it does not know.
- **Format version 2 of the lines** (M9). The [log structure](../../../spec/log-structure.md) says that a format version that changes a meaning changes `formatVersion`. Format version 2 has the same fields and the same line types as version 1. It has two changes: the values of `product`, and the next point.
- **A product that a program does not know.** A later version of the app can add a value of `product`, with no new format version. The JSON Schema of a release has the products of that release. Thus a program that reads the log has two options. It checks a line with the schema of the release that wrote the line. Or it accepts a product that it does not know.
- **The policy file keeps its own `formatVersion` 1** (M10). The release list of the macOS release has a third `formatVersion`. It does not change.
- **Reading buffered lines.** Releases through 0.2.0 wrote format 1 with `chatgpt`. This checkout still reports package version 0.2.0 and writes format 2. Buffered lines keep their original `formatVersion` and `product` across an update. Read `formatVersion` inside the decoded OTEL body to choose the schema. See [policy compatibility](../../../spec/policy-file.md#product-ids-and-earlier-versions-of-the-app) before an upgrade or rollback.
- **A gap line of the send buffer** (`log-full` and `refused-by-otel`) has the product of the last line that it counts. When the app lost lines of two products, the gap line names only one of them. A line of format version 1 with `chatgpt` counts as `chatgpt-webapp`. When the app cannot read the product of a line, the gap line has the first product of the list.

## The Claude web app: what we know

These facts came from documents and from programs of other people, read on 10 December 2026. The owner did G1 on 11 December 2026. Its results are below the table: the sign-in check, and the first traffic sample. The fixtures of T06 are now the source of the facts of the traffic: see "The result of T06" in this section.

| # | Fact | Source | Status |
|---|---|---|---|
| C1 | The sign-in of `claude.ai` is Google sign-in or a link in an email. When a person opens the link on another device, the page gives a code, and the person types it where the sign-in started. | Anthropic's help center (S1) | G1: the link in an email works in the app. The Google sign-in asks for a new window, which the app of today refuses. |
| C2 | Programs of other people send a prompt to a path of the form `organizations/<organization ID>/chat_conversations/<conversation ID>/completion`, and ask for an event stream. | An unofficial client (S2) | Old. The first sample has no such request: the chat uses RPC paths (F2). |
| C3 | The sign-in is a session cookie. The organization ID is in the path, and in a cookie. | An unofficial client (S3) | The first sample has the organization ID in paths. It does not show the sign-in: the tap drops each cookie. |
| C4 | One project says that Claude refuses traffic to this API that does not come from a browser. | An unofficial client (S4) | G1: Claude did not refuse the app's browser. The owner signed in, and did the ten steps of the sample in the app. |
| C5 | We found no source for the form of the answer stream of the web app. Anthropic's public API sends named events (S5). The web app can be different. | — | An event stream in which each event is base64 of a frame with a protobuf message (F3). The fixtures of T06 have the messages. |

What these facts change in the design:

- **IDs in the path (C3).** Some requests of Claude have the organization ID in the path, for example the upload (F8). The reader names such a request by the form of its path. The prompt and the answer have fixed paths (F2, F3).
- **A cookie sign-in (C3).** The tap already drops each header and each cookie. The first reader of Claude sends no request of its own.
- **The sign-in is on the host of the product (C1).** ChatGPT signs in on other hosts. For Claude, the reader names no sign-in request.
- **The link in the email (C1)** opens in the default browser, not in the app. The person then types the code in the app.
- **A sign-in in a new window, or on a host that we do not know.** The window rules refuse a new window, and send an address of a host that they do not know to the default browser. Then the sign-in fails because of the app, not because of Claude. G1 tells the two causes apart: the console of a development build shows each address that the app refused. G1 showed the first case for the Google sign-in.

**The result of the sign-in check (G1), 11 December 2026.** The owner used a development build of `main`, with the address of Claude and with the capture off.

- **Claude loads in the app.** Claude did not refuse the app's browser for the start page or for the sign-in.
- **The link in an email works,** as C1 says. The link opens in the default browser and gives a code. The owner types the code in the app.
- **The Google sign-in fails because of the app.** "Continue with Google" asks for a new window. The app refused the window, and the default browser opened its address. Then the page of Claude showed an error for the sign-in. M12 and T26 are the answer.
- **We did not see the addresses of the Google window,** because the app refused it. This was the open point of T26. The owner's check of 13 December 2026 closed it. Then the owner signed in with Google in a sign-in window: see T26.
- **The sign-in with the link in an email stays after a restart.** The owner checked it on 11 December 2026, after a quit with Cmd+Q. The sign-in was in the partition of ChatGPT, because the app opened Claude in the place of ChatGPT. One time before, the app started with no sign-in, and we do not know the cause. G2 checks the restart again, with the partition `persist:claude`.

**The first traffic sample (G1), 11 December 2026.** The owner recorded the ten steps of the sample list. T06 read the recording and stopped at its first step. It wrote no fixture, and no value of the recording. The recording gives no fixture, for two causes:

1. **The account was not the test account of M7.** It was an account in use, with data of a person. The recorder cannot find a name in a text (item 12 of the browser capture plan, decision 4). Thus the file had names in plain text. The owner deletes the recording.
2. **The chat of Claude is binary, and the recorder of today is for text.** Its rule for a long string of letters and digits also finds base64, so it replaced most events of each answer stream. It replaced values in the text of a protobuf body, so the body no longer parsed. It did not read a body with gzip. It kept no response with the media type `application/proto`. A second recording with the same recorder has the same result. Thus T27 and T28 change the tap and the recorder, and then the owner records the second sample (G1b).

The worker of T06 reported the forms below. They have no value of the recording. T06 checked them with the second sample: see "The result of T06" below. A number such as `2.3` is a path of field numbers in a protobuf message: field 3 in the message of field 2. We have no schema, so a field has a number and no name.

| # | Fact of the first sample |
|---|---|
| F1 | **Hosts.** The page and its API are on `claude.ai`. The static files come from `assets-proxy.anthropic.com` and `s-cdn.anthropic.com`. An upload goes to `claude.ai`, not to a storage host. |
| F2 | **The chat is an RPC service** on `claude.ai`. `POST /claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/PerformAction` makes each change of a conversation: a prompt, a stop, and the settings of a draft. Its request body is one protobuf message, with gzip when it is large. Its response has the media type `application/proto`. |
| F3 | **The answers come in a stream.** `POST …ConversationService/StreamTimeline` has a frame as its request body: 1 flag byte, 4 bytes of length, and a protobuf message with the conversation ID. Its response is an event stream with only `data` lines. Each `data` is base64 of a frame. One stream stays open for the next prompts of the conversation, and the page aborts it later. |
| F4 | **A prompt** is the action of field 2 of `PerformAction`. `2.3` is the text. `2.1` and `2.2` are the IDs of the prompt message and of the answer message: the page makes them. `2.4` has each file: its ID, its name and its media type. `2.7.2` is the model, only in the first prompt of a new conversation. `1.2` is the conversation ID. |
| F5 | **A stop** is the action of field 3 of `PerformAction`, with the ID of the answer message. |
| F6 | **The model of a later prompt** is not in its request. When the person selects another model, the page sends `PATCH /api/organizations/<organization ID>/model_selector_state/chat`, with the model in a JSON body. |
| F7 | **The account** is in the JSON response of `GET /edge-api/bootstrap/<organization ID>/app_start`: `account.email_address` and `account.uuid`. The same response has the name of the account. After a sign-out, `GET /edge-api/bootstrap` has `account: null`. |
| F8 | **An upload** is `POST /api/<organization ID>/upload`, as `multipart/form-data`. Its JSON response has `file_uuid`, `file_name`, `size_bytes` and `media_type`. Then the action of field 15 of `PerformAction` attaches the file to the draft, and the prompt names the file in `2.4`. |
| F9 | **With the network off,** the prompt request and the stream request fail with `net::ERR_INTERNET_DISCONNECTED`. The page sends the same prompt request again, with the same message IDs: seven times in the sample. |
| F10 | **The sign-out** is `POST /api/auth/logout`. Then a request of the chat gets the status 401, with a JSON body. |

The first sample does not show the text of an answer, a tool call or the thinking. It does not show the end of a complete answer or of a stopped answer. It also does not show the response of `PerformAction` or the sign-in of Claude.

**The second traffic sample (G1b), 12 December 2026.** The owner recorded the sample with the recorder of T28. The recorder did its work: the first file has the requests of steps 1 to 9, and a body only for the listed paths. It has no cookie, no email and no known form of a token. T06 read the first file, and found three problems:

1. **The recording had data of a person.** The first name of the owner was in the name of a connected device, and in the text of two answers. Each new conversation also sent a list of more than 300 tools of connectors. T06 stopped, as its rule said. Then the owner changed M7 to the account in use, with guards (see [Decisions](#decisions)), and T06 went on with the same recording.
2. **Some frames of each answer stream are compressed (F14).** The recorder of T28 writes only the flag and the size of such a frame. Thus we do not know what these frames have. T29 changes the recorder, and then the third sample (G1c) shows these frames.
3. **The first file was not complete.** The owner loaded the page again while the network was off, and the page stayed white. Thus the app started two more times, and the recording has three files.

The three files of the recording:

- **The first file** has steps 1 to 9. Then the page loaded again with the network off: two requests for the page of the conversation failed with `net::ERR_INTERNET_DISCONNECTED`, and the app quit.
- **The second file** has only the load of the page. It gave no sample.
- **The third file** has the extra step and the sign-out. The owner asked the worker of T06 to make this file. The worker started the app with the data folder that the owner had signed in. It opened the conversation of step 2 from the list, sent a prompt, signed out, and quit. It did not sign in. A new start of the app took the place of the reload.

The worker of T06 reported the forms below. They have no value of the recording.

| # | Fact of the second sample |
|---|---|
| F11 | **The tap gives each body with no gzip (rule 14).** Each request body of `PerformAction` is a correct message, from 117 to 29221 bytes. The response of `PerformAction` is a message with one varint, in field 6. |
| F12 | **A stream names its conversation and its messages.** An event with `1.1.2` has the conversation: `1.1.2.1` is its ID, `1.1.2.2` is its title, in later events, and `1.1.2.6.2` is its model, in the form of `2.7.2` of the prompt (F4). `1.1.2.7`, `1.1.2.23` and `1.1.2.24` have the IDs of the prompt message and of the answer message. |
| F13 | **The text of an answer.** `1.2.2` is a part of the text, with the ID of its block in `1.2.1`. `1.1.5.9` is the text of the block until then. In two of the nine answers, all the text was in compressed frames (F14). |
| F14 | **Compressed frames.** Each answer stream has frames with the flag 1. A large one, of 8 to 9 KB, comes at the start of each stream. One more comes at the end of each of the nine answers. |
| F15 | **A stream can end.** Some streams ended with a frame with the flag 2, of 48 bytes, and then with `net::ERR_ABORTED`. The next prompt of that conversation had a new stream, and the request of the new stream has a position in `2.1`. One other stream stayed open for four steps. |
| F16 | **The settings action comes before each prompt.** It is the action of field 15 of `PerformAction` (F8). In step 4, with another model, it has the model in `15.1.7.2`. |
| F17 | **The stop (F5)** has the ID of the answer message in `3.1`: the value of `2.2` of the prompt. |
| F18 | **With the network off (F9),** the page sent the prompt request eight times, with the same message IDs. Each try failed with `net::ERR_INTERNET_DISCONNECTED`. |

**The result of T06, 12 December 2026.** `test/fixtures/claude/` has 25 samples with fake values, a [README](../../../../test/fixtures/claude/README.md) with the facts, and a loader. The README is now the source of the facts of the traffic of Claude: the paths, the field numbers that the reader uses, and the fact that each sample shows. This section keeps the facts C1 to C5 and F1 to F18 as the history of the samples. Where a fact of this section and the README are different, the README is correct. The README says for each fact of C1 to C5 and of F1 to F10 if the samples confirm it:

- **Yes:** C4, C5, F1 to F5, F8 and F9. C2 is old.
- **In part:** C3, F6 and F10. The samples show no change of the model inside a conversation (F6). They show no status 401: after the sign-out, the page went to `/login`, and sent no request of the chat (F10).
- **No:** C1 and F7. The recording has no sign-in, and the recorder keeps no body of the account request.

The samples do not show the end of an answer. A compressed frame comes at the end of each answer, and the recorder of T28 did not read it. This stops the second part of the reader line: T15, T17, T20, T21 and the second scenario of T19. T29, G1c and T30 are the answer.

**The owner's decisions after T06, 12 December 2026.** The README has four open points. The worker of T06 gave seven answers, and the owner accepted each one: "Accept all".

1. **The compressed frames.** T29 stays as this plan has it.
2. **The status 401 (F10, T18).** No new recording. The prompt request has one response, so an error is an HTTP status, and the general `RequestFailure` gives the category `auth` for the status 401. The test site of Claude answers the prompt request with 401.
3. **The account request (F7, T16).** No new recording. The fixture comes from the field names of F7, and the live run (G2) checks the user of a line.
4. **The model of a prompt (F6, T14).** It is the last model that the page named before the prompt. The page names a model in three places: `2.7.2` of a prompt, the `PATCH` of `model_selector_state`, and `1.1.2.6.2` of a conversation event of a stream. One step of G1c confirms this for a change of the model inside a conversation.
   - **A fourth place, 13 December 2026.** The third sample shows that the page sends no `PATCH` for a change of the model inside a conversation. It sends the action of field 27 of `PerformAction`, with the model in `27.1.2`. The owner decided, after the review of the pull request of T30: the reader reads this action, in a small ticket before T15. Thus `27.1.2` of this action is the fourth place where the page names a model (T31).
   - **New words from T15, 13 December 2026.** The owner decided the model of a prompt in another conversation. The model of a prompt is the last model that the page named for the conversation of the prompt. The page names it in three places, each with a conversation ID: `2.7.2` of a prompt, `27.1.2` of the action of field 27, and `1.1.2.6.2` of a conversation event. The reader no longer reads the `PATCH`. See decision 1 of "The decisions after T30" below.
5. **The line contract does not change.** The manager compared the README with `capture-record.tsp`:
   - A response line, a tool line and a thinking line have the thread ID of their prompt: the conversation ID.
   - A tool-call line and a tool-response line name their tool. The contract has no ID of a tool call, and the reader needs none.
   - A thinking line has the kind `thought`, and the text of the thinking block.
   - An attachment line has the ID of the prompt message, and the name and the file ID of each file.
   - A file-upload line has the four values of the upload response.
   - One comment of the contract gets new words in T24, for decision 4. No field, no type and no `formatVersion` changes.
6. **M7** is the account in use, also for G1c and for G2 (see [Decisions](#decisions)).
7. **A part of the reader starts before G1c.** T14, T16, T18, T22, T23 and the first scenario of T19 do not read the answer stream. They start after T06. T15, T17, T20, T21 and the second scenario of T19 wait for T30. T30 is done on 13 December 2026: these tickets start after T31.

G1c is short: five steps, with the account in use. The owner recorded it on 13 December 2026: see G1c in [the steps of the owner](#the-first-step-and-the-steps-of-the-owner). The fixtures of T06 stay, and T30 added the samples of the compressed frames.

**The third traffic sample (G1c), 13 December 2026.** The recorder of T29 read each compressed frame. The worker of T30 read the recording, and reported the forms below. They have no value of the recording.

| # | Fact of the third sample |
|---|---|
| F19 | **Each compressed frame was gzip.** The recording has 26 frames with the flag 1, and the recorder read each one. After the removal of gzip, a message has the same fields as a message in a frame with the flag 0. No sample shows zstd or brotli. One difference from F14: the second stream, which had a position, did not start with a large compressed frame. |
| F20 | **The event that ends an answer.** It came at the end of each of the six answers, also of the stopped answer. It is a compressed message. It has the answer message `1.1.3` with `.6` = 1 and `.7` = 1, and the conversation with `1.1.2.3` = 1. Only this event has `1.1.3.7`. `1.1.2.3` = 1 alone is not the end of an answer: it also came at the start of a stream, and after the change of the model. |
| F21 | **All the text of an answer** is in the text blocks of the answer message. For each text block, keep the last `1.1.5.9`, and add each later `1.2.2` of that block. A `1.1.5.9` can be in a compressed frame, and it can have text that came in no part. |
| F22 | **The stream gives the prompt back,** as a message with `1.1.3.3` = 1, with its own group and a text block. An answer message has `1.1.3.3` = 2. A group names its message in `1.1.4.2`. Thus the reader takes the text of an answer only from the groups of the answer message. |
| F23 | **A stopped answer with text.** The stop is the action of field 3 (F5, F17). After the stop, more parts of the text came, then the complete text block, and then the event that ends the answer. No field of that event marks the stop. |
| F24 | **A change of the model inside a conversation** is the action of field 27 of `PerformAction`. The model is in `27.1.2`, and the conversation ID is in `1.2`. The page sent no `PATCH` of `model_selector_state` for this change. It sent `PATCH /api/account/settings`, whose body the recorder does not keep. The next prompt had no model. |
| F25 | **Each answer stream names the model of its conversation.** Each of the six answers had a conversation event with `1.1.2.6.2` before the first event of its answer message. |
| F26 | **A tool block and a thinking block.** A tool block has the name of the tool in `1.1.5.40`, the input as a text in `.16`, and the output in `.13`. The input can come in a later event than the start of the block, and the output can come after the block is done (`.8` = 2). The output of a web search is a list of pages in `.13.4.1`, each with a title and an address. The output of the weather tool of a connector is a message with its own fields, in `.13.13`: it is not one text. One tool had no input and no output. A thinking block has its text in parts (`1.2.6.1`). When it is complete, it has all its parts in `1.1.5.12`. One thinking block got no text and no end. |
| F27 | **One `ReadConversation`** came at the load after the sign-in, for another conversation of the account. The second sample had none. No sample comes from it. |

**The result of T30, 13 December 2026.** `test/fixtures/claude/` now has 30 samples. The [README](../../../../test/fixtures/claude/README.md) has the facts F19 to F27, and it stays the source of the facts of the traffic.

- **Three answer streams now come from the third sample:** the complete answer, the answer with the thinking and tools, and the answer with a web search. Each compressed event has its tree.
- **Four samples are new:** the action of field 27, the prompt after it, the stream at the change of the model, and the stopped answer with text.
- **Four stream samples of the second sample stay,** because the third sample does not show their steps. They are the stopped answer with no text, the two streams of a conversation that the person opened again, and the answer with the tool that reads a page. Each has compressed frames that the recorder of T28 did not read. The loader gives such a frame with bytes that are all zero, and no compression gives a message from them. Thus these four are also samples of an event that the reader cannot read (T19).
- **The README says for five facts if the third sample confirms them:** F3, F12 and F13 yes, F6 in part (F24), and F14 yes with one difference (F19).
- **The review of the pull request found one lost fact.** The first commit of T30 wrote the web search sample again, and lost the tool that reads a page. The worker put the old sample back with a new name, `answer-page-read.response.events.json`.
- **Not in the samples:** zstd and brotli, the end of an answer that the person stopped while a tool ran, and a conversation that the person opened again with each frame read. In the live run (G2), a gap line shows an event that the reader cannot read.

**The decisions after T30, 13 December 2026.** The manager compared the README with the line contract `capture-record.tsp`, as the owner's decision 5 says. The contract has each value that the second part of the reader line needs:

- A response line has its text and `complete`.
- A tool-call line has the name of its tool and its input. A tool-response line has the name of its tool and its output.
- A thinking line has its kind and its text.
- Each of these lines has the thread ID.

The contract has no ID of a tool call and no kind of a tool, and no line needs them. Thus the line contract does not change.

Two points were for the owner. For each, the manager gave a recommendation and one other option. On 13 December 2026, the owner accepted the two recommendations: "Accept both". The tickets have these decisions.

1. **The model of a prompt in another conversation (T15). Decided.** Today the reader keeps one last model for a page. When the person goes from one conversation to another on the same page, a prompt can get the model of the other conversation. T15 makes this less frequent. The stream of a conversation that the person opens from the list names the model at its start (sample `conversation-opened`), and T15 reads that model. Two cases stay. In the first, an event of the stream of the conversation before comes after the person went to the other conversation. In the second, the page goes back to a conversation and names no model. No sample shows this step, but a stream with a position names no model before the next prompt (sample `answer-reopened-conversation`). Each place where the page names a model has a conversation ID, except one. A prompt and the action of field 27 have it in `1.2`, and a conversation event has it in `1.1.2.1`. The `PATCH` of `model_selector_state` has none. In the samples, the page sent this `PATCH` only before a new conversation, and the first prompt of that conversation then had its model in `2.7.2`.
   - **The decision.** The reader keeps the last model for each conversation. The model of a prompt is the last model that the page named for the conversation of the prompt. The reader no longer reads the `PATCH`. A prompt in a conversation for which the page named no model has no model in its line. Thus a prompt line never has the model of another conversation.
   - **The option that the owner did not select.** The reader also keeps the model of the `PATCH`, and gives it to a prompt whose conversation has no model. Then the tests of the `PATCH` stay. But such a prompt can get a wrong model, and then a model rule gives its decision for the wrong model.
   - The decision changes the words of the owner's decision 4: the page names a model in three places, and each has a conversation ID.
2. **The output of a tool (T20). Decided.** The output of a tool is a message with no schema (F26). The reader can read a list of pages: the output of a web search, and of the tool that reads a page. It cannot make a text from the output of a tool of a connector, because each such tool has its own fields.
   - **The decision.** For a list of pages, the output is one line for each page: the title, then ` — `, then the address. The web search of ChatGPT has this form, with a reference before the title (rule 9 of the browser capture plan). For each other form, the tool-response line has no output. The line still names the tool. T24 writes this limit in the log structure, and in the comment of `output` in the contract.
   - **The option that the owner did not select.** The reader writes each text that it finds in the output. With no schema, the reader cannot tell a text from bytes or from a message. Thus the line can have a wrong text.

The manager decided the other points of the second part: when an answer starts and ends, a stop, an event that the reader cannot read, the tool lines and the thinking lines. They follow rule 11 and the facts F19 to F26. See "The answer of a prompt" in the rules of [the reader of Claude](#the-reader-of-claude).

**The fourth traffic sample (G2c), 16 December 2026.** The worker of T35 read the recording, and reported the forms below. They have no value of the recording. The [README](../../../../test/fixtures/claude/README.md) of the fixtures has them in full, from the merge of T35.

| # | Fact of the fourth sample |
|---|---|
| F28 | **A thinking block with its parts.** In the first answer with the thinking on, a thinking block has two parts in `1.2.6.1`. The next event makes the block complete, with the two parts in `.12`, and starts the text of the answer. |
| F29 | **A thinking block with no text.** In the second answer with the thinking on, a thinking block starts, and it gets no part, no `.12` and no end. The next event starts the text of the answer. That event names the group and the block of the thinking in `1.1.11` and `1.1.12`. The stream has no text of the thinking for this answer. |
| F30 | **`1.1.11` and `1.1.12`.** In the samples of the third and of the fourth recording, they name a thinking group and a thinking block that started earlier and got no text. In the samples of the second recording, the block that they name is in no event that the recorder read. The reader does not read these two fields. |
| F31 | **The tool that reads a page.** Its block has 8 in `.28`. The block is done before the text of the answer, and its output comes in a later event, as a list of pages in `.13.4.1`. The event that ends the answer has the group of the tool, and not its block. |
| F32 | **A file that the page uploads.** A PDF file went to `POST /api/<organization ID>/upload`. Then the page sent the action of field 15 with the file ID. The prompt names the file in `2.4`: its file ID, its name, its size and its media type. The page also asked three times for a small picture of the file, at `GET /api/<organization ID>/files/<file ID>/thumbnail`. |
| F33 | **A file inside the prompt.** A Markdown file had no request of its own. The prompt has it in `2.15`: the name in `.1`, the size of its text in `.2`, the media type `text/markdown` in `.3`, and all its text in `.4`. It has no file ID there. The stream gives the two files back in `1.1.3.12` of the prompt message. There, the Markdown file comes first, with a file ID that the server made. |
| F34 | **A load of the page at a conversation.** The page loaded with `GET /chat/<conversation ID>`. Its first stream request had no position. The response had the media type `application/connect+proto`: it was not an event stream. The recorder kept only its size, about 13 kB. About 3 seconds later, the page aborted that request, and opened a new stream with a position in `2.1`. The new stream is an event stream. |
| F35 | **The server ends a stream.** About 10.5 minutes after a stream opened, the server ended it with a frame with the flag 2. The page opened a new stream at once, with its last position in `2.1`. The first event of the new stream is a heartbeat with that position. No event of the fourth sample has more than one message. |
| F36 | **A command.** The tool block of a command has 2 in `.28`, and its input in `.16`. The event that makes the block done has the output of the command as one text in `.9`, with 3 in `.10.1`. The block has no `.13`, and no part `1.2` has this output. A text block has 2 in `.10.1`. |
| F37 | **A stream that lists the messages of a conversation.** When the person opens a conversation from the list, the page opens a stream with no position. One compressed event of the response lists each message of the conversation in `1.1.3`, with 1 in `1.1.1`. The event also has each group and each block of these messages, with all their text. Each of them is complete: no answer ran. The stream ends with a frame with the flag 2, and the page then opens a stream with the position of the list. In the recording, each of the 16 streams with no position had one such event. No other event had more than one message. |
| F38 | **The list at a load of the page.** At a load of the page at a conversation, the first stream request has no position and no field 15. Its response has the type `application/connect+proto`: the same frames, one after the other, with no event stream. They are one compressed frame with the list, two heartbeats, and a frame with the flag 2. This is the body that the recorder of the fourth sample did not read (F34). |
| F39 | **The model after a list.** Each list has the model of the conversation in `1.1.2.6.2`. In three of the four list samples, no other event of the stream names the model. The load of the page is one of the three. A stream with a position starts after its position, so it does not name the model before the next prompt. The prompts of the fifth sample have no model. |
| F40 | **A break of the network.** When Wi-Fi went off, the open stream ended with `net::ERR_NETWORK_CHANGED`, and with no frame with the flag 2. The page sent the same stream request five times, with the last position of that stream. The first four failed with `net::ERR_INTERNET_DISCONNECTED`, and the fifth got its response. That stream lists no message that the page already had. |
| F41 | **A text that the person pastes.** The page showed a pasted text of more than 5,000 characters as an attached file. The page sent no upload request. The prompt has the text in `2.15`, as a file with no name: the size in `.2`, the word `txt` in `.3`, and all the text in `.4`. The typed text is in `2.3`, and `2.63` has 1. The stream gives the pasted text back as a file of the prompt message, with a name that the server made. |
| F42 | **A stream with no end at a load of the page.** A stream was open when the owner loaded the page again. The debugger gave no end of its request before the quit of the app. After the answer of step 3, that stream had only heartbeats, and no event of a later prompt. |
| F43 | **A small action before each prompt.** Before each prompt, the page sent the action of field 15 with only the time zone, the locale, and 1 in `15.1.18`. It has 117 bytes, with no model, no tools and no file. When the person opened a conversation from the list, the page sent this action with an empty field 15. The reader gives no line for an action of field 15 with no file. |

The result of T35 is in [T35](#the-findings-of-the-live-run-in-claude), with what the fourth sample does not have. F37 to F43 are the facts of the fifth sample (T41). The README of the fixtures has them in full, in its part "The fifth sample (G2d)". The result of T41 is in the same part of this plan.

**The decisions after T35, 16 December 2026.** The manager compared the facts of T35 with the line contract `capture-record.tsp`, and with the rules of the reader of Claude. The contract has each value that the rules below need:

- A thinking line has its text. A new line is a character of that text.
- A file-upload line has the name and the size of its file. Its file ID and its media type are optional.
- A file of an attachment line has its name. Its file ID is optional.
- A tool-response line has its output, as a text.

Thus the line contract does not change.

Four points were for the owner. For each, the manager gave a recommended rule. On 16 December 2026, the owner accepted the four: "Accept all four". The tickets have these decisions.

1. **The thinking (T36). Decided.** A thinking block with no text gives no line and no gap line, as today. T36 only puts a new line between two parts of a thinking line.
2. **Reopened streams (T37).** The owner asked for evidence before changing the reader. T40 added `application/connect+proto` to the recorder. The owner recorded G2d and T41 added the fixtures. Version 27 has the rule of T37. T36, T38 and T39 are independent of that decision.
3. **A file inside the prompt (T38). Decided.** Such a file gets a file-upload line with its name, its size and its type, and a place in the attachment line. The log does not get the text of the file, as for a file that the page uploads. After the review of pull request 114, the owner decided on 17 December 2026: a file of `2.4` and a file of `2.15` are not the same file when the page sends a prompt again (T18).
4. **The output of a command (T39). Decided.** The response line takes text only from a block with 2 in `.10.1`. The tool-response line of the command gets the output. This adds one form to decision 2 after T30: the reader can also read an output that is one text.

The manager decided the other points of these tickets: the order and the time of the new lines, and each field that the reader cannot read. Each ticket has them as readings of the manager.

**The decisions after T41, 17 December 2026.** The manager compared the facts of T41 with the line contract `capture-record.tsp`, and with the rules of the reader of Claude. The rules below need no new field. A prompt line has its text and its model, and the contract has no limit for the length of a text. Thus the line contract does not change.

The manager gave the samples of the fifth sample to the reader of today, in a test on a copy. This is what the log gets today:

- **A list of an open from the list** gives an `unreadable-response` gap line, with the message "Field 1.1.3 has more than one value." This is the gap line of the live run. The reader writes one such line for a conversation before its next prompt.
- **The list of the load of the page** gives no line and no gap line. The reader reads the response as an event stream, and it finds no event.
- **The prompt after a list** has no model, when the list was the only event with the model and the reader did not see the model before. Then the policy gives `permit`, and a model rule does not apply to that prompt.
- **The prompt with the pasted text** gives a prompt line with only the typed text. No line shows the pasted text.
- **The break of the network** gives four error lines: one for each stream request that failed. The stream that `net::ERR_NETWORK_CHANGED` ended gives no line. These are the rules of T15.
- **The thinking lines** have a new line between two parts (T36).

Six points were for the owner. For each, the manager gave a recommended rule. On 17 December 2026, the owner accepted the six: "Accept all six". The tickets have these decisions.

1. **A list gives no line (T37). Decided.** An event with more than one message in `1.1.3` is a list of the messages of a conversation. The reader writes no line and no gap line for it. The page shows these messages again, and Claude did not send them as a new answer.
2. **The model of a list (T37). Decided.** The reader takes the model of the conversation from the list, as from each conversation event. Then the next prompt of the conversation has its model, and a model rule applies to it.
3. **A list while an answer is open (T37). Decided.** Then the list gives an `unreadable-response` gap line, and the open answer ends with no response line, as today. No sample has this case, so the reader cannot know which text of the answer it missed. A gap line shows it.
4. **A stream response of the type `application/connect+proto` (T37). Decided.** The reader reads it: its frames, one after the other, each as the frame of an event. Thus the list of a load of the page gives the model. An answer in such a response gives its lines, and is not lost with no line.
5. **A text that a person pastes (T42, new). Decided.** A file of `2.15` with no name is a text that the person pasted. Its text goes into the text of the prompt line, after the typed text and one new line. T24 and T25 wait for T42, as they wait for T38: until T42, such a text goes to Claude with no line. The other choice was a file-upload line with no text, as for a file of T38. The manager did not recommend it: the person put this text into the prompt box, and the line contract wants a name for a file.
6. **A file inside a prompt with a name and with no size (T38). Decided.** Such a file has the size 0. Protobuf can leave out a number that is 0, so an empty file can come with no size. Before this decision, a reading of the manager gave a gap line and no prompt line for such a file. The worker of T38 named the point in pull request 114. No sample has an empty file.

The manager decided the other points of T37 and of T42: what a list is, how the reader reads the frames, and each field that the reader cannot read. Each ticket has them as readings of the manager. The manager also changed the order: T37 now comes before T39 (see [the order](#work)).

What the three samples change in the design:

- **A prompt and its answer are two requests (F2, F3).** In ChatGPT, the answer starts in the response of the prompt request. In Claude, the reader must link the two requests. The prompt has the conversation ID and the ID of the answer message (F4), and the events of the stream have them too (F12). T15 decides if the general `Exchange` fits.
- **An answer ends before its stream ends (F3).** The reader of Claude cannot use the end of a request as the end of an answer. The third sample shows the event that ends an answer (F20).
- **One conversation can have more than one stream (F15).** The reader cannot expect that one stream has all the answers of a conversation.
- **The model of a later prompt (F4, F6).** The policy check needs the model of each prompt: it gives `permit` for a prompt with no model. A later prompt has no model in its request. Thus the reader keeps the last model that the page named (the owner's decision 4). The samples show the model of a conversation that the person opens again: it is in the conversation event of the stream (F12). The third sample must show a change of the model inside a conversation. It shows it: the page sends the action of field 27 of `PerformAction`, and T31 makes the reader read it.
- **A prompt that the page sends again (F9, F18).** One prompt must give one prompt line. T18 has the rule: a try gives no new prompt line only when the line and its files would say the same as the last prompt line.
- **Some frames are compressed (F14, F19).** The reader must remove the compression before it reads the message. T29 gives the general class, and T15 uses it. The event that ends an answer is compressed. Thus the reader cannot find the end of an answer if it does not remove the compression.
- **The stream has more than the answer (F22, F26).** It gives the prompt back, and it has the tools and the thinking. Thus the reader links each group and each block to its message, and takes the text only from the answer message.
- **No schema.** The reader reads a field by its number. See [Risks](#risks).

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

The binary traffic of Claude (T27, T28) has its own decisions:

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | T27 and T28 give no outcome for the employee: they change the tap and a development tool. Thus each has a specification, not an acceptance scenario. The specification of T27 is a test in Electron with a local page. The specifications of T28 are unit tests, with a protobuf message that the test makes. The acceptance test is the manual scenario of G1b. | `test/interface/network-tap.electron-test.ts`, `test/unit/protobuf-message.test.ts` (new) and `test/unit/traffic-recorder.test.ts`. `claude-capture.feature` has the manual scenario. | `bun run test`. The second sample (G1b). |
| Observability | The event log does not change. When the tap cannot give the bytes of a body, it gives the `lost` event, and a reader writes a gap line, as today. A line of a recording tells when the recorder could not read a protobuf body: it has the size and the cause. In a stream, the list has the size and the cause in the place of each event that the recorder could not read. | `traffic-record/traffic-line.ts` | The tests of T27 and T28 |
| Architecture | One rule changes. Today the traffic recorder can import one file of `capture/`: the network events. With T28 it can import four: the network events, the recording rules, `EventStreamParser`, and the file of `ProtobufMessage` and `ProtobufFrame`. Each of these files has no import, and no input or output. The rule also checks `import type`. The tap removes the gzip encoding, so `capture/` and `traffic-record/` still import no module of Node.js. No new package. | [.dependency-cruiser.json](../../../../.dependency-cruiser.json) (T28) | `bun run boundaries`. T28 sees the changed rule fail one time. |
| Interface | `ReadBodies` gets the optional member `bytes`. With it, the request event has `bytes` in the place of `body`, and each piece of the response comes in the new event `bytes`. The `data` event does not change. Thus `ChatGptReader` and `TrafficRecorder` need no change in T27. `RecordingRules` moves to its own file, and gets the optional member `pathsWithBody`. A line of a recording gets `protobuf` and `unread`. These types are inside the app, and the lines of a recording are a format for the team. Thus they have no TypeSpec contract. The line contract of the event log does not change. | `capture/network-event.ts`, `capture/recording-rules.ts` (new) and `traffic-record/traffic-line.ts`. Item 12 of the [browser capture plan](../browser-capture/lucidio-app-browser-capture.md) names rule 15. | The tests of T27 and T28. `bun run typecheck`. |

The compressed frames of Claude (T29) have their own decisions:

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | T29 gives no outcome for the employee: it changes a development tool. Thus it has a specification, not an acceptance scenario: a unit test, with a frame that the test compresses. The acceptance test is the manual scenario of G1c. | `test/unit/traffic-recorder.test.ts` and `test/unit/message-compression.test.ts` (new). `claude-capture.feature` has the manual scenario. | `bun run test`. The third sample (G1c). |
| Observability | The event log does not change. A line of a recording names the compression of each compressed message that the recorder read. For a compressed message that the recorder could not read, the list has the size and the cause, as for each other event that it cannot read. | `traffic-record/traffic-line.ts` | The tests of T29 |
| Architecture | No rule changes. The interface of the compression is in `capture/protobuf-message.ts`, which the traffic recorder can import today. The class with `node:zlib` is in `shell/`, and `shell/app-capture.ts` gives it to the recorder. Thus `capture/` and `traffic-record/` still import no module of Node.js. No new package. | [.dependency-cruiser.json](../../../../.dependency-cruiser.json), with no change | `bun run boundaries`. T29 sees the rule of the recorder fail one time. |
| Interface | `capture/protobuf-message.ts` gets the interface `MessageCompression`. A line of a recording gets one more form: a compressed message, with the name of its compression. These types are inside the app, and the lines of a recording are a format for the team. Thus they have no TypeSpec contract. The line contract of the event log does not change. | `capture/protobuf-message.ts`, `shell/message-compression.ts` (new) and `traffic-record/traffic-line.ts` | The tests of T29. `bun run typecheck`. |

The samples of the compressed frames (T30) change only test files: the fixtures, their loader and their test. Behavior: T30 has a specification in `test/unit/claude-fixtures.test.ts`, and gives no outcome for the employee. Observability: no signal changes. Architecture: no rule changes. Interface: the fixtures and their README stay the contract for the traffic of Claude, and the README gets the event that ends an answer. The check is `bun run test`.

The change of the model inside a conversation (T31) has its own decisions:

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | The scenario "A prompt after a change of the model in Claude has the new model" is the acceptance test. T14 wrote it, and its words do not change. It passes today because the test site of Claude sends the wrong request for this step: the `PATCH` of `model_selector_state`. Row 1 of T31 makes the test site send the action of field 27, as the page of Claude does. Then the scenario fails first. A change of the model that fails has no scenario: row 3 of T31 tests it, as row 3 of T17 tests a failed stop. | `test/acceptance/claude-capture.feature`, with no change. The test site in `test/fixtures/claude-test-site/` (T31). | `bun run test:acceptance` |
| Observability | The event log is the signal. After T31, a change of the model inside a conversation gives no `unknown-request` gap line, and the next prompt line has the new model. An action of field 27 whose model the reader cannot read gives an `unreadable-request` gap line: it shows that `claude.ai` changed this action. A failed action of field 27 gives an error line with the thread ID: it shows that the model of the next prompt lines can be wrong. No service objective: the app has no service. | The line contract and the log structure, with no change | The tests of T31. The live run (G2). |
| Architecture | No rule changes. In `src/`, T31 changes only files of `capture/claude/`, and it adds no import. | [.dependency-cruiser.json](../../../../.dependency-cruiser.json), with no change | `bun run boundaries` |
| Interface | The line contract does not change: a prompt line has a model today, and an error line has an endpoint and a thread ID today. The samples `model-change.request.message.json` and `prompt-after-model-change.request.message.json` of T30 are the contract for this traffic, and the README of the fixtures names the action. The words of the owner's decision 4 have a fourth place. | `test/fixtures/claude/` and its README (T30, and row 4 of T31) | `bun run test`. `bun run contracts` shows that the contract did not change. |

The second part of the reader line (T15, T17, T20, T21 and the second scenario of T19) has its own decisions:

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | Nine scenarios, with their final words: three of T15, three of T17, and one each of T19, T20 and T21. Each has the tag `@wip` until its ticket starts. Each ticket tells why its scenarios fail first. Two scenarios of T17 are guards, because T15 has their code: a stop after the end of an answer, and an answer that has not ended at a quit. They need only the driver row of T17. Two scenarios follow the owner's decisions after T30: "A prompt in Claude has the model of its own conversation" (T15), and the output in the scenario of T20. | `test/acceptance/claude-capture.feature` (version 17). The [tickets](#the-reader-of-claude) have each scenario. | `bun run test:acceptance` |
| Observability | The event log is the signal. An answer of Claude gives a response line, and its tools and its thinking give their lines. An `unreadable-response` gap line with `claude-webapp` shows that `claude.ai` changed its answer stream: an event that the reader cannot read, or an answer that the stream does not name. Since ER28 (#216), an event of more than 4 MiB also gives such a gap line, with its own message. A failed stream request gives an error line (rule 11 of the browser capture plan). No service objective: the app has no service. | The line contract and the log structure | The tests of T15 to T21. The live run (G2): the owner gives each gap line to the manager. |
| Architecture | No rule changes. The class that reads an answer stream is in `capture/claude/`. It gets the `MessageCompression` of T29 as an interface of `capture/protobuf-message.ts`. `shell/product-catalog.ts` makes the compression of T29, which uses `node:zlib`, and gives it to `ClaudeProduct` when it makes the product. Thus `capture/` still imports no module of Node.js, and `WebProduct` does not change. No new package. | [.dependency-cruiser.json](../../../../.dependency-cruiser.json), with no change. `shell/product-catalog.ts` and `capture/claude/claude-product.ts` (T15). | `bun run boundaries` |
| Interface | The line contract does not change: see "The decisions after T30". The samples of T30 and their README are the contract for the answer stream. Two comments of the contract get new words in T24, and no field changes: `model` of a prompt line (decision 1 after T30), and `output` of a tool-response line (decision 2 after T30). | `test/fixtures/claude/` and its README. `capture-record.tsp` (T24). | `bun run test`. `bun run contracts` shows that the contract did not change. |

Version 18 adds three rules to this part, in T15 and T19. They change no decision of the table:

- **Behavior.** No scenario is new. Each rule is a case of a unit row: rows 3 and 4 of T15, and row 2 of T19. The check is `bun run test`.
- **Observability.** One signal is new: a `not-available` gap line after a prompt line of Claude. It shows an answer that the app could not read, because its stream was open at a stop of the capture. A failed prompt request still gives its error line. The tests of T19 check the gap line.
- **Architecture.** No rule changes. In `src/`, only files of `capture/claude/` change. The check is `bun run boundaries`.
- **Interface.** The line contract does not change. The reason `not-available` is in the contract today, and its words apply: "the app could not ask for it or get it from the browser". The log structure names this gap line of Claude in T24. `bun run contracts` shows that the contract did not change.

Version 19 adds one rule to this part, in T17: a stop after a failed stop gives its own `user-stopped` error line. It changes no decision of the table:

- **Behavior.** No scenario is new. The rule is a case of row 3 of T17, which is a unit row. The check is `bun run test`.
- **Observability.** No signal is new. In this one case, the log has one more `user-stopped` error line, with the time of the stop. Thus the log shows the stop that did not fail. A unit test of T17 checks it.
- **Architecture.** No rule changes. In `src/`, only files of `capture/claude/` change. The check is `bun run boundaries`.
- **Interface.** The line contract does not change: the category `user-stopped` of an error line is in the contract today. The log structure names this case of Claude in T24. `bun run contracts` shows that the contract did not change.

Version 20 changes no decision of this part. It has the result of T17, and no new rule for the app.

Version 21 adds one rule to this part, in T19: a stopped answer that the stream does not name gives no `unreadable-response` gap line. It changes no decision of the table:

- **Behavior.** No scenario is new. The rule is a case of row 2 of T19, which is a unit row. The check is `bun run test`.
- **Observability.** No signal is new. In this one case, the log has one gap line less. The `user-stopped` error line of the answer shows why the answer has no response line. A unit test of T19 checks it.
- **Architecture.** No rule changes. In `src/`, only files of `capture/claude/` change. The check is `bun run boundaries`.
- **Interface.** The line contract does not change. `bun run contracts` shows that the contract did not change.

Version 22 changes no decision of this part. It has the result of T20, and no new rule for the app.

Version 23 adds three readings of the manager to this part, in T21. The plan did not decide these points, and the manager gave the readings in the brief of the ticket. They change no decision of the table:

- **Behavior.** No scenario is new. Each reading is a case of row 2 of T21, which is a unit row. The check is `bun run test`.
- **Observability.** No signal is new. A thinking line of Claude has the time of the first event of its thinking block. It takes its `seq` when the reader writes it. Unit tests of T21 check the three readings.
- **Architecture.** No rule changes. In `src/`, only files of `capture/claude/` changed. The check is `bun run boundaries`.
- **Interface.** The line contract does not change: a thinking line with the kind `thought` is in the contract today. `bun run contracts` shows that the contract did not change.

The requests of the page of Claude to a connector (T32) have their own decisions:

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | One new scenario: "A streamed answer of a connector to the page of Claude is not recorded as a gap". It has the tag `@wip` until T32 starts. It fails first because the reader writes an `unknown-request` gap line for the request. The scenario of T07 for a request that the app does not know stays, and passes. | `test/acceptance/claude-capture.feature` (version 24). T32 has the scenario. | `bun run test:acceptance` |
| Observability | The event log is the signal. After T32, a load of the page of Claude gives no gap line for a connector. Thus an `unknown-request` gap line with `claude-webapp` shows again that `claude.ai` changed. The event log has no line for the traffic between the page and a connector (see [Risks](#risks)). No service objective: the app has no service. | The line contract and the log structure, with no change | The tests of T32. The live run (G2): the owner loads the page of Claude with a build that has T32. |
| Architecture | No rule changes. In `src/`, T32 changes only `capture/claude/claude-reader.ts`, and it adds no import. | [.dependency-cruiser.json](../../../../.dependency-cruiser.json), with no change | `bun run boundaries` |
| Interface | The line contract does not change. The reader reads no body of this request, so T32 adds no sample. The README of the fixtures names the address, and says that the fact comes from the live run. | The README of `test/fixtures/claude/` (row 3 of T32) | `bun run test`. `bun run contracts` shows that the contract did not change. |

The findings of the live run in Claude (G2c, G2d and T35 to T41) have their own decisions. Version 25 wrote them again, after T35. Version 27 changed them for T37 and T42, after T41:

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | T35 and T41 change only test files, so each has a specification: a unit test of the samples. T40 changes only the traffic recorder, so it has a specification: a unit test of the recorder. T36, T38 and T39 each have one scenario in `claude-capture.feature`, with the tag `@wip` and with the facts of T35. T37 has two scenarios and T42 has one, with the tag `@wip` and with the facts of T41. | `test/unit/claude-fixtures.test.ts` (T35, T41). `test/unit/traffic-recorder.test.ts` (T40). `test/acceptance/claude-capture.feature` (T36 to T39, T42). | `bun run test`. `bun run test:acceptance`. |
| Observability | The event log is the signal. A thinking block with no text gives no line and no gap line, as today: the stream has no thinking for it. After T36, a thinking line has a new line between two parts. Today, a file that the page sends inside a prompt has no line. After T38, it has a file-upload line and a place in the attachment line. The log does not have its text. Today, the response line of an answer can have the output of a command. After T39, it has only the text of the text blocks, and the tool-response line has the output. Today, a stream that lists the messages of a conversation gives an `unreadable-response` gap line. After T37, it gives none when its conversation has no open answer, so such a gap line shows again an answer that the reader cannot read. Today, a stream response of the type `application/connect+proto` gives no line and no gap line, and the prompt after it can have no model. After T37, the reader reads such a response, and that prompt has its model. Today, a text that a person pastes can be in no line. After T42, the prompt line has it. No service objective: the app has no service. | The line contract and the log structure. The four rules of version 25 change no field of them, and the rules of version 27 change none. T24 writes the new facts in the log structure. | The tests of T36 to T39 and of T42. After each of these tickets, the owner does one check with a development build: see the checks of [G2](#g2). Each check passed on 18 December 2026 (UTC). |
| Architecture | No rule changes. T35 and T41 change only test files. In `src/`, T36 to T39 and T42 change only files of `capture/claude/`. T37 uses the general `ProtobufFrameCutter` of `capture/protobuf-message.ts`, with no change. It can add the name of one media type to the general `ResponseHead` of `capture/exchange.ts`. T40 changes only files of `traffic-record/`, and the general file `capture/protobuf-message.ts`, as T29 did. | [.dependency-cruiser.json](../../../../.dependency-cruiser.json), with no change | `bun run boundaries` |
| Interface | The fixtures of Claude and their README are the contract for the traffic of Claude. T35 adds the samples of the fourth sample, and T41 adds those of the fifth. The manager compared the facts of T35 with the line contract and with the rules of the reader of Claude: see "The decisions after T35". The manager compared the facts of T41 in the same way: see "The decisions after T41". A traffic line gets one more form of a response body (T40, rule 15). | `test/fixtures/claude/` and its [README](../../../../test/fixtures/claude/README.md) (T35, T41). `traffic-record/traffic-line.ts` (T40). | `bun run test`. `bun run contracts`. |

An answer of ChatGPT that goes on after a broken stream (G2b, T33 and T34) has its own decisions:

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | T33 changes only test files, so it has a specification: a unit test of the samples. Since version 31, the two scenarios of T34 are in `browser-capture.feature`, with the tag `@wip`. T34 removes the tag. | `test/unit/chatgpt-fixtures.test.ts` (new, T33). `test/acceptance/browser-capture.feature` (version 31, T34). | `bun run test` |
| Observability | The event log is the signal. Today, such an answer gives a `network` error line, a response line that is not complete, and an `unknown-request` gap line with the resume address. After T34, the log has the full text of the answer, and the resume address gives no gap line. [T34](#t34--an-answer-of-chatgpt-that-goes-on-after-a-broken-stream-is-recorded) has the exact lines, from the owner's decisions of 18 December 2026. No service objective: the app has no service. | The line contract and the log structure. The owner decided the change of the lines on 18 December 2026. The contract does not change. | The tests of T34. A live check of the owner: a stream that breaks. |
| Architecture | No rule changes. T33 changes only test files. In `src/`, T34 changes only files of `capture/chatgpt/`. | [.dependency-cruiser.json](../../../../.dependency-cruiser.json), with no change | `bun run boundaries` |
| Interface | The fixtures of ChatGPT and their README are the contract for the traffic of ChatGPT. T33 adds the samples of a resume. The manager compared the facts of T33 with the line contract: T34 needs no new field and no new reason. The manager also compared them with rules 7 and 11 to 13 of the [browser capture plan](../browser-capture/lucidio-app-browser-capture.md). | `test/fixtures/chatgpt/` and its [README](../../../../test/fixtures/chatgpt/README.md) (T33) | `bun run test`. `bun run contracts`. |

## Work

The [tickets](#appendix-tickets) are the work. Each ticket starts with its acceptance test, and then has its TDD steps. `bun run check` passes after each ticket. The manager gives one ticket to one worker and reviews the result. The manager writes no code: a worker does P0 and each ticket. At most four workers work at the same time ([AGENTS.md](../../../../AGENTS.md)). The [Lucidio board](https://github.com/users/tomer-mayara/projects/1/views/1) has the status of each ticket.

**The owner does the steps G1, G1b, G1c, G2, G2b, G2c, G2d and G3.** An agent never signs in to an account, and never starts the app with a real account. One time, in G1b, the owner asked the worker of T06 to make the last file of the recording. The worker then started the app with the account that the owner had signed in. It did not sign in.

| Step | Outcome | Who | Needs |
|---|---|---|---|
| G1 | Initial sign-in and recording experiment with the pre-T01 build (historical) | Owner | — |
| P0 | The feature files exist, each new scenario with `@wip` | Worker | — |
| T01 | The lines name the web app, with format version 2 | Worker | P0 |
| T02 | The development settings name each AI product | Worker | T01 |
| T03 | The facts of ChatGPT are in its product folder | Worker | T02 |
| T04 | A window shows one of its pages | Worker | T03 |
| T05 | All pages write to one event log | Worker | T04 |
| T07 | Claude is an AI product of a development build | Worker | T05 |
| T27 | A reader gets the exact bytes of a body | Worker | T05 |
| T28 | The traffic recorder records the chat of Claude | Worker | T07, T27 |
| G1b | The owner records the second traffic sample | Owner | T28 |
| T06 | The fixtures of Claude have fake values only | Worker | G1b |
| T29 | The traffic recorder reads a compressed frame | Worker | T28 |
| G1c | The owner records the third traffic sample: five steps, with the account in use | Owner | T29 |
| T30 | The fixtures of Claude have the samples of the compressed frames | Worker | T06, G1c |
| T08 | The app shows a bar with each AI product | Worker | T07 |
| T09 | The employee selects another AI product | Worker | T08 |
| T10 | The app starts with the product that the employee used last | Worker | T09 |
| T11 | The employee selects an AI product in the menu | Worker | T09 |
| T12 | The employee opens a second window | Worker | T10, T11 |
| T13 | A closed window stops only its own capture | Worker | T12 |
| T26 | The employee signs in with Google in a sign-in window | Worker | T13 |
| T14 | A prompt in Claude is recorded | Worker | T06 |
| T31 | A prompt after a change of the model inside a conversation of Claude has the new model | Worker | T14, T30 |
| T15 | The answer of Claude is recorded and linked to its prompt | Worker | T30, T31 |
| T16 | The lines of Claude name the user | Worker | T14 |
| T17 | A stopped answer in Claude is recorded as not complete | Worker | T15 |
| T18 | A failed request to Claude is recorded as an error line | Worker | T14 |
| T19 | A request or an answer of Claude that the app cannot read is a gap | Worker | T14. Its second scenario needs T15. |
| T20 | A tool call and the tool response in Claude are recorded | Worker | T15 |
| T21 | The thinking that the page of Claude shows is recorded | Worker | T15 |
| T22 | A file that goes to Claude is recorded | Worker | T14 |
| T23 | The files of a prompt in Claude are in an attachment line | Worker | T22 |
| G2 | The owner does the live run with a development build | Owner | T26, T16 to T23, T31 |
| T32 | A request of the page of Claude to a connector gives no gap line | Worker | The first steps of G2 |
| G2b | The owner records a traffic sample of a resume in ChatGPT | Owner | The first steps of G2 |
| T33 | The fixtures of ChatGPT have the samples of a resume | Worker | G2b |
| T34 | An answer of ChatGPT that goes on after a broken stream is recorded | Worker | T33 |
| G2c | The owner records the fourth traffic sample of Claude | Owner | The steps of G2 in Claude |
| T35 | The fixtures of Claude have the samples of the fourth sample | Worker | G2c |
| T36 | A thinking line of Claude has a new line between two parts | Worker | T35, T32 |
| T38 | A file that the page of Claude sends inside a prompt is in the log | Worker | T35, T36 |
| T42 | A text that a person pastes into a prompt of Claude is in the prompt line | Worker | T38, T41 |
| T39 | The output of a command of Claude is in its tool-response line, and not in the response line | Worker | T35, T37 |
| T40 | The traffic recorder reads a response of the type `application/connect+proto` | Worker | T29 |
| G2d | The owner records the fifth traffic sample of Claude | Owner | T40 |
| T41 | The fixtures of Claude have the samples of the fifth sample | Worker | G2d, T35 |
| T37 | A stream of Claude that lists the messages of a conversation gives no gap line | Worker | T42, T41 |
| T24 | The documents tell what the app records in Claude | Worker, then owner | G2, T32, T36, T37, T38, T42 |
| T25 | The packaged app offers Claude | Worker | T24 |
| G3 | The owner makes the release | Owner | T25 |

**Release order for Claude.**

1. Verify the merged T32 and T36 changes in [G2](#g2). The owner checks for connector gaps and compares visible thinking with the log. Done: the check after T32 passed on 17 December 2026 (UTC), and the check after T36 on 18 December 2026 (UTC).
2. Resolve the pasted text (T42) and the reopened stream gap (T37). The inline file metadata is in the log since T38 (#114). The rule of T37 in version 27 uses the [G2d fixtures](#g2d) from T41. Complete the remaining required G2 checks, including the checks after T37, T38 and T42. Done: T42 (#220) and T37 (#224) are on `main`, and the three checks passed on 18 December 2026 (UTC).
3. Finish the documentation and owner review (T24). Only then enable Claude in the packaged app (T25) and run the owner's installed-app check (G3). Done: T24 (#226) and T25 (#228) are on `main`. G3 is next. If T34 remains open, keep its limit in the [log structure](../../../spec/log-structure.md). T39 (#225) is on `main` and its check passed, so the log structure has no limit for it.

**Implementation history.**

- **G1** showed that Claude worked in the browser. The original recorder could not read its binary chat. The G1 setup is obsolete.
- **P0, T01 to T23 and T26 to T31** are complete. The owner completed G1, G1b, G1c and the check before T26. The [ticket reviews](#appendix-tickets) record the implementation details, test results and decisions.
- **T07 and T27 came after T05, at the same time.** T07 changes `capture/claude/`, the catalog, the settings and the test sites. T27 changes the tap and the network events. T07 no longer needs T06: it takes the sign-in hosts from this plan, and T28 gives Claude its recording rules.
- **After T07, the window line went:** T08 to T13, and then T26. It changed `shell/` and the driver. It needed no fact of the traffic of Claude. It is done.
- **The reader line has two parts.** The fixtures of T06 do not show the end of an answer, because the recorder did not read the compressed frames. The first part does not read the answer stream: T14, T16, T18, the first scenario of T19, T22 and T23. It started after T06, and it is done. The second part waited for T30: T15, T17, the second scenario of T19, T20 and T21. It started after T31, and its tickets went in this order. It is done. The two parts change `capture/claude/` and the test site of Claude.
- **T29, G1c and T30.** T29 changed the recorder. The owner recorded the third sample (G1c) on 13 December 2026. Then T30 added the samples of the compressed frames: each compressed frame was gzip, and the recorder read each one. T29 and the first part of the reader line went at the same time: they change different files.
- **T31 comes after T30, and before T15.** The review of the pull request of T30 showed that the page changes the model inside a conversation with an action that the reader does not know. T31 does not read the answer stream, but it needs two samples of T30. It changes `claude-reader.ts`, as T15 does, so the two do not go at the same time.
- **T29 and the window line.** T29 changed `traffic-record/`, `capture/protobuf-message.ts`, a new file in `shell/`, and two lines of `shell/app-capture.ts`: the import of the class, and the call that makes the recorder. T13 changed other lines of that file, and the two changes gave no conflict.
- **T26 came after T13.** A sign-in window must not change the rules of the windows with pages, and T13 is the last ticket that builds these rules. Before T26, a person signed in to Claude only with the link in an email. Now a person can also sign in with Google.
- **T32 and T36.** The live run produced connector gaps and thinking lines with adjacent sentences. T32 (#107) removed the connector gaps in the tests. T36 (#110) joined thinking parts with a line feed. Neither change resolves an unreadable answer stream.
- **T35, T40 and T41.** T35 (#104) added fixtures from the fourth sample. The owner deleted that recording. T40 (#108) added binary Connect recording and T41 (#112) added the fifth sample as fixtures. The fixtures show conversation history in both stream formats.
- **T38 and T42.** T38 (#114) put a file that the page sends inside a prompt in the log. The fifth sample shows that the page sends a pasted text as such a file, with no name. T38 skips a file with no name. T42 puts the pasted text in the prompt line. The owner decided on 17 December 2026 that T24 and T25 wait for T42.
- **T34 and T39.** The owner decided on 16 December that neither blocks packaged Claude. The existing ChatGPT build misses the continuation of a resumed answer. G2b and T33 precede T34. In Claude, Bash output can appear in the answer. T39 moves the output to the tool response.
- **Shared files.** Work on one change at a time when tickets edit the same reader, test site or fixture guide. The order after T38 is T42, T37, then T39 (version 27). T42 follows T38 because both change the prompt request class. T37 precedes T39 because T24 and T25 wait for T37 and not for T39. T37 and T39 change the same answer stream class, so they do not go at the same time. Version 27 has the rule and the tests of T37, from the T41 evidence.
- **T42, T37 and T39** are on `main`, in this order: #220, #224 and #225. The owner did the live checks after T36, T37, T38, T39 and T42 on 18 December 2026 (UTC), and each one passed: see [G2](#g2).
- **T24** is on `main` (#226). The log structure, the README and the team guide tell what the app does with Claude. The log structure has no note of an open live check, because each check passed. See the end of [T24](#t24--the-documents-tell-what-the-app-records-in-claude).
- **T25** is on `main` (#228). A packaged app offers ChatGPT Web and then Claude Web, and it ignores `LUCIDIO_PRODUCTS`. The review of the pull request gave pull request 229. The install check now opens Claude while the development settings are active, and the guides tell the same packaged default. See the end of [T25](#t25--the-packaged-app-offers-claude).
- **G2b and T33.** The owner recorded G2b two times on 18 December 2026 (UTC). The first recording has no response of a resume, so T33 stopped with no change. The second recording, with a shorter break, has one. T33 is on `main` (#231), and the owner deleted the recordings. On the same day, the owner accepted the four rules of [T34](#t34--an-answer-of-chatgpt-that-goes-on-after-a-broken-stream-is-recorded). See [G2b](#g2b).
- **The owner can make a release from `main` at each time.** Since T25, it offers ChatGPT and Claude. After T01, it writes format version 2, and the notes of the release say so.

## Risks

**Checks from the source review on 16 December.** The [engineering review tickets](../engineering-review/tickets-2026-12-16.md) cover these sequences. They are separate from the owner's live results. The [Lucidio board](https://github.com/users/tomer-mayara/projects/1/views/1) has the status of each ticket.

- **Account changes.** ER06 (#116) and ER07 (#124) added controlled tests for a late account response, a sign-out and a change of account while an upload or a lookup waits. The pages share sign-in storage but keep their own last known user. Not decided: whether a second window keeps its user after a sign-out in the first window, until its next account request (decision 5 of the review).
- **Claude answers.** ER10 (#199) added controlled tests for two tries of one prompt. ER09 is for a stream that stays open after the browser loses its response body: the later prompts must have an answer or a gap.
- **Window lifetime.** ER14 (#209) and ER15 (#155) added controlled tests for a window that closes with lookups, and for the quit. See rule 9.

**Product and recording risks.**

- **The sign-in of `claude.ai` in the app.** G1 came first for this risk. It showed that Claude loads in the app, that the link in an email works, and that the Google sign-in needs a new window (M12, T26). T26 gave that window, and the Google sign-in then worked in a development build: see the next risk.
- **The Google sign-in window.** On 13 December 2026, the owner signed in to Claude with Google in a sign-in window, with a development build of T26. Thus rule 13 does not stop the sign-in of today, and Google did not refuse the browser of the app. Google and Claude can change the sign-in on each day. The window can then need a page of `claude.ai`, or of a host that is not a sign-in host. Rule 13 stops that page, and the sign-in fails. A development build then writes a console line with the host. In that case the link in an email stays the way to sign in, and the team guide says so. G2 does the sign-in again, and checks it after a restart.
- **A passkey with Touch ID in the sign-in window.** On 13 December 2026, the owner reported that each second step of the Google sign-in works in the sign-in window, except one: the passkey of the Mac with Touch ID. Rule 13 is not the cause. The app does not turn on a platform authenticator (`app.configureWebAuthn()`). Until an app does, Electron 45.5.0 tells a page that the Mac has none. Electron has two options for it, and the app of today can use neither:
    - **The passkeys of the system** (`platformPasskeys`), which Safari also uses. The site of the sign-in must list the app in a file on its domain. A site of Google does not list Lucidio.
    - **Touch ID passkeys of the app** (`touchID`). They stay in the keychain of the app on one Mac, so the employee must add a new passkey to the Google account. The app needs an entitlement with the Team ID of its signature. In stage A, the signature is ad hoc, with no team (rule 6 of the [macOS installer plan](../macos-installer/macos-installer-and-signed-versions.md)).

    Thus this is a known limit. The employee selects another second step in the Google window, or signs in with the link in an email. T24 writes the limit in the team guide. The owner asked for a plan that makes Touch ID work after stage B: the [Touch ID passkeys plan](../touch-id-passkeys/touch-id-passkeys.md). On 13 December 2026, the owner gave a rule: the employee must use a passkey that exists. No way gives that with Electron 45.5.0, so the owner stopped that plan on the same day. Thus the limit also stays after stage B. Not checked: a USB security key with Google in the app. The notes of the worker of T26 say that a virtual USB key works in a sign-in window as in a window with no rule of the app. They also say that Electron 45.5.0 cannot ask for the PIN of a key.
- **A window with no capture.** A sign-in window has no tap. Rule 13 keeps the AI product out of it: it shows only the sign-in hosts. The tests of T26 check that it does not show the host of the product.
- **The traffic of `claude.ai` has no contract, and its chat has no schema.** It can change on each day. The reader reads a protobuf field by its number. When Claude changes a number or a type, the reader must write a gap line, and not a line with a wrong value. Thus the reader checks the type of each field that it reads, and T19 tests a field of the wrong type. A person must then change the reader and the fixtures. Each new product adds this work, and Claude adds more of it than version 9 planned.
- **The end of an answer of Claude.** The fixtures of T06 did not show it, because the recorder did not read the compressed frames. T29 let the recorder read them, and the third sample shows the event that ends an answer, and all the text of each answer (F20, F21). Three things are still not in a sample. Each compressed frame was gzip: no sample shows zstd or brotli, but the compression class of T29 knows them. No sample shows the end of an answer that the person stopped while a tool ran. No sample shows a conversation that the person opened again, with each frame read. T15 and T17 use the samples of the second sample for the last two. In the live run (G2), a gap line shows an event that the reader cannot read.
- **A token in a protobuf text.** The recorder cannot know that a short text is a token. The two samples had such texts of an unknown kind, in the same fields. Thus the owner signs out at the end of each sample, a recording stays on the owner's laptop, and the owner deletes it after the review of its fixtures. No fixture has a value of a recording: the fixtures have fake values in these fields, and the README names the fields.
- **Data of a person in a recording.** This occurred in the two samples. Rule 15 is the answer in the code: Claude lists its paths with a body, and the request with the account is not one of them. But the chat itself can have data of the account: the second sample had the first name of the owner, the name of a connected device, and the tools of connectors. The recorder cannot find a name. The owner could not make a new account, and changed M7 to the account in use. Thus the guards of M7 are the answer: no fixture, note or report gets a value of a recording, a recording stays on the owner's laptop, and the owner deletes it after the review. The README of the fixtures names the fields that had the device, and the reader never reads them. The third sample also has the requests of a sign-in, and the owner's own prompts: see the result of G1c. Thus the worker of T30 checks the file before the worker reads its content. The check found no email address, no cookie and no known form of a token. The folder of the third sample has a second traffic file that no person and no agent opened: the owner deletes it with the folder.
- **A page that does not load stays white.** When the document of a product does not load, for example while the network is off, the window shows a white page and no message. The owner saw this in G1b. The page comes back when the employee loads it again after the network is on. This plan has no ticket for a message on such a page: the owner decides if one is necessary.
- **The account request has no fixture from a sample.** The recorder keeps no body of this request (rule 15). T06 wrote its fixture from the field names of F7 (the owner's decision 3). The live run (G2) checks the user of a line.
- **A prompt whose model the reader does not know.** The policy gives `permit` for a prompt with no model. The reader can learn the model from a prompt, a model change or a conversation event. In the [fifth sample](#g2d), the binary history after a reload was the only source of the model before the next prompt. If the reader has no saved model for that conversation, it can miss a model rule. T37 must account for this case.
- **A prompt with the model before a change.** Inside a conversation, the page changes the model with the action of field 27 of `PerformAction` (third sample). Before T31, the reader did not know this action. It wrote an `unknown-request` gap line, and the next prompt line had the model before the change. Then a model rule gave its decision for the wrong model. The test site of Claude sent the `PATCH` of `model_selector_state` for this step, so the scenario of T14 did not show the problem. T31 corrected the test site, and made the reader read the action. T31 is done.
- **A prompt after a change of the model that failed.** The reader keeps the model of the action of field 27 from the time of its request. When the request then fails, the reader does not know which model the conversation has: no sample shows what the page does. The next prompt has no model in its request (F24). Thus its prompt line can have a wrong model, and a model rule gives its decision for that model. T31 writes an error line for the failed action, with the thread ID, so the log shows the failure before those prompt lines. The reader does not put the model back: with a failed connection, the server can have made the change. From T15, the next conversation event of the stream names the model of the conversation again (F25). Until T25, only a development build offers Claude.
- **A prompt with the model of another conversation.** The reader of T14 keeps one last model for a page, and not one for each conversation. A later prompt has no model in its request (F6). Thus, when the person goes to another conversation on the same page, the next prompt there can get the model of the conversation before. Then the prompt line has a wrong model, and a model rule gives its decision for that model. T31 does not change this: it keeps one last model for a page. The owner's decision 1 of "The decisions after T30" is the answer: from T15, the reader keeps one last model for each conversation. T15 is done, so this risk is closed.
- **T03, T04 and T05 change the structure of the capture of ChatGPT.** They change no behavior for the employee. The scenarios of today must pass with no change. T05 changes two tests of `CaptureSession`, because the session no longer closes the event log.
- **A page in the background.** Chromium can slow the timers of a page that is not visible, or of a window behind another window. The capture reads the network, so it does not use these timers, but the page of the product can act differently. T04 tests it, and the live run checks a long answer in the background. If they show a problem, the page gets the web preference `backgroundThrottling` off.
- **Memory.** Each page is a set of Chromium processes, and each window has its own pages. A page starts only when the employee selects its product. The app has no limit for the number of windows.
- **The same product in two windows.** A sign-out in one window signs out the other. Each page has its own `SignedInRequests`, with its own limit of two open requests.
- **Two format versions in the log tool.** The log tool already has lines of format version 1 with `chatgpt`. Thus a query that counts ChatGPT must accept `chatgpt` and `chatgpt-webapp`. The log structure says so (T01).
- **A policy file with a model rule, during an update.** No such file is correct for version 0.2.0 and for the new app: version 0.2.0 refuses the new IDs, and the new app refuses `chatgpt`. An app that refuses the file keeps the last policy that it read. With no policy, it keeps the lines in the send buffer and sends none. The policy template of the team has no rules, so this applies only to a person who added a rule. A group that uses model rules must update each laptop before it changes the file. T01 writes this in the [policy file document](../../../spec/policy-file.md), in a new section "Product IDs and earlier versions of the app".
- **A go back to version 0.2.0.** The lines of format version 2 in the send buffer still go to OTEL. The sign-in of Claude stays in the data folder, and version 0.2.0 does not show it.
- **A value that the line contract does not have.** The traffic of Claude can need one. The manager compared the fixtures of T06 with the contract, and then the samples of T30: the contract has each value that the reader needs (the owner's decision 5, and "The decisions after T30"). A later change of `claude.ai` can still need a new value. Then the manager and the owner decide: a value of today, or a change of the contract. After a release with format version 2, such a change can need format version 3.
- **The output of a tool of a connector.** The output of such a tool is a message with no schema, and each tool has its own fields (F26). The owner decided (decision 2 of "The decisions after T30"): its tool-response line names the tool and has no output. Thus the event log does not have the data that a connector gave to Claude. The log structure says so (T24).
- **The traffic between the page and a connector.** The page of Claude sends requests to each connector of the account (T32). After T32, the reader does not name these requests, and the event log has no line for them. The reader reads no body of them, so their content is not known. A tool call of an answer is in the answer stream, and T20 records it there. The page also sends such a request inside a conversation: in the fourth sample, four came before the upload of a file (see T32). Not known: if the page sends one when Claude uses a tool of a connector.
- **An answer of ChatGPT that goes on after a broken stream.** The stream of an answer can break, and the page then gets the rest at `POST /backend-api/f/conversation/resume`. The reader does not read that address. Until T34, the log has the text so far, an error line, and an `unknown-request` gap line. The rest of the answer is not in the log. The released app has this limit today. After T34, an answer that a resume completes has one complete response line. One case stays: each try of the resume fails, and the page gets the end of the answer from a load of the conversation. Then the log keeps the text so far and the error line (rule 4 of [T34](#t34--an-answer-of-chatgpt-that-goes-on-after-a-broken-stream-is-recorded)).
- **The cause of a broken stream is not known.** In the live run, the browser gave `net::ERR_HTTP2_PROTOCOL_ERROR` after 68 seconds. The app does not end a request of a page. The page was not in view at that time, so the risk "A page in the background" can be the cause. Two tries of the owner show that a change of the product does not break an answer of about 20 seconds. Not checked: a stream of more than one minute in a page that is not in view.
- **The sample of a resume.** Solved: the second recording of [G2b](#g2b) has a resume with a response, and T33 (#231) has its samples. The recordings do not show a resume that breaks again, a resume after a hand-off, or a try that gets an error status. The general rules of T34 cover these cases: the hold of 60 seconds, no line for a try that fails, and one gap line for a resume that the reader cannot join.
- **A stream that ends inside an answer.** The reader ends an answer that started when its conversation has no open stream any more (rule of the reader of Claude). In the third sample, the page aborted the first stream before the second prompt, and the new stream gave the other answers: no stream ended inside an answer. An answer that did not start stays open, so a new stream before the first event of an answer loses no line. But if the page opens a new stream after the first event of an answer, the response line is not complete, and the reader ignores the rest of the answer in the new stream. G2 has a prompt for a long answer in Claude. If it shows this case, the manager changes the rule.
- **A stream that stays open at a stop of the capture.** After a detach of the debugger, or a failed `Network.enable`, the page does not load again, and it keeps its open stream of a conversation. The tap forgets each open request at a stop, so the reader reads no later answer in that stream. The deep review of the pull request of T15 showed it with a probe test: the next prompt of the conversation had its prompt line, and its answer had no line. The rule "A stream that the reader lost" is the answer, and T19 wrote its code: each such prompt gets a `not-available` gap line. The answers are still not in the log, until the page opens a new stream of the conversation. Two limits stay:
    - **A stream that the page opens while the capture is stopped.** The reader does not know that stream, so an answer in it gets no line, also after T19. This stops when the page opens a new stream of the conversation.
    - **Not checked:** if the browser gives the later data of an open HTTP response after a new `Network.enable`. For a WebSocket, it gives the later frames, and the tap keeps the WebSockets at such a stop (see "The open WebSocket after a detach" in the [browser capture plan](../browser-capture/lucidio-app-browser-capture.md)). If a test shows the same for an HTTP response, the tap can read the stream again, and the manager changes the rule.
- **The first frame of an opened conversation.** In G2, the log reported “Field 1.1.3 has more than one value.” The [fifth sample](#g2d) shows a compressed event with several messages in `1.1.3` when the owner opened a conversation from the list. The reader expects a single message and can report an `unreadable-response` gap for old messages (T37). Version 27 has the rule of T37 for such a list. Not known: what made the page of the live run open its stream again with no action. In the check of 18 December 2026, the owner opened a conversation from the list and loaded the page with Cmd+R. The log got no gap line.
- **The page of Claude opens its stream again while an answer runs.** This is a reading of the code, and the live run did not show it. An event that the reader cannot read ends the open answer of its conversation, with a gap line and no response line (T19). Thus, until T37, such a stream can take the text of an answer that runs from the log. A gap line shows it. Version 27: T37 keeps this for a list. No sample has a list while an answer is open. Then the list still ends the open answer, with a gap line and no response line.
- **A stream of Claude of the type `application/connect+proto`.** T40 let the recorder read these frames. Since T37 (#224), the reader of the event log reads them too. In G2d, a reload returned the message history and model in binary frames. New answers followed in a separate event stream. No sample shows a new answer in a binary response. Until T37, the reader would miss such an answer without a gap. After T37, the reader reads a binary response frame by frame, as it reads an event stream.
- **Thinking that the page shows, with no line.** In the live run, the page showed thinking for two answers, and the log has no thinking line and no gap line for them. The fourth sample shows one cause: a thinking block that starts and gets no text (F29). The stream has no thinking for such an answer, so the reader gives no line. The owner decided on 16 December 2026 that this stays. Not known: what the page showed as thinking for such an answer. The check after T36 looks at the page again. If the page then shows a thinking text that the log does not have, it is a new finding.
- **A file inside a prompt.** In the live run, a prompt had two files, and the log has the lines of one. The cause, from the fourth sample: the page sent a Markdown file inside the prompt request, and the reader does not read that place (F33). Until T38, such a file has no line, and no line shows it. After T38, the log has its name, its size and its type. It does not have its text: the owner decided this on 16 December 2026. Not known: which files the page sends in this way. In the live run, a CSV file went to the upload address.
- **A prompt with two uploaded files.** No sample has one. The reader reads the files of `2.4` as a list (T23), and no traffic of Claude checked it. The check after T38 has a prompt with two PDF files.
- **A long text that a person pastes.** In [G2d](#g2d), Claude sent the paste as an unnamed file in `2.15`. Only the typed text in `2.3` reaches the prompt line. The server supplied a file name later in `1.1.3.12`. T38 skips unnamed files. Thus, until T42, such a text goes to Claude with no line. The owner decided on 17 December 2026 that the prompt line gets the pasted text (T42). Not known: from which length the page makes a file of a pasted text. The text of the sample had more than 5,000 characters.
- **The text that a tool of Claude writes.** In the live run, an answer used the tools `Write`, `Bash` and `Edit`. The tool-call line of `Write` has an input of 15 characters, so the text that the tool wrote into a file is not in that line. In that answer, the page also showed the text as the answer, and the response line has it. The plan does not know if this is true for each such answer. The fourth sample has one command, and no tool that writes or edits a file.
- **The output of a tool in a response line.** In the live run, the response line of one answer has the output of two calls of the tool `Bash`, between its paragraphs. The copy of the page that the owner gave does not have this output in the text of the answer. The cause, from the fourth sample: the output of a command is a text in `.9` of its tool block (F36). The reader takes the text of each block of an answer that has text in `.9`. It does not read the kind of the block for this. Until T39, a response line can have such an output. The log loses no text. If T39 is not merged before T24, the log structure tells this limit.
- **A new kind of block with text.** After T39, the response line takes text only from a block with 2 in `.10.1`. In the samples, each block with text of an answer has this kind. If Claude adds another kind of block with text of the answer, the response line does not have that text, and no line shows it.
- **What the fifth sample leaves open.** In G2d, the page resumed from its last position after a network interruption. It did not repeat the earlier messages. The sample does not explain why the live run reported a gap while the page was idle or after the network returned. No history list arrived during an active answer. What `1.1.1` of a list means is also not known. The rule of T37 needs none of these answers. T24 and T25 waited for T37. T37 is on `main` since #224, and its live check passed on 18 December 2026 (UTC).
- **A stream with no end at a load of the page.** In the fifth sample, a stream was open when the owner loaded the page again. The debugger gave no end of its request before the quit (F42). The reader counts the open streams of a conversation. Thus, after such a load, the count of that conversation is one too high until the capture stops. Then an answer whose stream ends with no completion does not end at that time. It ends at the next prompt of its conversation, or at a stop of the capture, with the text so far, and it is not complete. No line is lost. This is a reading of the code and of one recording: the plan does not know if each load does this. The plan has no ticket for it.
- **Many error lines in a break of the network.** In the fifth sample, the network was off for about one minute, and four stream requests failed (F40). The page tries again about each 30 seconds. Each failed request gives an error line (T15), although the app lost no data. Thus a long time with no network can give many error lines. The plan has no ticket for it. If the lines are too many, a ticket can change the rule. Then a failed stream request of a conversation with no open answer gives no error line.
- **An answer that ends while the person is in another conversation.** When the person leaves a conversation, the page aborts its stream. An answer that started then ends with the text so far, and its response line is not complete (T15). When the person opens the conversation again, the list can have the complete answer. After T37, the reader writes no line for a message of a list. Thus the rest of that answer is in no line. The response line shows it: it is not complete.
- **An error reply of Claude.** No sample shows the events of an answer that Claude ends with an error. Such a reply can have no event that names the answer message. Then the next prompt of the conversation can give the gap line of an answer that the stream does not name (T19). The log then says that the app could not read an answer, but Claude gave none. Without a sample, the reader cannot know such a reply. The worker's review of the pull request of T19 showed this risk. This plan has no ticket for it.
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
- The first traffic sample of G1, and the report of the worker of T06, on 11 December 2026. The report has forms only. The recording was never in the repository.
- Two checks in Electron 45.5.0, with Chromium 156.0.8078.109, on 11 December 2026 (see T27). They show what CDP gives for a binary request body, for the name of a request header, and for a form with a file. They used a local page and a local server.
- The [Connect protocol](https://connectrpc.com/docs/protocol), read on 11 December 2026: the flags of a frame, and the frame that ends a response stream. The forms of F2 and F3 agree with this protocol. We did not see that Claude sends a frame with another flag than 0.
- The second traffic sample of G1b, and the report of the worker of T06, on 12 December 2026. The report has forms only. The recording was never in the repository. It showed frames with the flags 1 and 2.
- The [Connect protocol](https://connectrpc.com/docs/protocol), read again on 12 December 2026. The flag of a frame is a set of bits: the first bit is for a compressed message, and the second bit is for the end of a response stream. The header `Connect-Content-Encoding` names the compression of the messages of a stream. The protocol lists `identity`, `gzip`, `br` and `zstd`, and it keeps no state of the compression between two messages. The frame that ends a stream is JSON.
- A check of `node:zlib` on 12 December 2026, in Node.js 26.13.1, Bun 1.4.3 and Electron 45.5.0 (with Node.js 24.22.3). Each has `gunzipSync`, `zstdDecompressSync` and `brotliDecompressSync`, and each of these functions stops with an error at its `maxOutputLength`. In Electron, each removed the compression of a message of 4 MiB in 1 to 7 ms, on the Mac of the owner.
- The fixtures of T06 and their README (`test/fixtures/claude/`), and the notes of the worker of T06, on 12 December 2026. The notes have the owner's decisions of that day in the owner's words.
- For version 10, the code at commit `b4d3c49`: `shell/network-tap.ts`, `capture/network-event.ts`, `capture/web-product.ts`, `traffic-record/` and `.dependency-cruiser.json`.
- For version 12, the code at commit `5083c92`: `traffic-record/`, `capture/protobuf-message.ts`, `shell/app-capture.ts` and `.dependency-cruiser.json`.
- For version 13, the code at commit `d33b608`: `test/fixtures/claude/`, `contracts/lucidio-app/capture-record.tsp`, `policy/policy.ts` and `capture/request-failure.ts`.
- For version 14, the code at commit `a5f71d3`: `capture/claude/claude-reader.ts`, `capture/exchange.ts`, `capture/protobuf-message.ts`, `shell/message-compression.ts`, `shell/app-window.ts`, `shell/window-pages.ts`, `shell/app-windows.ts` and `shell/app-capture.ts`. Also the notes of the workers of T13, T14, T16 and T29, on 12 December 2026.
- The owner's check before T26, and the third traffic sample (G1c), on 13 December 2026. The notes of the two guide sessions have the console line, one value of an address, and the name, the size and the time of the traffic file. They have no value of the recording. The recording was never in the repository.
- The owner's sign-in to Claude with Google in a sign-in window, on 13 December 2026, with a development build of the branch of T26 at commit `b096c39`.
- The program of Electron 45.5.0 in `node_modules`, read on 13 December 2026: the list of the window options that a page can name when it asks for a new window.
- The owner's report of 13 December 2026 about the second steps of the Google sign-in, in the notes of the worker of T26. The types of Electron 45.5.0 for `app.configureWebAuthn()`. Rule 6 of the [macOS installer plan](../macos-installer/macos-installer-and-signed-versions.md) for the signature of stage A.
- For version 15, the code at commit `c52536c`: `capture/claude/`, `capture/held-request.ts`, `capture/json-response.ts`, `capture/gap-line.ts`, `shell/sign-in-window.ts`, `shell/product-view.ts`, `shell/navigation-rule.ts`, `shell/window-presentation.ts`, `test/interface/sign-in-window.electron-test.ts` and the README of the fixtures of Claude. Also the notes of the workers of T18, T19, T22, T23 and T26, on 13 December 2026.
- For version 16, the pull request of T30 at commit `edbd989`, and its review, on 13 December 2026: the README of the fixtures in that pull request, and the samples `model-change.request.message.json` and `prompt-after-model-change.request.message.json`. Also the code at commit `f8ef34b`: `capture/claude/claude-prompt-request.ts`, `capture/claude/claude-reader.ts`, `test/fixtures/claude-test-site/claude-chat-page.ts` and `test/acceptance/claude-capture.feature`.
- For version 17, the code at commit `e27e75e`, and for the new rule of T31 the head `da418cc` of its pull request: the samples of `test/fixtures/claude/` and their README, `test/acceptance/claude-capture.feature` and its steps, `test/fixtures/claude-test-site/claude-chat-page.ts`, `capture/claude/`, `capture/exchange.ts`, `capture/protobuf-message.ts`, `shell/message-compression.ts`, `shell/product-catalog.ts` and `contracts/lucidio-app/capture-record.tsp`. Also pull request 87 with its review, the notes of the worker of T30, and rules 6 and 9 to 13 of the [browser capture plan](../browser-capture/lucidio-app-browser-capture.md), on 13 December 2026. One check on that day: the compression class of T29 gives a cause for bytes that are all zero.
- For version 24, the lines of the live run (G2) in the log service of the team, on 16 December 2026. The owner asked the manager to read them. The manager read the type, the product, the time and the `seq` of each line. For each gap line, the manager also read the reason, the endpoint and the message. The manager read no text of a prompt or of an answer. This plan has no ID of a connector of the owner. Also the code at commit `0357517`: `capture/claude/claude-reader.ts`, `capture/exchange.ts`, `capture/chatgpt/chatgpt-reader.ts` and `audit-log/otlp-log-exporter.ts`. Also rules 11 to 13, item 11, item 12 and the risks of the [browser capture plan](../browser-capture/lucidio-app-browser-capture.md), and the [README](../../../../test/fixtures/chatgpt/README.md) of the fixtures of ChatGPT. For the second finding, the manager also read counts of the last 30 days: the gap lines and the error lines of ChatGPT, and the lengths of its response lines. Also `capture/request-failure.ts`, `shell/app-window.ts`, `shell/product-view.ts` and `shell/traffic-file.ts` at commit `0357517`.
- For the two findings in Claude, the lines of steps 2 to 8 of the live run in the log service, read in the same way. Also the owner's word of 16 December 2026: the page showed thinking for the two prompts of step 7. Also `capture/claude/claude-answer-stream.ts`, `claude-thinking-lines.ts`, `claude-conversations.ts` and `protobuf-fields.ts` at commit `0357517`.
- For the results of the last steps in Claude, the lines of the run in the log service, and `capture/claude/claude-prompt-request.ts` and `claude-reader.ts` at commit `0357517`. The owner asked the manager to do the thinking comparison in the log service. For it, the manager read the text of the five thinking lines, the first 150 characters of two response lines, and the last 90 characters of one response line. The manager read no other text. Also the owner's word of 16 December 2026: the prompt had two files, and the two were PDF files. Also `capture/claude/claude-upload-response.ts` and `capture/exchange.ts` at commit `0357517`.
- For the seventh finding, the text of the page for the first two extra steps. The owner copied it and gave it to the manager on 16 December 2026. The manager compared it with the lines inside a query of the log service: the length and a fingerprint of each paragraph. The manager read no text of these lines. For two paragraphs and for the inputs of the tools, the manager read the form: each letter and each digit had another character in its place. This plan has no word of that text. Also `capture/claude/claude-answer-stream.ts` and `claude-conversations.ts` at commit `0357517`, and the [README](../../../../test/fixtures/claude/README.md) of the fixtures of Claude.
- For the result of G2c, the owner's words of 16 December 2026. Also the names, the sizes and the line counts of the traffic files in `$HOME/lucidio-claude-sample/traffic`. The manager opened no traffic file.
- For version 25, pull request 104 of T35 at commit `bcc09f7`: the 18 new samples, the README of the fixtures and the new test. The manager compared each of the seven stream samples with the README, event by event. Also the reports and the notes of the worker of T35, which have forms and counts only. The manager opened no traffic file.
- For the rules of version 25, the code at commit `a526022`: `capture/claude/claude-answer-stream.ts`, `claude-conversations.ts`, `claude-thinking-lines.ts`, `claude-tool-lines.ts` and `claude-prompt-request.ts`, `traffic-record/traffic-recorder.ts`, `capture/protobuf-message.ts`, `shell/network-tap.ts`, `contracts/lucidio-app/capture-record.tsp`, and the test site of Claude. Also three counts in the samples of pull request 104: the kind of each block with text, the block of each part of the text, and the parts of each thinking block.
- For the file of the live run, its file-upload line in the log service: the size, the media type, and the length and the end of the name. The worker of T35 compared them with the recording, and gave only a yes or a no. Also the owner's words of 16 December 2026. The owner first said that the two files were PDF files. Then the owner looked at the page again: the second file ends with `.md`.
- The owner's answer of 16 December 2026 to the four recommended rules: "Accept all four".
- For version 26, pull request 107 of T32 at commit `98f8899`, and pull request 108 of T40 at commit `4a212e5`. Also the reports of the two workers. Also the code at commit `63d53cf`: `traffic-record/traffic-recorder.ts` with its test of T28 for a path that the product does not list, `shell/network-tap.ts`, and the README of the fixtures of Claude. The manager made wrong changes of the new code on a copy of each branch, and ran the tests. The manager also ran `bun run check` on a copy with the two changes.
- For version 27, pull request 110 of T36 at commit `38e6eaa`, and pull request 112 of T41 at commit `da1b5cb`. Pull request 112 has the 20 new samples, the loader, the test and the README of the fixtures. Also the reports of the two workers. The manager made wrong changes on a copy of each branch, and ran the tests: 11 changes for T36 and 14 for T41.
- For the check after T32, two lines of the log service of 17 December 2026 (UTC). The manager read their type, their product, their `seq`, and the field `complete` of the response line. The manager read no text of these lines.
- For the result of G2d, the owner's words of 17 December 2026 (UTC). Also the counts of the traffic file of G2d, from scripts of the manager. The scripts print only counts, sizes, times of the recorder and fixed words of the format.
- For the rules of version 27, the code at commit `11b2571`: `capture/claude/claude-answer-stream.ts`, `claude-stream-request.ts`, `claude-conversations.ts`, `claude-prompt-request.ts` and `claude-reader.ts`, `capture/exchange.ts`, `capture/protobuf-message.ts`, `capture/event-stream-parser.ts`, `contracts/lucidio-app/capture-record.tsp`, and the test site of Claude. Also a test of the manager on a copy of the branch of pull request 112. It gave the samples of the fifth sample to the reader, with the test harness of the reader.
- For the result of T38, pull request 114 at the commits `35a9d91` and `f039625`, and the reports of its worker. The manager made 16 wrong changes on a copy of the first commit and 6 on a copy of the second, and ran the two unit test files.
- The owner's answer of 17 December 2026 to the six recommended rules: "Accept all six".
- For version 28, the descriptions and the review replies of the merged pull requests of the engineering review: #116, #117, #119, #124, #155, #199, #201, #208 to #213, and #215 to #217. Also `test/fixtures/product-settings.ts`, `test/acceptance/browser-capture.steps.ts` and `traffic-record/redaction.ts` at commit `20ca002`.
- For version 29, the lines of the owner's run of 18 December 2026 (UTC) in the log service. The manager read only fields that are not a text, and compared each text inside a query. Also three pictures of the page from the owner, and the commits `cb59520`, `08f01c8`, `bdc333b` and `95b97b0` on `main`.
- For version 30, pull request 228 of T25 at commit `70b5a70`, which is on `main` as `f365b0b`. Also pull request 229 at the commits `3144bea`, `9ea6144`, `1f6118b`, `b7acb67` and `6dde1a0`, which is on `main` as `fa26d4c`. Also the reports of the worker, and the review of pull request 228 of 18 December 2026 (UTC). Also a review of pull request 229 that the owner gave to the manager. The manager made wrong changes on a copy of each branch, and ran the tests: one change for T25, and four for pull request 229.
- For the first recording of G2b, the owner's count of 18 December 2026 (UTC), and the report of the worker of T33. The report has only forms, counts, fixed words of the format and rounded times. The manager did not open the recording. The manager read only the name and the size of its file. For the kinds of lines of a traffic file, the manager read `traffic-record/traffic-recorder.ts` at commit `f365b0b`.
- For version 31, pull request 231 of T33 at commit `4d3d3c5`, which is on `main` as `9fabe13`, and the reports of its worker. Also the output of the manager's cross-check script, which the worker ran: counts and words of the format only. Also `capture/chatgpt/chatgpt-reader.ts` at commit `9fabe13`: the end of an answer, a failed request, and the wait of 60 seconds after a hand-off. Also the owner's answer of 18 December 2026 to the four recommended rules of T34: "Accept all four".
- The [Connect protocol](https://connectrpc.com/docs/protocol), read again on 16 December 2026, for T40. A streamed response has the content type `application/connect+` and the name of the codec: `application/connect+proto` for protobuf. Its body is one enveloped message or more: 1 byte of flags, 4 bytes of length in big-endian order, and the message. The last message has the second bit of its flags, and it is JSON.
- A report in the [OpenAI community](https://community.openai.com/t/long-running-work-project-turns-fail-silently-resume-returns-404-410-while-backend-keeps-reporting-is-streaming-case-14822677-2-weeks-unresolved/1400586), read as the summary of a search on 16 December 2026: a long turn breaks with `ERR_HTTP2_PROTOCOL_ERROR`, and the page then calls its resume.

## Changes since version 5

These entries describe each revision at the time of its review. Use [current status](#current-status) for merged work and [Work](#work) for release dependencies.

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

Version 10 has the result of the first traffic sample of G1. The owner asked for it on 11 December 2026, after T06 stopped:

- T06 wrote no fixture. The account of the recording was not the test account of M7, and the recorder of today cannot record the binary chat of Claude.
- The facts F1 to F10 are new. C2 is old: the chat of Claude is an RPC service with protobuf messages.
- Rules 14 and 15 are new. A reader can ask the tap for bytes. The recorder reads only the listed paths of Claude, and writes a protobuf body as a tree. `ProtobufMessage` is a new general class.
- T27 and T28 are new tickets. G1b is a new step of the owner: the second sample, with a new test account.
- T07 no longer needs T06, so the product bar and the windows do not wait for the second sample. T14 needs T06.
- The drafts of T14 to T16, T18 and T19 changed. One more point is open: the form of the answers of Claude.

The team did a review of version 10 on 11 December 2026. After it, version 10 also has:

- Rule 14: the response data as bytes comes in a new event, so the `data` event does not change. The tap compares the name of the header with no regard to capital letters. A gzip body has a limit of 16 MiB.
- Rule 15: an event of a stream that the recorder cannot read stays in its place, so the other events stay. Each form in a tree has one meaning. Claude lists only the response body of its upload path.
- T28: `ProtobufMessage` accepts only a correct message, and gives a varint of 64 bits with no loss. `ProtobufFrame` is a second general class. A tree has a limit of 16 levels. The recorder can import four files of `capture/`.
- T14 and T17: the cause of the first failure agrees with F2 and F3.

Version 11 has the changes from the review of T28, on 11 December 2026:

- Rule 15: for a product that lists its paths, the line of a frame of a WebSocket has the size of the frame, and no part of its text. The owner decided it. T28 has row 11 for it.
- Rule 15 and the table of the forms: a value with two readings keeps a reading only when it shows no token and no ID that the rules find in one of the two readings. The recorder checks each place of such a value, so an ID that occurs two times must be hidden two times.
- Rule 15: the recorder gives each text of a tree to the rules as a JSON string. For the rules, a bare text of 16 digits or more is a JSON number, and they do not replace it.
- T28, row 1: a varint has 64 bits or fewer. `ProtobufMessage` does not accept a larger varint of 10 bytes.

Version 12 has the result of the second traffic sample (G1b). The owner asked for it on 12 December 2026, after T06 stopped again:

- T06 wrote no fixture. The recording had data of a person, it was not complete, and some frames of each answer stream are compressed.
- The facts F11 to F18 are new. The second sample shows the text of an answer, and where a stream names its conversation, its messages and its model.
- Rule 15: the recorder reads a compressed message. It tries gzip, zstd and brotli, and the tree names the compression. `shell/` removes the compression, with a limit of 4 MiB.
- T29 is a new ticket. G1c is a new step of the owner: the third sample. Its rules name a check of the account before the recording, the network before the reload, and the quit before T06 starts. T06 needs G1c.
- T06 and T15 name the compressed frames. The risk about the answers of Claude, and the risk about the account of a recording, have the result of the second sample. One risk is new: a page that does not load stays white.

Version 13 has the result of T06. The owner asked for it on 12 December 2026, after the owner accepted the answers to the open points of T06:

- The owner changed M7: the account in use, with guards. Then T06 wrote the fixtures from the second sample: 25 samples with fake values, and a README with the facts. Version 12 said that T06 stopped, and that T06 needs G1c.
- The fixtures do not show the end of an answer, because some frames of each answer stream are compressed. T29 stays as version 12 has it.
- G1c has five steps, with the account in use. Version 12 had twelve steps, with a new account. T30 is a new ticket: it adds the samples of the compressed frames to the fixtures.
- The owner accepted seven answers to the open points of T06: see [The Claude web app: what we know](#the-claude-web-app-what-we-know). The line contract does not change.
- The reader line has two parts. T14, T16, T18, T22, T23 and the first scenario of T19 start after T06, and their scenarios are in `claude-capture.feature`. The other tickets of the reader wait for T30.
- T14 has two new scenarios for the model of a later prompt. T18 gives one error line for each failed try of a prompt. T19 gives a gap line for an action that the reader does not know.
- One risk is new: a prompt whose model the reader does not know. The risk about the answers of Claude, and the risk about the account of a recording, have the result of T06.

Version 14 has five corrections. They come from the results of T13, T14, T16 and T29. The owner asked for them on 12 December 2026:

- **The model of another conversation (T14, T15).** The reader keeps one last model for a page. Thus a prompt can get the model that the page named in another conversation. One risk is new. The manager decides before T15, with the facts of the third sample.
- **T29.** `ProtobufFrame` has a third property, for a flag with a bit that the protocol does not name. `ZlibMessageCompression` gives the bytes of a message with their own memory. T29 changed two lines of `shell/app-capture.ts`: version 13 said one line. One test in Electron is new.
- **T13.** The window asks its pages to end their capture: `AppWindow`, then `WindowPages`, then `AppCapture`. Version 13 said that `AppWindows` tells `AppCapture`. A window that closes is not the window in front.
- **A body that the tap could not get (T19).** The reader of Claude ignores the `lost` event today, and no ticket named its gap line. T19 gets row 3 for the `not-available` gap line.
- **T16 and T18.** An account with no email gives the user "unknown". A redirect and an HTTP error end a request of the reader. In the first part of the reader line, only a failed prompt request gives an error line. The first and the third are differences from the reader of ChatGPT: see [The reader of Claude](#the-reader-of-claude). T15 and T19 each get one point from the work of T18: a failure that loses no data, and a failure of a request that the reader cannot read. T18 also has the rule for a prompt that the page sends again.
- The table of [Work](#work) does not change. P0, T01 to T14, T16 and T27 to T29 are done.

Version 15 has the results of T18, T19 (first part), T22, T23 and T26, and of the owner's steps of 13 December 2026. The owner asked for it on 13 December 2026:

- **The Google sign-in window (T26).** The open point is closed. The window starts on `accounts.google.com`, and the address names no host for its end. Then the owner signed in to Claude with Google in a sign-in window. Rule 13 and the sign-in hosts did not change for it.
- **Rule 13 has three additions,** from the review of T26. The app sets the options of a sign-in window that tell how the employee can use it, so the page cannot change them. After a page closed its sign-in windows, it opens no new one, and sends no address to the default browser. The window also stops a redirect of its first address. T26 has the rows 6 and 7, and one more test in row 3.
- **A prompt that the page sends again (T18, T23).** The reader compares five values, and not four: the files are the fifth. The owner decided it on 13 December 2026.
- **The error lines of Claude (T19, T22).** Version 14 said that only a failed prompt request gives an error line. Now each failed request of `PerformAction` that can be a prompt gives one, and a failed upload gives one. The rules of [the reader of Claude](#the-reader-of-claude) have the list.
- **T19, T22 and T23 have the choices of the workers** that the manager accepted in the reviews. One point is for T24: the `unknown-request` gap line of an action that the reader does not know.
- **The third sample (G1c).** The owner recorded it on 13 December 2026, in one start of the app. Three things were different from the rules of G1c, and T30 has two more rules for this recording. A new worker does T30: the session of the worker of T06 is archived.
- **G2** has one more step: a prompt with two files.
- **One risk is new:** a passkey with Touch ID does not work in the sign-in window. It is a known limit, and T24 writes it in the team guide. The [Touch ID passkeys plan](../touch-id-passkeys/touch-id-passkeys.md) was a draft for a way to make it work after stage B. The owner stopped that plan on 13 December 2026, so the limit also stays after stage B.
- **Two parts are new** in the table of the parts: `NavigationRule` and `ScreenPresentation`.
- The table of [Work](#work) does not change. P0, T01 to T14, T16, T18, T22, T23 and T26 to T29 are done, and the first part of T19. The results of T30 come in the next version, with the scenarios of T15, T17, T20, T21 and the second scenario of T19.

Version 16 has one new ticket. It comes from the review of the pull request of T30, on 13 December 2026, and the owner decided it on that day:

- **T31 is a new ticket,** after T30 and before T15: the reader reads the action of field 27 of `PerformAction`. The third sample shows that the page sends this action for a change of the model inside a conversation, and no `PATCH` of `model_selector_state`. The reader of today writes an `unknown-request` gap line for the action, and the next prompt line has the model before the change.
- **The owner's decision 4 has a fourth place** where the page names a model: `27.1.2` of this action.
- **The test site of Claude sends the wrong request** for a change of the model inside a conversation: the `PATCH`. Thus the scenario of T14 for this step passes today, and does not show the problem. Row 1 of T31 corrects the test site.
- **One risk is new:** a prompt with the model before a change. The risk about the model of another conversation names the action of field 27. That decision stays open until T15.
- **The table of [Work](#work)** has T31. T15 and G2 need it.
- The results of T30 are not in this version. They come in the next version, as version 15 says.

Version 17 has the results of T30, and the second part of the reader line with its final words. The owner asked for it on 13 December 2026:

- **T30 is done.** The third sample shows the event that ends an answer, and all the text of each answer. Each compressed frame was gzip. The facts are F19 to F27, and the README of the fixtures has them. The fixtures have 30 samples.
- **The owner decided two points on 13 December 2026,** each as the manager recommended. From T15, the reader keeps the last model for each conversation, and no longer reads the `PATCH`. From T20, the output of a tool is a list of pages, or the line has no output. The first decision changes the words of the owner's decision 4. See "The decisions after T30".
- **The line contract does not change.** The manager compared the samples of T30 with the contract.
- **The rules of the reader of Claude have a new part,** "The answer of a prompt". It tells when an answer starts and ends, and what a stop does. It also has the rules for an event that the reader cannot read, for the tool lines and for the thinking lines.
- **`claude-capture.feature` has nine new scenarios** with `@wip`: three of T15, three of T17, and one each of T19, T20 and T21. Version 16 had five drafts, and four scenarios are new. Two are of T15: a prompt in a conversation that the employee opens again, and a prompt with the model of its own conversation. Two are of T17: a stop after the end of an answer, and an answer that has not ended when the employee quits.
- **T15, T17, T19, T20 and T21 have new rows.** Each has a driver row for the test site of Claude. T15 gives the compression to `ClaudeProduct` from `shell/product-catalog.ts`. T17 decides that a failed stop gives an error line.
- **The four constraints** have a table for the second part.
- **G1c had a second traffic file,** which version 15 did not name. No agent opened it. The owner deletes it with the folder of the sample.
- **G2** has three more steps in Claude: a long answer, a change of the model inside a conversation, and a conversation that the owner opens again.
- **T31 has one new rule,** from the deep review of its pull request on 13 December 2026. A failed action of field 27 gives its error line, and the reader does not put the model back. The owner accepted it on that day. Rows 2 to 4 of T31, the rules of [the reader of Claude](#the-reader-of-claude) and the table of the constraints of T31 have it.
- **Four risks are new or changed.** The end of an answer of Claude is known. The output of a tool of a connector is not in the event log. A stream can end inside an answer. A change of the model inside a conversation can fail.
- **The status in [Work](#work):** P0, T01 to T14, T16, T18, T22, T23 and T26 to T30 are done, and the first part of T19. T31 has a pull request since 13 December 2026.

Version 18 has three rules from the deep review of the pull request of T15, and one more check of G2. The owner accepted them on 13 December 2026:

- **A failed prompt request (T15).** It ends its open answer only when no event of the answer message came. An answer that started stays open. In version 17, it ended the answer in each case: the text of an answer that started was lost, and one `seq` had no line.
- **A prompt with no answer message ID (T15, T19).** It gives its prompt line. In T15, its answer gives no line. From T19, the rule for an answer that the stream does not name gives its gap line.
- **A stream that the reader lost (T19).** After a stop of the capture, each prompt of a conversation that had an open stream gets a `not-available` gap line, until the page opens a new stream of the conversation. Before this rule, such an answer had no line.
- **An event that the reader cannot read.** The fourth cause also names a field with more than one value, as the code of T15 does. The gap line has the cause as its message.
- **G2:** the conversation that the owner opens again has two prompts or more. No sample shows the first frame of such a stream.
- **Two risks are new:** a stream that stays open at a stop of the capture, and the first frame of an opened conversation.
- **No scenario is new,** and the feature file does not change. The line contract does not change. The four constraints tell why.
- **The status in [Work](#work):** T31 is done. T15 has a pull request since 13 December 2026. The owner deleted the third recording on that day.

Version 19 has the results of T15, and one rule of T17. The owner asked for the results and accepted the rule on 13 December 2026:

- **T15 is done.** Pull request 92 was merged on 13 December 2026, with the two rules of T15 of version 18. The ticket has its result, and the choices that the plan did not decide. The manager accepted them.
- **T17 has two guards.** T15 already has the code and the tests of row 4, and the code for the third scenario. Row 4 is a guard, and its code column names no new code.
- **T17 tells why its scenarios fail first.** The manager ran the three scenarios on `main` after T15. Before row 1, they fail for a cause of the driver: the test site of Claude sends no answer in parts, and four steps have no step code. Row 1 names these parts of the driver.
- **T19 has one guard more.** T15 wrote the `not-available` gap line of a stream whose response body the tap could not get.
- **One risk is closed:** a prompt with the model of another conversation.
- **One rule of T17 is new.** A stop after a failed stop gives its own `user-stopped` error line. The rule came from the deep review of the pull request of T17. The ticket also has the choices of T17 that the manager accepted, and three cases more in its rows 2, 3 and 5. T24 has one more point.
- **No scenario and no contract changes.** The four constraints tell why.
- **The status in [Work](#work):** T15 is done. T17 has a pull request since 13 December 2026.

Version 20 has the result of T17. The owner asked for it on 13 December 2026:

- **T17 is done.** Pull request 94 was merged on 13 December 2026, with the rule of version 19. The ticket has its result.
- **One choice of T17 is new:** a stop before the first event of the answer message. T24 has one more point for it.
- **Two sentences of T17 are corrected:** the run of the third scenario, and the state of the pull request.
- **One rule for a worker is new,** in [How to do a ticket](#how-to-do-a-ticket): a worker stops only the commands that it started. The worker of T17 stopped a check by the name of its process, which can also stop the check of another session. The manager added the rule, and the owner accepted it on 13 December 2026.
- **No scenario, no rule of the app and no contract changes.**
- **The status in [Work](#work):** T17 is done. The next ticket is the second scenario of T19.

Version 21 has the result of T19, and one rule of T19. The rule came from the manager's check of the pull request of T19, and the owner accepted it on 14 December 2026:

- **T19 is done.** Pull request 97 was merged on 14 December 2026, with the third rule of version 18 and the rule of version 21. The ticket has its result.
- **One rule of T19 is new.** A stopped answer that the stream does not name gives no `unreadable-response` gap line. Its `user-stopped` error line shows why it has no response line. Before the rule, the log also said that the app could not read that answer. Row 2 of T19 has the case, and T24 has one fact more.
- **The choices of the second part of T19 are new.** The plan did not decide them, and the manager accepted them. Three came from the check and the review of the pull request. They are a prompt that the page sends again, a stop after the reader ended the answer, and the rule of one gap line.
- **The check asked for two changes of the tests:** one test more for a stream that the reader lost, and a stronger second scenario. Then the owner asked for three small points more.
- **One risk is new:** an error reply of Claude. One risk has one limit less: a stream that stays open at a stop of the capture.
- **T24 has one more point,** and one more fact for a point of version 20.
- **No scenario and no contract changes.** The four constraints tell why.
- **The status in [Work](#work):** T19 is done. The next ticket is T20.

Version 22 has the result of T20. The owner asked for it on 14 December 2026:

- **T20 is done.** Pull request 99 was merged on 15 December 2026. The ticket has its result.
- **The choices of T20 are new.** The plan did not decide them, and the manager accepted them. One of them shows in the log: a tool-response line with a late output keeps the `seq` of the event that made its block done.
- **The manager's check gave three small points,** and the owner asked for them: two tests, and the name of a tool block.
- **No scenario, no rule of the app and no contract changes.**
- **The status in [Work](#work):** T20 is done. The next ticket is T21.

Version 23 has the result of T21. The owner asked for it on 15 December 2026:

- **T21 is done.** Pull request 101 was merged on 15 December 2026. The ticket has its result. The reader line is done.
- **Three readings of the manager are new.** The plan did not decide three points of the thinking lines, and the ticket T21 names them. The manager gave a reading for each one in the brief of the ticket. The rule of the thinking lines has one sentence more, for the first reading.
- **One reading is a difference from the reader of ChatGPT.** At an event that the reader cannot read, the thinking line that waits takes its `seq` before the gap line. The worker asked, and the manager kept the reading.
- **The choices of T21 are new.** The plan did not decide them, and the manager accepted them.
- **The manager's check came after the merge.** It found no defect.
- **T24 has one more point,** for the words of a `thought` in the log structure.
- **G2** now names the check of one thinking line. It was only in T21.
- **No scenario and no contract changes.** The four constraints tell why.
- **The status in [Work](#work):** T21 is done. The next step is G2, the live run of the owner.

Version 24 has the findings of the live run (G2) so far, and the work for them. The owner asked for the tickets of the first two findings on 16 December 2026. The manager wrote the work for the other findings as G2 says: a ticket for each cause.

- **G2 started on 16 December 2026,** with a development build at commit `0357517`. It is not done, and this version does not have its results.
- **The first finding.** Each load of the page of Claude gave six `unknown-request` gap lines: two for each of three connectors of the account. No sample and no fixture has the address of these requests. The reader did what rule 13 of the browser capture plan says for an answer at an unknown address.
- **T32 is a new ticket:** the reader of Claude does not name a request of the page to a connector. The manager wrote its rule from rule 13 of the browser capture plan: an address that streams and is not a prompt gets added to the plan, and the reader does not name it. The reader of ChatGPT has one such address today.
- **One scenario is new** in `claude-capture.feature`, with the tag `@wip`.
- **One point is not known:** if the page also sends such a request inside a conversation. The run of G2 uses a build before T32, so its log shows each such request. See T32.
- **One risk is new:** the traffic between the page and a connector is not in the event log.
- **The second finding.** The stream of a long answer of ChatGPT broke after 68 seconds, with the browser's error `net::ERR_HTTP2_PROTOCOL_ERROR`. The page got the rest of the answer at `POST /backend-api/f/conversation/resume`, which the reader does not read. Thus the log has an error line, a response line that is not complete, and an `unknown-request` gap line. The reader did what its rules say.
- **G2b, T33 and T34 are new.** G2b is a traffic sample of a resume, which the owner records. T33 writes the samples. T34 makes the reader of ChatGPT read the resume. A risk of the browser capture plan already says that the reader must read this endpoint as an answer stream.
- **The rule of T34 waits for the sample.** The manager writes it after T33, and asks the owner for each point that changes what the log has.
- **Two tries of the owner** show that a change of the product does not break an answer of about 20 seconds. The cause of the broken stream is not known.
- **Three risks are new** for ChatGPT: the limit until T34, the cause of a broken stream, and the sample of a resume.
- **The third finding.** In step 7, the owner sent two prompts with the thinking on, and the page showed thinking for each one. The log has a prompt line and a complete response line for each one, and no thinking line and no gap line.
- **The fourth finding.** About nine minutes after the last prompt of step 8, the conversation gave an `unreadable-response` gap line with the message "Field 1.1.3 has more than one value." The risk "The first frame of an opened conversation" told this case, and G2 says that the manager then writes a ticket. The owner did not open the conversation again: the owner only looked at the page. Thus the page opened its stream again with no action of the owner.
- **G2c and T35 to T37 are new.** G2c is the fourth traffic sample of Claude, which the owner records. T35 writes its samples. T36 is for the thinking, and T37 is for a stream that lists the messages of a conversation. The rules of T36 and T37 wait for the sample.
- **One point of step 6 is open.** One tool-call line, of the tool `WebFetch`, has no tool-response line. The rule of T20 gives no such line for a tool block that is not done at the end of the answer. The log cannot tell if this was the case. G2c has a step for it.
- **Steps 2 to 6 and two prompts of step 8 passed.** The log has the lines that each step names. The owner sent the prompt with two files of step 8 later: see the fifth finding.
- **The fifth finding.** The owner sent one prompt with two PDF files. The log has one file-upload line, and the attachment line of the prompt lists one file. T38 is new for it, and G2c has a step for it. Version 25 corrects one fact: the second file was a Markdown file.
- **The sixth finding.** The owner asked the manager to do the thinking comparison of T21 in the log service. Each part of the thinking is a full sentence, and the line puts nothing between two parts. T36 has this point.
- **The extra steps.** The long answer and the opened conversation have their lines. The opened conversation gave the gap line of T37 again. The prompt after the change of the model has the model of the prompt before it: the owner did not yet say which model the owner selected.
- **Steps 9 and 10.** With the network off, the log has the prompt line and an error line for each try of the page. When the network came back, the log got the gap line of T37 again, and no line after it. The page then showed only an error, so the log is right. The sign-out gives no line. The app quit, and the log service has each line of the run.
- **The seventh finding.** The owner gave the manager the text of the page for the first two extra steps. The log has the same text for the two prompts and for the short answer. The response line of the long answer has each paragraph of the page, and two paragraphs more: the output of the two calls of the tool `Bash`. T39 is new for it, and G2c has a step for it. The owner decided on 16 December 2026 that T24 and T25 do not wait for T39.
- **G2c is done.** The owner recorded the fourth sample of Claude on 16 December 2026, with the new step 6. The app started two times with the recorder. The file of the second start has each step, and the owner deleted the other file. See the result in G2c.
- **Three more risks are new** for Claude: a file that is not in the log, the text that a tool writes, and the output of a tool in a response line.
- **Two risks are new** for Claude, and one risk has its result. The new risks are thinking with no line, and a stream that starts again while an answer runs. The result is for the first frame of an opened conversation.
- **G2 has two more checks,** from T32.
- **The table of [Work](#work)** has T32, G2b, T33, T34, G2c and T35 to T39. T24 needs T32, T36, T37 and T38. The owner decided on 16 December 2026 that T24 and T25 wait for T36, T37 and T38, and that they do not wait for T34 or for T39.
- **No contract changes.** The four constraints tell why.
- **The status in [Work](#work):** G2c is done. The next ticket is T35, and T32 comes after it. G2b is a step of the owner. The steps of G2 are done, and some of its checks are open.

Version 25 has the result of T35, and the four rules that the owner accepted on 16 December 2026:

- **T35 is done but for two steps of the owner.** Pull request 104 is open, with 18 new samples, the README and one test. The owner merges it, and then deletes the recording.
- **The facts** are F28 to F36 in [The Claude web app: what we know](#the-claude-web-app-what-we-know), with "The decisions after T35".
- **The thinking.** In the fourth sample, one answer has a thinking block with no text, and the stream has no thinking for it. The owner decided: such a block gives no line and no gap line, as today. T36 now only puts a new line between two parts of a thinking line. It has a new title.
- **The files.** The page sends a text file inside the prompt request, and the reader does not read that place. This is the cause of the fifth finding. Version 24 said that the two files of the live run were PDF files. The owner looked at the page again on 16 December 2026: the second file was a Markdown file. T38 has the rule, and a new title.
- **The command.** The output of a command is a text in its tool block, and the reader took it as text of the answer. This is the cause of the seventh finding. T39 has the rule, and a new title.
- **The stream of the fourth finding is not in the fourth sample.** No event of that sample has more than one message. The page loaded the conversation with a response of the type `application/connect+proto`, which the recorder does not read.
- **T40, G2d and T41 are new.** T40 makes the recorder read that type. G2d is the fifth traffic sample of Claude, of about five minutes. T41 writes its fixtures. Then the manager writes the rule of T37.
- **Editing order in version 25.** The preferred sequence was T32, T36, T38, T39, T37. The release depends on the T37 evidence from T40, G2d and T41. T39 can ship separately.
- **Three scenarios are new** in `claude-capture.feature`, with the tag `@wip`: one for each of T36, T38 and T39. T37 keeps its draft words.
- **Rule 15 has one more form** of a response body, from T40.
- **One rule for a worker is new,** in "How to do a ticket": a ticket that writes fixtures from a recording ends with a cross-check. In T35, this check found two fake values that the recording also had.
- **G2 has new checks:** one after each of T36, T38 and T37. The check after T38 has two PDF files and one Markdown file.
- **Five risks have new words, and five are new.** Two new risks are for T37: a stream of the type `application/connect+proto`, and the fifth sample. Three are for T38 and T39: a prompt with two uploaded files, a long text that a person pastes, and a new kind of block with text.
- **T24 has three more points** for the log structure.
- **No contract changes.** The four constraints tell why.
- **Status at the time of version 25.** T35 (#104) was waiting for merge. T32 and T40 could then proceed in parallel.

Version 26 has the [title bar plan](title-bar-agent-switcher.md), from pull request 105. The owner changed three decisions on 16 December 2026:

- **M2.** The title menu replaces the product bar row. The menu of the app keeps its product shortcuts, and gets "Switch Agent…".
- **M5.** The web products keep their IDs. The title menu uses `chatgpt-mac` and `claude-mac` only to open separate Mac apps. These IDs are not in the contract, and they give no line.
- **M6.** On 16 December the owner first limited Mac apps to development and then paused support in all builds. PR #111 disabled both entries in the [Mac catalog](../../../../src/lucidio-app/shell/mac-app-catalog.ts). It made ChatGPT Web and Claude Web the development defaults. The packaged build still offers only ChatGPT Web. Check native dragging and VoiceOver for the web switcher. Check each vendor app’s cold start before enabling it.
- **Rules 1, 3 and 7** cover the web catalog, eligibility and when the window shows the title menu.
- **"Windows, the product bar and pages"** describes the title menu, and keeps the rules of the menu and of the windows. "Local apps" in the part about later work is now "Desktop capture".
- **No contract changes.** The capture and policy contracts do not change. `app-state.json` keeps format version 1 and gets one optional field, `switcherPinned`. Only `AppState` reads and writes it.

Version 27 has the results of T36, of the check after T32, of G2d and of T41. It also has the rule of T37, and the new ticket T42:

- **The status.** The owner merged the pull requests of T32, T40, T36 and T41: 107, 108, 110 and 112. The owner deleted the fourth recording, so T35 is done. The check after T32 passed.
- **G2d is done,** with one step more than its list: a load of the page. The rule "No reload" of G2d was a mistake of the manager. Only the load gave the response of the type `application/connect+proto`.
- **The manager ran count scripts on the fifth recording.** They print only counts, sizes, times of the recorder and fixed words of the format. The rule of G2d said that the manager does not open the file: see the result of G2d.
- **The facts** are F37 to F43 in [The Claude web app: what we know](#the-claude-web-app-what-we-know), with "The decisions after T41".
- **Six points were for the owner,** each with a recommended rule. Four are the rule of T37, and one is the rule of T42. The sixth is a rule of T38: a file with a name and with no size has the size 0. The owner accepted the six on 17 December 2026.
- **T38 has its result.** Pull request 114 has the rule for a file with no size in its second commit. The review of the manager found no defect. The review of the owner had four comments, and the third commit answers them. The owner merged it on 17 December 2026.
- **The owner decided one more rule of T38** after the review of pull request 114: a file of `2.4` and a file of `2.15` are not the same file when the page sends a prompt again. Thus the rule of T18 for two lists of files also compares the field of each file.
- **T37 has its rule,** two scenarios and seven rows. A list of the messages of a conversation gives no line, and the reader takes the model from it. A list while an answer is open gives the gap line of today. The reader also reads a stream response of the type `application/connect+proto`.
- **T42 is new.** A text that a person pastes goes to Claude as a file with no name, inside the prompt request. Today, no line shows it. After T42, the prompt line has it.
- **The order changed.** The reader line is now T38, T42, T37 and then T39. T37 comes before T39: T24 and T25 wait for T37, and not for T39. T24 now also waits for T42.
- **Three scenarios are new** in `claude-capture.feature`, with the tag `@wip`: two for T37 and one for T42.
- **G2 has new checks:** one after T42, and one load of the page in the check after T37.
- **Five risks have new words, and three are new.** The first new one is a stream with no end at a load of the page. The second is many error lines in a break of the network. The third is an answer that ends while the person is in another conversation.
- **T24 has three more points** for the log structure.
- **No contract changes.** The four constraints tell why.
- **The status in [Work](#work):** T38 is merged, and the next ticket is T42. The owner deletes the fifth recording, and does the checks after T36 and after T38.
- **Version 27 is on top of the document update of pull request 113.** That update made the header and the status parts of this plan shorter. Version 27 keeps that form, and puts its facts into it.
- **The status of each ticket is on the [Lucidio board](https://github.com/users/tomer-mayara/projects/1/views/1)** since 17 December 2026, with one issue for each ticket (see `AGENTS.md`).

Version 28 tells the status of today (ticket ER19). It adds the rules of the merged tickets of the [engineering review of 16 December 2026](../engineering-review/tickets-2026-12-16.md) that change a sentence of this plan:

- **The header and the current status** go through PR #218. They name the next tickets T42 and T37, the review, and the board.
- **The user of a line (ER06, ER07).** A newer account request wins. A confirmed sign-out sets `unknown`, also when its body is lost. A line of delayed work names the user at the start of the work. A ChatGPT lookup that waits at a change of account does not go. Since ER29 (#218), a lookup does not go between new sign-in headers and the account check. A new sign-in on a request whose turn ends before the browser gives the account request is a known limit, which the owner accepted on 18 December 2026.
- **Two tries of one prompt in Claude (ER10).** The rules of [the reader of Claude](#the-reader-of-claude) have the owner's decision 6, and T15 and T19 point to it. A try that is still open when its answer ends at the next prompt gives no line of that answer later.
- **A window that closes, and the quit (ER14, ER15, ER16).** Rules 8, 9 and 13, the menu, `AppWindows`, and one row each of T10 and T13 have the new rules.
- **Gap lines (ER22, ER28).** The message of a lost body names its cause. An event of more than 4 MiB stops the reading of its response.
- **The traffic recorder (ER01, ER02, ER25).** The current status, the recording precautions, G2d and the table of the forms of T28 have the new rules. Rule 15 does not change in this version: ER21 changes it.
- **No change for ER11, ER17, ER18, ER24 and ER27.** They change no sentence of this plan.
- **The checks from the source review** in [Risks](#risks) name the tickets that cover them.
- **Already true before this version:** the label of the baseline table, the merges of #107 and #108, the results of T36, T41 and G2d, the line feed of the thinking lines, the default of the driver, and the place of T39 in the order.
- **No contract changes,** and no change to the order of the release.

Version 29 has the results of the live checks of the owner of 18 December 2026 (UTC), and the status after T24:

- **The five checks of [G2](#g2)** after T36, T37, T38, T39 and T42 passed. G2 has the result of each one. One answer of the owner is still open: the end of the long answer of ChatGPT on the page.
- **The current status, the release order and the risks** name T42 (#220), T37 (#224) and T39 (#225), which are on `main`. The current status and the release order also name T24 (#226). The header goes through PR #226. The next ticket is T25.
- **T24.** T39 is verified. The log structure tells the fixes of T36, T37, T38, T39 and T42 as verified. T24 is done: the owner merged pull request 226 on 18 December 2026 (UTC). The end of the ticket has the result of its review.
- **T25 has one more step:** the top of the log structure, which still tells that the packaged app offers only ChatGPT Web.
- **No contract changes,** no new rule, and no change to the order of the release.

Version 30 has the status after T25 and its review, and the result of the first recording of G2b:

- **T25 is done.** The owner merged pull request 228 on 18 December 2026 (UTC). The end of the ticket has the result of its review. The current status, the release order and the implementation history name it. The header goes through PR #229. The next step is G3.
- **Pull request 229** came from the review of pull request 228. The install check opens Claude while the development settings are active, and four documents tell the same packaged default. It also corrected four sentences of this plan: the introduction, the row `availability` of the catalog, rule 3, and one line of [Work](#work).
- **G2b.** The first recording has 12 tries of the resume, and no try has a response. G2b has the result, the steps of a second recording with a shorter break, and one more rule: a count above 0 is not enough. T33 started and changed no file. It waits for the second recording.
- **T34 has one more fact for its third open point:** an answer can end with no resume. The first recording shows such an answer. The [risks](#risks) name it.
- **T33** says that item 12 of the browser capture plan is its work item 12, the traffic recorder.
- **The end of T24** no longer names a difference until T25.
- **No contract changes,** no new rule for the log, and no change to the order of the release.

Version 31 has the result of T33 and the rules of T34:

- **T33 is done** (#231). The end of T33 has the result of its review and of the cross-check of the samples. G2b has the result of the second recording. The owner deleted the recordings.
- **T34 has its rules, its scenarios and its rows.** The owner accepted the four rules on 18 December 2026 (UTC). The two scenarios are in `browser-capture.feature`, with the tag `@wip`. T34 can start.
- **The current status, the implementation history, the four constraints and the risks** name T33 and the rules of T34. The header goes through PR #231. The Phase 1 checklist names T33 too.
- **Two corrections.** The first stream of G2b broke about 4 seconds after the request: 3.6 seconds is the time after its status. T34 changes rules 11 and 13 of the browser capture plan, not rules 12 and 13.
- **No contract changes.** The rules of T34 change what the log has for a resume, but they need no new field and no new reason. The order of the release does not change.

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
- **Other sessions.** More than one session can run a check on the same computer at the same time. Stop only a command that you started, by its ID. Do not stop a process by its name: that can also stop the check of another session.
- **Fixtures from a recording.** A ticket that writes samples from a recording ends with a cross-check. A script counts each text value of the new samples in the recording. It prints only the counts, and the fake values that the recording also has. The worker changes each such value, except a word of a format, for example a media type. The worker reports the counts.

### The first step, and the steps of the owner

**P0 · The feature files.** A worker writes `product-switch.feature`, `app-windows.feature` and `claude-capture.feature`, with the scenarios of this appendix and with the tag `@wip`. The worker also adds the new scenario of T01 to `browser-capture.feature`. The scenarios of T14 to T23 come into `claude-capture.feature` after T06, with their final words. The worker adds this plan and the three new files to the component map, and adds one line for this extra step to the checklist. P0 has no red test, because it writes the tests. `bun run check` must pass.

**G1 · Historical sign-in and traffic check, 11 December 2026.** Do not rerun this setup. G1 opened Claude in the ChatGPT slot. That selects ChatGPT’s broader recording rules and its storage partition. The recording contained personal names and did not capture usable answers. See the [recording precautions](#recording-precautions) before any further sampling.

The original scenarios follow for comparison.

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

The original sample covered these steps.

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

The original check separated sign-in from recording. The remaining sign-in checks now use Claude’s own storage partition and the sign-in window from T26.

**The result of the sign-in scenarios.** The owner did them on 11 December 2026. The first failed because of the app, and the second passed: see [The Claude web app: what we know](#the-claude-web-app-what-we-know). G2 has a new scenario for the Google sign-in, after T26.

**The result of the traffic sample.** The owner recorded the sample on 11 December 2026. T06 could not use it: see [the first traffic sample](#the-claude-web-app-what-we-know). The third scenario did not give its outcome: the file had names of real persons, and no text of an answer. G1b records the sample again. The feature file has the scenario of G1b in the place of this third scenario.

**G1b · Second Claude sample, 12 December 2026 (historical).** After T28 the owner used a Claude-only development build. The recorder used the listed paths and protobuf trees in rule 15. The commands and scenarios below document that run.

```gherkin
  @manual @wip
  Scenario: The owner records a traffic sample of Claude
    Given the owner is signed in to the test account of Claude
    And the owner started a development build that offers only Claude, with the traffic recorder on
    When the owner does each step of the sample list
    Then the traffic file has the requests of each step
    And the traffic file has the text of each prompt and of each answer
    And the traffic file has a body only for the paths that Claude lists
    And the traffic file has no token, no cookie, and no name or email of a real person
```

The commands, in the folder of the repository. The data folder is new. The first command is for the sign-in, with the capture off. The second command is for the recording:

```bash
LUCIDIO_PRODUCTS=claude-webapp LUCIDIO_CAPTURE=off LUCIDIO_DATA_DIR="$HOME/lucidio-claude-sample" bun run app
```

```bash
LUCIDIO_PRODUCTS=claude-webapp LUCIDIO_TRAFFIC_RECORD="$HOME/lucidio-claude-sample/traffic" LUCIDIO_DATA_DIR="$HOME/lucidio-claude-sample" bun run app
```

Rules for G1b:

- **The test account (M7).** The owner makes a new Claude account for the test, with an email address that the owner uses for nothing else. The account has no project, no connector and no other data of a person. Its name is not the name of a real person.
- **The sign-in.** The owner signs in with the link in an email, before the recording starts. Then the owner quits the app with Cmd+Q, and starts the recording.
- **The steps.** The owner does the sample list of G1, with one more step before the sign-out. The owner loads the page again with Cmd+R, opens the conversation of step 2 from the list of conversations, and sends a prompt. This step shows how the reader can know the model of a conversation that it did not see from its start.
- **The end.** The sign-out is the last step. Then the owner quits the app with Cmd+Q, so that the traffic file is complete.
- The owner gives the traffic file only to the worker of T06. After T06, the owner deletes the file and the data folder.

**The result of the second sample.** The owner recorded it on 12 December 2026. The account was the owner's account in use, and the owner then changed M7 to this account. T06 wrote the fixtures from the recording: see [the second traffic sample](#the-claude-web-app-what-we-know). The recorder could not read the compressed frames of the answers. G1c records answers again, after T29. The feature file has the scenario of G1c in the place of the scenario of G1b.

**G1c · Third Claude sample, 13 December 2026 (historical).** The owner ran G1c after T29, with a development build that offers only Claude. The recorder of T29 also reads the compressed messages of an answer stream (rule 15). G1c is short, because the fixtures of T06 have the other steps.

```gherkin
  @manual @wip
  Scenario: The owner records a traffic sample of Claude
    Given the owner is signed in to the owner's account of Claude
    And the owner started a development build that offers only Claude, with the traffic recorder on
    When the owner does each step of the sample list of G1c
    Then the traffic file has the requests of each step
    And the traffic file has the text of each prompt and of each answer
    And the traffic file has the tree of each compressed message of an answer stream
    And the traffic file has a body only for the paths that Claude lists
    And the traffic file has no cookie, no email address and no known form of a token
```

The commands are those of G1b. The first is for the sign-in, with the capture off. The second is for the recording. Before the first command, the owner deletes the folder of G1b, with its recording and its data folder:

```bash
rm -rf "$HOME/lucidio-claude-sample"
```

The sample list of G1c:

1. A prompt and its short answer, in a new conversation.
2. A prompt for a long answer, in the same conversation.
3. A change of the model in that conversation, and then a prompt.
4. A prompt for a long text, and a stop of its answer.
5. A prompt that makes Claude think and search the web.

Rules for G1c:

- **The account (M7).** The owner uses the account in use, with test prompts only. The guards of M7 apply.
- **The sign-in.** The owner signs in with the link in an email, with the capture off. Then the owner quits the app with Cmd+Q, and starts the recording.
- **One start of the app.** Each start of the app makes a new traffic file. The owner does all the steps in one start. If the app must start again, the owner tells the manager which steps each file has.
- **The stop of step 4.** In the second sample, the owner stopped an answer while a tool ran, so the answer had no text. In step 4, the owner stops the answer after its first words show.
- **The end.** The owner signs out, and then quits the app with Cmd+Q, so that the traffic file is complete. The owner tells the manager that the sample is ready only after the quit.
- The owner gives the traffic file only to the worker of T30. After the review of T30, the owner deletes the file and the data folder.

**The result of the third sample.** The owner recorded it on 13 December 2026, in one start of the app. The development build was from `main`: it had T29, and it did not have T26. The start made one traffic file, `traffic-2026-12-13T18-15-26.084Z.jsonl`, of 1,162,454 bytes, in `$HOME/lucidio-claude-sample/traffic/`. The owner confirmed these points:

- Each answer was complete before the next step, except in step 4.
- Step 3 changed the model in the conversation of steps 1 and 2.
- Step 4 stopped the answer after its first words showed.
- Step 5 made Claude think and search the web.
- No prompt had a file.
- The owner signed out, and then quit the app.

The guide session and the manager did not open the file. Three things were different from the rules of G1c:

- **The sign-in.** The owner signed in while the recorder was on. Thus the file starts with the requests of a sign-in. The recorder reads a body only of the paths that Claude lists (rule 15), and the sign-in has no such path.
- **The check before T26.** The owner did it in the same start of the app. Thus the file can have the requests of one press of "Continue with Google".
- **The prompts.** The owner used the owner's own prompts, and the guide session did not see them. The rule of M7 is test prompts only.

The guards of M7 apply as before: no fixture, test, document, note or report gets a value of the recording. T30 has two more rules for this recording.

**A second traffic file.** The folder has one more file, `traffic-2026-12-13T19-52-23.085Z.jsonl`, of 709,979 bytes. The time in its name is 97 minutes after the time of the first file. Version 15 did not name it. Each start of the app with the recorder on makes a traffic file, so the app started one more time with the recorder on. We do not know what this file has: no agent opened it, and no sample comes from it. The worker of T30 read only its name, its size and its times.

**The end of G1c.** T30 read the first file, and its samples are on `main` (see T30). Thus the owner deleted the folder `$HOME/lucidio-claude-sample`, with the two traffic files and the data folder, on 13 December 2026.

#### G2

**Live check of the event log.** Start a development build with capture on, no traffic recorder and a valid policy for the test collector. Leave `LUCIDIO_PRODUCTS` unset to offer both web apps. The owner uses the account agreed in M7 and synthetic prompts and files. The owner checks sign-in, conversation capture, background pages and two windows. Compare the lines with the page, including any missing text or gap reasons.

In Claude, repeat the sample list with two files in one prompt and compare a thinking line with the page. Then request a long answer, change the model and send a second prompt in that conversation. Finally, reopen a conversation with at least two past exchanges and send another prompt. Record any repeated-field error in `1.1.3` or `1.2` for T37. [G2d](#g2d) shows repeated messages in `1.1.3`.

If ChatGPT resumes a broken answer, the current log can show only the prefix. Record that case for T34 and repeat the background check with a fresh prompt.

```bash
bun run app
```

```gherkin
  @manual @wip
  Scenario: The owner signs in to Claude with Google in a sign-in window
    Given the owner started a development build that offers ChatGPT and Claude
    And Claude shows that the owner is signed out
    When the owner presses "Continue with Google" in Claude
    And the owner signs in to the owner's account in the window that opens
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

**The result of the run, 16 December 2026.** The owner did the steps of G2 with a development build of `main` at commit `0357517`. The last three scenarios were in one start of the app. The manager read the lines in the log service. The app quit at the end, and the log service has each of the 94 lines of that start.

| Scenario | Result |
|---|---|
| The owner signs in to Claude with Google in a sign-in window | Passed, on the owner's word. |
| The sign-in to Claude stays after a restart | Passed, on the owner's word. |
| The log sink gets the lines of the two AI products | Not passed. The lines of most steps came. Two answers of step 7 have no thinking line: see T36. One file of the prompt with two files is not in the log (T38). |
| A long answer is recorded while the owner uses the other AI product | Not passed for a long answer: its stream broke, and the rest came at the resume address (T34). An answer of about 500 words has a complete response line. The owner compares its end with the page. |
| Two windows with the same AI product record a prompt one time | Passed. |

The details are in T32, in [The findings of the live run in Claude](#the-findings-of-the-live-run-in-claude) and in [An answer of ChatGPT after a broken stream](#an-answer-of-chatgpt-after-a-broken-stream). These checks of G2 came after that run:

- **The answers of the owner.** One is open: the end of the long answer of ChatGPT on the page. The model of the second extra step has no answer, and it needs none now: the check of 18 December 2026 has a change of the model in a conversation, and the next prompt line has the new model. The end of the long answer of Claude is the same in the log and on the page. The check after T36 has the thinking on the page.
- **After T32:** one load of the page of Claude with a build that has T32. The log must have no gap line for a connector. The check after T38 has an upload of files, and the log must have no such gap line then. Done on 17 December 2026 (UTC): the check passed. See the result of T32.
- **After T36:** the owner does step 7 again. For each answer, the owner looks at the page after the answer ends, and tells the manager if a row of thinking stays there. The manager compares this with the thinking lines in the log service. An answer with such a row and with no thinking line is a new finding. The owner also compares one thinking line of two parts or more with the page. Done on 18 December 2026 (UTC): the check passed.
- **After T38:** the owner sends one prompt with three files: two PDF files and one Markdown file. The log must have three file-upload lines, and one attachment line with the three files. Done on 18 December 2026 (UTC): the check passed.
- **After T42:** the owner pastes a test text of 5,000 characters or more into the prompt box, types a short prompt, and sends it. The prompt line must have the typed text and the pasted text. The manager compares the lengths inside a query of the log service. Done on 18 December 2026 (UTC): the check passed.
- **After T39** the owner repeats the first extra prompt to check command output. Track this separately if T39 ships later. This check does not hold up T24 or T25. Done on 18 December 2026 (UTC), with another prompt that makes Claude run one command: the check passed.
- **After T37:** the owner does three steps again: the ten minutes in another app, the opened conversation, and the network off and on. The log must have no gap line of T37. The owner also loads the page at a conversation with Cmd+R, and sends a prompt. The prompt line of each prompt after an open or a load must have the model. Done on 18 December 2026 (UTC): the check passed.

**The result of the checks of 18 December 2026 (UTC).** The owner did the five checks after T36, T37, T38, T39 and T42 in one start of a development build of `main` at commit `bdc333b`. The build offered only Claude, with the capture on and with no recorder. The manager read the lines in the log service: only fields that are not a text, and each comparison of a text was inside a query. The log service has each of the 41 lines of that start. No line is a gap line. The owner gave three pictures of the page.

| Check | Result |
|---|---|
| After T36 | Passed. The run has ten answers. Seven have a thinking line. The pictures show the three others, and none has a row of thinking on the page. One thinking line of two parts is equal to the two paragraphs of its row on the page, with one line feed between them. |
| After T38 | Passed. One prompt with two PDF files and one Markdown file gave three file-upload lines, and one attachment line with the three files. The page uploaded the two PDF files, and sent the Markdown file inside the prompt. The file-upload line of that file has no file ID and the time of the prompt, and it comes right after the attachment line. Its name is the third name of the attachment line. |
| After T42 | Passed. The owner pasted a text of 6,751 characters, and the page showed it as an attached file. The text of the prompt line is equal to the typed text, one line feed and the pasted text. The log has no attachment line and no file-upload line for the pasted text. |
| After T39 | Passed, with a prompt that made Claude run one command. The tool-call line has the command, the tool-response line has the output, and the response line has only the text of the answer. In another answer of the run, two more commands also have their output in their tool-response line. |
| After T37 | Passed. The owner sent a prompt after each of four steps: the open of a conversation from the list, a load of the page with Cmd+R, a break of the network, and ten minutes in another app. Each prompt has its lines, with a complete response line, and its prompt line has the model. The break of the network gave four error lines of the category `network` for the stream request, as the rule of T37 says. |
| A change of the model | The owner changed the model in a conversation. The picture shows the change on the page, and the next prompt line has the new model. |

#### G2b

**ChatGPT resume sample.** T33 needs an answer that continues at `POST /backend-api/f/conversation/resume`. Use the ChatGPT product only. The [recording precautions](#recording-precautions) recommend deferring real-account recording until redaction has been checked. The following steps describe the planned owner run.

The command, in the folder of the repository. The owner quits the app of G2 first, because only one app can use a data folder. The command uses the data folder of the development build, where the owner is signed in to ChatGPT:

```bash
LUCIDIO_PRODUCTS=chatgpt-webapp LUCIDIO_TRAFFIC_RECORD="$HOME/lucidio-chatgpt-sample/traffic" bun run app
```

The sample list of G2b:

1. A prompt for a long answer, of 1,500 words or more. The owner lets the answer end.
2. A second prompt for a long answer. After its first words show, the owner turns Wi-Fi off for 5 seconds, and turns it on again. The owner waits until the page shows the end of the answer, or an error.
3. The owner quits the app with Cmd+Q, so that the traffic file is complete.

Then the owner runs this command, and gives the result to the manager. It prints only a count: the lines of the traffic file that name the resume address.

```bash
grep -c "/backend-api/f/conversation/resume" "$HOME/lucidio-chatgpt-sample/traffic/"*.jsonl
```

Rules for G2b:

- **Account data.** Use only test prompts. The recorder omits the body of `/api/auth/session`. It can still retain prompt and answer text, account names, conversation titles and parts of URLs inside bodies. Treat the entire file as sensitive.
- **No line in the log service.** With the recorder on, the app writes no event log.
- **One start of the app.** Each start of the app makes a new traffic file. If the app must start again, the owner tells the manager which steps each file has.
- **A count of 0.** Then the sample has no resume. The owner tells the manager what the page showed in step 2, and T33 does not start (see [Risks](#risks)).
- **The file stays on the owner's laptop.** Only the worker of T33 reads it, where it is. The manager does not open it. No fixture, test, document, note or report gets a real value of it.
- **The end.** After the review of T33, the owner deletes the folder `$HOME/lucidio-chatgpt-sample`. Done: the owner deleted it on 18 December 2026 (UTC).

**The first recording.** The owner recorded on 18 December 2026 (UTC), with one start of the app, and gave the count 12. T33 started. Its worker stopped before a change, and reported only forms, counts, fixed words of the format and rounded times:

- **The file** is complete. The check found no email address, no cookie and no known form of a token.
- **The break.** The stream of `POST /backend-api/f/conversation` broke about 4 seconds after the request, and 3.6 seconds after its status, with `net::ERR_NETWORK_CHANGED`. It has 12 events, and no event that ends the answer.
- **The tries.** The page sent 12 requests to the resume address, from 0.4 seconds to about 28 seconds after the break. Each wait was longer than the one before. Each request failed at once with `net::ERR_INTERNET_DISCONNECTED`, and got no response. The body of each one has the `conversation_id` and an `offset`. The offset is the count of the events that the page got in the stream that broke.
- **After the tries.** The network came back about 61 seconds after the break. The page sent no more request to the resume address. About every 11 seconds, it asked for `GET /backend-api/conversation/<id>/stream_status` and for `GET /backend-api/conversations/<id>`.
- **The end.** About 130 seconds after the break, a frame of the WebSocket had the type `conversation-turn-complete` for that conversation. Then the body of the conversation was about two times as large, and the page stopped these requests. The WebSocket carried no part of the answer.

Thus the first recording has the stream that broke and the request of a resume. It has no response of a resume, and T33 needs one.

**The second recording.** The owner starts the app again with the same command. This makes a second traffic file in the same folder, and the first file stays. The owner does only step 2, with a shorter break, and then step 3:

- **The break.** The owner turns Wi-Fi off, and turns it on again at once. The network must be back about 10 seconds after the break, because the page stops its tries after about 28 seconds.
- **A count above 0 is not enough.** The count command counts each line that names the resume address, and a try that failed also gives such a line. Before the worker of T33 reads a body, a script counts the tries of the resume that have a response. It prints only counts. With 0, the worker stops again.
- **The two files.** The first file has step 1, and a step 2 with no response of a resume. The second file has only a step 2. The worker of T33 reads the two files with the same rules.

**The result of the second recording.** The owner recorded it on 18 December 2026 (UTC). The count script gave 6 tries of the resume: 1 with a good response, and 5 that failed with no response. The page sent the good try about 5 seconds after the break. T33 wrote its samples from this recording. The [README](../../../../test/fixtures/chatgpt/README.md#an-answer-after-a-broken-stream) of the fixtures of ChatGPT has the facts.

#### G2c

**Fourth Claude sample, 16 December 2026 (historical).** The owner ran G2c with a development build that offers only Claude, with the traffic recorder on. The sample has the streams that the live run showed and that no sample has. T35 needs it.

The command, in the folder of the repository. The owner quits the app of G2 first. The command uses the data folder of the development build, where the owner is signed in to Claude:

```bash
LUCIDIO_PRODUCTS=claude-webapp LUCIDIO_TRAFFIC_RECORD="$HOME/lucidio-claude-sample/traffic" bun run app
```

If the owner signed out of Claude in G2, the owner signs in first with this command, quits with Cmd+Q, and then starts the recording:

```bash
LUCIDIO_PRODUCTS=claude-webapp LUCIDIO_CAPTURE=off bun run app
```

The sample list of G2c:

1. With the thinking on, the two prompts of step 7 of the live run, in a new conversation. For each one, the owner writes down if the page showed thinking.
2. A prompt that makes Claude read a page of the web.
3. One prompt with the two files that the owner sent in one prompt in the live run.
4. The owner loads the page again with Cmd+R, opens the conversation of steps 1 to 3 from the list of conversations, and sends a prompt.
5. The owner uses another app for ten minutes, with that conversation open in the page. Then the owner comes back to the page, waits ten seconds, and sends a prompt.
6. In a new conversation, the prompt of the first extra step of the live run, with the model of that step: the log has `claude-sonnet-5-5`. If the page shows no row of a tool, the owner then sends this prompt: "Count the words of that text with a command."
7. The owner quits the app with Cmd+Q, so that the traffic file is complete.

Rules for G2c:

- **The account (M7).** The owner uses the account in use, with test prompts only. The guards of M7 apply.
- **One start of the app.** Each start of the app makes a new traffic file. If the app must start again, the owner tells the manager which steps each file has.
- **The list can get more steps.** A later finding of G2 in Claude can add a step, before the owner records. Step 6 came on 16 December 2026, from the seventh finding. If the owner already recorded steps 1 to 5, the owner records step 6 in one more start of the app.
- **The files of step 3 are test files.** The recording can have the text of a file, if the page sends it in a request that Claude lists (rule 15).
- **Step 5 is the case of the live run.** There, the page opened its stream again after about nine minutes. The plan does not know the time that the page needs.
- **Step 6 is for the output of a tool.** In the live run, the answer to that prompt used the tools `Write`, `Bash` and `Edit`. The sample must have one answer with a call of the tool `Bash`.
- **What the owner tells the manager:** that the app quit, and for each prompt of step 1 if the page showed thinking. For step 6, the owner also tells if the page showed the rows of the tools.
- The owner gives the traffic file only to the worker of T35. After the review of T35, the owner deletes the folder `$HOME/lucidio-claude-sample`.

**The result of G2c, 16 December 2026.** The owner recorded the sample from a checkout at commit `0357517`, the commit of the live run, with no change of the code. The manager read the names, the sizes and the line counts of the traffic files, and opened no file.

- **Two starts.** The app started two times with the recorder, so the folder had two traffic files. The owner says: the second start has each of the steps 1 to 6. The first start also has some of the steps.
- **The file of T35** is the file of the second start: `traffic-2026-12-16T22-31-15.323Z.jsonl`, with 1,082,335 bytes and 4,550 lines. The worker of T35 reads only this file. The other file had 197,077 bytes and 1,223 lines. The owner deleted it on 16 December 2026, so the folder has one traffic file.
- **The app quit.** The second file got its last line at 15:50 (MST), and no app ran from that checkout after it.
- **Step 1.** The owner says: the page showed thinking for each of the two prompts. In the live run, the two prompts of step 7 had the same text.
- **Step 3.** The owner says: the owner attached the two files together, in one selection.
- **Step 6.** The owner says: the page showed the rows of the tools for the answer.
- **The sign-in.** Before the first recording, the owner started the app with the capture off. The owner did not say if the recording has a sign-in. The script of T35 checks the file before the worker reads it.

**What T35 found about the steps (version 25).** The worker of T35 read the file, and reported forms only:

- **The check of the file.** It has no email address, no cookie and no known form of a token. It ends with the line `capture-stopped`.
- **Step 3.** One file is a PDF file, and the other is a Markdown file.
- **Step 4.** The page loaded at the address of the conversation. Thus the sample has no conversation that a person opens from the list.
- **Step 5.** The server ended the stream after about 10.5 minutes, and the page opened a new one (F35).
- **Step 6.** The first prompt has the text of a prompt of step 1, and its answer used no tool. The second prompt made Claude run one command. Thus the sample has one command, and not the three tools of the live run.
- T35 has merged. The plan still awaits confirmation that the owner deleted the fourth recording in `$HOME/lucidio-claude-sample`.

#### G2d

**Fifth Claude sample recorded on 17 December 2026 (UTC).** T41 (#112) added [20 fixtures with synthetic values](../../../../test/fixtures/claude/README.md#the-fifth-sample-g2d). Opening a conversation from the list returned its history in an event stream. An extra page reload returned history in binary Connect frames. The network reconnect used a saved position and did not replay history. The last prompt included a long paste without a file name.

**Original procedure.** The steps below describe the plan for that sample. No repeat recording is required for T41. The owner used an existing account and sent the paste in the first test conversation.

The [recording precautions](#recording-precautions) recommend deferring real-account recording until the file and URL checks pass. Until ER01 (#117) and ER02 (#119), the recorder could save the text of an inline file or a long paste and parts of private URLs. For any future run, use only synthetic material. Keep the recording local and separate from any other sample.

The owner closes any other development instance using this profile. Start with only `claude-webapp` selected and no product URL overrides. From the repository root, use the following command.

```bash
LUCIDIO_PRODUCTS=claude-webapp LUCIDIO_TRAFFIC_RECORD="$HOME/lucidio-claude-sample-5/traffic" bun run app
```

If Claude requests sign-in, quit before signing in. The owner can use `LUCIDIO_PRODUCTS=claude-webapp LUCIDIO_CAPTURE=off bun run app` in the same profile, sign in, quit and then restart the recording. Keep the files from separate starts distinct.

The sample list of G2d:

1. In the list of conversations, the owner opens a test conversation with two prompts or more: for example the conversation of steps 1 to 5 of G2c. The owner waits ten seconds.
2. The owner opens a second test conversation from the list, and waits ten seconds. Then the owner opens the first one from the list again, and waits ten seconds.
3. The owner sends a short prompt in that conversation, and lets the answer end.
4. The owner turns Wi-Fi off for 20 seconds, and turns it on again. The owner waits 30 seconds, and sends a short prompt. The owner waits until the page shows the answer, or an error.
5. In a new conversation, the owner pastes a test text of 5,000 characters or more into the prompt box. The text of a long answer of a test conversation is an example. The owner adds the prompt "How many words has this text?", and sends it.
6. The owner quits the app with Cmd+Q, so that the traffic file is complete.

Rules for G2d:

- **The account (M7).** The owner uses the account in use, with test prompts and test texts only. The guards of M7 apply.
- **No reload.** In steps 1 and 2, the owner clicks a conversation in the list, and does not load the page again. The fourth sample already has a load of the page (F34). Version 27: this rule was a mistake of the manager. See the result of G2d.
- **No ten minutes.** The fourth sample already has the stream that the server ends after about ten minutes (F35).
- **Step 5 is for a pasted text.** It is an extra step: the plan does not know how the page sends such a text (see [Risks](#risks)). The owner can leave it out.
- **One start of the app.** Each start of the app makes a new traffic file. If the app must start again, the owner tells the manager which steps each file has.
- **No line in the log service.** With the recorder on, the app writes no event log.
- **What the owner tells the manager:** that the app quit. For steps 1 and 2, if the page showed the messages of each conversation. For step 4, what the page showed after the network came back. For step 5, if the page showed the pasted text as an attached file.
- **The file stays on the owner's laptop.** Only the worker of T41 reads it, where it is. The manager does not open it. No fixture, test, document, note or report gets a value of it.
- **The end.** After the review of T41, the owner deletes the folder `$HOME/lucidio-claude-sample-5`.

**The result of G2d (version 27).** The owner recorded the fifth sample on 17 December 2026 (UTC), with one start of the app.

- **The file.** One traffic file of 4,400 lines: 2,202 request lines, 2,143 response lines, 54 lines of a failed request, and one `capture-stopped` line with the cause `quit`. No line has `truncated`.
- **Before step 1,** the owner clicked about twelve conversations of the account in the list. The recording has their streams. No sample comes from them: the worker of T41 read only their field paths, counts and sizes.
- **The steps.** The owner did steps 1 to 6. In step 5, the owner pasted the text in the conversation of steps 1 to 4, and not in a new conversation.
- **One step more.** After step 3, the owner loaded the page again with Cmd+R, waited ten seconds, and sent one prompt. The manager asked for this step, after its first count of the file.
- **A mistake of the manager.** The rule "No reload" was wrong. The fourth sample has a load of the page, but its recorder kept only the size of the response. Thus only a new load could show a body of the type `application/connect+proto`. With the step more, the file has one such response.
- **What the owner told the manager.** The app quit. In steps 1 and 2, the page showed the messages of each conversation. In step 4, the page showed an error of the network, which went away. In step 5, the page showed the pasted text as an attached file.
- **How the manager checked the file.** The rule above says that the manager does not open the file. The manager did more than that: it ran scripts on the file. It did so three times for the counts of the steps, and one time for the cross-check of T41. The scripts print only counts, sizes, times of the recorder and fixed words of the format. The script of the cross-check also prints each fake value of the samples that the recording has. The manager read no other value of the file. The manager told the owner so with the first count, and the owner did not object.
- **The end.** T41 is merged, and no step needs the recording. The folder was still on the laptop on 17 December 2026: the owner deletes it.

#### G3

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
| 4 | Driver | Use the product-specific URL settings in the driver, `test/fixtures/app-process.ts` and the install check. Filter inherited `LUCIDIO_PRODUCT*` variables. Since PR #111, [the driver settings](../../../../test/fixtures/product-settings.ts) omit `LUCIDIO_PRODUCTS` by default. The [browser capture scenarios](../../../../test/acceptance/browser-capture.steps.ts) explicitly select ChatGPT Web. Check that the packaged app ignores development settings. | Load products from the catalog. |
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

**Outcome.** `test/fixtures/claude/` has the samples of the traffic of Claude, and a README with the facts. They are the contract for the reader of Claude. T06 changes only test files. It used the second sample (G1b), with the account in use (M7).

**Specification first.** A unit test, `test/unit/claude-fixtures.test.ts` (new):

```gherkin
  Scenario: The samples of Claude have fake values only
    Given the files of the folder of the fixtures of Claude
    When the check reads each file
    Then each JSON file and each stream file has a correct form
    And each email is at "example.com" or "example.org"
    And no file has a request header, a cookie or a token
    And each protobuf sample is a tree in the form of rule 15
    And the README names each file, and the fact that it shows
```

It failed first because the folder did not exist.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | The specification. | The worker writes each sample from the recording of G1b, with fake values. A protobuf sample is a tree in the form of rule 15. Where the recording has two readings of a value, the worker selects one. The README tells the facts: the paths, and the form of each request and of the answer stream. It also tells the field numbers that the reader uses. It says for each fact of C1 to C5 and of F1 to F10 if the sample confirms it. The fixture of the account request comes from the field names of F7, and the README says so. The sign-in hosts are those of T07. |
| 2 | Unit | `claude-fixtures.test.ts`: the loader gives each sample by its name, as the loader of the ChatGPT fixtures does. For a protobuf sample, it gives the bytes that the page sends or receives. It makes the message from the tree, and puts it in a frame or in an event stream when the sample has one. Each form in a tree has one meaning (T28), so the test code knows the bytes of each value. `ProtobufMessage` reads these bytes back to the same fields. | `test/fixtures/claude/claude-fixtures.ts`, with test code that makes the bytes of a message from a tree. The app has no such code. |

**Rules for the recording.**

- The worker reads the recording only where it is, and copies no part of it. No fixture, test, document, commit message or report has a value of the recording.
- The recording can have data of the owner's account (M7). No sample gets it: the samples have fake values, a short fake list of tools, and no field of a device.
- A step of the sample list that the recording does not show gets no sample. The worker does not guess a form. The README names the step.

**The result.** T06 wrote 25 samples, the README, the loader, and `test/fixtures/message-tree-bytes.ts`, which makes the bytes of a message from a tree. The samples do not show the end of an answer: see [the result of T06](#the-claude-web-app-what-we-know). T30 adds the samples of the compressed frames.

**Done when** the owner deleted the recording. The manager did these three things on 12 December 2026:

1. The README is the source of the facts. This plan keeps the facts C1 to C5 and F1 to F18 as the history of the samples, and says which of them the samples confirm.
2. The manager compared the facts with the line contract. The contract has each value that the reader needs (the owner's decision 5).
3. The manager wrote the scenarios of the first part of the reader line into `claude-capture.feature`, with their final words. The scenarios of the second part come after T30.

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
| 1 | Unit | `claude-product.test.ts` (new): the ID `claude-webapp`, the name, the start page `https://claude.ai/`, the partition `persist:claude`, no own requests, the availability `development`, the sign-in hosts `accounts.google.com` and `accounts.youtube.com`, and recording rules with no path. | `capture/claude/claude-product.ts` |
| 2 | Unit | `product-catalog.test.ts` checks the catalog order of ChatGPT and Claude. A packaged app gets only ChatGPT. A development build gets both by default. With the traffic recorder and two offered products, the start stops (rule 10). | `WebProduct` gets `availability`. `shell/product-catalog.ts` and `LaunchSettings` |
| 3 | Unit | `claude-reader.test.ts` (new): the reader names each `POST` to the origin of Claude, with no body. A streamed answer to such a request gives one `unknown-request` gap line, with the endpoint and with no text of the body. An answer that does not stream gives no line. | `capture/claude/claude-reader.ts`, with the general class `UnknownRequest` |
| 4 | Unit | `claude-reader.test.ts`: a stop of the capture with the cause crash, detach or enable gives a `capture-stopped` gap line with `claude-webapp`. A quit gives no gap line for the stop. | `ClaudeReader` |
| 5 | Driver | A second test site acts as Claude, with a start page, a sign-in and a path that answers with a stream. It uses the server code of the first test site. The driver gives an address to each product. | `LaunchSettings` reads `LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP`. Until T08, the app shows the first product of the list. |

**Refactor.** The two readers share only the general classes of `capture/`. If the reader of Claude needs code that `ChatGptReader` has, for example for the stops, move that code to `capture/`. Do not copy it, and do not make a parent class.

**The sign-in hosts and the recording rules.** The sign-in hosts are those of the Google sign-in. Google goes to `accounts.youtube.com` after 2-Step Verification, as the declaration of ChatGPT says. The owner signed in with Google with these hosts on 13 December 2026 (T26). T28 gives Claude its recording rules. Until T28, the traffic recorder is not correct for Claude, and the owner does not record Claude.

### The binary traffic of Claude

#### T27 · A reader gets the exact bytes of a body

**Outcome.** A reader can ask for the bytes of the bodies of a request (rule 14). Then the tap gives the exact bytes of the request body and of the response data. A reader that does not ask gets text, as today. The reader of ChatGPT and the scenarios of today do not change.

**Facts of CDP.** Two checks in Electron 45.5.0, with Chromium 156.0.8078.109, on 11 December 2026, with a local page and a local server:

- The request event has the body as text, in `postData`. A body that is not UTF-8 text gave one character for each byte. The body `0a 02 c3 a9`, which is UTF-8 text, gave three characters: `0a`, `02` and `e9`. Thus the text does not always tell the bytes.
- `Network.getRequestPostData` gave the exact bytes in each case. For a body that is not UTF-8 text, it gave base64, with `base64Encoded: true`. For a body that is UTF-8 text, it gave the text.
- For a Blob body, the request event has no `postData`. `Network.getRequestPostData` gave its bytes in the same way.
- The request event has the headers of the request, with each name as the page wrote it. A header that `fetch` sent as `Content-Encoding` came with this name. A header that `XMLHttpRequest` sent as `Content-ENCODING` came with that name. The body of a request with the value `gzip` in this header came as the compressed bytes.
- For a form with a file that the script of the page made, the request event has no `postData`. `Network.getRequestPostData` gave the body, with the bytes of the file. For a file from a file input, CDP gives no body: see "Where the facts are" in the [browser capture plan](../browser-capture/lucidio-app-browser-capture.md).

The tap of today uses `postData` when the request event has it. It makes text from each piece of the response data with a UTF-8 decoder, which changes bytes that are not UTF-8 text.

**Specification first.** A test in Electron, in `test/interface/network-tap.electron-test.ts`:

```gherkin
  Scenario: A reader gets the exact bytes of a binary body
    Given a reader that asks for the bytes of the bodies of a request
    When the page sends the request with a binary body
    And the server answers with a binary body in two pieces
    Then the request event has the exact bytes of the request body
    And the bytes events have the exact bytes of the response body
    And no event has a body as text
```

It fails first because `ReadBodies` has no member `bytes`, and the tap gives text.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Interface, Electron | The specification, with three request bodies: bytes that are not UTF-8 text, the bytes `0a 02 c3 a9`, and a Blob. The response has the media type `application/proto`, and bytes that are not UTF-8 text. | `ReadBodies.bytes`. The request event gets `bytes`, and the new event `bytes` has a piece of the response data. The `data` event does not change. For a reader that asks for bytes, the tap asks `Network.getRequestPostData` for the body, and does not use `postData`. It gives each piece of the response data with no decoder. |
| 2 | Interface, Electron | A request with the header `content-encoding: gzip`: the request event has the bytes with this encoding removed. The header `Content-ENCODING: GZIP` gives the same result. The value `identity` gives the bytes with no change. Three bodies each give the `lost` event and no bytes: a body that is not correct gzip, a body with another content encoding, and a gzip body of more than 16 MiB after the tap removes the encoding. | The tap removes the encoding (rule 14), with the asynchronous `gunzip` of `node:zlib` and `maxOutputLength`. The comments of `NetworkTap` and of `shell/signed-in-requests.ts` tell that the tap reads this one request header. Today the second comment says that `SignedInRequests` is the only code that reads a request header. |
| 3 | Interface, Electron | A lost body and a stop of the capture give the same events as today, also for a reader that asks for bytes. | One function gives a body to the two kinds of reader. |
| 4 | Guard | The tests of the tap of today, `chatgpt-reader.test.ts` and `traffic-recorder.test.ts` pass with no change. `chatgpt-reader.ts` and `traffic-recorder.ts` do not change. The `data` event has text as today, and a reader that does not ask for bytes never gets the `bytes` event. | — |

**Refactor.** The tap has one way to get a body, for text and for bytes. Do not copy the body commands.

#### T28 · The traffic recorder records the chat of Claude

**Outcome.** A recording of Claude has a body only for the paths that Claude lists. A protobuf body is in the file as a tree that a person can read, with its tokens and its IDs replaced (rule 15). Thus the second sample (G1b) can give the fixtures. A recording of ChatGPT does not change.

**Specification first.** Two unit tests, in `test/unit/traffic-recorder.test.ts`:

```gherkin
  Scenario: A recording has a body only for the listed paths of the product
    Given a product that lists the path "/rpc/Send" with protobuf bodies
    And the product lists the path "/api/*/upload" with only the response body, as text
    When the page sends a request to "/rpc/Send", to "/api/org-1/upload" and to "/api/org-1/account"
    Then the lines of "/rpc/Send" have the request body and the response body
    And the lines of "/api/org-1/upload" have the response body, and no request body
    And the lines of "/api/org-1/account" have no body

  Scenario: A protobuf body is recorded as a tree with no token and no ID
    Given a product that lists the path "/rpc/Send" with protobuf bodies
    When the page sends a message with a text, a number, a UUID, a message in a message, and 32 bytes that are not text
    Then the request line has the tree of the message, with a key for each field number
    And the tree has the text and the number
    And the tree has a placeholder in the place of the UUID
    And the tree has the count 32 in the place of the bytes
```

They fail first because `RecordingRules` has no `pathsWithBody`, and a line has no `protobuf`.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `protobuf-message.test.ts` (new): the class reads the fields of a message from its bytes: a varint, a 32-bit value, a 64-bit value and a value with a length. It gives a field by its number, also a field that occurs more than one time. It gives a varint as a `bigint`, so a varint of 10 bytes is exact. Bytes that are not a correct message give a cause, and no field. A correct message has only field numbers from 1 to 536870911, and only the wire types 0, 1, 2 and 5. Each tag has 5 bytes or fewer, each varint has 10 bytes or fewer and 64 bits or fewer, and no value goes past the end of the bytes. Thus a frame, and bytes that start with zeros, are not a correct message. | `capture/protobuf-message.ts`, with no import |
| 2 | Unit | `protobuf-message.test.ts`: the readings of a value with a length. It is text when its bytes are UTF-8 text with no control character other than a tab and the end of a line. It is a message when all of its bytes parse as a message. The text `en-US` has the two readings. `ProtobufFrame` gives the flag and the message of a frame. A frame whose length is not the count of its bytes gives a cause. | `ProtobufMessage` and `ProtobufFrame`, in the same file |
| 3 | Unit | The first scenario. A `*` in a listed path matches one part of a path, and not two. A listed path on another host gets no body. A product with no list is read as today. | `RecordingRules` moves to `capture/recording-rules.ts` (new, with no import), and gets `pathsWithBody`. `TrafficRecorder.reads()`. `shell/app-capture.ts` gives the recording rules to the recorder. |
| 4 | Unit | The second scenario, and each form of the table of the forms below. A field that occurs more than one time is a list. A value with two readings has the two readings. A varint of more than `Number.MAX_SAFE_INTEGER` has its exact digits. A message at level 17 is not read as a message. | `traffic-record/protobuf-tree.ts` (new). The recorder asks for bytes for a path with protobuf bodies, and reads the `bytes` events. `RequestLine` and `ResponseLine` get `protobuf`. |
| 5 | Unit | The forms of rule 15: a request body that is a frame, a response of `application/proto`, and an event stream in which each `data` is base64 of a frame. For a stream, the line has the list of the trees, in the order of the events. The same ID in two events gets the same placeholder. A response of JSON on a protobuf path is recorded as text. | `TrafficRecorder`, with the general `ProtobufFrame` and `EventStreamParser` |
| 6 | Unit | A stream with four events that the recorder cannot read: a frame with the flag 1, base64 that is not correct, a frame whose message is not correct, and a frame with the flag 2 at the end of the stream. Each of them is in its place in the list, with `unread` and its size. Each other event has its tree. | `TrafficRecorder` |
| 7 | Unit | Three bodies of one message or one frame that the recorder cannot read: a body that is not a correct message and not a frame, a frame with another flag than 0, and a tree of more than 1 MiB. For each, the line has the size of the body, and `unread` with the cause. It has no part of the body. A stream of more than 1 MiB keeps the trees that fit, and has `truncated`. | `TrafficRecorder` and `traffic-line.ts` |
| 8 | Unit | `claude-product.test.ts`: Claude lists the paths of the table below, with the bodies of the table, and no other path. | `ClaudeProduct.recordingRules` |
| 9 | — | See the changed rule fail one time: import `capture/exchange.ts` in the recorder, run `bun run boundaries`, and remove the import. | `.dependency-cruiser.json`: the traffic recorder can import four files of `capture/`: `network-event.ts`, `recording-rules.ts`, `event-stream-parser.ts` and `protobuf-message.ts`. The rule also checks `import type`. |
| 10 | — | No test: a person reads these texts. | The README tells that a recording of Claude has a body only for the listed paths. The comments of `TrafficRecorder` and of `traffic-line.ts` tell the new fields. |
| 11 | Unit | For a product that lists its paths, the line of a frame of a WebSocket has the size of the frame in `bytes`, and no `data`. No text of the frame is in the recording. For a product with no list, the line of a frame is as today. | `TrafficRecorder`, and `FrameLine` in `traffic-line.ts`. The README tells it. |

The forms of a tree. A key that is a word is never a field number, so each form has one meaning:

| A value of the message | Its form in the tree |
|---|---|
| A message | A JSON object with one key for each field number: `{ "1": …, "2": … }` |
| A field that occurs more than one time | A list of its values, in the order of the message |
| A varint of `Number.MAX_SAFE_INTEGER` or less | A JSON number |
| A larger varint | `{ "varint": "18446744073709551615" }`: the decimal digits of the value, with no sign |
| A 32-bit value | `{ "fixed32": "0000803f" }`: its 4 bytes as hex digits, in the order of the message |
| A 64-bit value | `{ "fixed64": "000000000000f03f" }`: its 8 bytes as hex digits, in the order of the message |
| A value with a length that is text | A JSON string, after the redaction |
| A value with a length that is a message | The form of a message |
| A value with a length that can be the two | `{ "text": …, "message": … }`. When one reading would show a token or an ID that the rules find in one of the two readings, the tree has only the other reading. When each reading would show such a value, the tree has `{ "bytes": … }`. Since ER25 (#201), a value whose size times the count of found values is more than 64 Mi also has `{ "bytes": … }`. |
| A value with a length of 0 | `{ "bytes": 0 }` |
| Another value with a length | `{ "bytes": 32 }`: the count of its bytes |
| A field that the product leaves out, for example `2.15.4` of Claude (ER01, #117) | `{ "bytes": 32 }`: the count of its bytes, for each wire type |
| The message of a frame with the flag 1 (T29) | `{ "compressed": "gzip", "message": { "1": … } }`: the name of the compression, and the form of a message. The name is `gzip`, `zstd` or `br`. |
| In a stream, an event that the recorder cannot read | `{ "unread": "frame flag 2", "bytes": 2 }` |

A tree has 16 levels of messages or fewer. At level 16, the recorder does not read a value with a length as a message: the value is text, or the count of its bytes. Thus bytes with many levels of lengths cannot make the recorder slow, and cannot stop it.

The paths that Claude lists:

| Path | Request body | Response body | Why |
|---|---|---|---|
| `/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/PerformAction` | protobuf | protobuf | The prompt, the stop and the settings of a draft (F2, F4, F5) |
| `/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/StreamTimeline` | protobuf | protobuf | The answers (F3) |
| `/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/GetNewConversationDefaults` | protobuf | protobuf | A new conversation. Its response can have the model. |
| `/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/ReadConversation` | protobuf | protobuf | A conversation that the person opens again. Its response can have the model. |
| `/api/*/upload` | Not read | text | An upload (F8). The request has the bytes of the file, so the recorder does not read it. The reader needs only the response (T22). |
| `/api/organizations/*/model_selector_state/chat` | text | text | The model that the person selects (F6) |
| `/api/auth/logout` | text | text | The sign-out (F10) |

Claude does not list the account request (F7), because its response has the name of the account. If the fixtures show that the reader needs one more path, the manager adds it here first.

**Refactor.** The recorder has one function for a text body, and one for a protobuf body. `ProtobufMessage` is the only code that reads the bytes of a message, and `ProtobufFrame` is the only code that reads a frame. The reader of Claude uses the first from T14, and the second from T15.

**Guards.** `traffic-recorder.test.ts`: each test of today passes, because ChatGPT lists no path. Only the call that makes the recorder can change, because the recorder now gets the recording rules. `traffic-redaction.test.ts` passes with no change, because the rules of the redaction do not change.

#### T29 · The traffic recorder reads a compressed frame

**Outcome.** A recording of Claude has the tree of each compressed message of an answer stream, with the name of its compression (rule 15). Thus the third sample (G1c) can show each message of an answer. A recording of ChatGPT does not change.

**Specification first.** A unit test, in `test/unit/traffic-recorder.test.ts`:

```gherkin
  Scenario: A compressed message of a stream is recorded as a tree
    Given a product that lists the path "/rpc/Stream" with protobuf bodies
    When the page gets a stream with two events: a frame with the flag 0, and a frame with the flag 1 whose message has gzip
    Then the response line has the tree of each of the two messages, in the order of the events
    And the tree of the second message names the compression "gzip"
    And the tree of the second message has a placeholder in the place of a UUID
```

It fails first because the recorder writes `unread` for a frame with the flag 1.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `message-compression.test.ts` (new): the class removes gzip, zstd and brotli from the bytes of a message, and names the compression: `gzip`, `zstd` or `br`. It tries them in this order, and uses the first that gives bytes with no error. Bytes with none of the three give a cause. A message of more than 4 MiB after the removal gives a cause, and the class does not try the next compression. A message of 0 bytes gives the cause of bytes with none of the three. The bytes that the class gives have their own memory, so they hold no bytes of another message. The test runs in Node.js and in Bun. | `capture/protobuf-message.ts` gets the interface `MessageCompression`, with no import. `shell/message-compression.ts` (new) has the class `ZlibMessageCompression`: the synchronous functions of `node:zlib`, each with a `maxOutputLength` of 4 MiB. The class copies the bytes of each message, as `NetworkTap` does: `node:zlib` can give a small message as a view of memory that it shares with other messages. |
| 2 | Unit | The specification, with each of the three compressions. A request body that is one frame with the flag 1 has the same form in its line. The same ID in a compressed message and in a message with no compression gets the same placeholder. | `ProtobufFrame` tells three facts of its flag: its message is compressed, the frame ends a stream, and the flag has a bit that the protocol does not name (`unknownFlag`). `ProtobufTrees` gets the `MessageCompression`, and reads a frame with the flag 1. `TrafficRecorder` gets it from `shell/app-capture.ts`, as a necessary parameter. `traffic-line.ts` gets the form. |
| 3 | Unit | Five events that the recorder still cannot read. Each stays in its place in the list, with `unread` and its size. Three of them are frames with the flag 1: one has none of the three compressions, one has a message of more than 4 MiB, and one has bytes that are not a correct message after the removal. The fourth is a frame with the flag 2 or 3. The fifth is a frame whose flag has another bit, for example the flag 5: the recorder does not remove a compression from it. The tests of T28 that have a frame with the flag 1 as an event that the recorder cannot read change: see rows 6 and 7 of T28. | `ProtobufTrees` |
| 4 | Guard | The limits of T28 apply to the tree of a compressed message: a tree of more than 1 MiB, and a stream of more than 1 MiB. | — |
| 5 | — | See the rule of the recorder fail one time: import `node:zlib` in `traffic-record/protobuf-tree.ts`, run `bun run boundaries`, and remove the import. | `.dependency-cruiser.json` does not change. |
| 6 | — | No test: a person reads these texts. | The comments of `ProtobufFrame`, `ProtobufTrees`, `TrafficRecorder` and `traffic-line.ts` tell the flags and the new form. The README tells that the recorder reads a compressed message of Claude. |
| 7 | Integration (Electron) | `product-facts.electron-test.ts`: with the traffic recorder on, a page gets a stream with one compressed frame of each of the three compressions. The traffic file has the tree of each message. The test came from the review of T29: it shows that the compressions work in the runtime of the app. | — |

**Refactor.** `ProtobufFrame` is the only code that reads the flag of a frame. `ZlibMessageCompression` is the only code that removes the compression of a message. The reader of Claude uses the two from T15. It reads the message of a frame only when the frame does not end a stream and has no unknown flag.

**Guards.** Each other test of `traffic-recorder.test.ts` and of `protobuf-message.test.ts` passes with no change, apart from the call that makes the recorder. The tap does not change: it still removes gzip only from a request body (rule 14).

#### T30 · The fixtures of Claude have the samples of the compressed frames

**Outcome.** The fixtures show each message of an answer stream, also the messages that Claude compresses. The README tells the event that ends an answer. T30 changes only test files. It uses the third sample (G1c). A new worker does T30, with the README of the fixtures and the notes of the worker of T06: the session of that worker is archived.

**Specification first.** A unit test, in `test/unit/claude-fixtures.test.ts`:

```gherkin
  Scenario: A sample of a compressed message gives a compressed frame
    Given a stream sample with an event that names the compression "gzip"
    When the loader gives the events of the stream
    Then the frame of that event has the flag 1
    And the message of the frame has the fields of the tree, after the removal of gzip
```

It fails first because the loader does not know the form of a compressed message.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | The specification, with each compression that the recording of G1c names. The check of the form of a tree accepts a compressed message in the form of rule 15, and only as an event of a stream. | The loader compresses the bytes of the message with `node:zlib`, with the compression that the tree names. The app has no such code. |
| 2 | Unit | The specification of T06 passes for each new sample and each changed sample. | The worker makes each answer stream sample complete from the recording of G1c, with fake values: each event has a tree. A sample of the second recording that G1c does not show again stays as it is, and the README says so. The samples show the end of a complete answer, the end of a stopped answer with text, and a prompt after a change of the model inside a conversation. |
| 3 | — | No test: a person reads the README. | The README tells the event that ends an answer, and where all the text of an answer is. It says for the facts F6, F13 and F14 if the new samples confirm them. Its open point about the compressed frames is closed, or it names what is still open. |

**Rules for the recording.** The rules of T06 apply. The worker reads a traffic file only after the owner said that the app quit. A complete file ends with the line `capture-stopped`. The third recording also has the requests of a sign-in, and it can have the requests of one press of "Continue with Google" (see the result of G1c). Thus T30 has two more rules:

- **A check first.** Before the worker reads the content, a script checks that the file has no email address, no cookie and no known form of a token. The script prints only counts and kinds, and never a value. If the check finds one, the worker stops, changes nothing, and reports the count, the kind and the path of the request.
- **No sample of the sign-in.** The worker writes no sample from the requests of the sign-in or of the Google button.

**If no compression gives bytes.** Then the recording has `unread` for each compressed frame. The worker stops, and reports the count and the sizes of these frames. The manager and the owner decide the next step (see [Risks](#risks)).

**Done when** the owner deleted the recording. Then the manager compares the new facts with the line contract. The manager also writes the scenarios of T15, T17, T20, T21 and the second scenario of T19 into `claude-capture.feature`, with their final words.

**The result, 13 December 2026.** T30 is merged, in pull request 87. Each of the 26 compressed frames of the recording was gzip, so the stop rule of T30 did not apply. The check before the content found no email address, no cookie and no known form of a token. The worker changed only test files: eight samples, the README, the loader and its test.

- **The facts** are F19 to F27 in [The Claude web app: what we know](#the-claude-web-app-what-we-know), with the list of the samples.
- **The review of the pull request** found two things before the merge. The first commit lost a fact of the second sample: the tool that reads a page. The worker put that sample back with a new name. The description did not have the result of the check of the recording, and it did not name the second traffic file of the folder. The worker added the two.
- **The manager did the two steps of "Done when" in version 17,** before the owner deleted the recording: the owner asked for version 17 on 13 December 2026. The line contract does not change, and the feature file has the nine scenarios of the second part. No step of the manager needs the recording.
- **One step is left:** the owner deletes the recording (see the result of G1c).

### The product bar

T08 to T11 describe the original implementation. The [title menu](title-bar-agent-switcher.md#what-the-employee-sees) now provides switching and pinned shortcuts. See the [current rules](#rules) for when the picker appears.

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
| 2 | Unit | `app-window-selection.test.ts`: each selection saves the product. A window starts with the saved product. Since ER16 (#208), a selection whose page the app cannot make or show saves nothing. | `AppWindow` and `AppState` |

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
| 1 | Interface (Electron) | `app-window.electron-test.ts`: when the employee closes a window, the window goes out of view, its sessions end, and then its pages close. Since ER15 (#155), the window holds its pages before it goes out of view. The window stops its close one time only, while its sessions still end. It does not stop the close after its sessions ended: in Electron, a window that stops its close also stops the quit of the app. `capture-session.electron-test.ts`: the session gives one quit stop to its reader, and no detach stop. The tap can still read the bodies from the page. Nothing starts the capture again. | `AppWindow` and `CaptureSession` |
| 2 | Unit | `app-capture.test.ts`: a closed window ends only the sessions of that window. The event log stays open. A later quit ends the other sessions, and closes the log one time. No session ends two times. A quit that starts while a window ends its capture waits for that window. | `AppCapture` |
| 3 | Integration (Electron) | `app-capture.electron-test.ts`: one of two windows closes while its page gets an answer. The response line that is not complete is in the log before the quit, and the other page is still recorded. | `AppWindow` asks `WindowPages` to end the capture of its pages, and `WindowPages` asks `AppCapture` (`PageCaptures.endPages()`). `AppWindows` knows no page and no capture, so it does not change. |
| 4 | Integration (Electron) | `app-capture.electron-test.ts`: the employee quits with two windows open. The app ends. Each session ended one time, and the event log closed one time. | At a quit, `AppCapture` ends each session first. Then no window stops its close. |
| 5 | Unit | `app-windows.test.ts`: a window that starts to close is not the window in front. A product item of the menu then changes the window that had the focus before it. When each window closes, the item does nothing. This row came from the review of T13. | `AppWindow` tells that it closes (`isClosing`), and `AppWindows` reads it. |

**Guard.** The scenario "An answer that has not ended is recorded when the employee quits".

### The sign-in window

#### T26 · The employee signs in with Google in a sign-in window

**Outcome.** The employee signs in to Claude with Google in the app (M12). The Google sign-in opens in a small window of the app. Each other new window still opens in the default browser.

**Before T26 started: the open point.** The app from before T26 refused the Google window, so we did not see its addresses. The owner did this check with that app:

1. The owner presses "Continue with Google" in Claude. The default browser opens the address of the Google window.
2. The owner copies the console line of the development build for this window: `Lucidio refused a new window for <host>, and sent the link to the default browser.` The line has the host only.
3. The owner reads the value of `redirect_uri` in the address of the default browser, and gives the manager only this value. The value has no token and no name of an account.

The console line tells where the window starts. Claude can ask for a window on `claude.ai` that then goes to Google, and the default browser shows only the last address. The value of `redirect_uri` tells where the window goes after the sign-in.

The start or the end can be an address of `claude.ai`, or of a host that is not a sign-in host. Then rule 13 refuses the window, or stops its last page. In this case the manager changes rule 13 or the sign-in hosts first. Else rule 13 stays.

**The result of the check.** The owner did it on 13 December 2026, in the app of the third sample (see the result of G1c).

- **The start.** The console line named `accounts.google.com`, and no line named `claude.ai`. The default browser showed the page `/v3/signin/accountchooser` of that host.
- **The end.** The value of `redirect_uri` was `gis_transform`. It is not an address, and it names no host. Thus the check could not show the last page of the window.
- **The decision.** The start is a sign-in host of Claude, and the end names no other host. Thus rule 13 and the sign-in hosts stayed as they were.

**The live sign-in.** On 13 December 2026, the owner signed in to Claude with Google in a sign-in window, and the sign-in worked. The owner used a development build of the branch of T26 at commit `b096c39`. `main` has the same files at commit `c52536c`. One second step of the Google sign-in did not work: the passkey of the Mac with Touch ID (see [Risks](#risks)). G2 does this scenario again, and the scenario of the restart.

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
| 3 | Interface (Electron) | The second scenario. The address of the AI product has a code in the test, and the default browser gets no address. The same result for a navigation and for a redirect to a host that is not a sign-in host. The same result when the first address of the window redirects to the AI product. A development build writes a console line with the host only. The app refuses a new window that the sign-in window asks for, and the default browser gets its link. The app attaches no debugger to the sign-in window. | `SignInWindow` |
| 4 | Interface (Electron) | A page with two open sign-in windows closes: the two windows close. When the window of a page starts to close, the sign-in windows of its pages close at once, before the capture of the pages ends (T13). | `ProductView` keeps the sign-in windows that it opened, and closes them. `AppWindow` tells its pages when it starts to close. |
| 5 | Interface (Electron) | The test sign-in page has a `beforeunload` listener. The sign-in window still closes, with no dialog. Thus it does not stop a quit: in Electron, a window that stops its close also stops the quit of the app. | `SignInWindow` stops the event `will-prevent-unload` of its page. |
| 6 | Interface (Electron) | The page names options of the window in the features of `window.open`. The features set the size of the sign-in window. They cannot show it, hide it, keep it in front, or stop the employee from closing it. | `SignInWindow` gives the options of rule 13 to Electron. Electron sets them after the features of the page. |
| 7 | Interface (Electron) | After a page closed its sign-in windows, it refuses a new sign-in window, and the default browser gets no address. A development build writes a console line with the host only. A sign-in window that Electron gives after that closes at once, with no message. | `ProductView` |

Rows 6 and 7, and the test of the first address in row 3, came from the review of T26.

**Refactor.** A page and a sign-in window use one class for the navigation rule, with the hosts as its input. Do not copy the rule. The class is `NavigationRule`. A window with pages and a sign-in window also use one class for the presentation: `ScreenPresentation`.

**Guard.**

- `product-view.electron-test.ts`: the page still refuses a new window for a host that is not a sign-in host, and a new window for the host of the product. The default browser gets the link.
- `app-windows.test.ts` and `app-menu.electron-test.ts`: with a sign-in window in front, a product item of the menu changes the window with pages that had the focus last. The app quits when the last window with pages closes.
- The scenario "A new window uses the sign-in of its AI product".

**More facts of Electron 45.5.0,** from the work of T26:

- A new window gets only some settings of the page that opens it. The setting for the developer tools is not one of them. Thus `SignInWindow` sets it.
- A new window keeps the link to the page that opened it only when the two have the same sandbox setting. Thus a sign-in window stays in a sandbox, as the page does.
- Electron sets the options of the app after the features of the page. The features can name only the options of a list in the program of Electron. The app sets 13 options of that list (rule 13), and the presentation sets `show`. The list does not have `kiosk` or `fullscreen`.
- Electron also closes a sign-in window when its page is deleted. The app closes it itself, because rule 13 closes it earlier: when the window of the page starts to close.

**For later.** These points have no ticket:

- The test driver counts a sign-in window as a window of the app. No acceptance scenario opens one today. A later scenario that opens one must change the driver first.
- On Linux, a sign-in window has the menu bar of the app, and no app icon.
- A page can name the place of a sign-in window. We did not check if a page can put the window outside of the screen.

### The reader of Claude

These rules apply to T14 to T23, to T31 and to T32:

- The scenarios are in `claude-capture.feature`. Each starts with `Given the Lucidio app offers only Claude`.
- **The line has two parts** (the owner's decision 7). The first part does not read the answer stream: T14, T16, T18, the first scenario of T19, T22 and T23. It is done: its scenarios are in the feature file with no `@wip`, and they pass. The second part reads the answer stream: T15, T17, the second scenario of T19, T20 and T21. It waited for T30. Version 17 has its scenarios with their final words. They were in the feature file with `@wip`, and each ticket removed the tag of its scenarios. The second part is done: its nine scenarios have no `@wip`.
- **T31 goes between the two parts.** It does not read the answer stream, but it needs two samples of T30. It goes after T30 and before T15.
- **T32 comes after the two parts.** It comes from the live run (G2), and it does not read the answer stream.
- The tickets of a part go one after the other, in their order. Each ticket changes `claude-reader.ts`.
- **The [README](../../../../test/fixtures/claude/README.md) of the fixtures** is the contract for the traffic. A ticket reads a field by the number that the README gives. The reader never reads the fields `1.1.2.42` and `1.1.2.43` of a conversation event: they had a device of the person.
- Each ticket adds its part of the chat to the test site of Claude, in the form of the fixtures (a driver row).
- Each ticket follows rule 11.
- The reader asks for the bytes of each protobuf body (rule 14), and reads it with the general `ProtobufMessage`. It checks the type of each field that it reads. A field of the wrong type is a body that the app cannot read (T19).
- **The model of a prompt** is the last model that the page named before it (the owner's decision 4). T14 keeps the model of a prompt and of a model change. T31 adds the model of the action of field 27: a change of the model inside a conversation. T15 adds the model of a conversation event. The reader of T14 and of T31 keeps one last model for a page. From T15, the reader keeps the last model for each conversation, and no longer reads the `PATCH`: the owner decided it on 13 December 2026 (decision 1 of "The decisions after T30").
- Some frames of an answer stream are compressed (F14). The reader removes the compression with the `MessageCompression` of T29, and then reads the message. A frame whose compression the reader cannot remove is an event that the reader cannot read (see "The answer of a prompt" below).
- **A redirect and an HTTP error end a request** when the status comes, as the general `Exchange` says (T16). The request gets no more events, and the reader ignores the end of the request that comes next. The request to the new address of a redirect is a new request, with the same request ID.
- **Differences from the reader of ChatGPT** (rule 11). T19 wrote them in the README of the fixtures, and T24 writes them in the log structure.
  - **The user.** Claude resets the user to `unknown` on a signed-out response, successful logout or an account object without an email. Since ER06 (#116), a confirmed sign-out always sets `unknown`, also when the body of the sign-out is lost after a status from 200 to 299. An account response of a request that started before the sign-out does not set the user after it. ChatGPT keeps its last user when the account response lacks an email. The [capture design](#capture) has the order of the account responses. See [Risks](#risks) for shared sign-in across windows.
  - **The error lines.** Before T15, the reader gives an error line only for three kinds of failed request (T18, T19, T22, T31):
    - A request of `PerformAction` that can be a prompt: a prompt request, a request with an `unreadable-request` gap line, or a request whose body the tap could not get.
    - The upload of a file. Its error line has no thread ID and no file ID.
    - From T31, a change of the model inside a conversation: the action of field 27. Its error line has the conversation ID as its thread ID, when the reader can read it. The next prompt has no model in its request (F24), so a change that fails can make the later prompt lines wrong, and the log must show it. The reader keeps the model of the change: it does not put the model back.

    A failed account request, sign-out or `PATCH` of `model_selector_state` gives none. After a failed `PATCH`, the first prompt of the new conversation names its model, so no prompt line is wrong. A failed action of the fields 3, 9 and 15, and a failed action that the reader does not know, also give none. Such a request has no prompt and no answer. The reader of ChatGPT writes an error line for its account request. The upload (T22) and the stream request (T15) follow rule 11 of the browser capture plan: a failed request gives an error line. From T17, a failed stop also gives an error line.
- **A body that the tap could not get** gives a `not-available` gap line, as rule 14 of the browser capture plan says. This is not a difference from the reader of ChatGPT. T19 added the gap line. Since ER22 (#215), its message names the cause: a time limit, a refusal of the browser, a content encoding, or a size of more than 16 MiB. Only the message of a time limit names 5 seconds.
- **A request to a connector (T32).** The page sends `POST /v1/toolbox/shttp/mcp/<connector ID>` to each connector of the account. This is not a request of the chat. The reader does not name it: it reads no body of it, and writes no line for it. This follows rule 13 of the browser capture plan, as the reader of ChatGPT does for the address that processes an upload.
- **The answer of a prompt (T15 to T21).** The manager decided these rules on 13 December 2026, with the facts F19 to F26. They follow rules 6, 9, 10, 12 and 13 of the browser capture plan (rule 11 of this plan).
  - **An open answer.** A prompt names its answer message in `2.2` (F4). The answer is open from the prompt request. The events of the answer are in a stream of the conversation: its message, its groups and its blocks have the ID of the answer message (F22). The reader knows the conversation of a stream from the frame of the stream request.
  - **A failed prompt request.** It gives its error line (T18). The page can send a prompt again with the same IDs (F9), so one answer can have more than one try. Then an open answer with the same answer message ID stays as it is. Since ER10 (#199), a failed try ends an answer that did not start only when no other try is pending and none succeeded. The owner decided this on 17 December 2026 (decision 6 of the review). Then the answer gets no response line. The owner also decided on that day: a try that is still open when its answer ends at the next prompt gives no line of that answer later. The events of that answer, the success of the try and its abort give no line. Its failure gives only its own error line. Its end does not end the answer of the next prompt. Only a try that finished after a status from 200 to 299 succeeded. A finish after another status, or with no status, is a try with no known result. An abort of the prompt request by the page is also a try with no known result. It gives no error line, and it does not end the answer by itself. If a try succeeds, another fails and no answer comes, the answer stays open. An answer that started stays open: its events come in the stream, and it ends as each other answer does. The owner accepted this rule on 13 December 2026. In version 17, a failed prompt request ended its open answer in each case. Then the text of an answer that started was lost, and one `seq` had no line: the response line takes its `seq` at its first text (rule 6). Until ER10, a failed try ended an answer that did not start, also when another try was pending or had succeeded. Since ER07 (#124), the answer of a try that gives no new prompt line names the user of the last prompt line. The error line of each failed try names the user who sent that try.
  - **A prompt with no answer message ID.** A prompt with no `2.2`, or with an empty `2.2`, gives its prompt line. It ends the open answer of its conversation, as each other prompt does. No event can name its answer. In T15, the reader opens no answer for it, and its answer gives no line. From T19, the reader opens an answer with no ID for it: see "An answer that the stream does not name". A `2.2` of the wrong type is a prompt request that the reader cannot read (T19).
  - **The end.** An answer ends at the event with `1.1.3.7` = 1 on its answer message (F20). Then the reader writes the response line, with all the text of the answer (F21) and the thread ID of the prompt. The line is complete. An answer with no text gives a response line with an empty text, as rule 13 says.
  - **An end with no completion.** An open answer ends with no completion in three cases. The first: an event of its answer message came, and then its conversation has no open stream any more, because the last one ended, failed or was aborted. The second: the next prompt of its conversation comes. The third: the capture stops. Then the response line has the text so far and is not complete (rule 12). If no event of the answer message came, the answer gets no response line. An answer with no event of its answer message stays open when a stream ends, because the page can open a new stream before the answer starts. The reader ignores a later event of an answer that ended.
  - **A stop (T17).** The stop is the action of field 3, with the ID of the answer message in `3.1` (F23). The reader finds the open answer by that ID only. An answer is a stopped answer while one of its stop requests did not fail. A stop of an open answer that is not a stopped answer gives a `user-stopped` error line, with the time of the stop request, the conversation ID of the answer as its thread ID, and the endpoint of the prompt request (rule 12). A stop of a stopped answer gives no second line. The text that comes after the stop is text of the answer. The response line comes at the end of the answer, and is not complete. A stop for an answer that is not open gives no line. A failed stop request gives an error line, with the conversation ID in `1.2` of the stop as its thread ID (rule 11). An abort of a stop request by the page is not a failure. When each stop request of the answer failed, the answer is not a stopped answer: its response line is complete when its end comes. The `user-stopped` error line stays in the log. A stop that comes after that gives its own `user-stopped` error line, so that the log shows the stop that did not fail (the owner's decision of 13 December 2026). A stop request that fails after the end of the answer does not change the response line.
  - **An event that the reader cannot read (T19).** There are four causes. The data of the event is not base64 of a frame. No compression gives the message of a compressed frame. The bytes are not a protobuf message. A field that the reader reads has the wrong type, or has more than one value where the reader reads one value. An event with only fields that the reader does not read is not such an event: the reader ignores it. A frame with the flag 2 is the end of the stream, and the reader does not read its bytes. For an event that it cannot read, the reader writes one `unreadable-response` gap line. The line has the time of the event, the endpoint of the stream request, the conversation ID as its thread ID, and the cause as its message. The open answer of that conversation ends, and gets no response line. The reader writes no second such gap line for the conversation before its next prompt. It reads the events of the next answer as usual.
  - **An event larger than 4 MiB (ER28, #216).** The owner decided on 17 December 2026: such an event of an answer stream stops the reading of that response. An answer that started gets its thinking and tool lines, and its response line with `complete: false`. Then one `unreadable-response` gap line names the limit: "An event of the answer stream is larger than 4 MiB." An answer with no event of its answer message gets only the gap line. The page keeps the stream, and later answers can come in it. Thus each later prompt of that conversation in that stream gets an `unreadable-response` gap line, until a new stream request of the conversation. Its message is "An earlier event of the answer stream was larger than 4 MiB. The app cannot read this answer." The later prompts get this gap line only when no readable stream of the conversation is left. This uses the rule of a stream that the reader lost.
  - **An answer that the stream does not name (T19).** When Claude changes its field numbers, each event can be a correct message with no field that the reader knows. Then no event names the answer message. The reader finds this case at the next prompt of the conversation: the open answer has no event of its answer message. Then the reader writes one `unreadable-response` gap line, with the time of the next prompt, on two conditions. A stream of the conversation gave an event after the prompt request of the answer. And no stream of the conversation failed after that request: a failed stream has its error line. Else the answer gets no line. After a failed try of the prompt, this gap line also needs a try that succeeded (ER10, #199). An open try or an aborted try is not enough. A stopped answer also gets no such gap line (the owner's decision of 14 December 2026). The employee can stop an answer before the first event of its answer message. Then the `user-stopped` error line of the answer shows why it has no response line. When each stop request of the answer failed, the answer is not a stopped answer, and it gets the gap line on the two conditions. When the capture stops, the reader writes no such gap line: the app can stop before the first event of an answer. From T19, a prompt with no answer message ID opens an answer with no ID. No event names such an answer, so this rule applies to it, on the same two conditions. Its gap line names field `2.2` in its message. Two answers with no ID are never the same answer: the next prompt with no ID ends the open one.
  - **A stream that the reader lost (T19).** At a stop of the capture, the tap gives no more events of an open request. Thus the reader reads no stream that was open at the stop. After a detach of the debugger, or a failed `Network.enable`, the page does not load again. It keeps its open stream of a conversation, and the next answers of the conversation come in that stream (F3). The reader cannot read them. Thus, at each stop of the capture, a conversation with an open stream becomes a conversation with a lost stream. It stays one until a stream request of the conversation comes. For each prompt of such a conversation, the reader writes the prompt line, and then one `not-available` gap line. The gap line has the time of the prompt request, the endpoint of the lost stream request, and the conversation ID as its thread ID. Its message is "The answer stream of the conversation was open when the app stopped reading. The app cannot read this answer." The reader opens no answer for that prompt, so the prompt gives no response line. After the next stream request of the conversation, the reader reads its answers as usual. After a crash, the page loads again. A page that shows a conversation opens a stream of it, as in `conversation-opened.response.events.json`. Thus a prompt after a crash gets no such gap line. The `capture-stopped` gap line of the stop does not change. The owner accepted this rule on 13 December 2026.
  - **The tool lines (T20).** Each tool block of an answer gives one tool-call line. The tool is the name in `1.1.5.40`, and the input is the text of `.16` (F26). The input can come after the start of the block. Thus the reader writes the line at the first of these events: the block has its input, the block is done (`.8` = 2), or the answer ends. The line has the time of the first event of the block. A tool block that is done gives one tool-response line. The reader writes it at the first event in which the block is done and has its output (`.13`), or at the end of the answer when no output came. In the samples, the output of a web search comes one event after the block is done, and a tool of a connector has `.13` from its first event. The line has the time of the event at which the reader writes it. For a block with no output, it has the time of the event that made the block done. The output follows decision 2 of "The decisions after T30": a list of pages gives one line for each page, and each other form gives no output. A tool block that is not done at the end of the answer gives no tool-response line.
  - **Thinking (T21 and T36).** Each thinking block with text gives one `thought` line. Join its nonempty parts in order with one line feed (U+000A). Write the line when the block is complete (`.4` = 1) or when the answer ends, using the text available then. A block with no text gives no line or gap. The time comes from the first event of the block. The line takes its `seq` when written (rules 6 and 10 of the browser capture plan).
  - **The time of a line** follows rule 6: a line has the time of its event. The response line has the time of the first text of the answer (rule 12). A response line with no text has the time of the first event of its answer message.

#### T14 · A prompt in Claude is recorded

```gherkin
  Scenario: A prompt in Claude is recorded
    Given the employee selected the model "claude-a" in Claude
    When the employee sends the prompt "Summarize the expense report" in Claude
    Then the event log has a prompt line with the product "claude-webapp"
    And the prompt line has the model "claude-a" and the text "Summarize the expense report"

  Scenario: A later prompt in a conversation of Claude has the model of the conversation
    Given the employee sent a prompt with the model "claude-a" in a new conversation of Claude
    When the employee sends the prompt "Now say it in French" in the same conversation
    Then the last prompt line has the model "claude-a"

  Scenario: A prompt after a change of the model in Claude has the new model
    Given the employee sent a prompt with the model "claude-a" in a new conversation of Claude
    When the employee selects the model "claude-b" in Claude
    And the employee sends the prompt "Now say it in French" in the same conversation
    Then the last prompt line has the model "claude-b"

  Scenario: A model rule for Claude applies to a prompt in Claude
    Given the policy permits only the model "claude-a" in Claude
    When the employee sends a prompt with the model "claude-b" in Claude
    Then the prompt line has the decision "would-block"

  Scenario: The capture does not change what Claude receives
    When the employee sends the prompt "Hello" in Claude with the capture on
    And the employee sends the prompt "Hello" in Claude with the capture off
    Then Claude received the same requests both times, apart from IDs and times
```

The first four scenarios fail first because the app writes no prompt line. Before T14, the reader of T07 writes an `unknown-request` gap line only for the stream request (F3). The response of the prompt request is not an event stream (F2), so that request gets no line. The fifth scenario is a guard.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `claude-prompt-request.test.ts` (new): the class reads each prompt request of the fixtures, and gives the text, the model, the conversation ID, the ID of the prompt message and the files. For a body with no text, it gives the cause. For an action that is not a prompt, it says so. | A class with no state in `capture/claude/` (rule 12). |
| 2 | Unit | `claude-reader.test.ts`: the reader names the prompt request by its path, with the bytes of its body. It writes a prompt line with the time of the request, with the conversation ID as the thread ID, and with the ID of the prompt message. The samples of the draft settings and of the stop give no prompt line. | `ClaudeReader` |
| 3 | Unit | `claude-reader.test.ts`: a prompt with no model in its request gets the last model that the page named: the model of an earlier prompt, or the model of a later model change (`model-selector-state.request.json`). When the page named no model yet, the prompt line has no model. | `ClaudeReader` reads the model of a model change from its JSON request body. |
| 4 | — | No test: a person reads the README. | The README of the fixtures says that the owner decided its open points 2 to 4, with a link to this plan. Its open point 1 stays open until T30. |

Until T15, the reader does not read the model of a conversation event. Thus a prompt in a conversation that the person opened again can have no model until then (see [Risks](#risks)).

#### T31 · A prompt after a change of the model inside a conversation of Claude has the new model

**Outcome.** A prompt after a change of the model inside a conversation has the new model in its prompt line. Thus a model rule gives its decision for the correct model. The reader knows the action of field 27 of `PerformAction` as a change of the model. The owner decided it on 13 December 2026, after the review of the pull request of T30: see the owner's decision 4 in [The Claude web app: what we know](#the-claude-web-app-what-we-know).

**What the third sample shows.** T30 found these facts, and the README of the fixtures has them:

- Inside a conversation, the page changes the model with the action of field 27 of `PerformAction`. The model is in `27.1.2`, in the form of `2.7.2` of a prompt. The conversation ID is in `1.2`.
- The page sends no `PATCH` of `model_selector_state` for this change. In the second sample, that `PATCH` came for a change before a new conversation, and the first prompt of a new conversation has its model in `2.7.2`.
- The next prompt has no model in its request.

**What is wrong today.**

- The reader does not know the action of field 27. It writes an `unknown-request` gap line, and keeps the model before the change. The next prompt line has that model, and a model rule gives its decision for it.
- The test site of Claude sends the `PATCH` also for a change inside a conversation. Thus the scenario of T14 for this step passes, and does not show the problem.

```gherkin
  Scenario: A prompt after a change of the model in Claude has the new model
    Given the employee sent a prompt with the model "claude-a" in a new conversation of Claude
    When the employee selects the model "claude-b" in Claude
    And the employee sends the prompt "Now say it in French" in the same conversation
    Then the last prompt line has the model "claude-b"
```

This is a scenario of T14. Its words do not change, and it is in `claude-capture.feature` with no `@wip`. It passes before row 1. After row 1 it fails, because the test site then sends the action of field 27, and the last prompt line has the model "claude-a". Do row 1 first, and see the scenario fail for this reason.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Driver | The test site of Claude, in the form of `model-change.request.message.json`. When the employee selects a model after the first prompt of a conversation, the page sends the action of field 27: the conversation ID in `1.2`, the model in `27.1.2`, and the counter of the page in `1.1.2`, which adds 1 for this action. Before the first prompt of a conversation, the page sends the `PATCH` of `model_selector_state`, as today. Now the scenario fails. | — |
| 2 | Unit | `claude-prompt-request.test.ts`: the class reads `model-change.request.message.json`, and gives a change of the model with the model "claude-b". A body with field 27 and no model in `27.1.2`, or with an empty model, gives the cause. A field of the wrong type on that path gives the cause, as for a prompt. A cause has the conversation ID when the class can read it. A change of the model also has the conversation ID of `1.2` when the class can read it: it is the thread ID of the error line of row 3. A change of the model needs no conversation ID. A body with field 2 and field 27 is a prompt. A body with field 27 and a field 3, 9 or 15 is a change of the model. `prompt-after-model-change.request.message.json` gives a prompt with no model. | The prompt request class of T14, in `capture/claude/` (rule 12). It keeps no state. |
| 3 | Unit | `claude-reader.test.ts`: the action of field 27 gives no line. Its model is the last model of the page from the time of its request, as for the `PATCH` of the model. Then the sample of the next prompt gives a prompt line with the model "claude-b". The cause of row 2 gives an `unreadable-request` gap line with the cause as its message, and does not change the last model. A failed request of the action gives its error line, for an HTTP error and for a failed connection (rule 11 of the browser capture plan). The line has the endpoint of the request, and the conversation ID as its thread ID when the class can read it. An abort by the page gives none. After a failed change, the next prompt line has the model of the change. | `ClaudeReader`. It keeps the request of the action open until its end, as it does for a prompt request. Now the scenario is green. |
| 4 | — | No test: a person reads the README. | The README of the fixtures says that the reader knows five actions, and that the owner decided its open point 5, with a link to this plan. It says that a failed action of field 27 gives an error line, and that the reader keeps the model of a change that failed. The list of the failed requests with no error line does not have this action. |

These points apply to T31:

- **One last model for a page.** T31 keeps one last model for a page, as T14 does. The action has the conversation ID, so the decision before T15 can use it: see "The model of another conversation" in T15.
- **A change of the model that the reader cannot read.** The reader must not keep the old model with no signal: the later prompt lines then have a wrong model, and no line shows it. Thus a body with field 27 and no model that the reader can read is a body that the app cannot read (T19). Its gap line shows that `claude.ai` changed this action.
- **A change of the model that fails.** The deep review of the pull request of T31 found this point, and the owner accepted the rule on 13 December 2026. The reader keeps the model of the action from the time of its request, so a prompt that comes before the response has the new model. When the request then fails, the reader does not know which model the conversation has: no sample shows what the page does. The next prompt has no model in its request (F24), so its line can have a wrong model, and no line shows it. Thus a failed action of field 27 gives its error line, as rule 11 of the browser capture plan says. The log then shows the failure before the prompt lines that it can make wrong. A failed `PATCH` gives no error line, as before: the first prompt of a new conversation names its model. The reader does not put back the model that it had before the action. With a failed connection, the server can have made the change, and then the model of the change is correct. See [Risks](#risks).
- **The other rules of T19 stay.** A body with field 2 is a prompt. A lost body of `PerformAction` gives a `not-available` gap line. A failed request with an `unreadable-request` gap line gives its error line.
- **The `PATCH` stays** a place where the page names a model. Rows 3 of T14 and of T31 test the two places. The owner's decision 1 after T30 changes this later, in T15: T31 does not wait for it.
- **The stream also names the new model,** in a conversation event before the answer. The reader does not wait for it: that event is in another request than the prompt, and it can come after the prompt request. T15 reads it for a conversation that the person opened again.

#### T15 · The answer of Claude is recorded and linked to its prompt

```gherkin
  Scenario: The answer of Claude is recorded and linked to its prompt
    When the employee sends the prompt "Summarize the expense report" in Claude
    And Claude answers "Expenses rose by 4 percent."
    Then the event log has a prompt line and a response line, in this order
    And both lines have the same thread ID
    And the response line has the complete text "Expenses rose by 4 percent."

  Scenario: A prompt in a conversation of Claude that the employee opens again has the model of the conversation
    Given Claude has a conversation with the model "claude-b"
    When the employee opens that conversation in Claude
    And the employee sends the prompt "Go on" in that conversation
    Then the last prompt line has the model "claude-b"

  Scenario: A prompt in Claude has the model of its own conversation
    Given the employee sent a prompt with the model "claude-a" in a new conversation of Claude
    And the employee sent a prompt with the model "claude-b" in a second new conversation of Claude
    When the employee goes back to the first conversation in Claude
    And the employee sends the prompt "Go on" in that conversation
    Then the last prompt line has the model "claude-a"
```

The first scenario fails first because the app writes no response line for Claude. The second fails first because the reader does not read the model of a conversation event: the prompt line has no model. The third follows the owner's decision 1 after T30. It fails first because the reader keeps one last model for a page: the last prompt line has the model "claude-b".

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Driver | The test site of Claude, in the form of the fixtures. The page opens the stream of a conversation with the frame of `stream-open.request.frame.json`. The server answers a prompt in the form of `answer-complete.response.events.json`: the conversation events, the prompt in the stream, the parts of the text, and the event that ends the answer. It compresses the same events as the sample, with gzip. The stream stays open after the answer. The page opens a conversation of the list in the form of `conversation-opened.response.events.json`. When the employee goes back to a conversation of the same page, the page opens its stream with a position (`stream-resume.request.frame.json`). As in `answer-reopened-conversation.response.events.json`, such a stream names no model before the next prompt. No sample shows this step: the test site uses the form in which one last model for a page gives a wrong model. Now the three scenarios fail. | — |
| 2 | Unit | `claude-answer-stream.test.ts` (new): the class reads each answer stream of the fixtures. For each event, it gives what the reader needs. That is a conversation with its model, a message with its kind and its end, the text of a text block, a part of a text, or the end of the stream. It removes the compression of a compressed frame. It gives the cause for an event that it cannot read: each of the four samples of the second sample with a compressed frame that the recorder did not read has such an event. It never reads the fields `1.1.2.42` and `1.1.2.43`. | A class in `capture/claude/`, with the general `EventStreamParser`, `ProtobufFrame`, `ProtobufMessage` and `MessageCompression`. `ClaudeProduct` gets the compression from `shell/product-catalog.ts`. |
| 3 | Unit | `claude-reader.test.ts`: the reader names the stream request by its path, with the bytes of its request body and of its response. It knows the conversation of a stream from the frame of the request. For each complete answer of the samples of G1c, it writes one response line at the end of the answer: all the text, the thread ID of the prompt, and `complete`. The text of the prompt in the stream is not text of the answer. The stream can stay open after the answer (F3), and one stream can have more than one answer. A second stream of the conversation, with a position, gives the next answer. The stream request no longer gives an `unknown-request` gap line. A prompt with no `2.2`, or with an empty `2.2`, gives its prompt line. It ends the open answer of its conversation, and the events of its own answer give no line. | `ClaudeReader`, with the general `Exchange`. |
| 4 | Unit | `claude-reader.test.ts`: a failed stream request gives an error line, with the conversation ID as its thread ID (rule 11). An abort by the page gives none. A failure after the stream gave an event, while no answer of its conversation is open, loses no data: it gives no error line. A stream request whose frame the reader cannot read gives an `unreadable-request` gap line, and the reader reads no event of that stream. A failed prompt request ends its open answer only when no event of the answer message came. An answer that started stays open: its response line comes at its end, with all its text, and no `seq` is without a line. The result is the same when the page then sends the prompt again with the same IDs (F9). An abort of a prompt request by the page does not end its answer. ER10 (#199) changed the rule of a failed try: see [the reader of Claude](#the-reader-of-claude). | `ClaudeReader`, with the general `RequestFailure` and `RequestGap`. |
| 5 | Unit | `claude-reader.test.ts`, with the owner's decision 1 after T30: the reader keeps the last model for each conversation. The model of a conversation event (`1.1.2.6.2`) is the model of the conversation in `1.1.2.1`. The model of a prompt (`2.7.2`) and of the action of field 27 is the model of the conversation in `1.2`. The class of T31 gives a change of the model also when it cannot read the conversation ID. Now a change of the model with no conversation ID that the class can read gives the cause, and thus an `unreadable-request` gap line. A prompt with no model gets the last model of its conversation. It gets no model when the page named none for its conversation. `conversation-opened.response.events.json` and `prompt-reopened-conversation.request.message.json` give a prompt line with the model of the opened conversation. The reader no longer names the `PATCH` of `model_selector_state`, so that request gives no model and no line. | `ClaudeReader`. The tests of the `PATCH` go: they are a part of row 3 of T14, and of row 3 of T19. |
| 6 | — | No test: a person reads the README. | The README of the fixtures has the new words of "The model of a prompt", and its open points 4 and 5 have the owner's decision of 13 December 2026. It says that the reader reads the stream request, and that a failed stream request gives an error line. It tells what a failed prompt request does to its answer, and what a prompt with no `2.2` gives. |

**The model of another conversation.** The reader of T14 and of T31 keeps one last model for a page. Thus a prompt can get the model that the page named in another conversation (see [Risks](#risks)). The owner decided this point on 13 December 2026: the reader keeps the last model for each conversation. See decision 1 of "The decisions after T30" in [The Claude web app: what we know](#the-claude-web-app-what-we-know). The third scenario and row 5 have this decision.

**A failure that loses no data.** The reader of T18 does not read `failureLosesNoData` of the general `Exchange`, because no request of Claude sets it. The stream request of T15 sets it in the case of row 4. Thus T15 adds the check to the reader, as the reader of ChatGPT has it. Without this rule, each idle stream gives an error line when the laptop loses the network.

**From the deep review of the pull request of T15.** The review of 13 December 2026 gave two rules of T15, and the owner accepted them on that day. Rows 3, 4 and 6 have them, and the rules of [the reader of Claude](#the-reader-of-claude) tell each one. The first changes a rule of version 17, in which a failed prompt request ended its open answer in each case. A probe test of the review showed the result: the text of an answer that started was lost, and one `seq` had no line. The second tells what a prompt with no `2.2` gives in T15. T19 adds its gap line. The review gave one more rule, for a stream that the reader lost at a stop of the capture: it is in T19.

**The result of T15.** T15 is done: pull request 92 was merged on 13 December 2026. Its three scenarios have no `@wip`. `capture/claude/` has four new files, each with its main class. `ClaudeAnswerStream` reads an event of a stream. `ClaudeConversations` keeps the open answer, the last model and the count of the open streams of each conversation. `ClaudeStreamRequest` is the stream request, as a general `Exchange`. `ProtobufFields` reads a field of a message by its path, for the two classes that read a message. The second commit of the pull request has the two rules of T15 of version 18. It also has one unit test for each of six rules of the new code that had none.

**Choices of T15.** The plan did not decide these points. The manager accepted them after the deep review of the pull request:

- **More than one text block.** The text of an answer is the text of each of its text blocks that has text, in the order of their first text, with an empty line between two blocks.
- **The first text.** The time and the `seq` of a response line come from the first text that is not empty.
- **A stream request that the reader cannot read.** A stream request whose frame the reader cannot read gives an `unreadable-request` gap line with no thread ID. A stream request whose request body the tap could not get gives a `not-available` gap line with no thread ID. A later failure of such a request gives an error line with no thread ID, as for `PerformAction`.
- **A lost response body of a stream** gives a `not-available` gap line, with the conversation ID as its thread ID. Thus T15 has this case of row 2 of T19.
- **A failed stream while an answer is open.** It gives its error line, also when no event of that answer came: the failure can lose data.
- **A stop of the capture.** The reader forgets the count of the open streams, and keeps the last model of each conversation.
- **The frame of a stream request.** The reader reads a frame with the flag 1 with the compression. A request frame with the flag 2 or 3, or with a flag that the Connect protocol does not name, gives a cause.
- **The name of an event.** The reader does not check it.
- **An event that the reader cannot read.** In T15, the reader ignores it. T19 adds its gap line.
- **The test site.** It leaves out the compressed frame of `conversation-opened.response.events.json` that the recorder did not read. Its page aborts the stream of a conversation when the employee leaves the conversation. It sends the text of an answer as one part for each word.

Two results follow from the rules, and the manager accepted them:

- **A second try with another model.** A prompt that the page sends again gives a new prompt line only when one of its five values changed (T18). If the stream named another model of the conversation between two tries, the second try gives a second prompt line, with that model. The open answer stays as it is.
- **The order in the file.** After a failed prompt request with an answer that started, the error line comes before the response line in the file. The response line has the lower `seq`: the `seq` of its first text (rule 6).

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
| 1 | Unit | `claude-reader.test.ts`: the reader reads the email of the account from the response of the account request (`app-start.response.json`). The next lines have this user. Before that response, the lines have "unknown". After a sign-out, they have "unknown" again. A sign-out is the response of the sign-out request (`logout.response.json`), or an account response with no account (`bootstrap-signed-out.response.json`). An account with no email gives "unknown". The reader keeps only the email: it writes no other value of the account response to a line. | `ClaudeReader` |
| 2 | Unit | `claude-reader.test.ts`: a body in another form and a response with no body do not change the user. An HTTP error, a redirect, a failed request, an abort and a stop of the capture also do not change it. A redirect and an HTTP error end the request, so a body after them does not change the user. A response with the status 304 is a usual response. This row came from the work and the review of T16. | `ClaudeReader` |

The fixture of the account request comes from the field names of F7, because the recorder keeps no body of the account request (rule 15). The owner decided that no new recording is necessary (decision 3). G2 checks the user of a line.

T16 writes no error line for a failed account request or sign-out. It also writes no gap line for a response body that the tap could not get. See the rules of [the reader of Claude](#the-reader-of-claude): the first is a difference from the reader of ChatGPT, and T19 adds the second.

#### T17 · A stopped answer in Claude is recorded as not complete

```gherkin
  Scenario: A stopped answer in Claude is recorded as not complete
    Given Claude started to answer the prompt "Write a long story"
    And Claude sent the first part "Once upon a time"
    When the employee stops the answer in Claude
    And Claude sends the last part ", there was a keeper." and ends the answer
    Then the event log has a prompt line, a response line and an error line, in this order
    And the three lines have the same thread ID
    And the response line has the text "Once upon a time, there was a keeper." and is not complete
    And the error line has the category "user-stopped"

  Scenario: A stop after the end of an answer of Claude is not an error
    Given Claude answered the prompt "Hello" with "Hi" and ended the answer
    When the page of Claude sends the stop request for that answer
    Then the event log has a prompt line and a complete response line, in this order
    And the event log has no error line

  Scenario: An answer of Claude that has not ended is recorded when the employee quits
    Given Claude started to answer the prompt "Write a long story"
    And Claude sent the first part "Once upon a time"
    When the employee quits the Lucidio app
    Then the event log has a prompt line and a response line, in this order
    And the response line has the text "Once upon a time" and is not complete
    And the event log has no gap line
```

Before row 1, the three scenarios fail for a cause of the driver. The manager ran them on `main` after T15, on 13 December 2026. The test site of Claude sends no answer in parts: the first and the third scenario stop at the step with the first part. Four steps of the first and the second scenario have no step code. After row 1, the first scenario fails because the reader of T15 does not know a stop: the response line is complete, and the event log has no error line. The second and the third are guards. T15 has the code for the third: an answer that started gets its response line when the capture stops, also at a quit. Before T17, no run showed the third scenario with a test site that sends an answer in parts. The result of T17, below, has that run.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Driver | The test site of Claude, in the form of `stop.request.message.json` and `answer-stopped-with-text.response.events.json`. The page sends the stop with the ID of the answer message. After the stop, the server sends `1.14` and `1.5` for the stop, more parts of the text, and the event that ends the answer. The server can send the first part of an answer and then wait. The page can send the stop request after the end of an answer. The four steps with no step code get their code. Now the first scenario fails for the cause of the ticket. | — |
| 2 | Unit | `claude-reader.test.ts`: the stop of the fixtures gives a `user-stopped` error line, with the time of the stop request, the thread ID and the endpoint of the prompt request. At the end of the answer, the response line has the text of the parts before and after the stop, and is not complete. A stopped answer with no text gives a response line with an empty text that is not complete. Two cases more (version 19): a stop before the first event of the answer message gives the `user-stopped` error line; a stop with no `1.2`, or with the `1.2` of another conversation, stops its open answer. | `ClaudeReader`. The prompt request class of T14 gives the ID of the answer message of a stop. |
| 3 | Unit | `claude-reader.test.ts`: a stop after the end of the answer gives no error line. A stop for an answer that the reader does not know gives no line. A failed stop request gives an error line, with the conversation ID as its thread ID (rule 11). After it, the answer is not a stopped answer. A stop after it gives its own `user-stopped` error line (version 19). | `ClaudeReader` |
| 4 | Unit | A guard: T15 has the code and the tests of this row. T17 checks that each case has a test, and adds a test only for a case that has none. `claude-reader.test.ts`: an end with no completion. In each of the three cases of the rules, the answer gets a response line with the text so far that is not complete, and no `user-stopped` error line and no gap line. The cases are: the last stream of the conversation ended, failed or was aborted after an event of the answer message; the next prompt of the conversation came; the capture stopped. A failed stream also gives its error line (T15). An answer with no event of its answer message gets no response line. Such an answer stays open when a stream ends: a new stream of the conversation then gives its lines as usual. A later event of an answer that ended gives no line. | No new code: `ClaudeConversations` of T15 has it. |
| 5 | — | No test: a person reads the README. | The README of the fixtures says that a failed stop gives an error line: the list of the failed requests with no error line no longer has the action of field 3. It also has the rules of more than one stop of an answer, and of a stop request that fails after the end of the answer (version 19). |

The rules of [the reader of Claude](#the-reader-of-claude) have the decisions of the manager for a stop and for an end with no completion. Three facts are behind them:

- **No field of the stream marks a stopped answer (F23).** The event that ends a stopped answer has the same form as for a complete answer. Thus the reader knows a stop only from the stop request, as the reader of ChatGPT does (rule 12 of the browser capture plan).
- **Text comes after the stop (F23).** The page shows it, so it is text of the answer.
- **The second sample shows a stop while a tool ran.** That answer had no text, and the recorder did not read its last frames. The third sample shows a stop while Claude wrote text.

**From the deep review of the pull request of T17 (version 19).** The manager did the deep review of pull request 94 on 13 December 2026. The review found no defect against the ticket. It gave one rule, and the owner accepted it on 13 December 2026: a stop after a failed stop gives its own `user-stopped` error line. Before the rule, the reader wrote one such line for each answer. Then the only stop in the log was the stop that failed, and no line had the time of the stop that did not fail. The rules of [the reader of Claude](#the-reader-of-claude) have the rule. The review also asked for the two cases more of row 2, and for the rules of row 5.

**The result of T17 (version 20).** Pull request 94 was merged on 13 December 2026. It had two commits: the ticket, and the changes after the deep review.

- **The code.** In `src/`, only three files of `capture/claude/` changed. `ClaudePromptRequest` gives a `Stop` for the action of field 3, with the ID of the answer message and the conversation ID. `ClaudeAnswer` counts its stop requests that did not fail. Its `stop()` writes the `user-stopped` error line when the count was 0. Its `stopFailed()` takes one stop from the count. `ClaudeConversations.stop()` finds the open answer by the ID of the answer message. `ClaudeReader` keeps the stopped answer with the open stop request, and tells the answer when that request fails.
- **The driver.** Four files of `test/fixtures/claude-test-site/` changed, and four steps are new, as row 1 says.
- **The scenarios.** The three scenarios have no `@wip`, and they pass. No word of a scenario changed. The worker reports the run after row 1: the first scenario failed for the cause of the ticket, and the second and the third passed.
- **Row 4.** T15 has the code of this row. T17 added two guard tests, and no code.
- **After the deep review.** The second commit has the rule of version 19. The test of the rule failed first: no second `user-stopped` error line came. The commit also has six guard tests. Four are for the two cases more of row 2. One is for two stops that do not fail. One is for a stop request that fails after the end of the answer. They passed first, because the code was correct. The README of the fixtures has the rules of a stop as a list.
- **The checks.** The worker reports that `bun run check` passed on the last commit. In CI, `check` and `electron-linux` passed on that commit. The manager read the second commit, and ran three unit test files of the reader of Claude on it: `claude-reader.test.ts`, `claude-prompt-request.test.ts` and `claude-answer-stream.test.ts`. Their 136 tests passed. Then the manager made six wrong changes in the code, one at a time. Each made a test fail, and each of the seven new tests failed one time or more.

**Choices of T17.** The plan did not decide these points. The manager accepted them in the review of the pull request:

- **The time of the `user-stopped` error line.** The reader writes the line at the stop request, as the reader of ChatGPT does. A failed stop does not remove it. Thus, after a failed stop, the log can have a `user-stopped` error line, the error line of the failure, and a complete response line.
- **More than one stop.** An answer is a stopped answer while one of its stop requests did not fail. A stop of a stopped answer gives no second `user-stopped` error line.
- **A stop request that fails after the end of the answer** does not change the response line that the reader wrote.
- **The answer of a stop.** The reader finds it by `3.1`, in each conversation. It uses `1.2` of the stop only as the thread ID of the error line of a failed stop. A stop with no `1.2` is a stop, and its error line has no thread ID.
- **A stop that the reader cannot read.** A stop with no ID of the answer message in `3.1`, or with an empty one, gives an `unreadable-request` gap line, with the conversation ID. A stop with a field of the wrong type in `3.1` or in `1.2` also gives this gap line. When the reader cannot read `1.2`, the gap line has no thread ID. Such a stop does not stop its answer, and its failure gives an error line.
- **The action of a body.** A body with field 2 is a prompt. Else a body with field 27 is a change of the model. Else a body with field 3 is a stop, also next to a field 9 or 15.
- **A failed stop of an answer that is not open** gives its error line (rule 11).
- **A stop before the first event of the answer message (version 20).** The answer is open from its prompt request, so the stop gives the `user-stopped` error line. When the answer comes later and ends, its response line is not complete. When no event of the answer message comes, the log has the `user-stopped` error line and no response line. From version 21, it also has no `unreadable-response` gap line at the next prompt: see the rule of version 21 in T19.
- **The test site.** For each stop in a conversation with an open stream, it sends the three events after a stop of `answer-stopped-with-text.response.events.json`. The page shows the count of the stream events that it read, so that a step can wait until the page has read the events of an answer.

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
| 1 | Unit | `claude-reader.test.ts`: a prompt request with an error status, and a prompt request whose connection closes, each give one error line with the endpoint and the category. The page sends a failed prompt again, with the same message IDs (F9). Then the reader writes the prompt line one time, and one error line for each failed try. | `ClaudeReader`, with the general `RequestFailure`. |

The samples show no response with the status 401. The owner decided that no new recording is necessary (decision 2): the test site answers the prompt request with 401.

The manager decided four points for T18:

- **Only a failed prompt request gives an error line** in T18. A failed account request, sign-out, change of the model, or action that is not a prompt gives none. This is a difference from the reader of ChatGPT. T19, T22 and T31 each added failed requests that give an error line: the rules of [the reader of Claude](#the-reader-of-claude) have the list.
- **An abort of the request by the page is not a failure,** as the general `RequestFailure` says.
- **The place of an HTTP error.** T16 made the reader end a request when the status of an HTTP error comes. T18 writes the error line there. The tap gives no body of an HTTP error.
- **A prompt that the page sends again.** The reader gives no new prompt line only when that line would say the same as the last prompt line. It compares five values: the conversation ID, the ID of the prompt message, the text, the model and the files. It keeps these values of the last prompt line only, so the same prompt after another prompt gives a new prompt line. Thus the reader never drops a line that says something new, for example the same message with another model or with another file. A prompt with no ID of the prompt message always gives a prompt line.
  - **The files are the fifth value.** T18 compared four values, and the owner agreed on 12 December 2026. The review of T18 proposed the files, the owner decided it on 13 December 2026, and T23 added them.
  - **Two lists of files are the same** when they have the same count and the same order, and each file has the same field (`2.4` or `2.15`), the same name and the same file ID. The reader does not compare the size or the media type.
  - **The field of a file (T38).** A file of `2.4` and a file of `2.15` are not the same file, also with the same name and no file ID. Only a file of `2.15` gives a file-upload line with its prompt. Thus a try that moves a file from `2.4` to `2.15`, or from `2.15` to `2.4`, gives a new prompt line, and a file that is now in `2.15` gets its file-upload line. A try with the same files in the same fields still gives no line. The review of pull request 114 found the case, and the owner decided it on 17 December 2026.

The error line has the conversation ID of the prompt as its thread ID. T19 added the error line for a failure of a request that the reader cannot read.

#### T19 · A request or an answer of Claude that the app cannot read is a gap

```gherkin
  Scenario: A prompt request of Claude that the app cannot read is recorded as a gap
    When the page of Claude sends a prompt request with no text
    Then the event log has a gap line with the reason "unreadable-request"
    And the event log has no prompt line

  Scenario: An answer of Claude that the app cannot read is recorded as a gap
    Given Claude changed the form of its answer stream
    When the employee sends the prompt "Hello" in Claude
    Then the event log has a prompt line and a gap line with the reason "unreadable-response", in this order
    And both lines have the same thread ID
    And the event log has no response line
```

They fail first because the reader ignores a body that it cannot read. The first scenario and rows 1, 3 and 4 are in the first part of the line: they are done. The second scenario and row 2 came after T17. They are done: pull request 97 was merged on 14 December 2026. In the second scenario, the test site of Claude sends a compressed frame whose bytes no compression knows (a driver step of row 2).

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `claude-reader.test.ts`: the cause from the prompt request class gives an `unreadable-request` gap line with the cause as its message, and no prompt line. A field of the wrong type is such a cause. An action whose field number the reader does not know gives an `unknown-request` gap line, with the number in its message. The reader knows the prompt, the stop, and the two settings actions of the README. A later failure of a request with an `unreadable-request` gap line still gives its error line, with the thread ID when the reader knows it (rule 13 of the browser capture plan). | `ClaudeReader`, with the general `RequestGap`. |
| 2 | Unit | `claude-answer-stream.test.ts` and `claude-reader.test.ts`: each of the four causes of an event that the reader cannot read gives one `unreadable-response` gap line. The line has the time of the event, the endpoint of the stream request, the thread ID, and the cause as its message. The open answer gets no response line. The next answer of the conversation gets its lines as usual. A second such event before the next prompt of the conversation gives no second gap line. An event with only fields that the reader does not read gives no gap line. Each of the four samples of the second sample with a compressed frame that the recorder did not read gives this gap line. An answer that the stream does not name gives the gap line at the next prompt of its conversation. It gives no gap line after a failed stream, and none when the capture stops. A stopped answer that the stream does not name gives no gap line. When each stop request of the answer failed, it gives the gap line. A stream whose response body the tap could not get gives a `not-available` gap line, and no response line. A prompt with no `2.2` opens an answer with no ID. That answer gives the gap line at the next prompt of its conversation, on the same conditions, and the message of the line names field `2.2`. A second prompt with no `2.2` ends the first such answer. After a stop of the capture, each prompt of a conversation with a lost stream gives its prompt line, one `not-available` gap line, and no response line. This stops at the next stream request of the conversation: the answer after it gets its lines as usual. A conversation with no open stream at the stop gets no such gap line. | The answer stream class and `ClaudeReader`. |
| 3 | Unit | `claude-reader.test.ts`: the tap could not get a body that the reader names (the `lost` event). For a lost request body of `PerformAction` or of a change of the model, the reader writes one `not-available` gap line. The line has the time of the `lost` event and the endpoint. The request gives no prompt line and no `unreadable-request` gap line. A later failure of a request of `PerformAction` still gives its error line. The result is the same when the tap cannot remove the gzip of a large request body (rule 14). A lost response body of the account request or of the sign-out gives one `not-available` gap line, and does not change the user. Since ER06 (#116), a lost body of the sign-out after a status from 200 to 299 sets the user to `unknown`. | `ClaudeReader`, with the general `RequestGap`. |
| 4 | — | No test: a person reads the README. | The README of the fixtures gets a part with the differences from the reader of ChatGPT (rule 11): the two differences in the rules of [the reader of Claude](#the-reader-of-claude). |

Row 3 follows rule 14 of the browser capture plan. The reader of ChatGPT waits for the next event of a request with no body. Thus a lost body gives one gap line, and not two. The reader of Claude needed the same code, so the code moved to `capture/`: the general `HeldRequest`. `JsonResponse` is a second general class from T19, for a JSON response that a reader reads at its end. The two readers use the two classes.

**Two more cases of row 2 (version 18).** They came from the deep review of the pull request of T15: an answer with no ID, and a stream that the reader lost. The rules of [the reader of Claude](#the-reader-of-claude) tell each one. They have no scenario: each is a case of row 2, as an answer that the stream does not name is.

**A case of row 2 that T15 has (version 19).** T15 wrote the `not-available` gap line of a stream whose response body the tap could not get, with the conversation ID as its thread ID. In T19, this case is a guard.

**From the manager's check of the pull request of T19 (version 21).** The manager checked pull request 97 on 14 December 2026, on its first commit. The check found no defect against row 2. It gave one rule, and the owner accepted it on 14 December 2026: a stopped answer that the stream does not name gives no `unreadable-response` gap line. The rules of [the reader of Claude](#the-reader-of-claude) have the rule.

- **The case.** The manager ran it on a copy of the commit. A prompt came, and then a stop before the first event of the answer message. Then the three events after a stop of `answer-stopped-with-text.response.events.json` came, and then the next prompt. The log had the `user-stopped` error line, and then the gap line of an answer that the stream does not name. The three events are events of a stream, so the two conditions were true. But the employee stopped that answer, and the error line shows it.
- **One test more.** A prompt of a conversation with a lost stream opens no answer. No test failed when the code opened one.
- **A stronger second scenario.** In the pull request, the test site sent no answer after the frame that the reader cannot read. Thus the step "the event log has no response line" did not check that the open answer ends. The check asked that the test site also sends an answer after that frame. No word of the scenario changes.
- **Three small points more.** The worker did the rule and the two changes in a second commit. Then the owner asked for three small points more, on 14 December 2026. The worker did them in a third commit. The first and the second came from the worker's own review of the pull request. The third came from the manager's check of the second commit. The first: a test that the gap line of a lost stream comes after the attachment line of the prompt. The second: the comment of `ClaudeReader.failed()` said that an abort does not end the stream, and it does. The third: a guard test that a stopped answer that started gives its response line at the next prompt.

**The result of T19 (version 21).** Pull request 97 was merged on 14 December 2026. It had three commits: row 2, the changes after the manager's check, and the three small points.

- **The code.** In `src/`, only three files of `capture/claude/` changed. `ClaudeStreamRequest` gives each event that it cannot read to `ClaudeConversations.unreadableEvent()`, with its cause. That method writes the gap line and ends the open answer. A `ClaudeAnswer` can have no ID. Its `endAtNextPrompt()` writes the response line of an answer that started, or the gap line of an answer that no event named. `ClaudeConversations` keeps the lost stream of a conversation from a stop of the capture to its next stream request. Its `lostStreamGap()` writes the `not-available` gap line. `ClaudeReader` tells the conversations when a stream request fails, and calls `lostStreamGap()` after each new prompt line.
- **The driver.** The step "{product} changed the form of its answer stream" is now one step for the two products. For Claude, the test site sends a compressed frame whose bytes no compression knows, and then a complete answer. Three files of `test/fixtures/claude-test-site/` changed.
- **The scenario.** It has no `@wip`, and it passes. No word of it changed. The worker reports the run before the code: it failed because the log had no `unreadable-response` gap line.
- **The tests.** `claude-reader.test.ts` has 23 new tests: 17 from the first commit, four from the second and two from the third. The worker reports that 12 of the first 17 failed first, and that each guard failed one time with a wrong change. Five tests of today changed. The description of the pull request tells why for each one.
- **The README of the fixtures** has the rules of row 2, the rule of version 21, and the case of a prompt that the page sends again.
- **The checks.** The worker reports that `bun run check` passed on the last commit. In CI, `check` and `electron-linux` passed on that commit. The manager checked each of the three commits on a copy. The three unit test files of the reader of Claude passed each time: 153 tests, then 157, then 159. The manager made 27 wrong changes in the code, one at a time. Three made no test fail on the commit of their check. One of them was not a real difference. The later commits have a test for each of the other two. The scenario passed three times of three on the first and on the second commit. On the second commit, it failed with a wrong change in the reader.

**Choices of the second part (version 21).** The plan did not decide these points. The manager accepted them in the check of the pull request. The second and the third came from the worker's own review of the pull request. The manager recommended no change for them, and the owner asked for none on 14 December 2026:

- **A prompt that the page sends again after its answer ended.** It has the same IDs, and it opens a new answer with that ID. At the next prompt of the conversation, that answer can give the gap line of an answer that the stream does not name. Its answer came before, so that gap line is not correct. With a new answer, the reader records an answer that Claude sends again. With no new answer, the reader ignores these events, and their text is lost with no line. No sample shows such a try.
- **A stop after the reader ended the answer.** After an event that the reader cannot read, the answer is not open. In a conversation with a lost stream, a prompt opens no answer. A stop for such an answer gives no `user-stopped` error line, as the rule of T17 says for an answer that is not open. The gap line of the answer is in the log.
- **The rule of one gap line.** After the gap line of an event that the reader cannot read, the reader writes no second such line for the conversation before its next prompt request. A prompt that the page sends again is such a request, so each try can give one gap line. A stop of the capture is not such a request. Thus a conversation that got this gap line before a stop gets no second one before its next prompt, also after the stop. No answer loses its line: the answer of the last prompt has its gap line.
- **The gap line of an answer that the stream does not name.** It has the endpoint of the last stream of the conversation that gave an event after the prompt request, and the conversation ID as its thread ID. Its message is "No event of the answer stream names the answer message of the prompt." For an answer with no ID, the message is "The prompt has no ID of the answer message in field 2.2, so no event of the answer stream can name the answer."
- **An event of a stream.** For the first condition, each event that the reader read counts: also a heartbeat, the events `1.14` and `1.5`, and an event with no field that the reader knows. The frame with the flag 2 does not count. An event that the reader cannot read does not count.
- **The `seq` of the gap line of an event that the reader cannot read.** When the text of the open answer took a `seq`, the gap line takes that `seq` (rule 13 of the browser capture plan). Its time is the time of the event.
- **The place of the gap line of a lost stream.** It comes only with a new prompt line, after the attachment line of the prompt. A prompt that the page sends again with the same values gives no second gap line.
- **The cause of the stop.** A conversation with an open stream gets a lost stream at each stop of the capture, also at a crash. After a crash, the new stream request of the page ends it before the next prompt.
- **A failed stream.** An HTTP error of the stream request is a failure, as it gives an error line. An abort by the page is not a failure.

**Choices of the first part.** The manager accepted them in the review of T19:

- **More than one action field.** A body with field 2 is a prompt. Else a body with an action that the reader knows is that action. Else the first field that the reader does not know gives the `unknown-request` gap line.
- **No action.** A body with only field 1 gives an `unreadable-request` gap line: it has no number for an `unknown-request` gap line. A request with no body, or with a body of 0 bytes, gives an `unreadable-request` gap line with the message "The request has no body."
- **The `unknown-request` gap line** has the time of the request, and the conversation ID as its thread ID when the reader can read it. A failure of that request gives no error line. In ChatGPT, an `unknown-request` gap line is only for an answer at an address that the reader does not know. The README does not name this as a difference. T24 decides if the log structure names it.
- **The error lines.** A failed request of `PerformAction` gives its error line also when the tap could not get its body: the request can be a prompt.
- **The message of a lost body.** Until ER22 (#215), it was the general text, which names 5 seconds. The line had this text also when the tap could not remove the gzip of the body. Since ER22, the message names the cause, and only a time limit names 5 seconds. The reader of ChatGPT has the same texts.

#### T20 · A tool call and the tool response in Claude are recorded

```gherkin
  Scenario: A tool call and the tool response in Claude are recorded as separate lines
    When the employee sends a prompt in Claude that makes Claude search the web for "weather in Paris"
    And the search finds the page "Weather in Paris" at "https://example.com/paris"
    And Claude answers "It is cloudy in Paris."
    Then the event log has a prompt line, a tool-call line, a tool-response line and a response line, in this order
    And the four lines have the same thread ID
    And the tool-call line names the tool "search_web"
    And the tool-call line has the input "weather in Paris"
    And the tool-response line names the tool "search_web"
    And the tool-response line has the output "Weather in Paris — https://example.com/paris"
    And the response line has the complete text "It is cloudy in Paris."
```

It fails first because the reader writes no tool line. The name "search_web" is a fake name of the fixtures. The output follows the owner's decision 2 after T30.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Driver | The test site of Claude answers a prompt in the form of `answer-web-search.response.events.json`. The tool block comes first, and its input comes in the next event. Then the block is done, its output comes in a compressed frame, and the text comes last. Now the scenario fails. | — |
| 2 | Unit | `claude-answer-stream.test.ts`: for each tool block of the fixtures, the class gives the name (`1.1.5.40`), the input (`.16`), if the block is done, and the output. The samples show a web search, the tool that reads a page, a tool of a connector, and a tool with no input and no output. The name has two forms in the samples: a short name, and a name of the form `mcp__<connector>__<tool>`. The class gives the name as it is. | The answer stream class. |
| 3 | Unit | `claude-reader.test.ts`: the reader writes the tool lines as the rules of the reader of Claude say. The tool-call line comes at the first of three events: the block has its input, the block is done, or the answer ends. The tool-response line comes at the first event in which the block is done and has its output, or at the end of the answer. Each line has the thread ID of the prompt, and the times of the rules. A tool block that is not done gives no tool-response line. | `ClaudeReader` |
| 4 | Unit | `claude-reader.test.ts`, with the owner's decision 2 after T30: the output of a list of pages is one line for each page, with the title, ` — ` and the address. One page gives one line. The output of the weather tool of a connector gives a tool-response line with no output. A tool with no output gives a tool-response line with no output. | `ClaudeReader` |
| 5 | — | No test: a person reads the README. | The README of the fixtures tells how the reader makes the output of a tool, and which output it does not read. |

The owner decided the output of a tool on 13 December 2026: see decision 2 of "The decisions after T30" in [The Claude web app: what we know](#the-claude-web-app-what-we-know).

**From the manager's check of the pull request of T20 (version 22).** The manager checked pull request 99 on 14 December 2026, on its first commit. The check found no defect against the rule of the tool lines and rows 1 to 5. It gave three small points, and the owner asked for them on 14 December 2026. The worker did them in a second commit:

- **An empty name.** A block with an empty name is not a tool block. No test failed when the class took such a block as a tool block. Now the test of the empty values has a case for it.
- **The order at an end of the answer.** For each block, the reader writes the tool-call line that waits, and then the tool-response line that waits. No test failed when the reader wrote each tool-call line first. Now a test checks the order.
- **The name of a block.** The reader set the name of a block again at each of its events, and no test checked it. Now a block keeps the name of its first event. No sample has a block that changes its name, so no test checks this.

**The result of T20 (version 22).** Pull request 99 was merged on 15 December 2026. It had two commits: the ticket, and the three small points.

- **The code.** In `src/`, only four files of `capture/claude/` changed. `ClaudeAnswerStream` gives the tool of each block that has a name: the name, the input, if the block is done, and the output. `ProtobufFields` has one new method, `oneMessage()`. The new class `ClaudeToolLines` writes the tool lines of one answer, and each `ClaudeAnswer` has one. `ClaudeAnswer.writeResponse()` is now `end()`, and `gapStamp()` is now `endWithGap()`: each one first writes the tool lines that wait. Rows 3 and 4 name `ClaudeReader` for this code. It is in the new class, and `claude-reader.ts` did not change.
- **The driver.** The test site of Claude has `searchWeb()` and `findPage()`. The next answer then has four tool events before its text, in the form of `answer-web-search.response.events.json`: the block with no input, the block with its input, the block that is done, and a compressed frame with the output. In the sample, the block with no input is in an event with a thinking block. The test site sends that block with no thinking block. Three files of `test/fixtures/claude-test-site/` changed. The scenario has four new steps: two in `claude-capture.steps.ts`, and two in `browser-capture-tools.steps.ts`.
- **The scenario.** It has no `@wip`, and it passes. No word of it changed. The worker reports the run before the code: it failed because the log had a prompt line and a response line, and no tool line.
- **The tests.** `claude-answer-stream.test.ts` has three new tests. `claude-reader.test.ts` has eight: seven from the first commit and one from the second. The worker reports that the ten tests of the first commit failed first. Three tests of today changed, because their answers now give tool lines. The description of the pull request tells why for each one.
- **The README of the fixtures** has a new part "The tool lines": the rules of the two lines, the ends of an answer, how the reader makes the output of a tool, and which output it does not read.
- **The checks.** The worker reports that `bun run check` passed on the last commit. In CI, `check` and `electron-linux` passed on that commit. The manager checked each of the two commits on a copy. The three unit test files of the reader of Claude passed each time: 169 tests, then 170. On the first commit, the scenario passed three times of three, and it failed with a wrong change in the reader. The manager did not run the scenario on the second commit. On the first commit, the manager made 18 wrong changes in the code, one at a time. Four made no test fail. One of them was not a real difference. The three small points came from the other three.

**Choices of T20 (version 22).** The plan did not decide these points. The manager accepted them in the check of the pull request:

- **A tool block.** A block is a tool block in an event when the event gives it a name in `.40` that is not empty. The reader reads `.16`, `.8` and `.13` of a block only in such an event. In the samples, each event of a tool block has the name. It also has the input and the output, from the event in which each one came.
- **Empty values.** An empty name, input, title or address is the same as no value, as for the IDs and the text of T15. An empty input gives a tool-call line with no input.
- **The name and the input of a line.** Each line of a block has the name in the first event of the block. The tool-call line has the input of the event at which the reader writes it. A later name or input changes no line.
- **The `seq` of a tool line.** The tool-call line takes its `seq` at the first event of the block. The tool-response line takes its `seq` at the event that made the block done (rule 6 of the browser capture plan). When the output comes in a later event, the line keeps that `seq`, and it has the time of the output event. Thus a line can have a later time than the line with the next `seq`: the lines of `answer-thinking-and-tool.response.events.json` show it. Sorted by time and then by `seq`, as the log structure says, the lines are in the order of the events.
- **The order of the lines at an end of the answer.** The blocks are in the order of their first event. Each block gives its tool-call line that waits, and then its tool-response line that waits. Then the response line comes, or the gap line.
- **An event that the reader cannot read, in an answer with tool blocks.** Such an event ends the answer (T19). The reader writes the tool lines that wait, as at each other end of an answer, and then the gap line. The manager gave this reading in the brief of the ticket.
- **The output.** The lines of the pages are in the order of the pages, with a line break between two lines. A page with no title gives its address only, as in the reader of ChatGPT. A page with no address gives no line. A list with no page that has an address gives no output. An output with no list of pages (`.13.4`) gives no output. The reader does not read the host of a page.
- **A field of a tool that the reader cannot read.** The fourth cause of T19 applies to each field of a tool that the reader reads: `.40`, `.16`, `.8`, `.13`, `.13.4`, each page `.13.4.1`, its title and its address. A wrong type makes an event that the reader cannot read. More than one value does the same, except for `.13.4.1`: it is the list of the pages.

#### T21 · The thinking that the page of Claude shows is recorded

```gherkin
  Scenario: The thinking that the page of Claude shows is recorded
    When the employee sends the prompt "Compare the two files" in Claude
    And Claude shows its thinking "I compare the two files." and then answers "They are the same."
    Then the event log has a prompt line, a thinking line and a response line, in this order
    And the three lines have the same thread ID
    And the thinking line has the kind "thought" and the text "I compare the two files."
```

It fails first because the reader writes no thinking line.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Driver | The test site of Claude sends a thinking block in the form of the fixtures: the start of the block, its parts, and the complete block with all its parts. Now the scenario fails. | — |
| 2 | Unit | `claude-answer-stream.test.ts` and `claude-reader.test.ts`: each complete thinking block of the fixtures gives one thinking line. The line has the kind `thought` (the owner's decision 5) and the thread ID of the prompt. Its text is the parts of the block in their order. A thinking block with no text gives no line: `answer-thinking-and-tool.response.events.json` has one. A block that is not complete at the end of the answer gives a line with the parts so far. The reader takes the thinking only from the thinking blocks, which the page shows. | The answer stream class and `ClaudeReader`. |

The third sample used synthetic text. It could not establish how the page separated the parts. T21 originally concatenated them. Since T36 the reader joins thinking parts with one line feed. The reader still concatenates successive pieces of answer text within a block.

**The readings of the manager (version 23).** The rules did not decide three points. The manager gave a reading for each one in the brief of the ticket, on 15 December 2026. The owner did not decide these points:

- **The time and the `seq` of a thinking line.** The line has the time of the first event of its thinking block. It takes its `seq` when the reader writes it, as rule 6 of the browser capture plan says for a thinking line. Thus a thinking block with no text uses no `seq`. The reader of ChatGPT does the same: a thinking line has the time of the event in which its entry came (rule 10).
- **The order in one event.** In the samples, the event that makes a thinking block complete also starts a tool block, or gives the first text of the answer. In such an event, the thinking line takes its `seq` first. The tool-call line of the new block and the text of the answer take their `seq` after it. The reader of ChatGPT does the same.
- **An event that the reader cannot read.** Such an event ends the answer (T19). The reader writes the thinking line of a block that is not complete, with the parts so far, and then the gap line. This is the reading of T20 for the tool lines.

**A difference from the reader of ChatGPT (version 23).** The worker found it for the third reading, and stopped before it built that part. At a problem in its stream, the reader of ChatGPT takes the `seq` of the gap line first. The thinking that waits takes its `seq` at the end of the request. Thus ChatGPT gives the gap line `seq` k and the thinking line `seq` k+1, and Claude gives the two values in the other order. The manager checked this in `chatgpt-reader.ts`, and kept the reading. In Claude, the event is the end of the answer, and at each end of an answer the lines that wait come first. The lines, their texts and their times are the same in the two readers. Sorted by time and then by `seq`, the order is the same. Rule 13 of the browser capture plan stays: when the text of the answer took a `seq` before the event, the gap line takes that `seq`. Then the thinking line that waits has a higher `seq` than the gap line.

**The result of T21 (version 23).** Pull request 101 was merged on 15 December 2026, with one commit.

- **The code.** In `src/`, only three files of `capture/claude/` changed. `ClaudeAnswerStream` gives the thinking of each block with 1 in `.10.1`: if the block is complete, and the text of each part in `.12`. A part `1.2` can now have more text of the thinking, in `.6.1`. The new class `ClaudeThinkingLines` writes the thinking lines of one answer, and each `ClaudeAnswer` has one. `ClaudeAnswer.end()` and `endWithGap()` first write the thinking lines that wait, and then the tool lines that wait. Row 2 names `ClaudeReader` for this code. It is in the new class, and `claude-reader.ts` did not change.
- **The driver.** The test site of Claude has `showThinking()`. The next answer then has a thinking block before its text, in the form of the samples: the event that starts the block, one part for each word, and the event that makes the block complete, with all the parts in `.12`. Three files of `test/fixtures/claude-test-site/` changed. The scenario has two new steps: one in `claude-capture.steps.ts`, and one in `browser-capture-scratch-pad.steps.ts`.
- **The scenario.** It has no `@wip`, and it passes. No word of it changed. The worker reports the run before the code: it failed because the log had a prompt line and a response line, and no thinking line.
- **The tests.** `claude-answer-stream.test.ts` has three new tests, and `claude-reader.test.ts` has nine. The worker reports that ten of them failed first. The other two passed with the code, and each one failed with a wrong change. The worker also reports that 24 tests of the reader changed, because a thinking line now takes a `seq`. One test of T20 has a new title: it said that the thinking gives no line. The description of the pull request names each one.
- **The README of the fixtures** has a new part "The thinking lines": the rules of the line, the readings, the choices, and the difference from the reader of ChatGPT.
- **The checks.** The worker reports that `bun run check` passed on the commit. In CI, `check` and `electron-linux` passed on that commit. The owner merged the pull request before the manager's check, so the manager checked the merged commit on a copy. The three unit test files of the reader of Claude passed: 182 tests. No test of before was removed. The scenario passed three times of three, and it failed with a wrong change in the reader. The manager made 26 wrong changes in the code, one at a time, and 25 made a test fail. The other one puts the tool lines before the thinking lines at an event that the reader cannot read. It changes no `seq`: it changes only the order of the lines in the file, which the log structure does not promise. A test checks this order at an end that gives a response line. The manager recommended no change.

**Choices of T21 (version 23).** The plan did not decide these points. The manager accepted them in the check of the merged commit:

- **A thinking block.** A block is a thinking block in an event when it has 1 in `.10.1`. The reader reads `.4` and `.12` of a block only in such an event. In the samples, each event of a thinking block has it. The reader reads `.10.1` of each block of an event. Thus a `.10` with the wrong type makes an event that the reader cannot read, also in a text block.
- **The source of the text.** The text is the parts of the last `.12` of the block, and each part `1.2.6.1` that comes after it. This is the rule of T15 for the text of a text block. A `.12` with no text makes the text empty, and an event with no `.12` keeps the text so far. An empty part is the same as no part.
- **A part of the thinking.** It counts only for a block that an event of the answer gave as a thinking block. A part of the thinking of each other block gives nothing, and it is never text of the answer.
- **One line for each block.** A later event of a block that has its line gives no second line. The same is true for a block that was complete with no text.
- **The order of the lines at an end of the answer.** The thinking lines that wait come first, in the order of their blocks. Then the tool lines that wait come, and then the response line or the gap line.
- **A field of the thinking that the reader cannot read.** The fourth cause of T19 applies to each field of the thinking that the reader reads: `.10`, `.10.1`, `.4`, `.12` and `.12.1` of a block, and `1.2.6` and `1.2.6.1` of a part.
- **The kind.** Each thinking line of Claude has the kind `thought`. The page of Claude shows each thinking block as it is, so the reader gives no `note` line and no `recap` line.

**G2 before T36 (version 24).** For two answers in step 7, the owner saw thinking on the page but the log had no thinking line or gap. The comparison also found sentences running together. T36 corrected the separator. The [owner's comparison](#g2) of visible thinking with the log is still open. See [the live findings](#the-findings-of-the-live-run-in-claude).

#### T22 · A file that goes to Claude is recorded

```gherkin
  Scenario: A file that goes to Claude is recorded
    When the employee attaches the file "expenses.csv" of 2048 bytes in Claude
    Then the event log has a file-upload line with the name "expenses.csv" and the size 2048
```

It fails first because the reader names no upload request.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `claude-uploads.test.ts` (new): the upload response of the fixtures (`upload.response.json`) gives the file ID, the name, the size and the media type. The reader names the upload by the form of its path (F8). It asks only for the body of the response, so it never reads the bytes of the file. | A class in `capture/claude/`, and `ClaudeReader`. |

**Choices of T22,** from the work and the review. They follow rules 7, 11, 13 and 14 of the browser capture plan:

- **The time.** The file-upload line has the time of the upload request: the time when the file went to Claude. It has no thread ID. A file ID or a media type that is absent or empty is not in the line.
- **A response that the reader cannot read.** The body is not a JSON object, or it has no name, or no size that is a whole number from 0. Then the reader writes one `unreadable-response` gap line, and no file-upload line. The gap line has the file ID when the response has one.
- **A failed upload** gives an error line, with no thread ID and no file ID.
- **Only a status from 200 to 299** gives the `unreadable-response` gap line. Another status that is not an error and not a redirect, for example 304, gives no gap line. A correct body with such a status still gives the file-upload line.
- **A response body that the tap could not get** gives only a `not-available` gap line, with no file ID.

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
| 1 | Unit | `claude-reader.test.ts`: a prompt with files gives an attachment line after the prompt line. The line has the ID of the prompt message, and the name and the file ID of each file. A prompt with no file gives no attachment line. | `ClaudeReader` |

**Details of T23.** They came from the work and the review:

- **The line** has only the name and the file ID of each file, in the order of the request. The file-upload line has the size and the media type. The line has the time, the thread ID and the ID of the prompt message of its prompt line, and it comes right after that line.
- **The file ID** is the `file_uuid` of the upload response (T22). Thus a program can link an attachment line to its file-upload lines.
- **No attachment line.** A prompt with no ID of the prompt message gives none, because the line needs that ID. A request with a gap line gives none. A try that gives no new prompt line gives none (see T18).
- **More than one file.** Each sample prompt has one file. The reader reads `2.4` as a list, in the order of the request. G2 checks a prompt with two files.

#### T32 · A request of the page of Claude to a connector gives no gap line

**Outcome.** A load of the page of Claude gives no gap line for the connectors of the account. Thus an `unknown-request` gap line of Claude shows again that `claude.ai` changed. The reader of Claude does not name a request of the page to a connector. The owner asked for this ticket on 16 December 2026, after the first steps of the live run (G2).

**What the live run shows.** On 16 December 2026, the owner started G2 with a development build at commit `0357517`. The page sent requests to three connectors of the account of M7. The manager read the lines of the run in the log service:

- Each load of the page of Claude gave six gap lines, in less than one second: two for each connector. The page loaded three times: at two starts of the app, and in a new window. Thus the log had 18 such lines before the first prompt of the owner.
- Each line has the reason `unknown-request`, and the endpoint `POST https://claude.ai/v1/toolbox/shttp/mcp/<connector ID>`. The path has nothing after the ID.
- The lines came with no action of the owner in Claude. The log had no prompt line of Claude at that time.
- The six lines of the first start name the user "unknown": the page sent these requests before the response of the account request came (T16). The other 12 lines name the account.
- At the time of this run the path was absent from the samples, tests and reader.

**Behavior before T32.**

- The reader names each `POST` to the origin of Claude that it does not know. It does this to find an answer at an unknown address (T07, and rule 13 of the browser capture plan). The response of a connector is an event stream. Thus each such request gives a gap line.
- A person who reads the log cannot tell these lines from a change of `claude.ai`. An account with more connectors gives more such lines at each load.
- The endpoint of each such line has the ID of a connector of the account.

**The rule.** Rule 13 of the [browser capture plan](../browser-capture/lucidio-app-browser-capture.md) is for an answer at an unknown address. Its item 11 says: if the address of an `unknown-request` gap line is not a prompt, the reader must not name it, and the plan gets the address. The reader of ChatGPT does this today for `POST /backend-api/files/process_upload_stream`. T32 adds one address for Claude: a `POST` to `/v1/toolbox/shttp/mcp/<connector ID>`. The ID is one segment of the path that is not empty, and nothing comes after it. The reader does not name such a request: it reads no body of it, and writes no line for it. Each other `POST` to the origin of Claude stays as it is today.

```gherkin
  Scenario: A streamed answer of a connector to the page of Claude is not recorded as a gap
    Given the Lucidio app offers only Claude
    When the page of Claude sends a request to a connector
    And Claude answers the request with a stream
    Then the event log has no gap line
```

The [connector scenario](../../../../test/acceptance/claude-capture.feature) now runs in the standard suite. Before T32 it failed because the event log contained an `unknown-request` gap for the connector.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Driver | The test site of Claude: the page can send `POST /v1/toolbox/shttp/mcp/<connector ID>`, with a fake ID. The site answers it with an event stream, as it answers the request of T07. The new step "the page of Claude sends a request to a connector" sends it. After the end of the stream, the steps wait until the event log has not changed for a short time. The step of the stop does the same (T17). Thus the step "the event log has no gap line" comes after the app read the response. Now the scenario fails. | — |
| 2 | Unit | `claude-reader.test.ts`: the reader does not name `POST /v1/toolbox/shttp/mcp/<connector ID>`: `reads()` gives nothing for it. The request event and a streamed response of such a request give no line. The reader still names these three `POST` requests with no body: the path with no ID, the path with one more segment after the ID, and another path under `/v1/toolbox/`. A streamed answer to each of the three gives the `unknown-request` gap line. The test of T07 that names each other `POST` gets this address in its title. | `ClaudeReader`: the kind of a request. The comment of the class names the address. Now the scenario is green. |
| 3 | — | No test: a person reads the README. | The README of the fixtures names the address in "The paths", and says that the reader does not name it. It says that the fact comes from the live run of 16 December 2026, and that no sample has it. It also says that the content of these requests is not known. |

These points apply to T32:

- **Why the address is not an address of the chat.** The requests of the chat go to `ConversationService`: `PerformAction` and `StreamTimeline` (README of the fixtures). The requests to a connector came at each load of the page, before a prompt. The path names MCP, and the response is an event stream. The manager reads this as the page that talks to a connector. This is a reading: no sample shows the body of such a request.
- **Requests during a conversation.** The first ten prompts in G2 had no connector gap. In the fourth sample, four connector requests appeared between the answer in step 2 and the upload in step 3. The recorder kept no bodies for those paths. The cause and any link to opening the file menu are unconfirmed. T32 excludes that path even during a conversation.
- **The rule stays in each case.** A request to a connector is not a prompt, and its response is not an answer of Claude. If the run shows a tool call that no answer names, a line for it is a new decision of the owner. T32 does not wait for it.
- **A tool call of an answer stays in the log.** The reader reads it from the answer stream (T20). T32 changes no tool line.
- **The user "unknown" is not a defect.** A line before the first response of the account request names "unknown" (T16). After T32, these lines are gone.
- **Only one address.** T32 names one form of the path. Another `POST` that streams, also under `/v1/toolbox/`, still gives its gap line.
- **No value of the live run in a file.** The ID of the tests is a fake ID. No file gets an ID of a connector of the owner.
- **After T32,** the owner loads the page of Claude one time with a build that has T32. The log has no gap line for a connector (G2).

**T32 review and merge.** The manager reviewed draft `98f8899` on 16 December 2026. PR #107 merged as `ee81321`. The checks below refer to the reviewed draft.

- **The files.** In `src/`, T32 changed only `capture/claude/claude-reader.ts`, with no new import. The reader does not name a path that is `/v1/toolbox/shttp/mcp/` and one segment that is not empty. The other files are the unit test, the test site of Claude, the step code, the feature file and the README of the fixtures.
- **The scenario** has no `@wip` tag. The worker reports that it failed first because the event log had one `unknown-request` gap line, for the request to the connector.
- **The choices that the plan did not decide:**
    - The rule does not look at the method. Before T32, the reader named only a `POST` to such a path, so no other request changes.
    - The rule has no word for a query: the tap gives the reader an address with no query (`shell/network-tap.ts`).
    - The test of the near paths has five paths, and the ticket has three. The two more are the path with no ID and with a `/` at its end, and the path with a `/` after the ID.
    - The step "Claude answers the request with a stream" now waits until the event log does not change for a short time. The scenario of T07 has this step too, and it still passes.
- **The check of the manager.** The manager made six wrong changes of the rule on a copy, one at a time. The tests failed for five. No test fails when the rule also takes a longer path that ends with the path of a connector. The ticket did not ask for this case, and the manager recommends no change.
- **The checks.** The worker reports that `bun run check` passed on the commit. In CI, `check` and `electron-linux` passed on `98f8899`.
- **Remaining check.** Confirm in [G2](#g2) that the T38 file upload produces no connector gaps.
- **The check of a fresh Claude load passed (version 27).** The owner merged pull request 107 on 17 December 2026 (UTC), and did the check on the same day. The owner loaded the page of Claude with a build that has T32, and sent one prompt. The log service has two lines of that run: the prompt line, and its response line, which is complete. It has no gap line, and no line with the address of a connector. The manager read only fields that are not a text. The fifth sample, of the same day, has 12 requests to a connector: 6 at each of its two loads of the page.

### An answer of ChatGPT after a broken stream

**What the live run shows.** On 16 December 2026, in G2, the owner sent a prompt for a long answer in ChatGPT, and then selected Claude in the same window. The manager read the lines of the run in the log service:

- The conversation request `POST /backend-api/f/conversation` failed 68 seconds after the prompt. Its error line has the category `network`, and the detail `net::ERR_HTTP2_PROTOCOL_ERROR`.
- The response line of the answer is not complete. It has 11,042 characters.
- Less than two seconds after the failure, the log has an `unknown-request` gap line with the endpoint `POST https://chatgpt.com/backend-api/f/conversation/resume`. The log has no later line of that answer.
- The reader did what its rules say: rules 11, 12 and 13 of the [browser capture plan](../browser-capture/lucidio-app-browser-capture.md). It reads only the exact address of the conversation request.

**What the plans knew.** The [README](../../../../test/fixtures/chatgpt/README.md) of the fixtures of ChatGPT has two facts of the samples. A conversation stream has a `resume_conversation_token` event. A hand-off names two ways to get the rest of an answer: a topic of the WebSocket, and `resume_sse_endpoint`. The reader reads the topic (item 3b of the browser capture plan). A risk of that plan names the other way, and says: "If the page uses the endpoint, read it as an answer stream." No sample has a request to the resume address, and no file of `src/` names it.

**Two tries of the owner,** on the same day. The owner sent one prompt for about 500 words two times, each in a new conversation. The first time, ChatGPT stayed in view until the end. The second time, the owner selected Claude after the first words. Each answer has a complete response line, and the log has no error line and no gap line for them. The second answer ended at most 23 seconds after its prompt. Thus a change of the product did not break a short answer.

**What is not known.**

- Why the stream broke (see [Risks](#risks)).
- The form of the request to the resume address, and of its response.
- If the page also uses the resume address after a hand-off, with no broken stream.

#### T33 · The fixtures of ChatGPT have the samples of a resume

**Outcome.** The fixtures show a conversation stream that broke, and the resume that followed it: the request to the resume address, and its response. The README tells how the page asks for the rest of an answer. T33 changes only test files. It uses the sample of G2b.

**Specification first.** A unit test, in `test/unit/chatgpt-fixtures.test.ts` (new):

```gherkin
  Scenario: The samples of a resume are a broken stream and the resume that follows it
    Given the sample of a conversation stream that broke before its end
    And the samples of the request and of the response of the resume
    When the loader gives the events of the two streams
    Then the stream that broke has no event that ends the answer
    And no sample has an email address, a cookie or a known form of a token
```

It fails first because the samples do not exist.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | The specification. | The worker writes the samples from the recording of G2b, with fake values: the conversation stream that broke, the request of the resume, and the response of the resume. The loader of the fixtures gives their events. |
| 2 | — | No test: a person reads the README. | The README tells what the page sends to the resume address, and how the request names its answer. It tells the form of the events of the response, and what ends them. It says if the response has the text of the answer from its start, or only the rest. It tells the time between the break and the resume. Its sentence about `resume_sse_endpoint` gets the new fact. |

**Rules for the recording.** Work item 12 of the browser capture plan, the traffic recorder, applies: a person writes the samples with fake values, and then the owner deletes the file. The rules of T30 for a recording also apply:

- The worker reads the traffic file only after the owner said that the app quit. A complete file ends with the line `capture-stopped`.
- **A check first.** Before the worker reads the content, a script checks that the file has no email address, no cookie and no known form of a token. The script prints only counts and kinds, and never a value. If the check finds one, the worker stops, changes nothing, and reports the count, the kind and the path of the request.
- **Only the lines of the answer.** The worker reads a body only of the conversation request that broke, of the request to the resume address, and of the frames of that answer. For each other request, a script prints only the method, the path and the status.
- The worker writes no sample from a request of the account or of the sign-in.
- The fixtures keep the rules of their README: the structure of each body is real, and each ID, token, email and URL is fake.

**If the recording has no resume.** The worker stops, and reports which requests came after the break of the stream. The manager and the owner decide the next step.

**The first try.** T33 started on 18 December 2026 (UTC), with the first recording of [G2b](#g2b). No try of the resume has a response there. Thus the worker stopped with no change, as the rule above says. No file changed, and no pull request exists. T33 goes on with the second recording. The worker first counts the tries of the resume that have a response.

**Done when** the owner deleted the recording. Then the manager compares the facts with the line contract and with the rules of the browser capture plan. The manager writes the rule of T34, its scenario and its rows, and asks the owner for each point that changes what the log has.

**Done.** Pull request 231 is on `main` since 18 December 2026 (UTC), as `9fabe13`. The owner deleted the recordings on the same day.

- **The samples** come from one break of the second recording of G2b: the stream that broke (18 events), the request of the resume (`conversation_id` and `offset` 18), and the response of the resume. The [README](../../../../test/fixtures/chatgpt/README.md#an-answer-after-a-broken-stream) tells the facts. It also tells what the page does when each try fails, and what the recordings do not show.
- **The test.** The manager made 12 wrong changes of the samples on a copy, one at a time. Each one made the test fail.
- **No real value.** The owner asked for a cross-check before the merge. A script of the manager took each text value of the three samples, and printed the ones that are also in a recording. The worker ran it where the recordings were. 48 of the 75 values are also in a recording. Each one is a word of the format, a fixed word of the metadata, a fake value of the existing fixtures, or one of two short words of the invented text. No ID, name, prompt, title or text of an answer of a recording is in the samples.
- **The facts for T34.** The request names its answer only by the conversation and the offset. The offset is the number of the events that the page got before the break. The response has only the rest of the answer, from the offset. Its first appends go on with the path and the operation of the last event before the break. It ends as a normal answer: `message_stream_complete`, and then `[DONE]`.

#### T34 · An answer of ChatGPT that goes on after a broken stream is recorded

**Outcome.** The stream of an answer of ChatGPT can break, and the page then gets the rest at the resume address. After T34, the event log has the full text of such an answer. The resume address gives no `unknown-request` gap line. The owner asked for this ticket on 16 December 2026.

**The rules of T34.** The owner accepted these four rules on 18 December 2026 ("Accept all four"). They follow the [samples of T33](../../../../test/fixtures/chatgpt/README.md#an-answer-after-a-broken-stream) and the rule of a hand-off (rules 11 and 13 of the browser capture plan).

1. **A break holds the answer for 60 seconds.** The stream of a conversation request can fail before `message_stream_complete`, with no hand-off. Then the reader writes no line at the failure. It holds the lines of the answer and the error line.
   - **A resume gets a response in that time.** The response has a status from 200 to 299, and it is an event stream. The reader reads its events as the rest of the same answer stream. The answer gets one response line, with the time of its first text. The line is complete when the resume has `message_stream_complete`. The failure gives no error line, because it lost no part of the answer.
   - **No resume gets such a response in that time.** The reader writes the lines of today: the response line with the text so far, which is not complete, and then the error line with the time of the failure.
   - As for a hand-off, the reader checks the 60 seconds at each later event that it gets, so the capture needs no timer. A stop of the capture writes the lines at once. The same rule applies when the stream of a resume fails.
2. **A try that fails gives no line.** A request to the resume address can fail, or get a status that is not from 200 to 299. It gives no error line and no gap line. If no resume gets a response, the error line of the break tells the failure. The resume address never gives an `unknown-request` gap line.
3. **A resume that the reader cannot join gives one gap line.** The reader joins a resume to a held answer when two facts agree. The `conversation_id` of the request is the thread of the answer. The `offset` is the number of the events of the answer stream that the reader got: each event, also the `delta_encoding` event and each event with no `event:` line. Else the reader reads no event of the resume. It writes one `unreadable-response` gap line at the time of the response, with the thread of the `conversation_id`. A held answer of that thread then gets the lines of a break with no resume, at once. As for a late topic, the gap line does not take the place of the response line.
4. **The reader does not read the load of a conversation.** When each try fails, the page gets the end of the answer from a load of the conversation. T34 does not read it. Such an answer keeps the lines of a break with no resume, and the [log structure](../../../spec/log-structure.md) keeps this limit.

**What does not change.** The line contract: T34 needs no new field and no new reason. A stop of the employee while the reader holds the answer gives its `user-stopped` error line, as today (rule 12 of the browser capture plan).

**The scenarios** are in `test/acceptance/browser-capture.feature`, with the tag `@wip`. T34 removes the tag:

```gherkin
  Scenario: In ChatGPT, an answer that goes on at the resume address after a broken stream is recorded in one complete response line
    Given the AI product started to answer the prompt "Write a long story"
    And the AI product sent the first part "Once upon a time"
    When the stream of the answer breaks, and the page gets the rest " there was a sprint." at the resume address
    Then the event log has a prompt line and a complete response line, in this order
    And the response line has the complete text "Once upon a time there was a sprint."
    And the event log has no error line and no gap line

  Scenario: In ChatGPT, an answer whose tries of the resume all fail keeps its text so far and gets one error line
    Given the AI product started to answer the prompt "Write a long story"
    And the AI product sent the first part "Once upon a time"
    When the stream of the answer breaks, and each try of the resume fails
    And the employee quits the Lucidio app
    Then the event log has a prompt line, a response line and an error line, in this order
    And the response line has the text "Once upon a time" and is not complete
    And the error line has the category "network"
    And the event log has only one error line and no gap line
```

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | A test of the reader with the three samples of T33. The stream breaks, and the resume gets its response 5 seconds later. The answer has one complete response line, with the text of the two streams and the time of its first text. The log has no error line and no gap line. | The reader names `POST /backend-api/f/conversation/resume`, and reads its request body and its response (rule 2 of the browser capture plan). A held answer takes the events of a resume that it joins (rule 1). |
| 2 | Unit | The stream breaks, and no resume gets a response. An event 59 seconds after the break gives no line. An event 61 seconds after the break gives the response line, with the text so far and not complete, and then the error line with the time of the break. A stop of the capture 10 seconds after the break gives the same two lines at once. | The hold of 60 seconds, checked at each later event, as after a hand-off (rule 1). |
| 3 | Unit | Five tries of the resume fail with no response, and one gets the status 404. They give no line, and the resume address gives no `unknown-request` gap line. A later good try then gives the lines of row 1. | A try that fails gives no line (rule 2). |
| 4 | Unit | A resume of a conversation with no held answer gives one `unreadable-response` gap line, with the thread of the conversation. A resume with another offset gives the same gap line, and the held answer gets its response line, not complete, and its error line at once. The reader reads no event of such a resume. | The checks of the join (rule 3). |
| 5 | Acceptance | The two scenarios, with no `@wip` tag. | The test site of ChatGPT can break the stream of an answer, and can answer at the resume address. The step definitions. |
| 6 | — | No test: a person reads the documents. | Rules 11 and 13 of the browser capture plan. The row of T34 in the [log structure](../../../spec/log-structure.md): an answer that a resume completes has one complete response line, and the limit of rule 4 stays. |

These points apply to T34:

- **The resume address** is `POST /backend-api/f/conversation/resume`. The reader names it, and reads the bodies that the rule of T34 needs (rule 2 of the browser capture plan).
- **The rules of the browser capture plan change first.** T34 changes rules 11 and 13 of that plan, and its fixtures README is the reference for the form of the traffic.
- **A resume that the reader cannot read** gives a gap line, as each other answer that the reader cannot read (rule 13).
- **The log structure** tells the lines of such an answer. T34 has a row for it.

### The findings of the live run in Claude

**What the live run shows.** On 16 December 2026, in G2, the owner did steps 2 to 8 of the sample list in one conversation of Claude. The manager read the lines in the log service, with no text of a prompt or of an answer.

**The thinking (step 7).**

- The owner sent two prompts with the thinking on. The owner says that the page showed thinking for each one.
- The log has a prompt line and a complete response line for each one. It has no thinking line and no gap line for them. The `seq` values of the run have no hole, so the reader wrote no other line.
- The first text of the two answers came 1.1 seconds and 1.7 seconds after the prompt.
- The same conversation has two thinking lines: one in the answer with the web search of step 6, and one in the answer to a prompt with a file of step 8. The four answers have the same model.
- The reader takes the thinking only from a block with 1 in `.10.1`: the parts in `.12`, and each part `1.2.6.1` of such a block (T21). A block with no such text gives no line. No such case gives a gap line.
- **Not known:** where the thinking of these two answers is in the stream. Also not known: if the response line of such an answer has the thinking in its text. The manager did not read the texts.
- **From T35 (version 25):** in the fourth sample, the second answer of this step has a thinking block that gets no text (F29). The stream has no thinking for it, so the log has none. The first answer has a thinking block with two parts, and the reader gives its line (F28). In the live run, the two answers had no thinking line. Not known: what the page showed as thinking for an answer with a block of F29.

**The stream that lists the messages of the conversation.**

- About nine minutes after the last prompt of step 8, the log has one `unreadable-response` gap line of that conversation. Its endpoint is the stream request, and its message is "Field 1.1.3 has more than one value." No prompt line of that time comes before it.
- The risk "The first frame of an opened conversation" told this case: an event lists the messages of the conversation, and the answer stream class reads one message of an event. The app missed no answer.
- After such a gap line, the reader reads the next prompt of the conversation as before. It writes one such gap line for each conversation, until the next prompt (`ClaudeConversations.unreadableEvent()`).
- It was not a load of the page. Each load of the page gave six gap lines of the connectors (T32), and the log has none at that time.
- The owner says: at that time, the owner only looked at the page, and did not open the conversation again. Before that, the owner used another app for about nine minutes. Thus the page opened the stream of the conversation again with no action of the owner.
- **Not known:** what made the page open its stream again, and after how much time it does so. Also not known: which messages the event lists, and what else it has.
- **From T35 (version 25):** the fourth sample does not have this event. There, the server ended the stream after about 10.5 minutes, and the page opened a new one with its position (F35). No event has more than one message. A load of the page gave a response of the type `application/connect+proto` (F34). See T40, G2d, T41 and T37.
- **From T41 (version 27):** the fifth sample has the event. It is a list of the messages of the conversation, in a stream with no position (F37, F38). In the steps of that sample, the page opened such a stream only at an open from the list and at a load of the page. Thus the plan still does not know what made the page of the live run open its stream again. See T37.

**The parts of a thinking line.** The owner asked the manager to do the comparison of T21 in the log service.

- The run has five thinking lines. Each part of the thinking is one full sentence that tells a step, in the form "Checking the length of the draft."
- Before T36, the log joined adjacent sentences without a separator in eight places across three of the five lines. None of the five had a line break.
- No response line has two sentences that touch in this way, and the response lines keep their line breaks.
- The manager read the first 150 characters of the response lines of the two answers of step 7. Each one starts with the answer. Thus the reading of the manager is that the thinking of step 7 is not in the response lines.
- **Not known:** what the page shows between two parts. Also not known: if the page shows more thinking than these sentences. The reading of the manager is that the parts are the short step sentences of the thinking.
- **Decided (version 25):** the line gets a new line between two parts (T36).

**The prompt with two files.**

- The owner sent one prompt with two files. The owner confirmed the two files on 16 December 2026.
- The log has one file-upload line, of a PDF file. The attachment line of the prompt lists one file, with the same file ID. The log has no error line and no gap line for the other file.
- The owner first said that the two files were PDF files. On 16 December 2026, the owner looked at the page again: the second file ends with `.md`.
- For a request to `POST /api/<organization ID>/upload`, the reader writes a file-upload line or a gap line at the end of the answer (T22). A failure of the request gives an error line. It lists each file of `2.4` of the prompt that has a name (T23).
- For another POST request to Claude, the reader writes a line only when the answer is a stream (rule 13). It reads no request with another method, and no request to another host.
- Thus the reader saw no answer and no failure of an upload of the other file at the address that it knows. The prompt did not name the other file in `2.4` with a name.
- **Not known:** how the page sent the other file, where the prompt names it, and which difference between the two files is the cause. No sample has a prompt with two files, or a PDF file.
- **From T35 (version 25):** the page sent the Markdown file inside the prompt request, in `2.15`, with no upload request (F33). The reader does not read that place. The file-upload line of the live run and the PDF file of the fourth sample have the same size, and the same length of the name. See T38.

**The three extra steps.**

- **The long answer.** The log has the prompt, two thinking lines, and a complete response line of 8,757 characters. The answer used the tools `Write`, `Bash` and `Edit`: the log has five tool-call lines and five tool-response lines. Each tool-call line has a short input, and no tool-response line has an output, as the rule of T20 says. The owner gave the manager the text of the page for this answer: see the next part.
- **The change of the model.** The prompt line has the same model as the prompt before it. The owner did not yet say which model the owner selected. If it was another model, this is a finding for T31.
- **The opened conversation.** When the owner opened the first conversation from the list, the log got the same gap line again. The prompt after it has its prompt line and a complete response line. Thus T37 has its two cases.

**The text of the page for the first two extra steps.** On 16 December 2026, the owner copied the text of the page for these two steps, and gave it to the manager.

- The manager compared the text with the lines inside a query of the log service. The query gave the length and a fingerprint of each paragraph, and no text.
- The two prompt lines and the response line of the second extra step have the same text as the page.
- For the long answer, the page has 62 paragraphs. The response line has each of them, in the same order and with the same text. Thus the end of the answer is the same in the log and on the page.
- The response line also has marks of the format, which the page does not show as text: 28 asterisks and one line `---`.
- The response line has two paragraphs that the text of the page does not have. They come after the first sentence of the answer, and before the rest of it. Each one is a number of four digits, a space and a file path. The path is the same path that ends the input of each of the two `Bash` tool-call lines. Thus each one is the output of one call of the tool `Bash`.
- The answer stream class reads `.9` of each block (`ClaudeAnswerStream.blocks()`). The answer takes the text of each of its blocks that has `.9` (`ClaudeAnswer`). Neither reads the kind of the block in `.10.1` for this. The README of the fixtures says that `.9` is the text of a text block, and that a text block has 2 in `.10.1`.
- The two tool-response lines of `Bash` have no output. The owner's decision 2 after T30 says so for an output that is not a list of pages.
- **Not known:** which block has the output of the command, and which kind that block has. Also not known: if the page shows this output in the row of the tool. No sample has the tool `Bash`. Step 6 of G2c gives one.
- **From T35 (version 25):** the output of a command is one text in `.9` of the tool block of the command, with 3 in `.10.1` (F36). See T39.

**One line of ChatGPT.** During these steps, the log got one file-upload line of ChatGPT, of an image, with no prompt after it. The owner says: the owner attached an image in ChatGPT at that time. Thus the file-upload line is right. The owner sent no prompt with the image. Thus the log is right: it has no prompt line after that line.

**Steps 9 and 10, and the end of the run.**

- **Step 9.** With the network off, the log has the prompt line, and one `network` error line for each try of the prompt request: nine tries in 35 seconds (fact F9, T18). It also has three `network` error lines of the stream request. Each error line has the detail `net::ERR_INTERNET_DISCONNECTED`.
- When the network came back, the page opened its stream again, and the log got the gap line of T37 a third time. No line comes after it.
- The owner says: after the network came back, the page showed only an error, and no answer to that prompt. Thus the log is right: it has no response line.
- **Step 10.** The sign-out gives no line, and no line came after it. The log cannot show the sign-out.
- **The end.** The app quit, and the send buffer had no line left. The log service has each `seq` of the run, from 1 to 94.

**The tool that reads a page (step 6).** The answer has three tool-call lines and two tool-response lines. The call of the tool `WebFetch` has no tool-response line. The rule of T20 gives no such line for a tool block that is not done at the end of the answer. The log cannot tell if this was the case. Step 2 of G2c gives a sample of it. From T35 (version 25): in the sample, the block of that tool is done before the text of the answer (F31). The reader of today gives its two tool lines. No sample shows a block of this tool that is not done at the end of the answer.

#### T35 · The fixtures of Claude have the samples of the fourth sample

**Outcome.** The fixtures show the streams of G2c: an answer with the thinking on, an answer with the tool that reads a page, a prompt with two files, a conversation that the person opened again, a stream that the page opened again, and an answer with a call of the tool `Bash`. T35 changes only test files.

**Specification first.** A unit test, in `test/unit/claude-fixtures.test.ts`:

```gherkin
  Scenario: The samples of the fourth sample have each event of their streams
    Given the stream samples of the fourth sample
    When the loader gives the events of each stream
    Then each event has a tree
    And one event of a stream of the opened conversation has more than one message
```

It fails first because the samples do not exist.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | The specification. The specification of T06 passes for each new sample and each changed sample. | The worker writes the samples from the recording of G2c, with fake values: one answer stream for each prompt of step 1, the answer of step 2, the requests of the two files and the prompt of step 3, the streams of steps 4 and 5, and the answer stream of step 6. `conversation-opened.response.events.json` gets the frame that the recorder of T28 did not read, or a new sample takes its place. |
| 2 | — | No test: a person reads the README. | The README tells where the thinking of each answer of step 1 is: which block, which fields, and if the block has 1 in `.10.1`. It tells if the tool block of step 2 is done at the end of the answer, and where its output is. It tells what the event with more than one message has: which messages, which of them are complete, and the place of the event in the stream. It tells if the page opened a new stream in step 5, and if that stream has the form of the stream of step 4. It tells each request that the page sent for each file of step 3, and where the prompt names each file. If the recorder kept no body of such a request, the README says so. It tells where the output of the command of step 6 is: which block has it, which kind that block has in `.10.1`, and which fields have the text. It tells which blocks of that answer have text in `.9`. Its open point about the first frame of an opened conversation is closed, or it names what is still open. |

**Rules for the recording.** The rules of T06 and of T30 apply. The worker reads only the traffic file that the result of G2c names. The owner said that the app quit. Before the worker reads the content, a script checks that the file has no email address, no cookie and no known form of a token. The script prints only counts and kinds. The worker writes no sample from a request of the sign-in.

**If the page showed no thinking in step 1.** Then the sample does not have the case of the live run. The worker writes the other samples, and reports it. The manager and the owner decide the next step for T36.

**Done when** the owner deleted the recording. Then the manager compares the facts with the line contract, and writes the rules, the scenarios and the rows of T36 to T39.

**T35 review and merge.** The manager reviewed both commits on 16 December 2026 and had no open findings after the second. PR #104 merged as `10e1d12`.

- **The files.** T35 changed only test files: 18 new samples in `test/fixtures/claude/`, the README, and one new test in `test/unit/claude-fixtures.test.ts`.
- **The check of the recording.** Before the worker read the content, the script found no email address, no cookie and no known form of a token. The file ends with `capture-stopped`.
- **The cross-check.** The first commit passed each check of the form. It had two fake values that the recording also has: a reserved example host, and the title of a tool row. The manager asked for a script that counts each text value of the new samples in the recording. It checked 71 values, and found 6 in the recording. The second commit changed the two. The other four are words of a format, for example `application/pdf`, and they stay. This check is now a rule of each such ticket (see "How to do a ticket").
- **The facts** are F28 to F36 in [The Claude web app: what we know](#the-claude-web-app-what-we-know). The README has them in full, in a new part "The fourth sample (G2c)".
- **The seven streams.** The recording has seven stream requests: two in step 1, two in step 4, one in step 5 and two in step 6. The manager compared each stream sample with the README, event by event, and each one agrees.
- **What the fourth sample does not have:**
    - An event with more than one message. Thus the last step of the specification is not in the test. The test has the name "the samples of the fourth sample have each event of their streams".
    - A conversation that a person opens from the list.
    - The body of the response of the type `application/connect+proto`.
    - A prompt with two uploaded files.
    - The tools of the live run that write or edit a file.
- **The checks.** The worker reports that `bun run check` passed on each commit. In CI, `check` and `electron-linux` passed on the last commit, `bcc09f7`. Each ID of the new samples has the fake form of the fixtures.
- **The step of "Done when".** The manager wrote the rules, the scenarios and the rows in version 25, before the owner deleted the recording. The owner accepted the four rules on 16 December 2026. No step of the manager needs the recording. T37 has no rule yet: see T37.
- **Owner follow-up, done (version 27).** The owner removed the fourth recording from `$HOME/lucidio-claude-sample`. T35 is done.

#### T36 · A thinking line of Claude has a new line between two parts

**Implemented in PR #110 (`b9dfc56`).** The reader separates nonempty parts of a thinking block with a line feed. This corrects the adjacent sentences seen in the live run. A block without text still produces no line. Comparing what remains visible on the page with the captured text is a separate [G2 check](#g2).

**What the fourth sample shows (F28 to F30).**

- **The first answer of step 1** has a thinking block with two parts. The reader used for the sample joined them without a separator.
- **The second answer** has a thinking block that gets no text. The stream has no thinking for this answer. The reader of today gives no thinking line and no gap line, and the response line is complete.
- **A part.** The samples have eight complete thinking blocks. In each one, the parts of the stream (`1.2.6.1`) are the parts of the complete block (`.12`): the same texts, in the same order.

**The rule. Decided.** The owner accepted it on 16 December 2026:

1. A thinking block with no text gives no line and no gap line, as today.
2. T36 only puts a new line between two parts of a thinking line.

**The readings of the manager (version 25).** They follow from the rule. The owner did not decide them:

- **A part** is each value of the last `.12` of the block, and each part `1.2.6.1` that comes after it (T21). An empty part is no part, so it gives no new line.
- **A new line** is the character U+000A. The text has one between two parts. It has none before the first part, and none after the last part.
- **The text of an answer does not change.** The parts of the text of an answer are pieces of one text. The response line still puts nothing between them.
- **`1.1.11` and `1.1.12`.** The reader does not read them, as today.

**Not known.** What the page shows between two parts of the thinking. What the page showed as thinking for an answer whose thinking block has no text.

The [acceptance scenario](../../../../test/acceptance/claude-capture.feature) now runs in the standard suite.

```gherkin
  Scenario: Each part of the thinking of Claude starts on a new line of the thinking line
    Given the Lucidio app offers only Claude
    When the employee sends the prompt "Compare the two files" in Claude
    And Claude shows its thinking in the parts "Reading the first file." and "Reading the second file.", and then answers "They are the same."
    Then the event log has a prompt line, a thinking line and a response line, in this order
    And the text of the thinking line is the first part, one new line, and the second part
```

Before T36 the two parts appeared without a separator. The table records the implementation steps.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Driver | The test site of Claude sends the thinking in the parts that the test names. It sends one part `1.2.6.1` for each part, and then the complete block with each part in `.12`. Today `showThinking()` sends one part for each word. The step of T21 gives its thinking as one part, so the scenario of T21 does not change. Now the new scenario fails. | — |
| 2 | Unit | `claude-reader.test.ts`: the text of a thinking line has one new line between two parts. This is true for the parts of `.12`, and for each part `1.2.6.1` that comes after the last `.12`. A block that is not complete at the end of the answer has its parts so far, with a new line between two of them. One part gives no new line, and an empty part gives none. The sample `answer-thinking-first.response.events.json` gives one thinking line with its two parts and one new line. | `ClaudeThinkingLines` |
| 3 | Guard | `claude-reader.test.ts`: the sample `answer-thinking-second.response.events.json` gives a complete response line, no thinking line and no gap line. An event with `1.1.11` and `1.1.12` gives the same lines as the same event with no such field. | — |
| 4 | — | No test: a person reads the README. | The part "The thinking lines" of the README of the fixtures tells the new line, and the block with no text of F29. |

**T21 tests.** The expected text for blocks with multiple thinking parts now includes line feeds.

**After T36**, the owner does step 7 of the live run again: see the checks of [G2](#g2). Done on 18 December 2026 (UTC): the check passed.

**The result of T36 (version 27).** The owner merged pull request 110 on 17 December 2026 (UTC), as commit `b9dfc56`. The manager reviewed it, and the review has no open point.

- **The files.** In `src/`, T36 changed only `capture/claude/claude-thinking-lines.ts`. `ClaudeThinkingLines` now keeps the parts of a thinking block in a list, and joins them with one new line when it writes the line. The other files are the unit test, the test site of Claude, the step code, the feature file and the README of the fixtures.
- **The scenario** has no `@wip` tag. The worker reports that it failed first because the thinking line had its two parts with nothing between them.
- **The tests of T21 that changed.** Eight tests have the new line in the text of their thinking line, and one of them has a new title. The description of the pull request names each one.
- **The choice that the plan did not decide.** The reader keeps the white space at the start and at the end of a part, as the stream has it. Thus a line can have a space right after a new line.
- **The check of the manager.** The manager made 11 wrong changes of the new code on a copy, one at a time. Each one made a test fail.
- **The checks.** The worker reports that `bun run check` passed on the last commit. In CI, `check` and `electron-linux` passed on `38e6eaa`.
- **The check of G2 after T36** passed on 18 December 2026 (UTC) (version 29). No step is left.

#### T37 · A stream of Claude that lists the messages of a conversation gives no gap line

**Outcome.** A stream of Claude can list the messages of its conversation. Then the event log gets no gap line, and a prompt in that conversation gives its lines as before, with the model of the conversation. The reader also reads such a list in a response of the type `application/connect+proto`. The live run showed three cases. The page opened its stream again with no action of the person. The owner opened a conversation again from the list. The page opened its stream again after a break of the network. T37 comes from the gap line of the live run, as G2 says.

**What the fourth sample shows (F34 and F35).** It does not have the event of the live run: no event has more than one message. It shows two other things:

- **A load of the page at a conversation** gave a stream response of the type `application/connect+proto`. The recorder did not read it. The reader reads each stream response as an event stream. Thus such a response gives no line and no gap line today.
- **A stream that the server ends** after about ten minutes. The page opens a new stream with its position, and each event of the new stream has one message or none. The reader of today reads these two streams with no gap line.

The fourth sample thus did not show why the live run gave the gap line three times. The fifth sample (T41, #112) has message lists in both formats: see below.

**Order agreed on 16 December 2026.** The facts came first: T40, G2d and the T41 fixtures. Version 27 has the T37 rule, scenarios and test cases. T37 now comes before T39. See [Work](#work) for the release dependencies.

**What the fifth sample shows (F37 to F40).**

- **An open from the list** gives a stream with no position. One compressed event of its response lists each message of the conversation in `1.1.3`. This is the event of the live run.
- **A load of the page at a conversation** gives the same list, in a response of the type `application/connect+proto`.
- **Each list** has the model of the conversation in `1.1.2.6.2`. In three of the four list samples, no other event of the stream names the model.
- **Each message of a list is complete.** No answer ran in a list of the sample.
- **A stream with a position** lists no message: also after a break of the network.

**What the reader of today does with these samples.** The manager gave them to the reader, in a test on a copy. A list of an open from the list gives the gap line of the live run. The list of the load gives no line: the reader finds no event in a response of the type `application/connect+proto`. After a list that is the only event with the model, the next prompt has no model, when the reader did not see the model before. Then the policy gives `permit`, and a model rule does not apply to that prompt.

**The rule. Decided.** The owner accepted it on 17 December 2026, as the manager recommended. It has four points:

1. **A list gives no line.** An event with more than one message in `1.1.3` is a list of the messages of its conversation. The reader writes no line and no gap line for it. The page shows these messages again, and Claude did not send them as a new answer.
2. **The model.** The reader takes the model of the conversation from the list, as from each conversation event.
3. **A list while an answer is open.** When the conversation of the stream has an open answer, the list gives an `unreadable-response` gap line. The open answer ends with no response line, as today. No sample has this case.
4. **The type `application/connect+proto`.** The reader reads a stream response of this type: its frames, one after the other, each as the frame of an event. It reads each other stream response as an event stream, as today.

**The readings of the manager (version 27).** The rule does not decide these points. The owner did not decide them:

- **What a list is.** Only the count of the messages in `1.1.3` tells it: two or more. The reader does not read `1.1.1`, because the plan does not know what it is. An event with one message is an event of an answer, as today.
- **What the reader reads of a list.** Only the conversation in `1.1.2`: its ID and its model. It reads no message, no group and no block of a list. Thus a wrong type inside a message of a list gives no gap line.
- **A list that the reader cannot read.** A wrong type of `1.1.2`, or of the model in it, makes an event that the reader cannot read, as today (T19).
- **An open answer** is an answer from its prompt to its end. Thus point 3 also applies when the prompt went and no event of the answer came yet.
- **The gap line of point 3** has the message "The stream lists the messages of the conversation while an answer is open." It has the fields and the place of each other `unreadable-response` gap line of a stream (T19). The thinking lines and the tool lines that wait come first (T20, T21). The reader writes one such line for a conversation before its next prompt, as today. The reader also takes the model of that list.
- **The media type.** The reader compares it as it does for an event stream: the parameters do not count, and the case of the letters does not count.
- **The frames.** The reader cuts them with the general `ProtobufFrameCutter`, so a cut between two pieces can be at each place of a frame. A frame with the flag 2 or 3 ends the stream, as in an event stream. A frame with a length of more than 4 MiB is an event that the reader cannot read. The reader then reads no later frame of that response. Bytes at the end that are not a complete frame give nothing. An event that is not complete at the end of an event stream also gives nothing.
- **An answer in such a response** gives the same lines as in an event stream.
- **No line tells the form.** No line says which of the two forms a stream had.

**Not known.**

- **What made the page of the live run open its stream again** with no action of the owner. In the steps of the fifth sample, the page opened a stream with no position only at an open from the list and at a load of the page.
- **A list while an answer runs:** what it has, and if the stream then gives the rest of the answer. Point 3 is for this case.
- **What `1.1.1` is.** Only the lists of the fifth sample had it.
- **An answer in a response of the type `application/connect+proto`.** No sample has one.

The two scenarios are in `claude-capture.feature`, with the tag `@wip`. The first one has the title of the draft of version 24, with new steps:

```gherkin
  Scenario: A stream of Claude that lists the messages of a conversation gives no gap line
    Given the Lucidio app offers only Claude
    And Claude has a conversation with the model "claude-b"
    When the employee opens that conversation in Claude
    And the employee sends the prompt "One more" in that conversation
    And Claude answers "Here is one more."
    Then the event log has no gap line
    And the last prompt line has the model "claude-b"
    And the response line has the complete text "Here is one more."

  Scenario: A prompt after a load of the page of Claude at a conversation has the model of the conversation
    Given the Lucidio app offers only Claude
    And Claude has a conversation with the model "claude-b"
    When the employee loads the page of Claude at that conversation
    And the employee sends the prompt "Go on" in that conversation
    Then the event log has no gap line
    And the last prompt line has the model "claude-b"
```

The first scenario fails first because the list gives an `unreadable-response` gap line, and the prompt has no model. The second fails first because the reader finds no event in the response, so the prompt has no model.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Driver | The test site of Claude answers a stream request with no position as Claude does (F37). For a conversation that has messages, the response has one compressed event that lists them, in the form of `list-first.response.events.json`. Only the list has the model. Then come two heartbeats and a frame with the flag 2. The test page then opens a stream with the position of the list (`stream-after-list.request.frame.json`). Each open from the list of the test page sends a request with no position (`stream-from-list.request.frame.json`). The test page can also load at the address of a conversation. Its first stream request then has no position and no field 15 (`stream-reload.request.frame.json`). The site answers it with the type `application/connect+proto`, in the form of `reload-list.response.frames.json` (F38). The step "the employee loads the page of Claude at that conversation" is new. Now the two scenarios fail. The scenario "A prompt in a conversation of Claude that the employee opens again has the model of the conversation" also fails now, because only the list has the model. No word of a scenario of today changes. | — |
| 2 | Unit | `claude-answer-stream.test.ts`: the list. For each of the samples `list-first`, `list-second` and `list-first-again`, event 0 gives a list with the conversation ID and the model, and no message, group, block or part. An event of the test with two messages gives a list. An event with one message gives its message, as today. A list with a wrong type of `1.1.2`, or of the model, gives the cause. A list with a wrong type inside a message gives no cause. | `ClaudeAnswerStream` |
| 3 | Unit | `claude-answer-stream.test.ts`: the frames. The sample `reload-list.response.frames.json` gives the list, two events with no message, and the end of the stream. The result is the same when the bytes come one at a time. A frame with a length of more than 4 MiB gives one cause, and nothing after it. Bytes that are not a complete frame give nothing. The frames of `answer-after-list`, one after the other, give the same events as its event stream. | `ClaudeAnswerStream` |
| 4 | Unit | `claude-reader.test.ts`: the lines of points 1, 2 and 4, each with a new reader. (a) `stream-from-list` with `list-first`, then `stream-after-list`, `prompt-after-list` and `answer-after-list`: the prompt line has the model of the list, the answer gives its lines, and the log has no gap line. (b) `list-second` gives no line. (c) `stream-reload` with `reload-list` and the type `application/connect+proto`, then `stream-after-reload`, `prompt-after-reload` and `answer-after-reload`: the same as (a). (d) The same, with the media type in capital letters and with a parameter. (e) A stream response with another media type is read as an event stream. (f) An answer in a response of the type `application/connect+proto` gives the lines of the same answer in an event stream. | `ClaudeStreamRequest`, `ClaudeConversations` |
| 5 | Unit | `claude-reader.test.ts`: point 3. A list for a conversation with an open answer, before the first event of the answer and after its first text. The log gets one `unreadable-response` gap line with the message of the reading, and no response line. The thinking lines and the tool lines that wait come first. A second list before the next prompt gives no second gap line. The next prompt has the model of the list. | `ClaudeConversations` |
| 6 | Guard | `claude-reader.test.ts`: the other samples of the fifth sample. The stream after the break of the network (`stream-after-network-change`, `answer-after-network-change`) gives no gap line. A stream request that fails with `net::ERR_INTERNET_DISCONNECTED` before its response gives an error line. A stream that ends with `net::ERR_NETWORK_CHANGED` after an event, with no open answer, gives no line (T15). The small stream `after-list` gives no line. The actions `draft-before-prompt` and `open-from-list` give no line. | — |
| 7 | — | No test: a person reads the README. | The README of the fixtures tells what the reader does with a list, and with a response of the type `application/connect+proto`. The part about the test site tells its streams with no position. Point 6 of its open points names what is still open. |

**Tests of today that change.** One test of the answer stream expects the cause "Field 1.1.3 has more than one value." for an event with two messages. It now expects a list. The worker names each test that changes in the description of the pull request.

**After T37**, the owner does three steps of the live run again, and one load of the page: see the checks of [G2](#g2). Done on 18 December 2026 (UTC): the check passed. Pull request 224 is on `main` since 18 December 2026 (UTC), as commit `08f01c8`. It also has ER09 and ER12.

#### T38 · A file that the page of Claude sends inside a prompt is in the log

**Outcome.** A file that the page of Claude sends inside a prompt request has a file-upload line, and the attachment line of the prompt lists it. T38 comes from the prompt with two files of the live run. Until version 25, T38 had the title "Each file of a prompt in Claude is in the log".

**What the fourth sample shows (F32 and F33).**

- **The PDF file** went to the upload address, and the prompt names it in `2.4`. The reader of today gives its file-upload line, and the attachment line lists it.
- **The Markdown file** had no request of its own. The prompt has it in `2.15`, with its name, its size, its media type and all its text. The reader does not read `2.15`. Thus this file has no line today, and the attachment line lists one file.

**The rule. Decided.** The owner accepted it on 16 December 2026: such a file gets a file-upload line with its name, its size and its type, and a place in the attachment line. The log does not get the text of the file, as for a file that the page uploads.

**The readings of the manager (version 25).** The rule does not decide these points. The owner did not decide them:

- **The file-upload line** of a file inside a prompt has the name of `2.15.1`, the size of `2.15.2` and the media type of `2.15.3`. It has no file ID, because the page gives none. A media type that is absent or empty is not in the line, as in T22.
- **The time and the place.** The line has the time of its prompt line: the file went to Claude with the prompt. It comes right after the attachment line of the prompt. With two such files, the lines are in the order of `2.15`.
- **The attachment line** lists the files of `2.4` first, and then the files of `2.15`, each list in its order. A file of `2.15` has its name and no file ID. A prompt with files only in `2.15` also gets an attachment line.
- **The link.** A file-upload line with no file ID is for a file of the attachment line right before it. A program links the two by their place and their time.
- **A prompt that the page sends again.** A try that gives no new prompt line gives no attachment line (T18). It also gives no file-upload line of a file inside the prompt. A file of `2.4` and a file of `2.15` are not the same file in the rule of T18, also with the same name and no file ID. Thus a try that moves a file between the two fields gives a new prompt line, and a file that is now in `2.15` gets its file-upload line. The owner decided it on 17 December 2026, after the review of pull request 114.
- **The text.** The reader does not read `2.15.4`.
- **A file with no name** is left out, as a file of `2.4` with no name is (T23). Version 27: the fifth sample has such a file, which is a text that the person pasted (F41). In T38, the reader gives no line for it, and reads no text of it. T42 has its rule.
- **A field that the reader cannot read.** A wrong type of `2.15`, or of `.1`, `.2` or `.3` of a file, makes a prompt request that the reader cannot read. The log gets an `unreadable-request` gap line and no prompt line, as for each other field of a prompt (T19). A file with a name and with no size does the same, because a file-upload line needs the size. Version 27: the owner changed this on 17 December 2026. A file with a name and with no size has the size 0, because protobuf can leave out a number that is 0. Then the prompt keeps its lines.

**Not known.**

- **Which files the page sends inside the prompt.** The sample has one Markdown file. In the live run, a CSV file went to the upload address.
- **A prompt with two uploaded files.** No sample has one. The reader reads `2.4` as a list (T23).
- **A long text that a person pastes.** [G2d](#g2d) shows a paste without a name: a file of `2.15` with no name (F41). See T42.
- **The list of the files in the stream** (`1.1.3.12`). The reader does not read it.
- **An empty file.** No sample has one. Thus the plan does not know if the page leaves the size of an empty file out.

The scenario is in `claude-capture.feature`, with the tag `@wip`:

```gherkin
  Scenario: A file that the page of Claude sends inside a prompt is recorded
    Given the Lucidio app offers only Claude
    And the employee attached the file "expenses.csv" in Claude
    And the employee attached the file "notes.md" of 300 bytes in Claude, which the page keeps for the prompt
    When the employee sends the prompt "Compare these files" in Claude
    Then the event log has a file-upload line of the file "notes.md" with the size 300, the media type "text/markdown" and no file ID
    And the event log has an attachment line with the files "expenses.csv" and "notes.md", in this order
    And the file-upload line of the file "notes.md" comes right after the attachment line, with the time of the prompt line
    And no line of the event log has the text of the file "notes.md"
```

It fails first because the reader does not read `2.15`: the log has no file-upload line of "notes.md", and the attachment line lists one file.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Driver | The page of the test site keeps a file whose name ends with `.md` for the prompt. It sends no upload request and no action of field 15 for that file. The prompt then has the file in `2.15`, in the form of `prompt-with-two-files.request.message.json`. Each other file goes to the upload path, as today. This is a rule of the test page only: the rule of the page of Claude is not known. Now the scenario fails. | — |
| 2 | Unit | `claude-prompt-request.test.ts`: the sample `prompt-with-two-files.request.message.json` gives two files. The file of `2.4` has its name and its file ID. The file of `2.15` has its name, its size and its media type, and no file ID. Two files of `2.15` keep their order. A file of `2.15` with no name is left out. The class gives no text of `.4`. | `ClaudePromptRequest` |
| 3 | Unit | `claude-reader.test.ts`: the lines of the rule and of the readings. With the samples of the fourth sample, the log has four lines in this order. They are the file-upload line of the PDF file, the prompt line, the attachment line with the two files, and the file-upload line of the Markdown file. A prompt with a file only in `2.15` gets an attachment line. A try that gives no new prompt line gives no file-upload line. | `ClaudeReader` |
| 4 | Unit | `claude-prompt-request.test.ts` and `claude-reader.test.ts`: each field of the last reading. The log gets an `unreadable-request` gap line, and no prompt line. | `ClaudePromptRequest` |
| 5 | Guard | `claude-reader.test.ts`: a request for the small picture of a file (F32) gives no line. The sample `upload-pdf.response.json` gives a file-upload line with the media type `application/pdf`. | — |
| 6 | — | No test: a person reads the README. | The README of the fixtures tells the lines of a file inside a prompt, and which fields of `2.15` the reader reads. |

**One more sample for row 2 (version 27).** `prompt-pasted-text.request.message.json` of T41 has a file of `2.15` with no name. With it, the class gives no file. The reader gives the prompt line with the typed text, and no attachment line and no file-upload line.

**After T38**, the owner sends one prompt with three files: see the checks of [G2](#g2). Done on 18 December 2026 (UTC): the check passed.

**The result of T38 (version 27).** The owner merged pull request 114 on 17 December 2026, as `2f410ba` on `main`. It had three commits, and the last one is `37bb807`. The manager reviewed the first two on 17 December 2026, and the review found no defect. The owner reviewed the second, and the third commit answers that review.

- **The files.** In `src/`, T38 changed only `capture/claude/claude-prompt-request.ts` and `capture/claude/claude-reader.ts`. The other files are the two unit tests, the test page of Claude, the helper for a test file, the step code, the feature file and the README of the fixtures.
- **The scenario** has no `@wip` tag. The worker reports that, with the driver, it failed first because the log had no file-upload line of the Markdown file.
- **The lines of the fourth sample** come in the order of the ticket: the file-upload line of the PDF file, the prompt line, the attachment line with the two files, and the file-upload line of the Markdown file.
- **The pasted text of the fifth sample** gives only its prompt line, with the typed text. No line has a text of `2.15.4`. T42 changes what the log gets for a pasted text.
- **The file-upload line has no thread ID.** The line contract has none for a file-upload line.
- **The choices that the plan did not decide:**
    - A prompt with no ID of the prompt message gets no attachment line (T23). It still gets the file-upload line of each file of `2.15`, right after its prompt line.
    - A size of more than 9,007,199,254,740,991 makes a request that the reader cannot read. A line cannot have a larger whole number.
    - More than one value of `.1`, `.2` or `.3` of a file makes a request that the reader cannot read.
    - The reader also checks the type of `.2` and of `.3` in a file with no name.
    - The reader does not check the word of the media type.
    - The rule of T18 compared the name and the file ID of each file, and not the size or the media type. After the review of the owner, it also compares the field of each file (see the review below).
    - The last step of the scenario also checks that the text of the file went to Claude in one request of `PerformAction` only.
- **The rule for a file with no size** is in the second commit. The owner accepted it on 17 December 2026. `ClaudePromptRequest` takes an absent size as 0, and the cause for a file with a name and with no size is gone. The README of the fixtures has the rule.
- **The check of the manager.** The manager made 16 wrong changes of the new code on a copy of the first commit, one at a time. Each one made a test fail. For the second commit, the manager made 6 more, and each one made a test fail.
- **The checks.** The worker reports that `bun run check` passed on each commit. On the last one, it had 1,527 Node tests, 1,527 Bun tests, 285 Electron tests and 98 scenarios. In CI, `check` and `electron-linux` passed on `35a9d91` and on `f039625`.
- **The first try of `check` on `f039625` failed.** Two Electron tests of the title bar in `test/acceptance/title-bar.electron-test.ts` got no result in their time limit. The second try passed, with no change of the code. Pull request 114 changes no file of the title bar. On 17 December 2026, the same two tests also failed in the first try on two other branches, and one of those branches changed only the plan. Thus the reading of the manager is that these two tests are not stable in CI, and that T38 is not the cause.
- **The review of the owner** (17 December 2026) had four comments. The third commit, `37bb807`, answers each one:
    - **A prompt that the page sends again with a file in another field.** A try that moved `second.md` from `2.4` to `2.15` was the same prompt for the reader, so the file of `2.15` got no file-upload line. The owner decided the rule of the field (see the rule of T18). The reader compares the field of each file, and a unit test has both directions.
    - **The order of the files of the test page.** The page kept the files of `2.15` in the order in which their reads ended, and a prompt that the employee sent before the end of a read lost the file to the next prompt. The page now keeps the reads in the order of the selection, and a prompt waits for the reads of its draft. A new integration test, `test/integration/claude-chat-page.electron-test.ts`, holds the first read and checks the order.
    - **The attachment line of a prompt with two files.** The step now checks that the line belongs to the last prompt: the next `seq`, and the time, the thread ID and the message ID of the prompt line.
    - **The field of the text of a file.** The step now decodes the prompt request, and checks that the file of `2.15` has all the bytes of the file in field `4`.
    - Each new check failed before its change, and failed again with a wrong change. `bun run check` passed on `37bb807`: 1,528 Node tests, 1,528 Bun tests, 286 Electron tests and 98 scenarios.
    - The upload of a file that is not Markdown can have the same race of order in the test page. No scenario sends a prompt before the page shows the file, so no test fails today. The third commit does not change it.
- **The check of G2 after T38** passed on 18 December 2026 (UTC) (version 29). No step is left.

#### T42 · A text that a person pastes into a prompt of Claude is in the prompt line

**Outcome.** When a person pastes a long text into the prompt box of Claude, the page shows it as an attached file. The prompt line of that prompt has the pasted text, after the text that the person typed. T42 comes from step 5 of the fifth sample (G2d). It is new in version 27.

**What the fifth sample shows (F41).**

- **No upload.** The page sent no upload request for the pasted text. The prompt request has it in `2.15`, as a file with no name: there is no `2.15.1`.
- **The fields.** `2.15.2` has the size of the text, `2.15.3` has the word `txt`, and `2.15.4` has all the text. `2.3` has the text that the person typed.
- **Today,** the reader gives a prompt line with only the typed text. No line shows that a pasted text went to Claude. T38 does not change this: it leaves a file with no name out.

**The rule. Decided.** The owner accepted it on 17 December 2026, as the manager recommended. A file of `2.15` with no name is a text that the person pasted. Its text goes into the text of the prompt line, after the typed text and one new line. The reason: the person put this text into the prompt box, so it is text of the prompt, and the log must have it. The other choice was a file-upload line with no text, as for a file of T38. The manager did not recommend it: the line contract wants a name for a file, and the log would not have the text. T24 and T25 wait for T42, as they wait for T38.

**The readings of the manager.** The rule does not decide these points. The owner did not decide them:

- **Which file is a pasted text.** A file of `2.15` whose name in `.1` is absent or empty. It is the file that T38 leaves out.
- **The text of the prompt line** is the typed text of `2.3`, then one new line (U+000A), then the text of `2.15.4`. With two pasted texts, each one comes after one new line, in the order of `2.15`.
- **No typed text.** Today, a prompt with no text in `2.3` is a request that the reader cannot read, and it gives an `unreadable-request` gap line. After T42, a prompt with no typed text and with a pasted text gives a prompt line. Its text is the pasted text, with no new line before it.
- **A pasted text with no text** (`.4` absent or empty) adds nothing to the line, and no new line.
- **No other line.** A pasted text gets no file-upload line, and no place in the attachment line: it has no name. The reader does not use its `.2` and its `.3`.
- **A prompt that the page sends again (T18).** The rule of T18 compares the text of the prompt line. After T42, that text has the pasted text.
- **A field that the reader cannot read.** A wrong type of `2.15.4` makes a prompt request that the reader cannot read, as each other field of a prompt (T19).
- **The length.** The line contract has no limit for the text of a prompt line.
- **`2.63`.** The reader does not read it: the plan does not know what it is.

**Not known.**

- **From which length** the page makes a file of a pasted text. The text of the sample had more than 5,000 characters.
- **The longest text** that the page takes in this way.
- **A prompt with a pasted text and with no typed text:** if the page sends it, and in which form.

The scenario is in `claude-capture.feature`, with the tag `@wip`:

```gherkin
  Scenario: A text that the employee pastes into a prompt of Claude is in the prompt line
    Given the Lucidio app offers only Claude
    And the employee pasted the text "The report has four parts." into the prompt box of Claude, which the page keeps as a file with no name
    When the employee sends the prompt "How many words has this text?" in Claude
    Then the text of the prompt line is the typed text, one new line, and the pasted text
    And the event log has no file-upload line and no attachment line
```

It fails first because the prompt line has only the typed text.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Driver | The page of the test site can keep a pasted text for the prompt. The prompt then has it in `2.15`, in the form of `prompt-pasted-text.request.message.json`: no name, the size, the word `txt`, and the text. The page sends no upload request for it. Now the scenario fails. | — |
| 2 | Unit | `claude-prompt-request.test.ts`: the sample `prompt-pasted-text.request.message.json` gives the typed text, one new line and the pasted text, and it gives no file. Each case of the readings: two pasted texts, no typed text, a pasted text with no text, and a file with a name next to a pasted text. | `ClaudePromptRequest` |
| 3 | Unit | `claude-reader.test.ts`: the sample gives one prompt line with the two texts, no attachment line and no file-upload line. A try with the same typed text and the same pasted text gives no new prompt line (T18). A try with another pasted text gives a new prompt line. A prompt with a file of T38 and a pasted text gives the lines of T38, and its prompt line has the pasted text. | `ClaudeReader` |
| 4 | Unit | `claude-prompt-request.test.ts` and `claude-reader.test.ts`: a wrong type of `2.15.4` gives an `unreadable-request` gap line, and no prompt line. | `ClaudePromptRequest` |
| 5 | — | No test: a person reads the README. | The README of the fixtures tells the rule of a pasted text, and which fields of `2.15` the reader reads for it. |

**After T42**, the owner pastes a long test text into a prompt: see the checks of [G2](#g2). Done on 18 December 2026 (UTC): the check passed. Pull request 220 is on `main` since 18 December 2026 (UTC), as commit `cb59520`. It also has ER08.

#### T39 · The output of a command of Claude is in its tool-response line, and not in the response line

**Outcome.** The response line of an answer of Claude has only the text that the page shows as the answer. The output of a command is in the tool-response line of that command. T39 comes from the long answer of the live run. Until version 25, T39 had the title "The output of a tool of Claude is not in the response line".

**What the fourth sample shows (F36).**

- **The command.** In `answer-command.response.events.json`, the event that makes the tool block of the command done has the output as one text in `.9`, with 3 in `.10.1`. The block has no `.13`.
- **The reader of today** takes `.9` of each block of an answer as text of the answer. Thus the response line starts with the output of the command, and the tool-response line has no output.
- **The other blocks with text.** In the samples, each other block with text in `.9` has 2 in `.10.1`, and no name of a tool. Each part `1.2.2` is for a block that an earlier event gave with 2 in `.10.1`.

**The rule. Decided.** The owner accepted it on 16 December 2026: the response line takes text only from a block with 2 in `.10.1`. The tool-response line of the command gets the output.

**The readings of the manager (version 25).** The rule does not decide these points. The owner did not decide them:

- **A text block.** A block is a text block in an event when it has 2 in `.10.1`. The reader takes `.9` as text of the answer only in such an event. A part `1.2.2` counts only for a block that an event of the answer gave as a text block. T21 has the same reading for a thinking block.
- **The output as one text.** A tool block with a text in `.9` and with 3 in `.10.1` has this text as its output. The tool-response line comes at the event of the rule of T20: the block is done, and it has its output.
- **The two forms of an output.** An output in `.13` stays as decision 2 after T30 says. No sample has a tool block with the two forms. For such a block, the line has the output of `.13`, as today.
- **The `seq`.** The output of a command is no text of the answer, so it gives the response line no `seq`. In the sample, the tool-call line, the tool-response line and the response line then have their `seq` in this order.
- **Another block with text.** A block with text in `.9` and with another kind, or with no kind, gives no text of the answer. No sample has such a block: see [Risks](#risks).

**Not known.** If each tool with an output of one text has 3 in `.10.1`: the sample has one command. The tools of the live run that write or edit a file have no sample.

The scenario is in `claude-capture.feature`, with the tag `@wip`:

```gherkin
  Scenario: The output of a command of Claude is in its tool-response line, and not in the response line
    Given the Lucidio app offers only Claude
    When the employee sends a prompt in Claude that makes Claude run the command "wc -w note.md"
    And the command gives the output "12 note.md"
    And Claude answers "Your note has 12 words."
    Then the event log has a prompt line, a tool-call line, a tool-response line and a response line, in this order
    And the tool-call line has the input "wc -w note.md"
    And the tool-response line has the output "12 note.md"
    And the response line has the complete text "Your note has 12 words."
```

It fails first because the response line starts with the text "12 note.md", and the tool-response line has no output.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Driver | The test site of Claude answers a prompt in the form of `answer-command.response.events.json`. The tool block of the command comes first, and its input comes in the next event. Then the block is done, with the output as one text in `.9` and with 3 in `.10.1`. The text of the answer comes last. Now the scenario fails. | — |
| 2 | Unit | `claude-answer-stream.test.ts`: the class gives the text of a block only for a block with 2 in `.10.1`. For a tool block with a text in `.9` and with 3 in `.10.1`, it gives that text as the output of the tool. Each stream sample other than `answer-command` gives the same text of its answer as before. | `ClaudeAnswerStream` |
| 3 | Unit | `claude-reader.test.ts`: with the sample `answer-command`, the response line has only the text of the text block, and the tool-response line has the output. The three lines have their `seq` in the order of the reading. A part `1.2.2` of a block that is not a text block gives no text. A block with text in `.9` and with no kind gives no text. A tool block with pages in `.13` and a text in `.9` has the output of the pages. | `ClaudeAnswer` in `claude-conversations.ts`, and `ClaudeToolLines` |
| 4 | Guard | Each test of T15, T17, T20 and T21 passes with no change. If a text block of a test has no `.10.1`, the worker gives it the kind 2, and names the test in the description of the pull request. | — |
| 5 | — | No test: a person reads the README. | The part "The tool lines" of the README of the fixtures tells the output of one text. The README also tells that the text of an answer comes only from its text blocks. |

**After T39**, the owner sends the prompt of the first extra step again. T24 and T25 do not wait for T39: see [the order](#work). Done on 18 December 2026 (UTC), with another prompt that makes Claude run one command: the check passed. See the checks of [G2](#g2). Pull request 225 is on `main` since 18 December 2026 (UTC), as commit `bdc333b`. It also has ER13.

#### T40 · The traffic recorder reads a response of the type `application/connect+proto`

**Outcome.** A recording of Claude has the tree of each message of a response of the type `application/connect+proto` (rule 15). Thus the fifth sample (G2d) can show what such a response has. A recording of ChatGPT does not change. T40 changes no line of the event log.

**Before T40.** On a path with protobuf bodies, the recorder kept a response of the type `application/proto` as one tree, and an event stream as a list of trees (`LineBodies.response()`). For each other type that is not text, the line had only the size of the body. In the fourth sample, a stream request got a response of the type `application/connect+proto`, and its line had only the size (F34). Thus the tap gave the bytes of that body, and the recorder counted them.

**The form.** The Connect protocol gives it (see [Sources](#sources)). A response of this type is a list of frames, one after the other: 1 flag byte, 4 bytes of length, and the message. It has no base64, and no event of an event stream. The last frame has the second bit of its flag, and its message is JSON. No sample of Claude shows such a body, so T40 follows the protocol.

**Specification first.** A unit test, in `test/unit/traffic-recorder.test.ts`:

```gherkin
  Scenario: A response of the type application/connect+proto is recorded as a list of trees
    Given a product that lists the path "/rpc/Stream" with protobuf bodies
    When the page gets a response of the type "application/connect+proto" with three frames: a message, a message with gzip, and a frame that ends the stream
    Then the response line has the tree of each of the two messages, in the order of the frames
    And the tree of the second message names the compression "gzip"
    And the third frame is in its place in the list, as a frame that the recorder did not read
```

It fails first because the response line has only the size of the body.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | `protobuf-message.test.ts`: a new general class cuts the bytes of a body into frames, and the bytes come in pieces. The cases with one piece: one frame, two frames, and a frame with a message of 0 bytes. The cases with two pieces: a cut in the first 5 bytes of a frame, and a cut in its message. At the end of the body, the class gives the count of the bytes that are not a complete frame. It keeps at most 4 MiB of a frame that is not complete: a frame with a longer length stops the class. | A class in `capture/protobuf-message.ts`, next to `ProtobufFrame`. It reads no flag: `ProtobufFrame` does. It has no import. |
| 2 | Unit | `traffic-recorder.test.ts`: the specification. The same ID in two frames gets the same placeholder. The same body gives the same line with each cut of the pieces. | `LineBodies.response()` gives a new body class for a path with protobuf bodies and the type `application/connect+proto`. `ProtobufTrees` reads the bytes of one frame: today its `event()` takes the base64 of a frame. `traffic-line.ts` tells the form. |
| 3 | Unit | `traffic-recorder.test.ts`: five frames that the recorder cannot read. Each stays in its place in the list, with `unread` and its size. The first is a frame with the flag 2 or 3. The second is a frame whose flag has another bit. The third is a frame with the flag 1 and with none of the three compressions. The fourth is a frame whose message is not correct. The fifth is bytes at the end that are not a complete frame: a request that the page aborted has them (F34). | The new body class |
| 4 | Unit | `traffic-recorder.test.ts`: the limits. A list of more than 1 MiB has `truncated`, and no later tree, as an event stream has (T28). A frame with a length of more than 4 MiB does the same. | The new body class |
| 5 | Guard | On a path that the product does not list, a response of this type has no size and no body (rule 15). For a product that lists no path, and on a path that the product lists with a text response body, it has only its size. A response of the type `application/proto` and an event stream are recorded as today. Version 26 corrected this row: see the result of T40. | — |
| 6 | Integration (Electron) | `product-facts.electron-test.ts`: with the traffic recorder on, a page gets a response of the type `application/connect+proto`, in two pieces with a pause between them. The traffic file has the tree of each message. The page then aborts a second such request before its end: the traffic file has the trees of the frames that came. | — |
| 7 | — | No test: a person reads these texts. | The comments of the new classes, of `LineBodies` and of `traffic-line.ts` tell the new form. The README tells that the recorder reads a response of this type. |

**Refactor.** `ProtobufFrame` stays the only code that reads the flag of a frame. One class cuts the bytes of a body into frames. The reader of Claude can use that class later, if T37 needs it.

**Guards.** Each other test of `traffic-recorder.test.ts` and of `protobuf-message.test.ts` passes with no change. The tap does not change. `bun run boundaries` passes with no change of `.dependency-cruiser.json`.

**After T40**, the owner records the fifth sample (G2d).

**T40 review and merge.** The manager reviewed the two-commit draft through `4a212e5` on 16 December 2026. PR #108 merged as `16f0ed8`. These results apply to the development recorder.

- **The code.** `ProtobufFrameCutter` in `capture/protobuf-message.ts` cuts the bytes of a body into frames, and reads only the length of a frame. The new body class of the recorder is `ProtobufFrames`. It and `ProtobufStream` share one class for the list of the trees, with the limit of 1 MiB. `ProtobufTrees.frame()` reads the bytes of one frame. In `src/`, T40 changed four files: `capture/protobuf-message.ts`, and `traffic-recorder.ts`, `protobuf-tree.ts` and `traffic-line.ts` of `traffic-record/`.
- **The correction of row 5.** Version 25 said that a response of this type on a path that Claude does not list has only its size. That was wrong. Rule 15 and the code give such a line no size and no body, and a test of T28 checks it. The worker found the difference, and the manager confirmed it in `traffic-recorder.ts`. The guard now has three cases, and T40 changed none of them: see row 5.
- **The choices that the plan did not decide:**
    - The bytes at the end that are not a complete frame are the last item of the list: `{ "unread": "frame not complete", "bytes": n }`.
    - A message of exactly 4 MiB passes. A longer length stops the list: the line has `truncated`, and no later item. Then it also has no item for the bytes at the end.
    - The item for the bytes at the end can make the list more than 1 MiB. Then the line has `truncated`, and no such item.
    - The size of the line counts each byte of the body, also after the list stopped.
- **The specification.** The worker reports that it failed first because the response line had only the size of the body.
- **The test in the runtime (row 6).** The page gets the body in two pieces, with a pause of 300 milliseconds. The cut is in the first 5 bytes of the second frame. The line of the aborted request has `net::ERR_ABORTED`, the tree of the frame that came, and the item for the bytes at the end. Each byte of this test is less than 0x80, so the test does not show the exact bytes of a binary body. The test of T27 "A reader gets the exact bytes of a binary body" shows them for a streamed body, in the runtime.
- **The check of the manager.** The manager made 13 wrong changes of the new code on a copy, one at a time. The tests failed for 12. No test fails when a tree that makes the list exactly 1 MiB does not fit. The code on `main` has the same gap from T28, so T40 did not add it.
- **The checks.** The worker reports that `bun run check` passed on the last commit. In CI, `check` and `electron-linux` passed on `4a212e5`.
- **T32 and T40 together.** The two pull requests change no common file. The manager ran `bun run check` on a copy with the two changes. It passed, with 1,418 Node tests, 1,418 Bun tests, 191 Electron tests and 85 scenarios.
- **Follow-up.** T41 added the [G2d fixtures](#g2d) in PR #112. The Claude event-log reader still parses server-sent events. The fifth sample has one response of the type `application/connect+proto`, and the recorder read each frame of it. T37 makes the reader read such a response.

#### T41 · The fixtures of Claude have the samples of the fifth sample

**Result.** PR #112 added the [G2d fixtures and findings](../../../../test/fixtures/claude/README.md#the-fifth-sample-g2d) and a unit test that checks each frame. The change covers test files only. The reader work remains in T37. This plan does not record confirmation that the owner deleted the original recording.

**Specification first.** A unit test, in `test/unit/claude-fixtures.test.ts`:

```gherkin
  Scenario: The samples of the fifth sample have each message of their streams
    Given the stream samples of the fifth sample
    When the loader gives the body of each stream
    Then each event and each frame that the recorder read has a tree
    And a sample of the type "application/connect+proto" gives the bytes of its frames, one after the other
```

It fails first because the samples do not exist, and the loader does not know the new form.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Unit | The specification. The specification of T06 passes for each new sample. | The worker writes the samples from the recording of G2d, with fake values. They are each stream request of steps 1 to 4 with its response, and the prompts of steps 3 to 5. The loader gives the body of a response of the type `application/connect+proto`: the frames of the sample, one after the other. |
| 2 | — | No test: a person reads the README. | For each stream of steps 1, 2 and 4, the README tells the media type of the response, and if the request has a position. It tells what the body has: which messages, groups and blocks, and which of them are complete. It tells if an event or a frame has more than one message in `1.1.3`, and where the model of the conversation is. It tells how each stream ends, and which request the page sent next. For step 5, it tells where the prompt has the pasted text, and with which name. Open point 6 of the README is closed, or the README names what is still open. |
| 3 | — | The cross-check of "How to do a ticket". | The worker reports the counts. |

**Rules for the recording.** The rules of T06, of T30 and of T35 apply. The worker reads only the traffic file of G2d, where it is. The owner said that the app quit. Before the worker reads the content, a script checks that the file has no email address, no cookie and no known form of a token. The script prints only counts and kinds. The worker writes no sample from a request of the sign-in.

**The form that T40 gives.** In the recording, a response of the type `application/connect+proto` has `protobuf` as a list, with one tree for each frame. A frame that the recorder did not read is in its place, with `unread`. If the page aborted the request, the list can end with the item `frame not complete`. If a line has `truncated`, the worker reports it.

**If the sample does not have the facts.** The sample can have no stream that lists the messages of a conversation, and no response of the type `application/connect+proto`. Then the worker writes the other samples, and reports it. The manager and the owner decide the next step for T37.

**Done when** the owner deleted the recording. Before T37 starts, the manager compares the facts with the line contract, and writes the rule, the scenario and the rows of T37. The owner decides each point that changes what the log has.

**The result of T41 (version 27).** The owner merged pull request 112 on 17 December 2026 (UTC), as commit `11b2571`. The manager reviewed it, and the review has no open point.

- **The files.** T41 changed only files of `test/`: 20 new samples, the loader `claude-fixtures.ts`, the test `claude-fixtures.test.ts`, and the README of the fixtures.
- **The samples.** Six stream requests, two actions, four prompts, seven event streams, and one response of the type `application/connect+proto`. The README has a row for each one.
- **The new form.** A sample whose name ends with `.frames.json` is a response of the type `application/connect+proto`: a list with one tree for each frame. The loader gives its frames one after the other, with no event stream.
- **The tests.** Three tests are new. For each sample of the new form, the loader gives its frames with the same fields. The samples of the fifth sample have each message of their streams. A stream that lists the messages of a conversation has them in one event, with 1 in `1.1.1`.
- **The facts** are F37 to F43 in [The Claude web app: what we know](#the-claude-web-app-what-we-know). The README has them in full, in a new part "The fifth sample (G2d)".
- **The cross-check.** The worker checked 289 values of the new samples, and the recording had 5 of them. The manager made the same check with its own script: 189 text values, 132 parts of longer texts and 24 large numbers. The recording has four of the text values: `frame flag 2`, `gzip`, `text/markdown` and `txt`. They are words of the format. It has the fake model name `claude-a` only inside longer texts. It has no part of a longer text, and no large number.
- **The check of the manager.** The manager made 14 wrong changes on a copy, one at a time. 11 made a test fail. One of the three others was a mistake of the manager. The change put an email address at `example.org` into a sample, and the test of T06 allows that host. With another host, the test failed. The two others stay. The first: a helper of the test takes a sample of another form. The second: no test checks that an ID of a sample has the fake form. This is so since T06, and the cross-check of each ticket covers it.
- **Open point 6 of the README** is closed in part. Still open: what made the page of the live run open its stream again, a list while an answer runs, and what `1.1.1` is.
- **The checks.** The worker reports that `bun run check` passed on the last commit, with 1,506 Node tests, 1,506 Bun tests, 285 Electron tests and 97 scenarios. In CI, `check` and `electron-linux` passed on `da1b5cb`.
- **The step of "Done when".** The manager compared the facts with the line contract. Version 27 has the rule, the scenarios and the rows of T37, and the new ticket T42. No step of the manager needs the recording. One step is left: the owner deletes the folder `$HOME/lucidio-claude-sample-5`.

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

The [log structure](../../../spec/log-structure.md) already has examples of both web products. The existing [interface test](../../../../test/interface/capture-record.test.ts) validates the examples and checks coverage by line type. It does not require an example for every product. To verify the new check, use a test case with one product missing but all line types present. It must fail for the missing product. The complete document must pass.

| # | Level | Test first (red) | Then the code (green) |
|---|---|---|---|
| 1 | Interface | Check coverage by product and retain the schema and line-type checks. | Reconcile the examples and current limits with the verified T37 and T38 results. Align the `model`, `output` and `FileUpload` comments in `capture-record.tsp` with the documented behavior. The fields, types and format version stay the same. |
| 2 | Owner review | Compare the README and team guide with the release build. | Cover switching, pinning and multiple windows. Explain Google sign-in in a sign-in window and the email link. Include the [Touch ID limitation](#risks). The owner approves the text. |

**Release checklist for the log structure.** Keep development limits visible until the fixes pass their checks. Version 29: the checks after T36, T37, T38, T39 and T42 passed on 18 December 2026 (UTC). The log structure tells these behaviors as verified. A limit that a check did not cover stays.

- Describe the conversation-specific model, unknown actions at known addresses, stream losses and unreadable answers. Explain when a stopped answer has only the stop error and when a retry after a failed stop can produce another error.
- Describe the `thought` lines, including incomplete blocks, empty blocks and line feeds between nonempty parts. Explain which tool outputs are available.
- After T38, document how an inline file links to the attachment line without a file ID. Include the order, prompt timestamp and exclusion of file text.
- If T34 is still open, keep the ChatGPT resume limitation. If T39 is still open, keep the warning about command output in the answer. Describe a separate command result only after T39 is verified. Version 29: T39 is verified.
- After T37 and T42, document three more points. The log has no line for a message that the page of Claude shows again, when a person opens a conversation or loads the page. The text of a prompt line of Claude can have a text that the person pasted, after the typed text and one new line. In a break of the network, each stream request of Claude that fails gives an error line.

**Done.** Pull request 226 is on `main` since 18 December 2026 (UTC), as `95b97b0`.

- **The test.** The interface test fails when a product has no example line, and it names the product. The manager made five wrong changes of the test, one at a time, and each one made a test fail.
- **The review.** The manager compared each new sentence of the three documents with the code. Two sentences were false: they said that a file-upload line of Claude with no `fileId` is always a file inside the prompt. An upload whose response has no file ID also gives such a line, with the time of the upload. Other sentences were true only in part. The worker corrected them in the last commit of the pull request.
- **One decision of the owner.** The two sentences of the team guide about a conversation that the owner must not read name ChatGPT and Claude. The notice did not change.
- **One difference stayed until T25.** The README and the team guide told a packaged app that offers Claude, before the packaged app offered it. T25 (#228) closed this difference.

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

**The log structure.** T25 also changes the top of the [log structure](../../../spec/log-structure.md). It changes the row of the packaged app in the table of the builds. It also changes the sentence "The packaged app offers only ChatGPT Web." T24 did not change them, because they tell the packaged app before T25.

**After T25**, the owner does G3. The version of the release follows the rule of the internal pre-MVP release.

**Done.** Pull request 228 is on `main` since 18 December 2026 (UTC), as `f365b0b`.

- **The test.** The scenario is in `product-catalog.test.ts`. A packaged app offers ChatGPT and then Claude, at their start pages, also when `LUCIDIO_PRODUCTS` names only Claude. The manager put the availability of Claude back to `development` on a copy. Then five tests failed: three of the scenario, and two of the start of a packaged app.
- **The guard.** The review of the pull request says that `bun run test:macos` passed in its second run on a Mac: 38 tests, with the two scenarios of the packaged app and the release checks. In the first run, one test of the window switch failed at its first read of the layout. That test passed alone, on the base of the pull request and on its commit.
- **The documents.** The top of the log structure tells the two products of the packaged app. The policy file document says that the published release `v0.2.0` offers only ChatGPT.
- **The review** found no blocker, and gave two comments. Pull request 229 has the changes for them, and is on `main` as `fa26d4c`:
  - **The install check.** A window loads only the product that it shows. Thus an app that used only the development address of Claude would still show ChatGPT, and the check would pass. Step 7 of the [install check](../macos-installer/install-check.md) and its helper now tell the person what to do. The person sends the prompt "Hello" in ChatGPT, selects Claude, and selects ChatGPT again before the quit. A unit test checks that the helper prints these steps before it opens the app, in this order.
  - **The same packaged default.** The packaged app offers ChatGPT Web and then Claude Web. Four documents now say so: the title menu guide, rule 17 of the browser capture plan, the Phase 1 checklist and this plan.
- **Not done by an agent.** The install check on the owner's Mac, and G3.

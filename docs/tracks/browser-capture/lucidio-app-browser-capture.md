# Browser capture spike for the Lucidio app

Plan · 1 December 2026 · Version 5 · Items 0, 0b, 1, 2 and 3 done

## Goal

The Lucidio app opens ChatGPT in its own browser. It reads the network traffic, outside the page's code, and writes one line to a local event log for each event:

- a prompt that the employee sends, and the files that it uses,
- an answer,
- a tool call of the AI agent, and the tool response,
- a file that goes to ChatGPT,
- an error, or a gap in what the app could read.

ChatGPT operates as it does in Chrome.

## How the spike fits the brief

| Topic in the [product brief](../../brief/product-brief.md) | The spike |
|---|---|
| Build order | The spike is the first part of build item 1 (the browser) and build item 3 (the browser checks). |
| Phase 0 | The spike starts during Phase 0. It is not the Phase 0 test code of the brief. It is product code, with the repository's tests and rules, and it starts build item 1 early. Phase 0 task 11 (sign-in) can use the app. |
| Open decision 1 | The spike tests the first option: Lucidio ships the browser, with Electron. It does not decide the question. |
| Observe mode | The brief puts each check in the path of the request from step 1. The spike only observes, so it cannot delay or break the page. Build item 3 can put the check of a request in the path with the CDP `Fetch` domain, at the request stage. How to check an answer in the path is open, because `Fetch` at the response stage stops the stream. |

**Assumptions.** The product owner accepted these on 29 November 2026:

1. The spike observes only. It is not in the path of the request.
2. The spike uses a personal ChatGPT account. ChatGPT Enterprise can send different requests. Phase 0 shows this. Items 0 and 0b used the owner's own account, with the owner's agreement.
3. A person does the manual steps on macOS. This does not decide open decision 5.

**Not in the spike:** sign-in to the app, the policy, the five checks, approval questions, and records to OTEL. Also not in the spike: WRITER, ChatGPT's Work mode, the MCP proxy, the relay, the lock, an installer, signing, updates and Windows. A later item adds the SHA-256 of each uploaded file. It needs a `webRequest` listener, which puts the app in the path of each upload.

## The event log

The [log structure](../../spec/log-structure.md) describes each line for users. The [contract](../../../contracts/lucidio-app/capture-record.tsp) defines each field. This plan does not repeat them.

## What ChatGPT sends

The [fixtures README](../../../test/fixtures/chatgpt/README.md) describes ChatGPT's traffic, from the samples of items 0 and 0b. These facts decide the rules below:

- A prompt is `POST /backend-api/f/conversation`. Its answer is the streamed HTTP response of that request. After `[DONE]`, the page aborts the request.
- When the employee stops an answer, the page sends `POST /backend-api/stop_conversation`.
- An upload starts when the employee attaches the file: `POST /backend-api/files`, then a `PUT` of the file to its `upload_url`.
- The account email is in `GET /backend-api/me`. `GET /api/auth/session` also has it, but its body has the session's access token.
- In the answer stream, a tool call is an assistant message to a tool, and a tool response is a message from the tool. ChatGPT sends no input for its web search, and no ID that links a response to its call.
- The page sends these requests itself. No worker sends them.

Two tests on a local page, with Chromium 158 and CDP, decided rules 4 and 5:

- When the page aborts a stream, the browser reports `loadingFailed` (cancelled), and `Network.getResponseBody` has no data. `Network.streamResourceContent` gives all of the stream.
- For a file that the page uploads from a file input, CDP gives no body.

## Parts

The app has three parts in `src/lucidio-app/`. The [component map](../../../src/lucidio-app/component.yaml) gives the entry point and the artifacts.

| Part | What it does |
|---|---|
| `shell/` | Electron, and the input of the app. `main.ts` starts the app and connects the parts. `VendorWindow` shows the AI product. `NetworkTap` reads the network traffic through `webContents.debugger`. |
| `capture/` | Logic only, with no input or output. It changes network events into lines. Its files are for each AI product: the `NetworkEvent` type, a JSON reader and an event stream parser. |
| `capture/chatgpt/` | The code for ChatGPT only. `ChatGptReader` changes ChatGPT's network events into lines. |
| `audit-log/` | The output of the app. `CaptureRecord` is the type of a line. `EventLog` is the parent of each event log, which sends the lines to one place. `LocalFileEventLog` writes them to the local file. A later log sends them to OTEL. It does not use the other parts or Electron. |

The data goes in one direction:

Chromium → `NetworkTap` → `NetworkEvent` → `ChatGptReader` → `CaptureRecord` → `LocalFileEventLog`

## Stack

| Need | Choice | Why |
|---|---|---|
| App and browser | `electron` 45.5.0 (Chromium 156, Node 24) | It includes Chromium, and it uses TypeScript. |
| Window | `BaseWindow` with one `WebContentsView` | `BrowserView` is deprecated. |
| Sign-in state | The storage partition `persist:chatgpt` | It is separate from the employee's usual browser, and it stays after a restart. |
| Network traffic | `webContents.debugger`, with the CDP domain `Network` and its `streamResourceContent` command | It runs inside the app. The page cannot see it or undo it. It needs no proxy, no certificate and no debug port. CDP marks `streamResourceContent` experimental. |
| Contract checks | TypeSpec, JSON Schema, Ajv and `ajv-formats`, which the repository already has | Use the Ajv 2020 class (`ajv/dist/2020`), because the schemas use `unevaluatedProperties`. Add `ajv-formats` for `date-time`. |
| Test driver | `playwright` 1.65.1, its `_electron` API, for development only | It starts the app and acts as the employee. Playwright calls this API experimental. |
| Test site | A `node:http` server in `test/fixtures/` | It acts as ChatGPT, and sends the requests and responses of the fixtures. |

Pin exact versions. Add no other package.

**Not used:**

| Option | Reason |
|---|---|
| A proxy that decrypts traffic | It needs a certificate on the laptop. The app owns the browser, so it can read the traffic inside it. |
| `protocol.handle("https")` | The app would send each request itself. This changes how the page's requests travel. |
| Scripts in the page | The page can see them and undo them. |
| Puppeteer, or Playwright with Chrome | They run Chrome under automation. Google sign-in refuses browsers that automation controls. |
| Tauri | On macOS, its browser cannot read request and response bodies. |
| The `devtools-protocol` package | Electron gives CDP messages as `any`, so the package gives only casts. `NetworkTap` defines its own types for the few events that it uses, and checks each message before use. |

## How the capture works

### Reading the traffic

1. **Observe only.** Enable only the CDP domain `Network`. Do not enable `Runtime` or `Fetch`, and add no script to the page. Load `about:blank`, attach the debugger, and wait until `Network` is on. Only then load the AI product, so that the tap sees its first requests. Without a document, Chromium keeps `Network.enable` until a page starts to load, and on Linux CI the first requests came before the domain was on. If `Network.enable` fails or takes more than 5 seconds, the app reports it and loads the AI product.
2. **Bodies only for what the reader reads.** The reader names the requests that it reads, by method and URL. The tap gets bodies only for these requests. Thus the tap does not read sign-in pages or bot-check tokens. Never read `GET /api/auth/session`. From `GET /backend-api/me`, keep only the email.
3. **Only what the reader needs.** A `NetworkEvent` has the request ID, the time, the method, the URL without its query, the content type, the HTTP status and the body. For a failed request, it also has the browser's error text. The tap drops all headers, so no header or cookie gets to a line.
4. **Answers as they stream.** For each streamed HTTP response that the reader reads, call `Network.streamResourceContent` at `Network.responseReceived`. Use the `bufferedData` that it returns, and then the data of each later `Network.dataReceived`. If the call fails because the response is already complete, use `Network.getResponseBody`. Do not wait for `loadingFinished`, because ChatGPT aborts each answer after `[DONE]`.
5. **Files from the upload requests.** The request of `POST /backend-api/files` gives the name, the size and the media type. Its response gives the file ID and the `upload_url`. The time of the file-upload line is the time of the first `PUT` to the origin and path of the `upload_url`. The app does not read the content of the file.

### Writing the lines

6. **Time and order.** Each line has the time of the event in the browser, in UTC, with milliseconds. CDP gives a wall time in `Network.requestWillBeSent`, and a monotonic timestamp in each event. Change each timestamp to a wall time with the pair from `requestWillBeSent`. Lines from `bufferedData` get the time of `responseReceived`. Give each line its `seq` when the event occurs, in the order of the events, also when the line waits before the app writes it.
7. **Thread.** The thread ID is the conversation ID. For a new conversation, the answer stream gives the ID, so the reader holds the prompt line until the ID comes. If the request fails first, the thread ID is `new:` and the message ID of the prompt. A file-upload line has no thread ID.
8. **User.** The page sends `GET /backend-api/me` when a chat opens. The reader puts its `email` on each line. If the email is empty or not known yet, the value is `unknown`.
9. **Errors.** A request that the reader reads fails: the connection fails, or the HTTP status is from 400 to 599. Then the app writes an error line with the category `auth` (401, 403), `rate-limit` (429), `server` (500 to 599), `network` (a connection failure) or `other`. The page sends `POST /backend-api/stop_conversation` when the employee stops an answer. If the answer of that thread is not complete, the app writes a `user-stopped` error line at the time of the stop request. If the answer is already complete, the app writes nothing more. The page's own abort of the stream is not an error. When the employee reloads or closes the page during an answer, the response line has `complete: false`, and there is no error line.
10. **Gaps.** Each gap line has a reason and a message for people. The message names field names and URL paths only, never a value from the traffic.
    - `unknown-request`: a POST request to the AI product got a streamed HTTP response, but the reader does not know its address. This finds a conversation request that moved to a new address. The reader knows `POST /backend-api/files/process_upload_stream`, which is not a prompt.
    - `unreadable-request`: the reader knows the address, but the body does not have the expected form.
    - `unreadable-response`: the reader read the request, but the answer stream does not have the expected form.
    - `capture-stopped`: see rule 11.

### Safety

11. **Never break the page.** The tap does its work after each event, so it never delays a request. If the debugger detaches, a CDP command fails, or the page crashes, the page continues. The app writes a `capture-stopped` gap line, and then attaches again. After a crash, it also loads the page again. When the app quits, it writes the lines that it holds.
12. **Window defaults.** Turn off DevTools in the vendor view, because DevTools ends the debugger session. Refuse all permission requests, except `clipboard-sanitized-write` from the AI product's origin, which the Copy button needs. Refuse new windows, and open their links in the default browser. Navigations stay in the app only for the AI product and its sign-in hosts. Item 1 writes the list of hosts.
13. **The log file.** The product name of the app is "Lucidio". Thus the log file is `~/Library/Application Support/Lucidio/event-log.jsonl`. Create it with mode `0600`, so that only the employee's account can read it.
14. **Development settings.** Only when `app.isPackaged` is false, environment variables can set the AI product's address, the data folder, the event log path, and capture off. Tests use a new data folder for each scenario.

## The four constraints

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | Thirteen scenarios run in CI against the test site. Two of them have two examples. A person runs a checklist against chatgpt.com at the end (item 11). | [browser-capture.feature](../../../test/acceptance/browser-capture.feature) | `bun run test:acceptance`. CI skips the `@wip` tag. Remove the tag from a scenario when its work starts. |
| Observability | The event log is the signal. Error lines show failed requests. Gap lines show what the app knows that it missed. There is no service objective, because the spike is a local app with no service. Build item 3 adds the first one: the share of prompts that the app records with no gap. | The [contract](../../../contracts/lucidio-app/capture-record.tsp) and the [log structure](../../spec/log-structure.md) | All scenarios except 1, 2 and 10 check the lines. Unit tests check the cases that no scenario covers. |
| Architecture | `capture/` has no input or output. It imports only its own files and the line types of `audit-log/`. The files in `capture/` do not import a product folder, for example `capture/chatgpt/`. `audit-log/` does not import the other parts or Electron. Production code uses no development package except `electron`. | Four rules in [.dependency-cruiser.json](../../../.dependency-cruiser.json). The [component map](../../../src/lucidio-app/component.yaml) | `bun run boundaries`. Each rule was tested with Electron and Playwright installed: it found a violation in a test file. |
| Interface | The event log line is the boundary that the project owns. `NetworkEvent` stays inside the app, and the interface tests of `NetworkTap` check it. The fixtures are the contract for ChatGPT's traffic. | The [contract](../../../contracts/lucidio-app/capture-record.tsp) | `bun run contracts` compiles it to JSON Schema, with warnings as errors. An interface test checks each line that `LocalFileEventLog` writes, and each example in the log structure, against the JSON Schema. |

## Tests

| Level | Subject | How it runs |
|---|---|---|
| Acceptance | The scenarios | Playwright starts the app. The app uses the test site. |
| Interface | `NetworkTap` | In Electron, with the test site. One test sends data before the tap calls `streamResourceContent`, and checks that the tap keeps it. |
| Interface | `LocalFileEventLog` | In Node and Bun, with a temporary file |
| Unit | `ChatGptReader` | In Node and Bun, with the fixtures in `test/fixtures/chatgpt/` |
| Unit | `EventLog`, the parent of each event log | In Node and Bun, with a test log that holds the lines until it closes |

Node and Bun cannot run tests that use Electron. Name these tests `*.electron-test.ts`. A new script, `bun run test:electron`, runs them with `node:test` in Electron's main process. Add the script to `bun run test`, and add the files to the `entry` list in `knip.json`.

CI runs the check job on `ubuntu-latest`, under a virtual display (`xvfb-run`). Ubuntu 24.04 and later block the user namespaces that Electron's sandbox uses, so the CI machine allows them with a `sysctl` setting. On 1 December 2026, `ubuntu-latest` was Ubuntu 26.04. The app and the tests do not change for Linux. On 1 December 2026, macOS runners had no free capacity, and a job waited 15 minutes and was cancelled. The live run (item 11) covers macOS.

The shared step `.github/actions/prepare-linux-electron` prepares Linux for both workflows. A second workflow, `electron-linux.yml`, checks each Linux part by name. It checks the virtual display, the sandbox setting, the Linux build of Electron, and the Electron tests with the sandbox on. It runs when a pull request changes these parts, and a person can also start it by hand.

## Order of work

Do one scenario at a time. The manager reviews the change after each item.

| # | Work | Scenarios |
|---|---|---|
| 0 | Done on 30 November 2026: the first traffic sample. | None |
| 0b | Done on 1 December 2026: the account email and a web search. | None |
| 1 | Add `electron` and `playwright`. Electron 45 downloads its binary with its `install-electron` command, which the root `postinstall` script runs. Make `VendorWindow` with the window defaults, the test site, the Playwright driver, and `bun run app`, which starts the app with plain Electron. Run CI on Linux, with a virtual display. Then a person signs in to chatgpt.com in the app. They write two answers in this plan: does sign-in work with Electron's default user agent, and which hosts does it use? Do not hide that the app is Electron. | The app opens the AI product |
| 2 | Use the persistent storage partition. | The app keeps the sign-in state after a restart |
| 3 | Make `NetworkTap`, `ChatGptReader` and `EventLog` for the prompt and response lines, with the user, the thread ID, the time and `seq`. | A prompt and its answer are recorded as two linked lines |
| 4 | Read stopped answers. | A stopped answer is recorded with a user-stopped error. A stop after the end of the answer is not an error. |
| 5 | Read tool calls and tool responses. | A tool call and the tool response are recorded as separate lines |
| 6 | Read uploads and attachments. | An attached file is recorded when it is uploaded. The files of a prompt are recorded in an attachment line. |
| 7 | Write error lines. | A failed request is recorded as an error line |
| 8 | Add the capture-off setting. | The capture does not change what the AI product receives |
| 9 | Write gap lines for requests and answers that the app cannot read. | A request that the app cannot read is recorded as a gap. An answer that the app cannot read is recorded as a gap. |
| 10 | Start the capture again after a crash or a detach. | The capture starts again after the page crashes |
| 11 | Do the live run, by hand. See below. | None |

### Item 1: the sign-in result

On 1 December 2026, the owner signed in to chatgpt.com in the app, with "Continue with Google".

1. **Sign-in works with Electron's default user agent.** Google showed its sign-in page and its 2-Step Verification in the app, and did not refuse the embedded browser. Then OpenAI asked for the code of the owner's authenticator app, because the app is a new browser to OpenAI.
2. **The sign-in uses three hosts:** `auth.openai.com`, `accounts.google.com`, and `accounts.youtube.com`. Google goes to `accounts.youtube.com` after its 2-Step Verification. `main.ts` has these hosts.

A sign-in host that is not on the list breaks the sign-in in a way that confuses the employee. The app sends that step to the default browser, which has no sign-in state, and the sign-in fails there. Each sign-in method needs its own hosts, for example Microsoft, Apple, or the company's single sign-on. Later, the policy gives the hosts.

### Item 2: the restart result

On 1 December 2026, the owner checked the persistent partition with chatgpt.com. After a sign-in, a quit with Cmd+Q, and a new start, the app still showed the owner signed in.

The first try showed the owner signed out after the restart. The partition was new then, because the earlier sign-ins were only in memory. The cause of that first result is not known. A quit that is not clean can be the cause: see the risks.

### Item 11: the live run

A person does these steps on macOS. Start the app with `bun run app` and a new data folder. Do not use Playwright, because it changes what the page sees.

1. Sign in to chatgpt.com.
2. Send a prompt. Send a prompt that makes ChatGPT search the web. Attach a small file and a file larger than 20 MB, and send a prompt that uses them. Stop one answer. Copy one answer with the Copy button.
3. Check the event log:
   - Each prompt has a prompt line and a response line, with the same thread ID.
   - The web search has a tool-call line and a tool-response line.
   - Each file has a file-upload line, and the prompt has an attachment line that lists the files.
   - The stopped answer has a response line that is not complete, and then a `user-stopped` error line.
   - Each line has the account email. Sorted by time and `seq`, the lines are in the order of the events.
   - There are no gap lines.
   - The log has no access token. Search it for `eyJ` and for `Bearer`.
4. Check that sign-in, prompts, uploads, answers and Copy operate as they do in Chrome, with no extra checks for bots.
5. Find out how the requests show a personal or a company workspace. If a header shows it, the line format needs a new field.
6. Write the result in this plan.

## Instructions for workers

- Follow the [coding principles](../../engineering-guidelines/coding-principles.md): classes, a project-owned wrapper for each library, and red–green–refactor at each test level.
- All code in `src/lucidio-app/` runs on Electron's Node 24, not on the repository's Node 26. Use only Node 24 features there.
- After you add `electron` in item 1, break each boundary rule once with a temporary file, and make sure that `bun run boundaries` finds it.
- Keep the hello world starter working. `bun run check` must pass after each item.
- If a step of this plan does not work, stop and report. Do not change a constraint without the manager.
- Report what changed, which checks passed or failed, and the blockers.

## Risks

| Risk | Action |
|---|---|
| Sign-in fails in Electron. Google can block its sign-in in embedded browsers. On 1 December 2026, Google sign-in worked in the app. | Phase 0 task 11 tests the sign-in method that the employees use. The launcher in the brief is the fallback. |
| The app is killed soon after the sign-in, before a clean quit. Chromium writes cookies to disk at a clean quit, or later on its own. | The employee signs in again. The test of item 2 showed that a killed app loses the sign-in, and a clean quit keeps it. |
| `NetworkTap` handles the CDP events one at a time, in their order. If a CDP command never ends, the capture stops. | Item 10 adds a time limit for each command, and a `capture-stopped` gap line when it ends. |
| A sign-in host is missing from the list, so a sign-in step goes to the default browser and the sign-in fails. | The app prints each blocked host in development. Add the hosts of each sign-in method. Later, the policy gives them. |
| Passkeys. Synced passkeys in the app need the relying party (OpenAI or the identity provider) to name the app in its `apple-app-site-association` file. They are not likely to do this for Lucidio. | Use an account with no passkey. Phase 0 task 11 tests the sign-in method that the employees use. |
| `streamResourceContent` is experimental. The local tests used Chromium 158, but Electron 45 has Chromium 156. | The interface test of `NetworkTap` checks it in Electron. Run it for each Electron update. |
| ChatGPT changes its requests. | Gap lines show it (rule 10). Later, the reading rules become signed data, as "Updates of the app" in the brief says. |
| ChatGPT moves the requests to a worker. The tap does not see them, and no gap shows it. | The live run checks that prompt and response lines appear. Then attach to workers with `Target.setAutoAttach`. |
| ChatGPT's bot checks refuse the app. | Only the `Network` domain, and no page scripts. The live run checks this, because Playwright changes what the page sees in CI. |
| A personal account and a company account with the same email look the same in the log. | The live run finds how the requests show the workspace. |
| Vendor terms | Phase 0 task 10. |

In the spike, the lines contain prompts, answers, tool outputs and the employee's email. They are in a local file, with test data only. Open decision 10 decides what records contain later, and the legal check in the brief covers the records about each employee.

## Status of the checks

On 1 December 2026, before any code:

- `bun run contracts` compiles the contract to JSON Schema.
- `bun run check` passes, and CI skips the `@wip` scenarios.
- Both boundary rules found their violations in a copy of the repository with Electron and Playwright installed, as Bun installs them.
- The two local CDP tests passed.
- A script that is not in the repository checked sample lines and each example in the log structure against the JSON Schema. Item 3 adds this check to the tests.

## Changes from version 4

| Change | Reason |
|---|---|
| Rule 4 uses the `bufferedData` of `streamResourceContent`. | Without it, the app loses the start of each answer, with the conversation ID. |
| The upload listener and the SHA-256 move to a later item. File-upload lines come from the requests that CDP reads. | The listener blocks each upload, so the spike was not only an observer. |
| Each line has `seq`. Sort by `time`, then `seq`. | A prompt and its attachment line, and the lines from one piece of a stream, have the same time. |
| File-upload lines have no thread ID. The fields `callId`, `contentGap` and `sha256` are gone. Gap messages have no fixed start. `vendor` is now `product`. | Nothing gave these values reliably, or they repeated other fields. |
| The app writes a `capture-stopped` gap also when the debugger detaches or a CDP command fails. It attaches before the first page load. | These cases lost data and wrote no line. |
| The log file has a fixed path and mode `0600`. The log structure says what the log can contain. | A customer must know where the file is, and that typed secrets can be in it. |
| The live run checks Copy, gap lines, tokens and the workspace. The Copy permission is allowed. | The review found these gaps. |
| This plan links to the log structure and to the fixtures README, and does not repeat them. | Three copies of the line format did not agree. |
| CI runs on Linux with a virtual display, not on macOS. | GitHub's macOS runners had no free capacity, so CI did not run. |

## Sources

- [Electron Debugger](https://www.electronjs.org/docs/latest/api/debugger): `sendCommand`, and the end of the session when DevTools opens.
- [Electron security](https://www.electronjs.org/docs/latest/tutorial/security): permission requests, navigation and new windows.
- [Electron app API](https://www.electronjs.org/docs/latest/api/app): `app.isPackaged` and `app.configureWebAuthn`.
- [CDP Network domain](https://chromedevtools.github.io/devtools-protocol/tot/Network): `streamResourceContent`, `getResponseBody` and the timestamps.

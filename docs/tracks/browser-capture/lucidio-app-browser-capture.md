# Browser capture spike for the Lucidio app

Plan · 1 December 2026 · Version 4 · Items 0 and 0b done, no code yet

## Goal

The Lucidio app opens ChatGPT in its own browser. From the network traffic, outside the page's code, the app reads:

- the prompts that the employee sends,
- the files that the employee attaches,
- the answers,
- the tool calls of the AI agent, and the tool responses.

The app writes one line to a local event log for each event. ChatGPT operates as it does in Chrome.

## How the spike fits the brief

| Topic in the [product brief](../../brief/product-brief.md) | The spike |
|---|---|
| Build order | The spike is the first part of build item 1 (the browser) and build item 3 (the browser checks). |
| Phase 0 | The brief puts Phase 0 before the build. The spike starts during Phase 0. It is the test app for task 11 (sign-in) and for the model part of task 5. If Phase 0 does not change the plan, the spike's code becomes the start of build item 1. |
| Open decision 1 | The spike tests the first option: Lucidio ships the browser, with Electron. It does not decide the question. |
| Observe mode | The brief puts each check in the path of the request from step 1. The spike only observes, so it cannot delay or break the page. Build item 3 moves the capture into the path with the CDP `Fetch` domain, and measures the delay. |

**Assumptions.** The product owner accepted these on 29 November 2026:

1. The spike observes only. It is not in the path of the request.
2. The spike uses a personal ChatGPT account. ChatGPT Enterprise can send different requests. Phase 0 shows this. Item 0 used the owner's own account, with the owner's agreement.
3. A person does the manual steps on macOS. This does not decide open decision 5.

**Not in the spike:** sign-in to the app, the policy, the five checks, approval questions and records to OTEL. Also not in the spike: WRITER, ChatGPT's Work mode, the MCP proxy, the relay, the lock, an installer, signing, updates and Windows.

## The event log

The [contract](../../../contracts/lucidio-app/capture-record.tsp) defines each line. The [log structure](../../spec/log-structure.md) describes the lines for users. A line has one type only:

| Type | One line for each |
|---|---|
| `prompt` | Text that the employee sends, with the model |
| `attachment` | Set of files that one prompt uses, as a JSON array. There is no attachment line for a prompt with no files. |
| `response` | Answer of the AI product, complete or not |
| `tool-call` | Call of the AI agent to a tool |
| `tool-response` | Response of a tool |
| `file-upload` | File that goes to the AI product |
| `error` | Request that did not end normally: the network or the AI product's service failed, or the employee stopped the answer. An error of the model itself is not an error line. |
| `gap` | Thing that the app missed, with a reason code and a message for people |

Each line has these fields:

- `time`: when it occurred, in UTC, with milliseconds, for example `2026-12-01T14:03:07.412Z`. Sort the lines by time to get their order.
- `user`: the employee in charge. In the spike, it is the email of the account that the employee uses in the AI product. Later, the app's own sign-in gives it.
- `threadId`: the AI product's ID of the conversation. Prompt, attachment, response, tool-call and tool-response lines always have it. File-upload, error and gap lines have it when the app knows it.

An attachment line has the same time, thread ID and message ID as its prompt line. Its files are a JSON array, not a comma-separated text, because a file name can contain a comma.
- `vendor` and `formatVersion`.

## What ChatGPT sends

Items 0 and 0b found this on 30 November and 1 December 2026, in Chat mode. The [fixtures](../../../test/fixtures/chatgpt/README.md) show each request, with fake IDs.

| What | Request | Where the data is |
|---|---|---|
| Prompt | `POST /backend-api/f/conversation`, JSON | The prompt is in `messages[0].content.parts[0]`. The model is in `model`, for example `"gpt-6-2"`. A new conversation has no `conversation_id`; the response gives it. A new answer to the same prompt has `action: "variant"` and no message. |
| Answer | The response to that request, `text/event-stream` | The text is in each `append` operation on `/message/content/parts/0`. A complete answer ends with `message_stream_complete`, then `[DONE]`. After `[DONE]`, the page aborts the request. |
| Stopped answer | `POST /backend-api/stop_conversation`, JSON | The stream stops with no `message_stream_complete`. |
| File | Three requests: `POST /backend-api/files`, a `PUT` of the file to a storage host, and `POST /backend-api/files/process_upload_stream`. The storage host was `sdmntprcentralus.oaiusercontent.com`. | The upload starts when the employee attaches the file, before the employee sends a prompt. The conversation request then names the file in `messages[0].metadata.attachments`. |
| Account | `GET /backend-api/me`, JSON | The email is in `email`. The page sends this request with its sign-in when a chat opens. Without the sign-in, `email` is empty. |
| Tool call | In the answer stream | A tool call is an assistant message whose `recipient` is the tool, for example `web.run`. For web search, its text is empty. A tool response is a message from `role: "tool"`, and its `name` is the tool. No ID links a response to its call. |

Other facts from item 0:

- No worker sends these requests. The page sends them.
- The effort level in the model menu (from Instant to Pro) is not in `model`.
- The response stream has a `resume_conversation_token`. Never keep it.
- The answer is the assistant message on the `final` channel. The stream also has other assistant messages: `model_editable_context`, `thoughts` and `reasoning_recap`.
- With web search on, the prompt text starts with `@Web search `, and the request has `system_hints: ["search"]`.
- An answer with a web search had 369,089 characters in its stream. Each tool result had about 11,000 characters.
- `GET /api/auth/session` also has the account email, but its body has the session's access token.

Two tests on a local page, with Chromium 158 and CDP, decided rules 4 and 5:

- When the page aborts a stream, the browser reports `loadingFailed` (cancelled), and `Network.getResponseBody` has no data. `Network.streamResourceContent` gives all of the stream.
- For a file that the page uploads from a file input, CDP gives no body. `Network.getRequestPostData` fails.

## Parts

The app has two parts in `src/lucidio-app/`. The [component map](../../../src/lucidio-app/component.yaml) lists the paths.

| Part | What it does |
|---|---|
| `shell/` | All input and output. `main.ts` starts the app and connects the parts. `VendorWindow` shows the AI product. `NetworkTap` reads the network traffic through `webContents.debugger`. `UploadListener` reads uploaded files and computes their SHA-256. `EventLog` writes the lines to a file. |
| `capture/` | Logic only, with no input or output. It has the `NetworkEvent` and `CaptureRecord` types, and `ChatGptReader`, which changes network events into lines. |

The data goes in one direction:

Chromium → `NetworkTap` and `UploadListener` → `NetworkEvent` → `ChatGptReader` → `CaptureRecord` → `EventLog`

## Stack

| Need | Choice | Why |
|---|---|---|
| App and browser | `electron` 45.5.0 (Chromium 156, Node 24) | It includes Chromium, and it uses TypeScript. |
| Window | `BaseWindow` with one `WebContentsView` | `BrowserView` is deprecated. |
| Sign-in state | The storage partition `persist:chatgpt` | It is separate from the employee's usual browser, and it stays after a restart. |
| Network traffic | `webContents.debugger`, with the CDP domain `Network` and its `streamResourceContent` command | It runs inside the app. The page cannot see it or undo it. It needs no proxy, no certificate and no debug port. CDP marks `streamResourceContent` experimental. |
| File content | `session.webRequest.onBeforeRequest`, with `uploadData` | CDP does not give the content of uploaded files. |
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
| The `devtools-protocol` package | Electron gives CDP messages as `any`, so the package gives only casts. Its version must also match Chromium 156. `NetworkTap` defines its own types for the few events that it uses, and checks each message before use. |

## How the capture works

1. **Observe only.** Enable only the CDP domain `Network`. Do not enable `Runtime` or `Fetch`, and add no script to the page.
2. **Bodies only for what the reader reads.** The reader names the requests that it reads, by method and URL. The tap gets bodies only for these requests. Thus the tap does not read sign-in pages or bot-check tokens. From `GET /backend-api/me`, the reader keeps only the email. Never read `GET /api/auth/session`, because its body has the access token.
3. **Only what the reader needs.** A `NetworkEvent` has the request ID, the time, the method, the URL without its query, the content type, the HTTP status and the body. For a failed request, it also has the browser's error text. The request ID links a request to its response. The tap drops all headers. Thus cookies and tokens never get to a line or a test fixture.
4. **Answers as they stream.** For each streamed response that the reader reads, call `Network.streamResourceContent` at `Network.responseReceived`. Then the data comes in `Network.dataReceived`. Do not wait for `loadingFinished`, because ChatGPT aborts each answer after `[DONE]`. The answer is complete only if the stream has `message_stream_complete`. If not, the response line has the text that came and `complete: false`. The answer is the assistant message on the `final` channel. An assistant message to a tool gives a tool-call line. Each tool message with text gives a tool-response line. Other assistant messages, such as `thoughts`, give no line.
5. **Files from the upload listener.** Use `session.webRequest.onBeforeRequest`, with a filter for `PUT` requests to the storage hosts (`*.oaiusercontent.com`). Call the callback at once, so that the upload does not wait. Then read `uploadData`: bytes, a file path, or a blob ID for `ses.getBlobData`. The shell computes the size and the SHA-256, and sends only these to `capture/`. Never write the content. The reader links the `PUT` to the file by the origin and path of the `upload_url` that `POST /backend-api/files` returned. If the shell cannot read the content, the file-upload line has no SHA-256, and its `contentGap` gives the reason.
6. **Time.** Each line has the time of the event in the browser, not the time when the app writes the line. CDP gives a wall time in `Network.requestWillBeSent`, and a monotonic timestamp in each event. Change each timestamp to a wall time with the pair from `requestWillBeSent`. Write the time in UTC, with milliseconds.
7. **Thread.** The thread ID is the conversation ID. For a new conversation, the response gives the ID, so the reader holds the prompt line until the ID comes. If the request fails first, the thread ID is `new:` and the message ID of the prompt. A file-upload line has the ID of the conversation that is open in the page, if there is one.
8. **User.** The reader reads the account email from `GET /backend-api/me`, which the page sends when a chat opens. It puts the email on each line. If the email is empty or not known yet, the value is `unknown`.
9. **Errors.** A request that the reader reads can fail: the connection fails, or the HTTP status is from 400 to 599. Then the app writes an error line. Its category is `auth` (401, 403), `rate-limit` (429), `server` (500 to 599), `network` (a connection failure) or `other`. When the employee stops an answer, the page sends `POST /backend-api/stop_conversation` with the conversation ID. If the answer of that thread is not complete, the app writes a `user-stopped` error line. Its time is the time of the stop request. If the answer is already complete, the app writes nothing more. The page's own abort of the stream, after `[DONE]` or after a stop, is not a second error.
10. **Never break the page.** The tap does its work after each event, so it never delays a request. If the tap stops, the page continues. If the page crashes, the app writes a `capture-stopped` gap line, loads the page again, and starts the capture again.
11. **Find what the reader misses.** Each gap line has a reason code and a message for people. The message starts with a fixed text for its reason. It names fields and addresses only, never a value from the body.
    - `unknown-request`, "Unknown request: ". A POST request to the AI product got a streamed response, but the reader does not know its address. This finds a conversation request that moved to a new address. The reader knows `POST /backend-api/files/process_upload_stream`, which is not a prompt.
    - `unreadable-request`, "Cannot read request: ". The reader knows the address, but the body does not have the expected form. There is no prompt line.
    - `unreadable-response`, "Cannot read response: ". The reader read the request, but the answer stream does not have the expected form. There is no response line.
    - `capture-stopped`, "Capture stopped: ". See rule 10.
12. **Window defaults.** Turn off DevTools in the vendor view, because DevTools ends the debugger session. Refuse all permission requests. Refuse new windows, and open their links in the default browser. Navigations stay in the app only for the AI product and its sign-in hosts. Item 1 writes the list of hosts.
13. **Development settings.** Only when `app.isPackaged` is false, environment variables can set the AI product's address, the data folder, the event log path, and capture off. Tests use a new data folder for each scenario. Without these settings, the event log is in the app's data folder (`app.getPath("userData")`).

## The four constraints

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | Thirteen scenarios run in CI against the test site. Two of them have two examples. A person runs a checklist against chatgpt.com at the end (item 11). | [browser-capture.feature](../../../test/acceptance/browser-capture.feature) | `bun run test:acceptance`. CI skips the `@wip` tag. Remove the tag from a scenario when its work starts. |
| Observability | The event log is the signal. Its lines show each prompt, attachment, response, tool call, tool response and file upload that the app read. Error lines show each failed request. Gap lines show each thing that the app missed, and why. There is no service objective, because the spike is a local app with no service. Build item 3 adds the first one: the share of prompts that the app records with no gap. | The [contract](../../../contracts/lucidio-app/capture-record.tsp) | All scenarios except 1, 2 and 10 check the lines. Unit tests check the gaps that no scenario covers. |
| Architecture | `capture/` has no input or output. It imports only its own files. Production code uses no development package except `electron`. | Two rules in [.dependency-cruiser.json](../../../.dependency-cruiser.json). The [component map](../../../src/lucidio-app/component.yaml) | `bun run boundaries`. Both rules were tested with Electron and Playwright installed. |
| Interface | The event log line is the boundary that the project owns. `NetworkEvent` stays inside the app, and the interface tests of `NetworkTap` and `UploadListener` check it. The fixtures are the contract for ChatGPT's requests. | The [contract](../../../contracts/lucidio-app/capture-record.tsp) | `bun run contracts` compiles it, with warnings as errors. An interface test checks each line that `EventLog` writes against the JSON Schema. The same test checks each example in the [log structure](../../spec/log-structure.md). |

## Tests

| Level | Subject | How it runs |
|---|---|---|
| Acceptance | The scenarios | Playwright starts the app. The app uses the test site. |
| Interface | `NetworkTap` and `UploadListener` | In Electron, with the test site |
| Interface | `EventLog` | In Node and Bun, with a temporary file |
| Unit | `ChatGptReader` | In Node and Bun, with the fixtures in `test/fixtures/chatgpt/` |

Node and Bun cannot run tests that use Electron. Name these tests `*.electron-test.ts`. A new script, `bun run test:electron`, runs them with `node:test` in Electron's main process. Add the script to `bun run test`, and add the files to the `entry` list in `knip.json`.

CI runs the check job on `macos-latest`. It has a display, and it is the system of the manual steps. For a private repository, a macOS minute counts as ten Linux minutes. The job is short.

## Order of work

Do one scenario at a time. The manager reviews the change after each item.

| # | Work | Scenarios |
|---|---|---|
| 0 | Done on 30 November 2026. See "What ChatGPT sends". | None |
| 0b | Done on 1 December 2026. See "What ChatGPT sends". | None |
| 1 | Add `electron` (also to `trustedDependencies`) and `playwright`. Make `VendorWindow` with the window defaults, the test site, the Playwright driver, and `bun run app`, which starts the app with plain Electron. Move CI to `macos-latest`. Then a person signs in to chatgpt.com in the app. They write two answers in this plan: does sign-in work with Electron's default user agent, and which hosts does it use? Do not hide that the app is Electron. | The app opens the AI product |
| 2 | Use the persistent storage partition. | The app keeps the sign-in state after a restart |
| 3 | Make `NetworkTap`, `ChatGptReader` and `EventLog` for the prompt and response lines, with the user, the thread ID and the time. The interface test of `EventLog` also checks the examples in the log structure. | A prompt and its answer are recorded as two linked lines |
| 4 | Read stopped answers, and write the `user-stopped` error line. | A stopped answer is recorded with a user-stopped error. A stop after the end of the answer is not an error. |
| 5 | Read tool calls and tool responses in the stream. | A tool call and the tool response are recorded as separate lines |
| 6 | Make `UploadListener`, and read uploads and attachments. | An attached file is recorded when it is uploaded. The files of a prompt are recorded in an attachment line. |
| 7 | Write error lines. | A failed request is recorded as an error line |
| 8 | Add the capture-off setting. | The capture does not change what the AI product receives |
| 9 | Write gap lines for unknown and unreadable requests and responses, with their messages. | A request that the app cannot read is recorded as a gap. An answer that the app cannot read is recorded as a gap. |
| 10 | Start the capture again after a crash. | The capture starts again after the page crashes |
| 11 | Do the live run, by hand. See below. | None |

### Item 11: the live run

A person does these steps on macOS. Start the app with `bun run app` and a new data folder. Do not use Playwright, because it changes what the page sees.

1. Sign in to chatgpt.com.
2. Send a prompt. Send a prompt that makes ChatGPT search the web. Attach a small file and a file larger than 20 MB, and send a prompt that uses them. Stop one answer.
3. Check the event log:
   - Each prompt has a prompt line and a response line, with the same thread ID.
   - The web search has a tool-call line and a tool-response line.
   - Each file has a file-upload line with its name, size and SHA-256.
   - The prompt that uses the files has an attachment line that lists them.
   - The stopped answer has a response line that is not complete, and then an error line with the category `user-stopped`.
   - Each line names the account email, and the times are in the order of the events.
4. Check that sign-in, prompts, uploads and answers operate as they do in Chrome, with no extra checks for bots.
5. Write the result in this plan.

## Instructions for workers

- Follow the [coding principles](../../engineering-guidelines/coding-principles.md): classes, a project-owned wrapper for each library, and red–green–refactor at each test level.
- Code in `shell/` runs on Electron's Node 24, not on the repository's Node 26. Use only Node 24 features there.
- After you add `electron` in item 1, break each boundary rule once with a temporary file, and make sure that `bun run boundaries` finds it.
- Keep the hello world starter working. `bun run check` must pass after each item.
- If a step of this plan does not work, stop and report. Do not change a constraint without the manager.
- Report what changed, which checks passed or failed, and the blockers.

## Risks

| Risk | Action |
|---|---|
| Sign-in fails in Electron. Google blocks its sign-in in embedded browsers. | Write it in this plan. This is Phase 0 task 11. The launcher in the brief is the fallback. |
| Passkeys. Synced passkeys in the app need the relying party (OpenAI or the identity provider) to name the app in its `apple-app-site-association` file. They are not likely to do this for Lucidio. | Use an account with no passkey. Phase 0 task 11 tests the sign-in method that the employees use. |
| `streamResourceContent` is experimental, so a new Chromium can change it. | The interface test of `NetworkTap` fails when this occurs. Run it for each Electron update. |
| The upload listener cannot read the content. Electron had a crash with blob uploads and `webRequest` listeners, fixed in October 2026. | The file-upload line has no SHA-256, and its `contentGap` says why. |
| A large file can go in more than one `PUT`. Item 0 saw only a 2 KB file. | The live run uploads a file larger than 20 MB. If it uses more than one `PUT`, item 6 adds the parts before the hash. |
| ChatGPT does not send the input of its own tools, such as web search, and no ID links a tool response to its call. | The tool-call line has no input and no call ID. The log structure says so. |
| ChatGPT changes its requests. | Gap lines with the reasons `unknown-request`, `unreadable-request` and `unreadable-response` show it (rule 11). Later, the reading rules become signed data, as "Updates of the app" in the brief says. |
| ChatGPT moves the requests to a worker. The tap does not see them, and no gap shows it. | The live run checks that prompt and response lines appear. Then attach to workers with `Target.setAutoAttach`. |
| ChatGPT's bot checks refuse the app. | Only the `Network` domain, and no page scripts. The live run checks this, because Playwright changes what the page sees in CI. |
| Vendor terms | Phase 0 task 10. |

In the spike, the lines contain the prompt, the answer, tool inputs and outputs, and the employee's email. They are in a local file, with test data only. Open decision 10 decides what lines contain later, and the legal check in the brief covers the records about each employee.

## Status of the checks

On 1 December 2026, before any code:

- `bun run contracts` compiles the contract.
- Ajv 2020 with `ajv-formats` accepts 14 valid sample lines and refuses 18 bad ones. The bad ones include a line with no user, a time without milliseconds, a prompt with no thread ID, and a prompt with response fields.
- The 17 example lines in the [log structure](../../spec/log-structure.md) match the JSON Schema.
- `bun run check` passes, and CI skips the `@wip` scenarios.
- Both boundary rules found their violations in a copy of the repository with Electron and Playwright installed, as Bun installs them.
- The two local CDP tests passed, as "What ChatGPT sends" says.

## Changes from version 3

| Change | Reason |
|---|---|
| One line for each event: prompt, response, tool call, tool response, file upload, error and gap. A line never mixes two types. | The owner asked for one type for each line. |
| Each line has the employee in charge (`user`), the time with milliseconds, and the thread ID. | The owner asked for these, so that lines link to their thread and show their order. |
| New error lines, with a category. | The owner asked to record network and sign-in errors. |
| Each gap line has a message for people, which says what the app could not read. Three reasons replace `unreadable-request` alone: `unknown-request`, `unreadable-request` and `unreadable-response`. New scenario for an answer that the app cannot read. | The owner asked for a specific error on each gap line. Version 4 had no gap for a changed answer stream. |
| Item 0b: the user comes from `email` in `GET /backend-api/me`. A tool call is an assistant message to a tool, with no input for web search. A tool response is a message from `role: "tool"`. The answer is the assistant message on the `final` channel. | Item 0b sampled the account and a web search. |
| New attachment line: the files of a prompt, as a JSON array. The prompt line no longer lists files, and it has the message ID. | The owner asked for attachments as their own line. A JSON array keeps a file name with a comma whole. |
| A stopped answer gives an error line with the category `user-stopped`. The response line no longer has `incompleteReason`. | The owner asked to record a stop as an error. The page's stop request shows it, so the app does not guess. |
| New scenarios for tool calls and for errors. The first scenario of a prompt now checks the user, the thread ID and the order. | The new lines need checks. |
| New item 0b: a short traffic sample for the account email and for tool calls. | Item 0 did not sample them. |

## Sources

- [Electron Debugger](https://www.electronjs.org/docs/latest/api/debugger): `sendCommand`, and the end of the session when DevTools opens.
- [Electron UploadData](https://www.electronjs.org/docs/latest/api/structures/upload-data): `blobUUID` and `ses.getBlobData`.
- [Electron security](https://www.electronjs.org/docs/latest/tutorial/security): permission requests, navigation and new windows.
- [Electron app API](https://www.electronjs.org/docs/latest/api/app): `app.isPackaged` and `app.configureWebAuthn`.
- [CDP Network domain](https://chromedevtools.github.io/devtools-protocol/tot/Network): `streamResourceContent`, `getResponseBody`, `getRequestPostData` and the timestamps.
- [Electron PR 55085](https://github.com/electron/electron/pull/55085): the crash fix for blob uploads.

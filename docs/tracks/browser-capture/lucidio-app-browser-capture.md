# Browser capture spike for the Lucidio app

Plan · 4 December 2026 · Version 8 · Items 0 to 7 done. Item 5b is not done.

## Goal

The Lucidio app opens ChatGPT in its own browser. It reads the network traffic, outside the page's code, and writes one line to a local event log for each event:

- a prompt that the employee sends, and the files that it uses,
- an answer,
- a tool call of the AI agent, and the tool response,
- a file that goes to ChatGPT,
- an error, or a gap in what the app could read.

ChatGPT operates as it does in Chrome.

## Scope

| Topic in the [product brief](../../brief/product-brief.md) | The spike |
|---|---|
| Build order and Phase 0 | The spike starts the brief's build item 1 (the browser) and build item 3 (the browser checks). It starts during Phase 0, but it is product code, with the repository's tests and rules. Phase 0 task 11 (sign-in) can use the app. |
| Open decision 1 | The spike tests the first option: Lucidio ships the browser, with Electron. It does not decide the question. |
| Observe mode | The brief puts each check in the path of the request from step 1. The spike only observes, with one exception: it requests the full thread of a subagent (rule 1). It never delays a request. Only the first load of the AI product waits for the tap, for 5 seconds at most (rule 1). The brief's build item 3 can put the check of a request in the path with the Chrome DevTools Protocol (CDP) `Fetch` domain. How to check an answer in the path is open, because `Fetch` at the response stage stops the stream. |

**Assumptions.** The product owner accepted these on 29 November 2026:

1. The spike uses a personal ChatGPT account. ChatGPT Enterprise can send different requests: Phase 0 finds out. Items 0 and 0b used the owner's own account, with the owner's agreement.
2. The owner does the manual steps on macOS. This does not decide open decision 5.

**Not in the spike:** the employee's sign-in to Lucidio, the policy, the five checks, approval questions, and lines to OTEL. Also not in the spike: WRITER, ChatGPT's Work mode, the MCP proxy, the relay, the lock, an installer, signing, updates and Windows. Work after the spike adds the SHA-256 of each uploaded file. It needs a `webRequest` listener, which puts the app in the path of each upload.

## Where the facts are

Each fact has one home. This plan links to them and does not repeat them.

| Document | What it gives |
|---|---|
| [Log structure](../../spec/log-structure.md) | Each line, for customers |
| [Contract](../../../contracts/lucidio-app/capture-record.tsp) | Each field of each line. It is the source of the JSON Schema. |
| [Fixtures README](../../../test/fixtures/chatgpt/README.md) | How ChatGPT's traffic looks, from the samples of items 0 and 0b |
| [Scenarios](../../../test/acceptance/browser-capture.feature) | What the app must do |

More facts decided the rules below:

- ChatGPT's page sends its requests itself. No worker sends them. The live check of item 3 confirmed this on 2 December 2026.
- On 2 December 2026, ChatGPT sent the answer through a WebSocket, after a hand-off in the conversation stream. The [fixtures README](../../../test/fixtures/chatgpt/README.md#the-answer-hand-off) describes it.
- When the page aborts a stream, CDP reports `loadingFailed`, and `Network.getResponseBody` has no data. `Network.streamResourceContent` gives all of the stream. A test on a local page with Chromium 158 showed this.
- For a file that the page uploads from a file input, CDP gives no body. The same test showed this.

## Design

### Parts

The [component map](../../../src/lucidio-app/component.yaml) gives the entry point and the artifacts. The code has three parts in `src/lucidio-app/`:

| Part | What it does |
|---|---|
| `shell/` | Electron and the input of the app. `main.ts` starts the app and connects the parts. `VendorWindow` shows the AI product. `NetworkTap` reads the network traffic through `webContents.debugger`. |
| `capture/` | Logic with no input or output. It changes network events into lines. Its own files serve all AI products: `NetworkEvent`, `JsonObject`, `EventStreamParser` and `RequestFailure`. Each AI product has a folder. `capture/chatgpt/` has `ChatGptReader`. |
| `audit-log/` | The output of the app. `CaptureRecord` is a line. `EventLog` is the parent class of each event log. `LocalFileEventLog` writes the lines to the local file. A later event log sends them to OTEL. |

The data goes in one direction:

Chromium → `NetworkTap` → `NetworkEvent` → `ChatGptReader` → `CaptureRecord` → `LocalFileEventLog`

### Stack

| Need | Choice | Why |
|---|---|---|
| App and browser | `electron` 45.5.0 (Chromium 156, Node 24) | It includes Chromium, and it uses TypeScript. Code in `src/lucidio-app/` runs on Electron's Node 24, not on the repository's Node 26. |
| Window | `BaseWindow` with one `WebContentsView` | `BrowserView` is deprecated. |
| Sign-in state | The storage partition `persist:chatgpt` | It is separate from the employee's usual browser, and it stays after a restart. |
| Network traffic | `webContents.debugger`, with the CDP domain `Network` | It runs inside the app. The page cannot see it or undo it. It needs no proxy, no certificate and no debug port. |
| Contract checks | TypeSpec, JSON Schema, Ajv 2020 (`ajv/dist/2020`) and `ajv-formats` | The schemas use `unevaluatedProperties` and `date-time`. |
| Test driver | `playwright` 1.65.1, its `_electron` API, for development only | It starts the app and acts as the employee. Playwright calls this API experimental. |
| Test site | A `node:http` server in `test/fixtures/`, with a small WebSocket server of its own | It acts as ChatGPT. Its requests, responses and frames have the form of the fixtures. No WebSocket package is added. |

Pin exact versions. Add no other package.

**Not used:**

| Option | Reason |
|---|---|
| A proxy that decrypts traffic | It needs a certificate on the laptop. The app owns the browser, so it can read the traffic inside it. |
| `protocol.handle("https")` | The app would send each request itself. This changes how the page's requests travel. |
| Scripts in the page | The page can see them and undo them. |
| Puppeteer, or Playwright with Chrome | They run Chrome under automation. Google sign-in refuses browsers that automation controls. |
| Tauri | On macOS, its browser cannot read request and response bodies. |
| The `devtools-protocol` package | Electron gives CDP messages as `any`, so the package gives only casts. `NetworkTap` checks each message that it uses. |

### Reading the traffic

1. **Observe only.** Enable only the CDP domain `Network`. Do not enable `Runtime` or `Fetch`, and add no script to the page. `VendorWindow.load()` loads `about:blank`, attaches the debugger, and waits until `Network` is on. Then it loads the AI product, so that the tap sees its first requests. It clears the history, so that the page cannot go back to `about:blank`. Without a document, Chromium keeps `Network.enable` until a page starts to load. Then the first requests can come before the domain is on, as they did on Linux CI. If `Network.enable` fails or takes more than 5 seconds, the app reports it and loads the AI product. **One exception, decided by the owner on 2 December 2026:** the app may request the full thread of a subagent itself (item 5b). It sends only `GET /backend-api/flora/subagent/thread/turns`, once for each subagent that the turn's stream names, after the subagent ends. It uses the page's sign-in in memory only, and never writes a token or a header. The request never delays or changes the page. A failure gives a gap line. How the app gets the sign-in for this request is the first design step of item 5b, with a security review by the manager.
2. **Bodies only when needed.** The reader names the requests that it reads, by method and URL. For each request, it names the bodies that it reads: the request body, the response body, both or none. It also names the WebSockets that it reads, by URL. The tap gets only these bodies. Thus the tap does not read sign-in pages or bot-check tokens, and it never reads the file in the `PUT` of an upload. Never read `GET /api/auth/session`, because its body has the session's access token. From `GET /backend-api/me`, keep only the email.
3. **Only what the reader needs.** A `NetworkEvent` has the request ID, the time, the method, the URL without its query, the content type, the HTTP status and the body. For a failed request, it also has the browser's error text. A `frame` event has the ID of the WebSocket, the time and the text of a frame that the page received. The tap drops all headers, so no header or cookie gets to a line. It never gives a frame that the page sends, because such a frame can carry the sign-in.
4. **Answers as they stream.** For each response that the reader reads, call `Network.streamResourceContent` at `Network.responseReceived`. Use the `bufferedData` that it returns, and then the data of each later `Network.dataReceived`. If the call fails because the response is already complete, use `Network.getResponseBody`. Do not wait for `loadingFinished`, because ChatGPT aborts each answer after `[DONE]`. When the stream has a `stream_handoff`, the rest of the answer comes on a WebSocket topic. The reader takes the stream items of that topic in their order: first the `catchups` of the subscribe reply, then the messages. It skips an item that it already has. It joins the `encoded_item` text of the items, and reads it as the rest of the answer stream. It ignores the other frames of the socket.
5. **Files from the upload requests.** ChatGPT has two upload flows, and it selects one for each file (fixtures README, "An attached file"). The reader reads these requests, and no other upload request:

   | Request | Bodies | What the reader keeps |
   |---|---|---|
   | `POST /backend-api/files/upload_reservations` (reservation flow) | Response | The file ID (`reservation_id`) and the origin and path of the `upload_url` |
   | `POST /backend-api/files/upload_reservations/<file ID>/claim_and_finish` (reservation flow) | Request | The name, the size and the media type. The file ID in the path links them to the reservation. |
   | `POST /backend-api/files` (create flow) | Request and response | The name, the size and the media type, and then the file ID and the origin and path of the `upload_url` |
   | `PUT` to the origin and path of an `upload_url` that the reader has | None | The time |

   The page sends the `PUT` only after it has the `upload_url`, and the tap gives the events in the browser's order. Thus the reader reads the response of an upload request as its data comes, and does not wait for its end. The file-upload line has the time of the first `PUT`. A large file can use more than one `PUT` to the same path. The file-upload line has only the first, but the reader reads each `PUT`, because each one can fail (rule 11). Thus the reader keeps the origin and the path of each upload address until the app quits. The reader writes the line when it has the first `PUT`, the file ID, the name and the size: in the reservation flow, at the claim. The line takes its `seq` then, so an upload that never ends uses no `seq`. A file that the employee attaches and then removes has a file-upload line too, because ChatGPT got the file. The app never reads the content of the file.

   The conversation request names the files of the prompt in `messages[0].metadata.attachments`. The attachment line lists them in that order, each with its `name`, and with its `id` as the file ID. It has the thread ID, the message ID and the time of the prompt line, and the next `seq` after the prompt's. The reader writes it with the prompt line. A file with no name is not listed. If no file is left, or the prompt has no message ID, there is no attachment line.

### Writing the lines

6. **Time and order.** Each line has the time of the event in the browser, in UTC, with milliseconds. CDP gives a wall time in `Network.requestWillBeSent`, and a monotonic timestamp in each event. Change each timestamp to a wall time with the pair from `requestWillBeSent`. Data from `bufferedData` gets the time of `responseReceived`. A WebSocket frame gets its time from the pair in `Network.webSocketWillSendHandshakeRequest`. Give each line its `seq` when its event occurs, also when the reader holds the line before it writes it. Thinking lines (rule 10) and file-upload lines (rule 5) are the exceptions: they take their `seq` when the reader writes them.
7. **Thread.** The thread ID is the conversation ID. For a new conversation, the answer stream gives the ID, so the reader holds the prompt line until the ID comes. If the request ends first, the thread ID is `new:` and the message ID of the prompt. A file-upload line has no thread ID.
8. **User.** The page sends `GET /backend-api/me` when a chat opens. The reader puts its `email` on each line. The value is `unknown` until the first email comes, and after an empty email. A response with no `email` field does not change the user.
9. **Tool calls and markup.** A tool call is an assistant message whose `recipient` is a tool, not `all`. The tool is the `recipient`. A tool response is a message whose author has `role: "tool"`. The tool is the author's `name`. Each such message gives one line, with the time when the message came, also when ChatGPT sends more than one response for one call. The `input` or the `output` is the text of the message: its `content.parts`, or its `content.text` for code and its output. It is absent when the text is empty. ChatGPT's web search sends no text: its tool messages have the search in their metadata. As the owner decided on 2 December 2026, the output is then a readable list: for `search_model_queries`, the queries, one for each line; for `search_result_groups`, one line for each result: its reference, its title and its address, for example `[turn627807news0] Snow in Paris — https://…`. The reference is `turn`, the `turn_index`, the `ref_type` and the `ref_index` of the result, the same form as the references of a `[cite: …]` marker. The messages with a recipient that ends in `ThreadItem.started`, `ThreadItem.completed` or `ThreadItem.wait` are subagent markers (item 5b), not tool calls. In the text of a response line, ChatGPT's markers become readable, as the owner decided on 2 December 2026: a marker is private-use characters around a kind and its references (`\ue200cite\ue202turn0search1\ue201`), and the app writes it as `[cite: turn0search1]`. As the owner decided on 4 December 2026, the `input` of a tool call and the `output` of a tool response get the same readable form. An example is `[filecite: turn0file0, L20-L30]` in the output of `api_tool`. Other markup, for example the `:::writing{…}` blocks, stays as ChatGPT sent it.
10. **Scratch pad.** The page shows a scratch pad while the model works, and the app writes it as `thinking` lines, as the owner approved on 2 December 2026. A `note` is an assistant message on the `commentary` channel to `all`, for example "I'll use the writing skill to draft the story." A hidden message (`is_visually_hidden_from_conversation`) is not a note. A `thought` is one summary of a `thoughts` message. Patches change a thought while the model works, so the line has the summary at the end of its message, and the time when the thought came. A scratch-pad message ends when the stream adds the next message, or when the answer ends. Its finished status is not its end, because ChatGPT can open a finished `thoughts` message again, and change or cut its thoughts. A thinking line takes its `seq` when it is written, so a cut thought uses no `seq`. A `recap` is a `reasoning_recap` message, for example "Worked for 27s". Entries with empty text give no line. The app records only what the page shows, never hidden reasoning.
11. **Errors.** When a request that the reader reads fails, the app writes an error line, with the time of the failure and the `endpoint` of the request. The category is `auth` (HTTP 401 or 403), `rate-limit` (429), `server` (500 to 599), `other` (another status from 400 to 499) or `network` (the connection failed). An HTTP error fails the request when its status comes. The line has the `httpStatus`, and the reader does not read the body of the error. A failed connection gives the browser's error text as the `detail`. As the owner decided on 4 December 2026, the page's own abort of a request is never an error. The browser gives it the error text `net::ERR_ABORTED`. Examples are the abort of a stream after `[DONE]` and the abort of the response of `claim_and_finish`. The aborts of a stopped answer (rule 12) and at a reload are also examples. A failed conversation request ends its answer with no completion (rule 12). Its error line has the thread ID of the prompt line, and comes after the lines of the answer so far. The error line of a stop request has the thread ID of its `conversation_id`. The error line of the account request has no thread ID. Each failed upload request also gives an error line, as the owner decided on 4 December 2026. The upload requests are the reservation, the create request, each `PUT` and the claim. An upload error line has no thread ID. The error line of a `PUT` or a claim has the `fileId` of the upload. The `endpoint` of a `PUT` has the origin and the path of the upload address, on the storage host, and never its signed query. A failed upload request does not change the file-upload line (rule 5). Thus in the create flow, a `PUT` that fails still has its file-upload line, and its error line comes after it.
12. **Stops.** The page sends `POST /backend-api/stop_conversation`, with the `conversation_id`, when the employee stops an answer. If the latest answer of that thread is not complete, the app writes a `user-stopped` error line at the time of the stop request. Its `endpoint` is the stopped conversation request. If the answer is complete, the app writes nothing more. An answer ends with no completion in three cases: the conversation request ends with no `message_stream_complete` and no hand-off; the answer message gets `finish_details` with `"type": "interrupted"`; or the topic of a hand-off sends `done` with no `message_stream_complete`. Then the app writes the response line with the text so far and `complete: false`, at the time of the first text of the answer. If no answer message came, there is no response line. The page's own abort of a stream after `[DONE]` is not an end with no completion. When the employee reloads or closes the page during an answer, the response line has `complete: false`, and there is no error line. After a hand-off, a reload closes the WebSocket before the topic ends: item 10 writes the lines that the reader holds then.
13. **Gaps.** Each gap line has a reason and a message for people. The message names field names and URL paths only, never a value from the traffic.
    - `unknown-request`: a POST request to the AI product got a streamed response, but the reader does not know its address. This finds a conversation request that moved to a new address. For this, the tap gives the response event of each POST to the AI product, with no body. The reader knows `POST /backend-api/files/process_upload_stream`, which is not a prompt.
    - `unreadable-request`: the reader knows the address, but the body does not have the expected form.
    - `unreadable-response`: the reader read the request, but the answer stream does not have the expected form.
    - `capture-stopped`: see rule 14.

### Safety

14. **Never break the page.** The tap does its work after each event, so it never delays a request. If the debugger detaches, a CDP command fails or does not end in time, or the page crashes, the page continues. The app writes a `capture-stopped` gap line, and then attaches again. After a crash, it also loads the page again. When the app quits, the reader writes the prompt lines that it holds, with a `new:` thread ID.
15. **Window defaults.** Turn off DevTools in the view of the AI product, because DevTools ends the debugger session. Refuse all permission requests, except `clipboard-sanitized-write` from the AI product's origin, which the Copy button needs. Refuse new windows, and open their links in the default browser. Top-level navigations stay in the app only for the AI product and the sign-in hosts in `main.ts`. Use Electron's default user agent, which names Lucidio and its version. Do not hide that the app is Electron.
16. **The log file.** The product name of the app is "Lucidio". Thus the log file is `~/Library/Application Support/Lucidio/event-log.jsonl`. Create it with mode `0600`, so that only the employee's account can read it.
17. **Development settings.** Only when the app is not packaged, environment variables can set the AI product's address, the data folder and the event log file. Item 8 adds one to turn the capture off. Tests use a new data folder for each scenario.

## The four constraints

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | The feature file has fifteen scenarios. Seven are outlines with two examples each. CI runs each scenario that has no `@wip` tag: ten after item 7. The owner runs a checklist against chatgpt.com at the end (item 11). | [browser-capture.feature](../../../test/acceptance/browser-capture.feature) | `bun run test:acceptance`. Remove the `@wip` tag from a scenario when its work starts. |
| Observability | The event log is the signal. Error lines show failed requests. Gap lines show what the app knows that it missed. The spike is a local app with no service, so it has no service objective. The brief's build item 3 adds the first one: the share of prompts that the app records with no gap. | The [contract](../../../contracts/lucidio-app/capture-record.tsp) and the [log structure](../../spec/log-structure.md) | Each scenario checks the lines, except "The app opens the AI product", "The app keeps the sign-in state after a restart" and "The capture does not change what the AI product receives". Unit tests check the cases that no scenario covers. |
| Architecture | `capture/` has no input or output. It imports only its own files and the line types in `audit-log/`. The files in `capture/` itself do not import a product folder, for example `capture/chatgpt/`. `audit-log/` does not import the other parts or Electron, so its tests run in Node and Bun. Production code uses no development package except `electron`. | Four rules in [.dependency-cruiser.json](../../../.dependency-cruiser.json). The [component map](../../../src/lucidio-app/component.yaml) | `bun run boundaries`. When you add or change a rule, break it once with a temporary file, and make sure that the check finds it. |
| Interface | The event log line is the boundary that the project owns. Each release of the app gives customers its JSON Schema, `CaptureRecord.json`, as the log structure says. The spike has no release. `NetworkEvent` and `NetworkReader` stay inside the app, and the interface tests of `NetworkTap` check them. `NetworkReader.reads` names the bodies that the tap gives (rule 2). The fixtures are the contract for ChatGPT's traffic. | The [contract](../../../contracts/lucidio-app/capture-record.tsp) | `bun run contracts` compiles it to JSON Schema, with warnings as errors. The TypeScript types in `audit-log/capture-record.ts` are written by hand. An interface test writes one line of each type with `LocalFileEventLog`. It checks each line, and each example in the log structure, against the JSON Schema. |

## Tests and CI

| Level | Subject | How it runs |
|---|---|---|
| Acceptance | The scenarios | Playwright starts the app. The app uses the test site. |
| Interface | `NetworkTap` and `VendorWindow` | In Electron, with the test site. One test sends data before the tap calls `streamResourceContent`, and checks that the tap keeps it. One test checks that the tap gives the frames that the page receives on a WebSocket, and never the frames that it sends. Two tests check that the tap gives no request body and no response body that the reader did not name. |
| Interface | `LocalFileEventLog` | In Node and Bun, with a temporary file |
| Unit | `ChatGptReader` | In Node and Bun, with the fixtures in `test/fixtures/chatgpt/` |
| Unit | `EventLog` and `LaunchSettings` | In Node and Bun |

Node and Bun cannot run tests that use Electron. These tests are `*.electron-test.ts`. `bun run test:electron` runs them with `node:test` in Electron's main process.

CI runs `bun run check` on `ubuntu-latest` (Ubuntu 26.04 on 1 December 2026), under a virtual display (`xvfb-run`). Ubuntu 24.04 and later block the user namespaces that Electron's sandbox uses, so CI allows them with a `sysctl` setting. The shared step `.github/actions/prepare-linux-electron` does both. The app and the tests do not change for Linux. The live run (item 11) covers macOS.

A second workflow, `electron-linux.yml`, checks each Linux part by name: the virtual display, the sandbox setting, the Linux build of Electron, and the Electron tests and the scenarios with the sandbox on. It runs when a pull request changes the Linux setup, the packages, `shell/`, `audit-log/` or the tests. A person can also start it by hand.

## Work

Do one scenario at a time. The manager reviews the change after each item. `bun run check` must pass after each item, and the hello world starter must keep working.

| # | Work | Scenarios | Status |
|---|---|---|---|
| 0 | The first traffic sample | None | Done, 30 November 2026 |
| 0b | A sample of the account email and a web search | None | Done, 1 December 2026 |
| 1 | Electron, Playwright, `VendorWindow` with the window defaults, the test site, `bun run app`, and CI on Linux. Then the owner signs in to chatgpt.com in the app. | The app opens the AI product | Done. See the sign-in result below. |
| 2 | Use the persistent storage partition. | The app keeps the sign-in state after a restart | Done. See the restart result below. |
| 3 | `NetworkTap`, `ChatGptReader` and the event log, for prompt and response lines with the user, the thread ID, the time and `seq`. | A prompt and its answer are recorded as two linked lines | Done. The first live check found no response lines: see below. |
| 3b | Read the answer after a hand-off. The tap gives the frames that the page receives on a WebSocket to `ws.chatgpt.com`, and never the frames that the page sends. The reader joins the `encoded_item` of each stream item of the topic from the `stream_handoff`, with the items of the subscribe reply first, and reads them as the answer stream. The test site hands off as ChatGPT does. | A prompt and its answer are recorded as two linked lines | Done. The live check passed on 2 December 2026. |
| 4 | Read stopped answers. Write the response line of a stopped answer, with `complete: false`. Item 3 gives it a `seq` but does not write it. After a hand-off, a stopped answer ends with `finish_details` `interrupted` and no `message_stream_complete` (fixture `conversation-handoff-stopped`). | A stopped answer is recorded with a user-stopped error. A stop after the end of the answer is not an error. | Done |
| 5 | Read tool calls and tool responses (rule 9): `web.run`, and `container.exec` with its `execution_output` (fixtures `conversation-web-search` and `conversation-handoff-code-tool`). Write ChatGPT's markers in a readable form in response lines (rule 9). | A tool call and the tool response are recorded as separate lines | Done |
| 5b | Record subagents, with their full work. The sample of 2 December 2026 (fixtures README) showed what the browser gets. In the turn's stream, three hidden messages: the start and the end (`codex_sub_agent_activity`, with `agentPath` and `agentThreadId`) and a `wait` tool call. When the employee opens the subagent in the page, `GET /backend-api/flora/subagent/thread/turns` gives its status, its times and its final response, with `itemsView: "summary"` (fixture `subagent-thread-turns.response.json`). The page never gets the task of the subagent or its steps, so the app requests the full thread itself, by the exception to rule 1. First record the query of this request, and the values of `itemsView` that give the task and the steps. Write a tool-call line at the start and a tool-response line at the end, with the subagent's name and thread. Then write the subagent's task, steps and final response as lines in its thread, linked to the thread of the turn. The subagent's thread needs a new field: a contract change. If the app cannot get the full thread, it writes what the page got, and a gap line. | A subagent and its full work are recorded and linked to the turn that started it | |
| 5c | Record the scratch pad as `thinking` lines (rule 10). The owner approved the line type, with a `kind` of `note`, `thought` or `recap`: a contract change. Fixtures: `conversation-handoff-stopped`, `conversation-handoff-code-tool`, `conversation-web-search` and `conversation-web-search-results` have notes, thoughts and recaps. | The scratch pad of an answer is recorded | Done |
| 6 | Read uploads and attachments, in both upload flows (rule 5). `NetworkReader.reads` names the bodies that the reader reads (rule 2). The reader reads the `PUT` of an upload with no body, and the stop request with no response body. The test site uploads in both flows, from another origin, as chatgpt.com does. The upload sample of 4 December 2026 is below. | An attached file is recorded when it is uploaded. The files of a prompt are recorded in an attachment line. | Done. The live check passed on 4 December 2026: see below. |
| 7 | Write error lines for failed requests. Decide the lines of a failed upload request. In the create flow, the file-upload line is written when the `PUT` starts, so a `PUT` that fails later still has a line. | A failed request is recorded as an error line | Done. The owner decisions of 4 December 2026 are below. |
| 8 | Add the setting that turns the capture off. | The capture does not change what the AI product receives | |
| 9 | Write gap lines for requests and answers that the app cannot read, also for a hand-off whose topic never comes on a WebSocket. Give the reader the response event of each POST to the AI product. A redirect can send a request that the reader reads to an address that it does not read. Then end the request, so that the reader writes the prompt line that it holds. Write a gap line for an upload that the reader cannot read: a response with no file ID or upload address, or a file with no name or size. | A request that the app cannot read is recorded as a gap. An answer that the app cannot read is recorded as a gap. | |
| 10 | Start the capture again after a crash, a detach or a failed CDP command, with a `capture-stopped` gap line. Give each CDP command a time limit. At quit, write the lines that the reader holds: prompt lines, response lines, and the scratch-pad lines of a message that did not end. An upload with a `PUT` and no claim has no name, so it gives a gap line. | The capture starts again after the page crashes | |
| 11 | Do the live run, by hand. See below. | None | |

### Item 7: the four constraints

| Constraint | Decision | Check |
|---|---|---|
| Behavior | The scenario "A failed request is recorded as an error line" has no `@wip` tag. Its examples are `auth` and `network`. The test site can start the page in a conversation that exists. It can refuse a prompt with HTTP 401, or drop the connection after the start of the answer stream. Unit tests check each category, with its `httpStatus` or `detail`, the aborts that are not errors, the error line of each request that the reader reads, and the lines of a failed upload request. | `bun run test:acceptance`, `bun run test:node` and `bun run test:bun` |
| Observability | No change. The error line is the signal. | Each scenario checks the lines. |
| Architecture | No change to the rules. A new file in `capture/`, `RequestFailure`, changes an HTTP status or an error text of the browser into a category. It has no code for one AI product. `capture/chatgpt/` imports it. | `bun run boundaries` |
| Interface | The error line gets an optional `fileId`, for a failed `PUT` or claim: a contract change, as the owner decided (see below). For the conversation, stop and account requests, no change: the error line has `category`, `endpoint`, `httpStatus` and `detail`. | `bun run contracts`. The interface test of `LocalFileEventLog` writes an error line with a `fileId`, and checks the example error lines of the log structure. |

**Owner decisions of 4 December 2026:**

- **Failed upload requests (option A).** Each failed upload request gives one error line, with the categories of rule 11: the reservation, the create request, each `PUT` and the claim. The error line gets an optional `fileId`, for a `PUT` and a claim. The file-upload line does not change. The reader reads each `PUT`, also the later `PUT`s of a large file (rule 5). The `endpoint` of a failed `PUT` has the storage host, with no query. This changes the clean-log check of item 6 (see there).
- **Aborts.** The page's own abort of a request (`net::ERR_ABORTED`) never gives an error line. This covers the abort of a stream after `[DONE]`, the abort of the response of `claim_and_finish`, a stop (rule 12) and a reload.

### Item 6: the upload sample

On 4 December 2026, the owner attached files on chatgpt.com in the app, with a diagnostic hook that was not committed. It kept the method and the address of each upload request, with no query. It also kept the bodies of the requests to `/backend-api/files`, with the IDs, the names and the signed queries removed. It kept no file content. The hook and its output were deleted after the fixtures were written.

- **Both upload flows are in use.** One prompt had a text file in the reservation flow and a CSV file in the create flow. The fixtures README describes both flows, and the fixtures have their bodies, with fake IDs and names.
- **The order of the requests is not fixed.** A reservation came 3 or 6 seconds before its `PUT`. The `PUT` of one file came between the request and the response of the create request for the other file. The page aborted the responses of `claim_and_finish` and `process_upload_stream`.
- **A removed file is uploaded.** A file that the owner attached and then removed had its reservation, its `PUT` and its claim. No prompt named it.
- **The model reads the file with a tool.** The answer had three tool responses from `api_tool`. One had the text of the file (6,636 characters). The log records the text of each tool response (rule 9), so it can have the content of an uploaded file. The app itself never reads the `PUT`.

### Item 6: the live check

On 4 December 2026, the owner uploaded files on chatgpt.com in the app, with this code.

- **Two files in one prompt:** a text file (5,625 bytes) and a CSV file (1,206 bytes). The log had a file-upload line for each, with the name, the size, the media type and the file ID. Then it had the prompt line and the attachment line, with the same time, thread ID and message ID. The attachment line listed both files in order, and each file ID was the file ID of a file-upload line.
- **Different names:** the attachment line named the files `…(1).txt` and `…(1).csv`, because the account's file library already had files with these names from the upload sample. The file-upload lines had the names of the upload requests. The file ID links the lines, and the log structure now says so. The step of the scenario now links the files by file ID only.
- **`seq` at write time:** the reader wrote the CSV line first, at its `PUT`, and the text line later, at its claim, with an earlier time. Sorted by time and `seq`, the text line comes first. `seq` had no gap.
- **A removed file:** a text file (4,011 bytes) that the owner attached and then removed had a file-upload line. The next prompt had no attachment line.
- **A large file:** a PDF of 26,081,865 bytes gave one file-upload line, and its prompt had an attachment line. The log does not show how many `PUT`s the page sent.
- **Tool responses:** the `api_tool` responses had the text of the files: 6,636 characters for the text file, and 58,515 for the PDF. They also had ChatGPT's `filecite` marker, with private-use characters, because rule 9 then made markers readable only in response lines. The response lines had readable markers, for example `[filecite: turn0file0, L20-L30]`. On 4 December 2026, the owner decided that tool lines also get readable markers. Rule 9 now says this.
- **Clean log:** no token (`eyJ`, `Bearer`), no signed query (`sig=`), no address of the storage host, and the account email on each line. On 4 December 2026, the owner decided to change this check (rule 11). Since item 7, the error line of a failed `PUT` has the address of the storage host in its `endpoint`, with no query. A later check accepts this address in such an error line only. It never accepts a signed query.

### Item 3: the live check

On 2 December 2026, the owner sent four prompts to chatgpt.com in the app, with the model `gpt-6-pro`. Two were in new chats.

- **Correct:** each prompt had a prompt line with the text, the model and the account email. Both new chats got their conversation ID from the stream. Follow-up prompts had the thread ID of their chat. `seq` and the time were in order. The log had no token.
- **Wrong:** there was no response line. A diagnostic run, which was not committed, showed the cause. The conversation stream now ends with a `stream_handoff` event, and the page gets the answer from a WebSocket topic. Item 3b fixes this.
- **Not seen:** requests from a worker.

On 2 December 2026, after item 3b, the owner sent three prompts with `gpt-6-pro`: two in one new chat, and a web search in another new chat. The log had a prompt line and a complete response line for each prompt, with the same thread ID, the account email, and `seq` in time order. Each answer came after a hand-off. Each response line had the text of the answer. The web search answer also had a citation marker (item 5). The log had no token and no data of a WebSocket.

Later on 2 December 2026, a sample of a stopped story found a bug: ChatGPT sent most of the text of the longer answer in the short form `{"v": "text"}`, which repeats the path and the op of the event before it. The reader skipped it, and kept only 106 of the 1,186 characters. The reader now carries the path and the op, as the [fixtures README](../../../test/fixtures/chatgpt/README.md) says. The test site sends the short form too.

After the fix, the owner sent four more prompts: a 300-word story, "OK" in the same chat, a web search, and a prompt with an attached file. Each prompt had a prompt line and a complete response line. The story's response line had all of its 1,870 characters. The web search answer came in the conversation stream, with no hand-off, so both forms are in use. The samples also showed a new upload flow and code tool calls. The section "Samples of 2 December 2026" of the fixtures README describes them.

### Item 5c: the live check

On 2 December 2026, the owner sent a story prompt to chatgpt.com in the app, two times.

- **`gpt-6-2`:** this model shows no scratch pad. The log had a prompt line and a complete response line (4,013 characters), and no thinking line.
- **`gpt-6-pro` (2 m 56 s of work):** the log had the prompt line, a `note` ("I’ll use the writing skill to draft a 600-word story about a lighthouse keeper."), 11 `thought` lines, a `recap` ("Worked for 2m 56s") and the complete response line, in order of time and `seq`, with one thread ID.
- **`seq`:** it had no gap in the whole log.
- **Two forms of one step:** ChatGPT sends a step in progress and the finished step as two thoughts, for example "Refining lighthouse premise" and "Refined lighthouse premise". The log keeps both.
- **Clean log:** it had no token, no WebSocket data and no private-use characters. The app quit in 0.52 seconds.

### Item 5: the live check

On 2 December 2026, the owner sent a web search and a file summary to chatgpt.com in the app.

- **File summary:** two code tool calls to `python` (the tool's name this time, not `container.exec`), each with the code as the input and the result as the output, then the response line.
- **Web search:** the response line had readable citations, for example `[cite: turn167016search8, turn167016search11]`. The two `web.run` tool responses had no output, because ChatGPT now puts the search in their metadata, not in their text. A sample showed the queries in `search_model_queries` and 11 results in `search_result_groups`. The readable list of rule 9 fixes this (fixture `conversation-web-search-results.response.sse`).
- The log had no token, no WebSocket data and no private-use characters. The app quit in 0.38 seconds.
- **After the fix:** a second web search gave the query as the output of the first tool response, and 10 results as `[turn214247news0] Title — https://…` lines in the second. Both citations of the answer, `[cite: turn214247search8, turn214247search11]`, named results in the list. One result link had a query string: the log keeps links in text as they are, and the log structure now says so. The app quit in 0.33 seconds.

### Item 4: the live check

On 2 December 2026, the owner stopped three answers on chatgpt.com in the app.

- **During the scratch pad (two times, `gpt-6-pro`):** each stop gave a prompt line and a `user-stopped` error line, and no response line, because no answer had started. Item 5c records the scratch pad.
- **During the text of the answer (`gpt-6-2`):** the stop gave a prompt line, a response line with the text so far (882 characters) and `complete: false`, and a `user-stopped` error line, with the same thread ID. Sorted by time and `seq`, they were in this order. In the file, the error line came before the response line, because the reader writes the response line when the answer ends.
- **Quit:** after the three stops, the app quit in 0.43 seconds. The slow quit of the test site did not occur.
- The log had no token and no data of a WebSocket.

### Item 1: the sign-in result

On 1 December 2026, the owner signed in to chatgpt.com in the app, with "Continue with Google".

1. **Sign-in works with Electron's default user agent.** Google showed its sign-in page and its 2-Step Verification in the app, and did not refuse the embedded browser. Then OpenAI asked for the code of the owner's authenticator app, because the app is a new browser to OpenAI.
2. **The sign-in uses three hosts:** `auth.openai.com`, `accounts.google.com`, and `accounts.youtube.com`. Google goes to `accounts.youtube.com` after its 2-Step Verification. `main.ts` has these hosts.

### Item 2: the restart result

On 1 December 2026, the owner checked the persistent partition with chatgpt.com. After a sign-in, a quit with Cmd+Q, and a new start, the app still showed the owner signed in.

The first try showed the owner signed out after the restart. The partition was new then, because the earlier sign-ins were only in memory. The cause of that first result is not known. A quit that is not clean can be the cause: see the risks.

### Item 11: the live run

The owner does these steps on macOS. Start the app with `bun run app` and a new data folder. Do not use Playwright, because it changes what the page sees.

1. Sign in to chatgpt.com.
2. Send a prompt. Send a prompt that makes ChatGPT search the web, and one that makes it start a subagent. Attach a small file and a file larger than 20 MB, and send a prompt that uses them. Stop one answer. Copy one answer with the Copy button.
3. Check the event log:
   - Each prompt has a prompt line and a response line, with the same thread ID.
   - Each response line has the full text that the page shows.
   - The web search has a tool-call line and a tool-response line.
   - The subagent has the lines that item 5b decides.
   - Each file has exactly one file-upload line, and the prompt has an attachment line that lists the files.
   - The stopped answer has a response line that is not complete, and then a `user-stopped` error line.
   - Each line has the account email. Sorted by time and `seq`, the lines are in the order of the events.
   - There are no gap lines.
   - The log has no access token. Search it for `eyJ` and for `Bearer`.
   - The log has no signed query. Search it for `sig=`. The address of the storage host is only in the `endpoint` of the error line of a failed `PUT`.
4. Check that sign-in, prompts, uploads, answers and Copy operate as they do in Chrome, with no extra checks for bots. Quit the app after the stopped answer: it must quit in a few seconds.
5. Find out how the requests show a personal or a company workspace. If a header shows it, the line format needs a new field.
6. Write the result in this plan.

## Risks

| Risk | Action |
|---|---|
| Sign-in fails in Electron. Google can block its sign-in in embedded browsers. On 1 December 2026, Google sign-in worked in the app. | Phase 0 task 11 tests the sign-in method that the employees use. The launcher in the brief is the fallback. |
| A sign-in host is missing from the list. The app sends that step to the default browser, which has no sign-in state, and the sign-in fails. Each sign-in method has its own hosts, for example Microsoft, Apple or the company's single sign-on. | The app prints each blocked host in development. Add the hosts of each sign-in method. Later, the policy gives them. |
| The app is killed soon after the sign-in, before a clean quit. Chromium writes cookies to disk at a clean quit, or later on its own. | The employee signs in again. Item 2 showed that a clean quit keeps the sign-in. |
| Passkeys. Synced passkeys in the app need the relying party (OpenAI or the identity provider) to name the app in its `apple-app-site-association` file. They are not likely to do this for Lucidio. | Use an account with no passkey. Phase 0 task 11 tests the sign-in method that the employees use. |
| The tap asked for the response body of each request that the reader reads. When the page never reads that body, the app was slow to close: about 10 seconds in a test with the stop request. On chatgpt.com, the app quit in 0.43 seconds after three stops. | Item 6 reads only the request body of the stop, and of the claim of an upload. Item 10 gives each CDP command a time limit. The live run checks the quit again. |
| ChatGPT changes its upload flow. It used a new flow on 2 December 2026, and both flows on 4 December 2026. | A gap line shows an upload that the reader cannot read (item 9). The live run attaches files again. |
| `NetworkTap` handles the CDP events one at a time, in their order. If a CDP command never ends, the capture stops, and the events after it stay in memory. `Network.enable` already has a 5-second limit. | Item 10 gives each command a time limit. |
| CDP marks `streamResourceContent` experimental. A Chromium update can change it. | The interface test of `NetworkTap` checks it in Electron. Run it for each Electron update. |
| ChatGPT changes its requests. | Gap lines show it (rule 13). Later, the reading rules become signed data, as "Updates of the app" in the brief says. |
| ChatGPT moves the requests to a worker. The tap does not see them, and no gap shows it. | The live check of item 3 found no worker. The live run checks again. If it occurs, attach to workers with `Target.setAutoAttach`. |
| The page uses the other way that the hand-off offers, `resume_sse_endpoint`, instead of the WebSocket. The live check did not see it. | The live run of item 3b checks that response lines appear. If the page uses the endpoint, read it as an answer stream. |
| ChatGPT's bot checks refuse the app. | Only the `Network` domain, and no page scripts. The live run checks this, because Playwright changes what the page sees in CI. |
| The page gets only the start and the end of a subagent, and its final response when the employee opens it. The app's own request for the full thread can fail, change, or look unusual to ChatGPT. | The owner allowed the request (rule 1). Item 5b keeps it to one request for each subagent, and writes a gap line when it fails. The live run checks that ChatGPT accepts it. |
| The app's own request needs the page's sign-in. A mistake could write the token to the log or to a file. | The token stays in memory only. A test checks that no token reaches the log, as the tests of the tap do now. |
| A personal account and a company account with the same email look the same in the log. | The live run finds how the requests show the workspace. |
| Vendor terms | Phase 0 task 10. |

In the spike, the lines contain prompts, answers, tool outputs and the employee's email. They are in a local file on the owner's laptop, and hold only prompts written for the tests. Open decision 10 decides what lines contain later. The legal check in the brief covers the lines about each employee.

## Sources

- [Electron Debugger](https://www.electronjs.org/docs/latest/api/debugger): `sendCommand`, and the end of the session when DevTools opens.
- [Electron security](https://www.electronjs.org/docs/latest/tutorial/security): permission requests, navigation and new windows.
- [Electron app API](https://www.electronjs.org/docs/latest/api/app): `app.isPackaged` and `app.configureWebAuthn`.
- [CDP Network domain](https://chromedevtools.github.io/devtools-protocol/tot/Network): `streamResourceContent`, `getResponseBody` and the timestamps.

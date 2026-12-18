# Browser capture spike for the Lucidio app

Plan · 8 December 2026 · Version 19 · Items 0 to 11 done, items 5b and 6b included, with the fixes of the reviews of items 8 and 5b, and of the retro review of item 7. The live run (item 11) did not do step 5. Item 12 is done, with no live recording. Version 19 adds the finding about the late answer of `gpt-6-pro`: the reader is correct.

**Current guidance · 16 December 2026.** This plan records the original ChatGPT spike.
The dated results describe the build tested at the time. For a new run, see
[window and launch settings](#safety) and [recorder limits](#item-12-the-traffic-recorder).
Use only synthetic data for new recordings. The [multi-product plan](../multi-product/multi-product-and-claude-web-app.md#rules)
covers Claude and the shared browser.

## Goal

The Lucidio app opens ChatGPT in its own browser. It reads the network traffic, outside the page's code, and writes one line to a local event log for each event:

- a prompt that the employee sends, and the files that it uses,
- an answer,
- a tool call of the AI agent, and the tool response,
- a file that goes to ChatGPT,
- an error, or a gap in what the app could read.

ChatGPT operates as it does in Chrome.

## Scope

| Topic in the [product brief](../../../brief/product-brief.md) | The spike |
|---|---|
| Build order and Phase 0 | The spike starts the brief's build item 1 (the browser) and build item 3 (the browser checks). Both are in phase 1 of the brief, "Local Only". It starts during Phase 0, but it is product code, with the repository's tests and rules. Phase 0 task 11 (sign-in) can use the app. |
| Open decision 1 | The spike tests the first option: Lucidio ships the browser, with Electron. On 7 December 2026, the owner closed the decision: Electron on each operating system. |
| Observe mode | In the brief, the browser checks read the traffic and do not hold it until phase 3. The spike also only observes, with one exception: it requests the final response of a subagent (rule 1). It never delays a request. Only the first load of the AI product waits for the tap, for 5 seconds at most (rule 1). Phase 3 of the brief can put the check of a request in the path with the Chrome DevTools Protocol (CDP) `Fetch` domain. How to check an answer in the path is open, because `Fetch` at the response stage stops the stream. |

**Assumptions.** The product owner accepted these on 29 November 2026:

1. The spike uses a personal ChatGPT account. ChatGPT Enterprise can send different requests: Phase 0 finds out. Items 0 and 0b used the owner's own account, with the owner's agreement.
2. The owner does the manual steps on macOS. On 7 December 2026, the owner made macOS the first operating system (open decision 5).

**Not in the spike:** the employee's sign-in to Lucidio, the policy, the five checks, approval questions, and lines to OTEL. Also not in the spike: WRITER, ChatGPT's Work mode, the MCP proxy, the relay, the lock, an installer, signing, updates and Windows. Work after the spike adds the SHA-256 of each uploaded file. It needs a `webRequest` listener, which puts the app in the path of each upload.

## Where the facts are

Each fact has one home. This plan links to them and does not repeat them.

| Document | What it gives |
|---|---|
| [Log structure](../../../spec/log-structure.md) | Each line, for customers |
| [Contract](../../../../contracts/lucidio-app/capture-record.tsp) | Each field of each line. It is the source of the JSON Schema. |
| [Fixtures README](../../../../test/fixtures/chatgpt/README.md) | How ChatGPT's traffic looks, from the samples of items 0 and 0b |
| [Scenarios](../../../../test/acceptance/browser-capture.feature) | What the app must do |

More facts decided the rules below:

- ChatGPT's page sends its requests itself. No worker sends them. The live check of item 3 confirmed this on 2 December 2026.
- On 2 December 2026, ChatGPT sent the answer through a WebSocket, after a hand-off in the conversation stream. The [fixtures README](../../../../test/fixtures/chatgpt/README.md#the-answer-hand-off) describes it.
- When the page aborts a stream, CDP reports `loadingFailed`, and `Network.getResponseBody` has no data. `Network.streamResourceContent` gives all of the stream. A test on a local page with Chromium 158 showed this.
- For a file that the page uploads from a file input, CDP gives no body. The same test showed this.

## Design

### Parts

The [component map](../../../../src/lucidio-app/component.yaml) lists the current entry point and artifacts under `src/lucidio-app/`.

| Part | What it does |
|---|---|
| `shell/` | `main.ts` calls `AppStartup`. Each `AppWindow` holds a `ProductView` for each web product opened in that window. Each captured page has a `ProductSession` with its own `NetworkTap` and reader. Hidden pages keep capturing. |
| `capture/` | `ChatGptReader` and `ClaudeReader` turn network events into audit lines. All readers share one sequence counter per run. |
| `policy/` | `ObserveModePolicy` applies the current policy to each line before the app writes it. |
| `audit-log/` | All pages share one `BufferedEventLog`. `OtelSender` sends buffered lines when the policy provides an OTEL destination. |
| `traffic-record/` | In development, `TrafficRecorder` can replace the product reader for one page. The shell writes the recording to a separate local file. |

The original spike used one `VendorWindow` and a `LocalFileEventLog`. The historical checks below use those names.

### Stack

| Need | Choice | Why |
|---|---|---|
| App and browser | `electron` 45.5.0 (Chromium 156, Node 24) | It includes Chromium, and it uses TypeScript. Code in `src/lucidio-app/` runs on Electron's Node 24, not on the repository's Node 26. |
| Window | `BaseWindow` with a `WebContentsView` for each open product and a separate view for the optional [title menu](../multi-product/title-bar-agent-switcher.md) | Switching products keeps each page and draft open. |
| Sign-in state | `persist:chatgpt` and `persist:claude` | Windows share the sign-in for each product. Each product has its own storage, separate from the employee's usual browser. |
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

1. **Observe only.** Enable only the CDP domain `Network`. Do not enable `Runtime` or `Fetch`, and add no script to the page. `ProductView.load()` loads `about:blank` and waits for the first attempt to attach the debugger and enable `Network`. Then it loads the AI product and clears the history. Without the blank document, the product's first requests can precede `Network.enable`, as they did on Linux CI. If the command fails or takes more than 5 seconds, the app reports it and loads the product. On 2 and 4 December 2026 the owner allowed the app to request a ChatGPT subagent's final response (rule 18). The app sends only `GET /backend-api/flora/subagent/thread/turns`, once per subagent when the answer ends. It uses the page's sign-in headers in memory only. See the security review of item 5b.
2. **Bodies only when needed.** The reader names the requests that it reads, by method and URL. For each request, it names the bodies that it reads: the request body, the response body, both or none. It also names the WebSockets that it reads, by URL. The tap gets only these bodies. Thus the tap does not read sign-in pages or bot-check tokens, and it never reads the file in the `PUT` of an upload. Never read `GET /api/auth/session`, because its body has the session's access token. From `GET /backend-api/me`, keep only the email. To find an answer at an unknown address, the reader also names each other `POST` to the origin of the AI product, with no body (rule 13).
3. **Only what the reader needs.** A `NetworkEvent` has the request ID, the time, the method, the URL without its query, the content type, the HTTP status and the body. For a failed request, it also has the browser's error text. A `frame` event has the ID of the WebSocket, the time and the text of a frame that the page received. The tap drops all headers, so no header or cookie gets to a line. It never gives a frame that the page sends, because such a frame can carry the sign-in. For a redirect of a request that the reader reads, the tap gives the response with the 3xx status, and then the end of the request. The new address is a new request with the same request ID.
4. **Answers as they stream.** For each response that the reader reads, call `Network.streamResourceContent` at `Network.responseReceived`. Use the `bufferedData` that it returns, and then the data of each later `Network.dataReceived`. If the call fails because the response is already complete, use `Network.getResponseBody`. Do not ask for the body of an HTTP error, a status from 400 to 599: the reader ends the request when the status comes (rule 11). Do not wait for `loadingFinished`, because ChatGPT aborts each answer after `[DONE]`. When the stream has a `stream_handoff`, the rest of the answer comes on a WebSocket topic. The reader takes the stream items of that topic in their order: first the `catchups` of the subscribe reply, then the messages. It skips an item that it already has. It joins the `encoded_item` text of the items, and reads it as the rest of the answer stream. It ignores the other frames of the socket.
5. **Files from the upload requests.** ChatGPT has two upload flows, and it selects one for each file (fixtures README, "An attached file"). The reader reads these requests, and no other upload request:

   | Request | Bodies | What the reader keeps |
   |---|---|---|
   | `POST /backend-api/files/upload_reservations` (reservation flow) | Response | The file ID (`reservation_id`) and the origin and path of the `upload_url` |
   | `POST /backend-api/files/upload_reservations/<file ID>/claim_and_finish` (reservation flow) | Request | The name, the size and the media type. The file ID in the path, with its percent-encoding decoded, links them to the reservation. |
   | `POST /backend-api/files` (create flow) | Request and response | The name, the size and the media type, and then the file ID and the origin and path of the `upload_url` |
   | `PUT` to the origin and path of an `upload_url` that the reader has | None | The time |

   The media type is the `mime_type` of the body. When the `mime_type` is empty or absent, it is the `client_resolved_mime_type`. An `upload_url` must be an `http` or `https` address. The reader keeps no other upload address (rule 13).

   The page sends the `PUT` only after it has the `upload_url`, and the tap gives the events in the browser's order. Thus the reader reads the response of an upload request as its data comes, and does not wait for its end. The file-upload line has the time of the first `PUT`. A large file can use more than one `PUT` to the same path. The file-upload line has only the first, but the reader reads each `PUT`, because each one can fail (rule 11). Thus the reader keeps the origin and the path of each upload address until the app quits. The reader writes the line when it has the first `PUT`, the file ID, the name and the size: in the reservation flow, at the claim. The line takes its `seq` then, so an upload that never ends uses no `seq`. A file that the employee attaches and then removes has a file-upload line too, because ChatGPT got the file. The app never reads the content of the file.

   The conversation request names the files of the prompt in `messages[0].metadata.attachments`. The attachment line lists them in that order, each with its `name`, and with its `id` as the file ID. It has the thread ID, the message ID and the time of the prompt line, and the next `seq` after the prompt's. The reader writes it with the prompt line. A file with no name is not listed. If no file is left, or the prompt has no message ID, there is no attachment line.

### Writing the lines

6. **Time and order.** Each line has the time of the event in the browser, in UTC, with milliseconds. CDP gives a wall time in `Network.requestWillBeSent`, and a monotonic timestamp in each event. Change each timestamp to a wall time with the pair from `requestWillBeSent`. Data from `bufferedData` gets the time of `responseReceived`. A WebSocket frame gets its time from the pair in `Network.webSocketWillSendHandshakeRequest`. Give each line its `seq` when its event occurs, also when the reader holds the line before it writes it. Some lines are exceptions: they take their `seq` when the reader writes them. These are thinking lines (rule 10), file-upload lines (rule 5), the lines from the app's own request for a subagent (rule 18), the gap line of a hand-off topic that does not come (rule 13), and the error line of an answer stream that broke and that no resume continued (rule 12).
7. **Thread.** The thread ID is the conversation ID. For a new conversation, the answer stream gives the ID, so the reader holds the prompt line until the ID comes. If the request ends first, the thread ID is `new:` and the message ID of the prompt. A file-upload line has no thread ID.
8. **User.** The page sends `GET /backend-api/me` when a chat opens. The reader puts its `email` on each line. The value is `unknown` until the first email comes, and after an empty email. A response with no `email` field does not change the user.
9. **Tool calls and markup.** A tool call is an assistant message whose `recipient` is a tool, not `all`. The tool is the `recipient`. A tool response is a message whose author has `role: "tool"`. The tool is the author's `name`. Each such message gives one line, with the time when the message came, also when ChatGPT sends more than one response for one call. The `input` or the `output` is the text of the message: its `content.parts`, or its `content.text` for code and its output. It is absent when the text is empty. ChatGPT's web search sends no text: its tool messages have the search in their metadata. As the owner decided on 2 December 2026, the output is then a readable list: for `search_model_queries`, the queries, one for each line; for `search_result_groups`, one line for each result: its reference, its title and its address, for example `[turn627807news0] Snow in Paris — https://…`. The reference is `turn`, the `turn_index`, the `ref_type` and the `ref_index` of the result, the same form as the references of a `[cite: …]` marker. The messages with a recipient that ends in `ThreadItem.started`, `ThreadItem.completed` or `ThreadItem.wait` are subagent markers (rule 18), not tool calls. In the text of a response line, ChatGPT's markers become readable, as the owner decided on 2 December 2026: a marker is private-use characters around a kind and its references (`\ue200cite\ue202turn0search1\ue201`), and the app writes it as `[cite: turn0search1]`. As the owner decided on 4 December 2026, the `input` of a tool call and the `output` of a tool response get the same readable form. An example is `[filecite: turn0file0, L20-L30]` in the output of `api_tool`. Other markup, for example the `:::writing{…}` blocks, stays as ChatGPT sent it.
10. **Scratch pad.** The page shows a scratch pad while the model works, and the app writes it as `thinking` lines, as the owner approved on 2 December 2026. The scratch pad has three kinds of entry. A `note` is a message on the `commentary` channel to `all`, for example "I'll use the writing skill to draft the story." A `thought` is one summary of a `thoughts` message. A `recap` is a `reasoning_recap` message, for example "Worked for 27s". A message that the reader takes as a tool call or a tool response when the message comes is never an entry of the scratch pad, also when a later patch gives it to the assistant. Patches change a thought while the model works, so the line has the summary at the end of its message, and the time when the thought came. A scratch-pad message ends when the stream adds the next message, or when the answer ends. Its finished status is not its end, because ChatGPT can open a finished `thoughts` message again, and change or cut its thoughts. When the message ends, the reader checks the last author and the last metadata of the message. Its entries give lines only when the author is `assistant` and the message is not hidden (`is_visually_hidden_from_conversation`). A later patch can hide a message or show it again. A thinking line takes its `seq` when it is written, so a cut thought or a hidden entry uses no `seq`. Entries with empty text give no line. The app records only what the page shows, never hidden reasoning.
11. **Errors.** When a request that the reader reads fails, the app writes an error line, with the time of the failure and the `endpoint` of the request. The category is `auth` (HTTP 401 or 403), `rate-limit` (429), `server` (500 to 599), `other` (another status from 400 to 499) or `network` (the connection failed). An HTTP error fails the request when its status comes. The line has the `httpStatus`. The app does not read the body of the error: the tap does not ask the browser for it (rule 4). A failed connection gives the browser's error text as the `detail`. As the owner decided on 4 December 2026, the page's own abort of a request is never an error. The browser gives it the error text `net::ERR_ABORTED`. Examples are the abort of a stream after `[DONE]` and the abort of the response of `claim_and_finish`. The aborts of a stopped answer (rule 12) and at a reload are also examples. A failed conversation request ends its answer with no completion (rule 12). Its error line has the thread ID of the prompt line, and comes after the lines of the answer so far. A failed connection after the answer stream has `message_stream_complete`, or after a `stream_handoff` with a WebSocket topic that the reader follows, is not an error, as the retro review of item 7 decided (see there). The answer is complete, or it continues on the WebSocket topic, so the failure loses no part of it. A hand-off with no such topic gives a gap line (rule 13), and a later failure still gives its error line. A failed connection of an answer stream with neither can also lose no part of the answer, because the page can get the rest at the resume address. Then the reader holds the error line for 60 seconds, and writes it only if no resume continues the answer (rule 12, "Broken HTTP stream"). A try of the resume that fails before a stream of the resume continues the answer never gives an error line. When such a stream fails after it continued the answer, the answer waits again, and the error line of rule 12 can come ("A resume that breaks"). An answer that ends with `finish_details` of the type `interrupted` is not complete: a later failure gives the error line. The error line of a stop request has the thread ID of its `conversation_id`. The error line of the account request has no thread ID. Each failed upload request also gives an error line, as the owner decided on 4 December 2026. The upload requests are the reservation, the create request, each `PUT` and the claim. An upload error line has no thread ID. The error line of a `PUT` or a claim has the `fileId` of the upload. The `endpoint` of a `PUT` has the origin and the path of the upload address, on the storage host, and never its signed query. A failed upload request does not change the file-upload line (rule 5). Thus in the create flow, a `PUT` that fails still has its file-upload line, and its error line comes after it. A redirect is never an error (rule 13). A `POST` that the reader names only to find an answer at an unknown address never gives an error line.
12. **Stops.** When an employee stops a ChatGPT answer, the page sends `POST /backend-api/stop_conversation` with the `conversation_id`. If the latest answer in that thread is incomplete, the app writes a `user-stopped` error at the time of the stop request. Its `endpoint` identifies the conversation request. A stop after a complete answer adds no line.
    - **Partial answers.** If an answer message arrived, write its text so far with `complete: false` and the time of the first text in any of the three cases below. An abort after `[DONE]` alone does not indicate an incomplete answer.
      - The request ends with neither `message_stream_complete` nor a hand-off, and no resume continues the answer (see "Broken HTTP stream" below).
      - The answer has `finish_details` of type `interrupted`.
      - The topic sends `done` without `message_stream_complete`.
    - **Reload or close.** The expected result during an answer is a partial response with no error for the cancellation. The 16 December code review found a case to verify. Reloading after the first text on a WebSocket topic but before `done` can leave the text and its `seq` in memory until capture stops. Check the log before quitting.
    - **Broken HTTP stream.** The [16 December live run](../multi-product/multi-product-and-claude-web-app.md#an-answer-of-chatgpt-after-a-broken-stream) showed ChatGPT continuing an answer at `POST /backend-api/f/conversation/resume`. T34 reads it, with the owner's rules of 18 December 2026. The [samples of T33](../../../../test/fixtures/chatgpt/README.md#an-answer-after-a-broken-stream) show the traffic. The JSON body of the resume has the `conversation_id` and the `offset`: the count of the events of the answer stream that the page got. The response has the rest of the answer stream from that count.
      - **The wait.** The stream of a conversation request can fail after its response came, before `message_stream_complete`, and with no hand-off. When the reader knows the conversation ID, it then writes no line at the failure. It holds the lines of the answer and the error line for 60 seconds. As for a hand-off (rule 13), it checks this limit at each later event that it gets, so the capture needs no timer.
      - **A resume that continues the answer.** The reader joins a resume to the answer that waits when two facts agree. The `conversation_id` is the thread of the answer. The `offset` is the count of the events of the answer stream that the reader got: each event, also the `delta_encoding` event and each event with no `event:` line. The resume must get a response with a status from 200 to 299 and the content type `text/event-stream` in the 60 seconds. Then the reader reads its events as the rest of the same stream, with the same state: the last message, path and op. The count of the page has only whole events, so the resume sends an event that the break cut again, in full: the reader drops the part of that event that it got before the break. The answer gets one response line, with the time of its first text. The line is complete when the resume has `message_stream_complete`. The failure gives no error line. A gap line of the answer from an event of the resume has the `endpoint` of the resume, because its response has the event. Examples are an event of more than 4 MiB, a `stream_handoff` with no topic, and the topic of a hand-off in the resume that does not come (rule 13).
      - **No resume.** When no resume joins the answer in the 60 seconds, the reader writes the lines of a break with no resume: the response line with the text so far, which is not complete, and then the error line with the time of the failure. A stop of the capture writes these lines at once, and then the app requests no final response of a subagent, as at a cut-off. A break of a second answer of the same thread also writes them at once, because a resume names only the conversation.
      - **A resume that breaks.** The same rules apply when the stream of a resume fails. The answer waits again, and the next resume has the new count. If no resume continues the answer, the error line has the time and the `endpoint` of the resume that failed.
      - **Tries.** A try of the resume that fails before its stream continues the answer, or that gets a status that is not from 200 to 299, gives no line. This is also true when the tap could not get the request body of the try. A resume that the reader cannot join gives a gap line (rule 13). The resume address never gives an `unknown-request` gap line.
      - **A lost request body.** The reader cannot join a resume whose request body the tap could not get (rule 14). If its response has a status from 200 to 299, the reader writes one `not-available` gap line at the time of the response, with the message of the cause. The line has no thread ID, and it takes the place of the gap line of a resume that the reader cannot join. The answer that waits continues to wait.
      - **A stop.** A stop of the employee while the answer waits gives its `user-stopped` error line at once, as above. The lines of the break come at the end of the wait.
      - **A limit.** When each try fails, the page gets the end of the answer later, from a load of the conversation. The reader does not read that load. Such an answer keeps the lines of a break with no resume, and the [log structure](../../../spec/log-structure.md#limits-of-format-version-2) tells this limit.
13. **Gaps.** Each gap line has a reason and a message for people. The message is a fixed text. It names field names and URL paths only, never a value from the traffic. A gap line about a request has its `endpoint`. A failed request gives its error line (rule 11), never a gap line. Item 9 writes these gap lines:
    - **`unreadable-request`: a conversation request that the reader cannot read.** The body is missing or is not a JSON object, or it has no `messages`, no `messages[0].content.parts`, or no `conversation_id` and no `messages[0].id`. The line has the time of the request. Its thread ID is the `conversation_id`, if that is a text. The message names the first check that failed. The reader writes no prompt line, no attachment line and no line of the answer for this request. A failure of the request still gives its error line. These are not gaps: another `action`, a second message, or a part that is not a text, for example an image. The text of the prompt is the parts that are a text (fixtures README).
    - **`unknown-request`: an answer at an unknown address.** The reader names each other `POST` to the origin of the AI product, with no body (rule 2). The response of such a `POST` can have a status from 200 to 299 and the content type `text/event-stream`. Then the app writes the gap line at the time of the response, with no thread ID. `POST /backend-api/files/process_upload_stream` also streams, but it is not a prompt, so the reader does not name it. The reader reads the resume address (rule 12), so it does not name it here.
    - **`unreadable-response`: an answer that the reader cannot read.** The app writes at most one for each answer. It waits for the thread ID, as the other lines of the answer do (rule 7). Then the answer has no response line. If the text of the answer already has a `seq`, the gap line takes that `seq`, so that no `seq` is lost. The causes are these:
      - The response has a status from 200 to 299, but it is not `text/event-stream`. The line has the time of the response.
      - The `delta_encoding` event of the stream names an encoding other than `v1`. The line has the time of that event. After it, the reader reads only the conversation ID from the stream. The data of an event with another name is not an encoding.
      - The answer ends, but the stream had no answer message, no tool message and no subagent marker. The line has the time of the end. As the owner decided on 5 December 2026, an answer message with no text is not a gap: it gives a complete response line with an empty text.
      - A `stream_handoff` has no option of the type `subscribe_ws_topic`, or that option has no text `topic_id`. The line has the time of the hand-off.
      - No stream item that the reader can read and no `done` came on the topic of a hand-off in 60 seconds, as the owner decided on 5 December 2026. The reader can read a stream item that has a `stream_item_id` and an `encoded_item`. The reader checks the limit at each later event that it gets, so the capture needs no timer. The line has the time of the hand-off, and takes its `seq` when the reader writes it. If the topic comes later, the reader still reads it. When the app quits, item 10 writes a gap line that is still due. A closed WebSocket alone is not a gap, because the page can subscribe again.
      - The conversation request gets a redirect. The line has the time of the redirect.

      These are not gaps: an event that the reader cannot read in a stream that it can read, an answer with only tool messages or subagents, a stop, an abort and a reload.
    - **`unreadable-response`: a resume that the reader cannot join** (rule 12, "Broken HTTP stream"). The response of a request to the resume address has a status from 200 to 299. Its `conversation_id` and its `offset` do not name an answer that waits, or the response is not an event stream. Then the reader reads no event of the response. It writes one `unreadable-response` gap line at the time of the response, with the thread ID of the `conversation_id`. The message tells which of the two causes applies. This gap line does not take the place of the response line of an answer, and it takes a `seq` of its own. An answer of that thread that waits for a resume then gets the lines of a break with no resume, at once.
    - **Uploads.** These gap lines have no thread ID. As the owner decided on 5 December 2026, they have the `fileId` when the reader knows it. They give no file-upload line.
      - A reservation or a create response with a status from 200 to 299 can have no text `reservation_id` or `file_id`. It can also have no `upload_url` that is an `http` or `https` address. Then the app writes `unreadable-response` at the end of the response.
      - A create or claim body can have no text `file_name`, or no `file_size` that is a whole number from 0. Then the app writes `unreadable-request` at the time of the request.
    - **Redirects.** A redirect is a response with the status 301, 302, 303, 307 or 308. It ends a request that the reader reads, at the time of the redirect. Then the reader writes the prompt line that it holds. A redirect is never an error. The new address is a new request. Another status from 300 to 399, for example 304, is a usual response.
    - `capture-stopped`: see rule 14.
    - `not-available`: the AI product does not give the data to the browser, or the app could not ask for it or get it from the browser. A body that the tap cannot get gives this gap line, with a message that names the cause (rule 14). For a subagent, see rule 18.

### Safety

14. **Never break the page.** The tap does its work after each event, so it never delays a request. Each CDP command of the tap has a time limit of 5 seconds. In each case below, the page continues.
    - **A body is lost.** The tap cannot get one body. It gives the reader a `lost` event with one of four causes, and each cause has one fixed message of the gap line:
      - `timeout`: a command for the body does not end in time. The message is "The browser did not give the request body in 5 seconds." or "The browser did not give the response body in 5 seconds."
      - `browser`: the browser refuses the command, or its result has no body. The message is "The browser did not give the request body." or "The browser did not give the response body."
      - `encoding`: a request body that the reader reads as bytes has a content encoding that the tap cannot remove, or gzip that is not correct. The message is "The request body has a content encoding that the app cannot read."
      - `size`: such a request body is larger than 16 MiB with gzip removed. The message is "The request body is larger than 16 MiB."

      For a response body, the tap first asks for the stream. If the browser refuses the stream, or the stream command does not end in time, the tap asks for all of the body with `Network.getResponseBody` (rule 4). If that command also does not give the body, the cause is `timeout` when one of the two commands did not end in time, and `browser` in the other cases. A request body of zero bytes is not lost. The tap tells the reader, and continues with the other requests. When the capture stops while the command waits, the body is not lost: see the next case. The reader writes a `not-available` gap line for that request, with its `endpoint`, in the place of the lines that it cannot write. For a lost request body, these are the prompt line and the response line, as for `unreadable-request`. For a lost response body, this is the response line, as for `unreadable-response`, and the gap line has the thread of the prompt. A lost request body of a resume of ChatGPT gives its gap line only at a response with a status from 200 to 299 (rule 12, "Broken HTTP stream").
    - **The capture stops.** The page crashes, the debugger detaches, or `Network.enable` fails or does not end in time. The reader writes the lines that it holds (see "A stop" below), and then one `capture-stopped` gap line. Its time is from the clock of the app, because no browser event has it. Its message names the cause. At the stop, the tap stops at once to wait for each body command that has no result yet. Until the stop has its turn in the queue of the tap, the tap sends no new body command, because each request of the events before the stop ends at the stop. For such a body, the tap gives no `lost` event, and forgets the request, so the `capture-stopped` gap line covers it. A request that waits for its request body gets no event. A response whose body the tap does not get gives no data. Thus an answer whose stream gave no answer message gets no response line. Then the app attaches again, and enables the domain. After a detach or a failed enable, the page does not load again, so its WebSockets stay open. ChatGPT sends each later answer after a hand-off on such a WebSocket. The new `Network.enable` does not tell the tap about a WebSocket that is already open, but the browser gives its later frames with the same ID. Thus, at these stops, the tap keeps the WebSockets that it reads, with their clocks, and reads their frames again when the domain is on again. The frames that came while the domain was off are lost, and the `capture-stopped` gap line covers them. At a crash, the page loses its WebSockets, so the tap forgets them. After a crash, it first loads an empty page, enables the domain, and then loads the address that the page had at the crash, or the start page if that address is not on the host of the AI product. If that load stops before the page shows it, and the page still shows the empty page with no load, the app loads the address again, up to three loads in all. The first load at the start of the app does the same. If the attach or the enable fails, the app tries again after 1 second and after 5 seconds. After three failures, it writes a console error, and tries again only when the page loads again. While it waits, no timer runs. A crash, a detach or a load of the page starts a new series of tries. A try of an earlier series changes nothing when it ends: it gives no stop, no new try, and does not change the state of the capture.
    - **The app quits.** The tap waits for each body command that has no result yet, up to its time limit, so that the reader gets the data that the page has. The reader writes the lines that it holds, with no `capture-stopped` gap line. A detach because the page closes is part of the quit. Then the app closes the event log. A line that comes later, for example the final response of a subagent, is lost, with a console error.
    - **A stop.** At a stop, no more events come for the open requests. The reader ignores the later messages of the open WebSocket topics, also when they come on a WebSocket that the page kept open. The reader first writes each gap of a hand-off topic that is due (rule 13). Then it ends each open answer as cut off. It writes the lines that wait: the prompt and attachment lines, with a `new:` thread ID if the conversation ID did not come, the response line with the text so far, which is not complete, and the tool, thinking and subagent lines. A cut-off answer gets no gap line for "no content", and the app sends no request for the final response of a subagent. A reservation upload with a `PUT` and no claim gets a `capture-stopped` gap line with its `fileId`, because the app does not know the file name. Then the reader forgets each open request, topic and upload. Each `seq` that a held line took is written, so the `seq` values stay 1 to n.
15. **Window defaults.** Product pages use Electron's default user agent. DevTools are off. The only permission is `clipboard-sanitized-write` for the product origin, for the Copy button.
    - A product page can navigate to the product host or its declared sign-in hosts. Both [ChatGPT](../../../../src/lucidio-app/capture/chatgpt/chatgpt-product.ts) and [Claude](../../../../src/lucidio-app/capture/claude/claude-product.ts) list `accounts.google.com` and `accounts.youtube.com`. ChatGPT also lists `auth.openai.com`.
    - A product page can open a new window only for an HTTP or HTTPS address on a declared sign-in host. Other HTTP or HTTPS links that the page tries to open in a new window go to the default browser.
    - A sign-in window shares the product's storage. It has no title menu, debugger or capture. It blocks navigation and redirects outside the sign-in hosts without sending those addresses to the browser. It sends new HTTP or HTTPS window requests to the default browser. See [rule 13](../multi-product/multi-product-and-claude-web-app.md#rules).
16. **The event log.** The [send buffer](../../../spec/log-structure.md#the-files) is the `event-log/` folder under the app's data folder. On macOS, the packaged app uses `~/Library/Application Support/Lucidio/`. Development uses `~/Library/Application Support/Lucidio Development/` by default. The single `event-log.jsonl` file belonged to the original spike.
17. **Development settings.** [LaunchSettings](../../../../src/lucidio-app/shell/launch-settings.ts) reads these settings only in development. Invalid values stop startup with exit code 1. The packaged app offers ChatGPT Web and then Claude Web, uses a normal window and runs capture without traffic recording. Both builds skip disabled Mac apps.
    - With `LUCIDIO_PRODUCTS` unset or empty, `bun run app` offers `chatgpt-webapp` followed by `claude-webapp`. A comma-separated list replaces that order. The window loads only the last selected product if available, otherwise the first. One product keeps the native title. Two enable the title menu.
    - For a local test site, set the matching `LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP` or `LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP` to its HTTP or HTTPS URL. A nonempty `LUCIDIO_PRODUCT_URL` now stops startup. The product ID determines the reader and recording rules even when the address changes.
    - `LUCIDIO_DATA_DIR` sets the data folder. `LUCIDIO_EVENT_LOG` sets the event log **folder**. Use a fresh data folder for each test. `LUCIDIO_WINDOW=background` avoids taking focus and showing a macOS Dock icon.
    - Capture is on by default. With `LUCIDIO_CAPTURE=off` and traffic recording off, the app opens the page without a debugger, app-initiated requests or an event log.
    - [Traffic recording](#item-12-the-traffic-recorder) requires capture and exactly one product. Set `LUCIDIO_TRAFFIC_RECORD` to a private folder and set `LUCIDIO_PRODUCTS` to the single product ID. The optional `LUCIDIO_PLACEHOLDER_KEY` takes 64 hex digits and requires recording. It lets the [test relay](../../phase0/test-relay/phase0-task-6-test-relay.md) use the same placeholders.

    See the [launch instructions](../../../../README.md#run-the-lucidio-app) for all settings, including policy and OTEL overrides.

### Subagents

18. **Subagents.** The model can start subagents while it answers, also more than one at the same time. The page gets only the start and the end of each subagent in the turn's stream. It gets the final response of a subagent only when the employee opens the subagent. ChatGPT never gives the task or the steps of a subagent to the browser (the sample of item 5b, below). The owner decided on 4 December 2026 that the app requests the final response itself (rule 1). For each subagent, the app writes these lines:

    | Line | Thread | When | What it has |
    |---|---|---|---|
    | `tool-call` | The turn's | The `SubAgentActivityThreadItem.started` message, at its time | `tool: "subagent"`, `subagent` (the `agentPath`) and `subagentThreadId` (the `agentThreadId`) |
    | `gap` | The subagent's | Right after the tool-call line, with its time and the next `seq` | `reason: "not-available"`, `parentThreadId`, and a message that says that ChatGPT does not give the task and the steps of a subagent |
    | `tool-response` | The turn's | The `SubAgentActivityThreadItem.completed` message, at its time | The same fields as the tool-call line. No `output`: the final response has its own line. |
    | `response` | The subagent's | When the app's own request ends | `parentThreadId`, the final response as the `text`, and `complete: true` when the turn of the subagent has the status `completed` |

    - **The own request.** When the answer of the turn ends (rule 12), the app sends one request for each subagent that the stream names. A start marker or an end marker names a subagent. The request has the form of the page's request: `GET /backend-api/flora/subagent/thread/turns?conversationId=<the turn's thread>&threadId=<agentThreadId>&limit=1`. The reader reads it through the port `ProductRequests` (see Architecture in item 5b). The final response is the `text` of the last item of `data[0].items` with `type: "agentMessage"` and `phase: "final_answer"`. If no item has that phase, it is the text of the last `agentMessage`, as the page does. The text gets ChatGPT's markers in a readable form (rule 9).
    - **Times.** The response line has the time of the end marker, or the end of the answer when no end marker came. It takes its `seq` when the reader writes it. The lines in the turn's thread, and the gap line, wait for the thread ID as the other lines of the answer do (rule 7).
    - **Failures.** A failed own request gives an error line in the subagent's thread, with `parentThreadId` and the categories of rule 11. The time is when the request failed. The `endpoint` is `GET` and the origin and the path of the request, with no query. A response with no `data[0]` or no `agentMessage` gives an `unreadable-response` gap line in the subagent's thread. A status that is not from 200 to 299 or from 400 to 599 gives an `unreadable-response` gap line with another message. A failed connection always gives a `network` error line. The app sends no request when it has no sign-in of the page, or does not know the turn's thread. Then it writes a `not-available` gap line in the subagent's thread.
    - **Markers that the app cannot read.** A message to a recipient that ends in `SubAgentActivityThreadItem.started` or `SubAgentActivityThreadItem.completed` is a marker. Other messages that rule 9 does not read as tool calls, for example `CollabAgentToolCallThreadItem.wait`, give no line. The app cannot read a marker when its `codex_sub_agent_activity` has no `agentPath` or no `agentThreadId`, or has another `kind` than the recipient. Then the app writes an `unreadable-response` gap line in the turn's thread, at the time of the marker. The app writes no other line for it, and sends no request. The answer still gets its other lines. The app reads the marker only in the message that the event adds, not in a later change of its metadata.
    - **Limits.** The app sends one request per `agentThreadId` in each answer. It sends none for a cut-off answer (item 10). Each ChatGPT page has its own [request queue](../../../../src/lucidio-app/shell/product-session.ts). At most **two app-initiated requests per page** run at once. Two windows with ChatGPT can therefore run four. The app does not read the page's own request when an employee opens a subagent.

## The four constraints

The following constraints, tests and dated results describe the original spike.
For the current shell and capture checks, see the [component map](../../../../src/lucidio-app/component.yaml)
and the [multi-product plan](../multi-product/multi-product-and-claude-web-app.md#the-four-constraints).

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | The feature file has nineteen scenarios. Nine are outlines with two examples each. CI runs each scenario that has no `@wip` tag: fifteen after item 9, seventeen after item 10, eighteen after the fix for the open WebSocket after a detach, and nineteen after item 12. The owner runs a checklist against chatgpt.com at the end (item 11). | [browser-capture.feature](../../../../test/acceptance/browser-capture.feature) | `bun run test:acceptance`. Remove the `@wip` tag from a scenario when its work starts. |
| Observability | The event log is the signal. Error lines show failed requests. Gap lines show what the app knows that it missed. The spike is a local app with no service, so it has no service objective. The brief's build item 3 adds the first one: the share of prompts that the app records with no gap. | The [contract](../../../../contracts/lucidio-app/capture-record.tsp) and the [log structure](../../../spec/log-structure.md) | Each scenario checks the lines, except "The app opens the AI product", "The app keeps the sign-in state after a restart" and "The capture does not change what the AI product receives". Unit tests check the cases that no scenario covers. |
| Architecture | `capture/` has no input or output. It imports only its own files and the line types in `audit-log/`. Its own request to the AI product goes through the port `ProductRequests`, which `shell/` gives (rule 18). The files in `capture/` itself do not import a product folder, for example `capture/chatgpt/`. `audit-log/` does not import the other parts or Electron, so its tests run in Node and Bun. Production code uses no development package except `electron`. The traffic recorder of item 12 is in `traffic-record/`. It has no input or output, and imports only its own files and the network events. `audit-log/` does not import it. | Five rules in [.dependency-cruiser.json](../../../../.dependency-cruiser.json). The [component map](../../../../src/lucidio-app/component.yaml) | `bun run boundaries`. When you add or change a rule, break it once with a temporary file, and make sure that the check finds it. |
| Interface | The event log line is the boundary that the project owns. Each release of the app gives customers its JSON Schema, `CaptureRecord.json`, as the log structure says. The spike has no release. `NetworkEvent`, `NetworkReader` and `ProductRequests` stay inside the app. The interface tests of `NetworkTap` and `SignedInRequests` check them. `NetworkReader.reads` names the bodies that the tap gives (rule 2). The fixtures are the contract for ChatGPT's traffic. | The [contract](../../../../contracts/lucidio-app/capture-record.tsp) | `bun run contracts` compiles it to JSON Schema, with warnings as errors. The TypeScript types in `audit-log/capture-record.ts` are written by hand. An interface test writes one line of each type with `LocalFileEventLog`. It checks each line, and each example in the log structure, against the JSON Schema. |

## Tests and CI

| Level | Subject | How it runs |
|---|---|---|
| Acceptance | The scenarios | Playwright starts the app. The app uses the test site. |
| Interface | `NetworkTap` and `VendorWindow` | In Electron, with the test site. One test sends data before the tap calls `streamResourceContent`, and checks that the tap keeps it. One test checks that the tap gives the frames that the page receives on a WebSocket, and never the frames that it sends. Two tests check that the tap gives no request body and no response body that the reader did not name. One test checks that the tap asks for no body of an HTTP error. |
| Interface | `SignedInRequests` | In Electron, with two local servers: the AI product and another host. The tests check each control of the security review of item 5b. |
| Interface | `LocalFileEventLog` | In Node and Bun, with a temporary file |
| Interface | `TrafficFile` (item 12) | In Node and Bun, with a temporary folder |
| Unit | `ChatGptReader` and `RequestFailure` | In Node and Bun, with the fixtures in `test/fixtures/chatgpt/` |
| Unit | `EventLog` and `LaunchSettings` | In Node and Bun |
| Unit | `TrafficRecorder` and `Redaction` (item 12) | In Node and Bun, with network events and the fixtures in `test/fixtures/chatgpt/` |
| Unit | The test code that keeps and compares the requests of the test site (item 8) | In Node and Bun. The test of the list of requests uses a local HTTP server. |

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
| 5b | Record subagents (rule 18). The sample of 4 December 2026 is below: ChatGPT gives only the final response of a subagent, and only with the page's sign-in. The owner decided that the app requests it, with the page's sign-in in memory only. The app writes a gap line for the task and the steps. The line contract gets the fields `subagent`, `subagentThreadId` and `parentThreadId`, and the gap reason `not-available`. The four constraints and the security review are below. | A subagent and its final response are recorded and linked to the turn that started it. A subagent whose final response the app cannot get is recorded with an error line. | Done. The live check passed on 5 December 2026. The fixes of the review of 6 December 2026 are done: see below. |
| 5c | Record the scratch pad as `thinking` lines (rule 10). The owner approved the line type, with a `kind` of `note`, `thought` or `recap`: a contract change. Fixtures: `conversation-handoff-stopped`, `conversation-handoff-code-tool`, `conversation-web-search` and `conversation-web-search-results` have notes, thoughts and recaps. | The scratch pad of an answer is recorded | Done |
| 6 | Read uploads and attachments, in both upload flows (rule 5). `NetworkReader.reads` names the bodies that the reader reads (rule 2). The reader reads the `PUT` of an upload with no body, and the stop request with no response body. The test site uploads in both flows, from another origin, as chatgpt.com does. The upload sample of 4 December 2026 is below. | An attached file is recorded when it is uploaded. The files of a prompt are recorded in an attachment line. | Done. The live check passed on 4 December 2026: see below. |
| 6b | Fix the findings of the retro review of item 6 that still apply after item 9. The findings, the decisions and the four constraints are below. | An attached file is recorded when it is uploaded | Done. See the result below. The live run (item 11) checks a prompt with an image. |
| 7 | Write error lines for failed requests. Decide the lines of a failed upload request. In the create flow, the file-upload line is written when the `PUT` starts, so a `PUT` that fails later still has a line. | A failed request is recorded as an error line | Done. The owner decisions of 4 December 2026 and the retro review of 6 December 2026 are below. |
| 8 | Add the development setting `LUCIDIO_CAPTURE=off`, which turns the capture off (rule 17). The test site keeps the requests that it receives, so that a scenario can compare them. The four constraints are below. | The capture does not change what the AI product receives | Done. See the result below. |
| 9 | Write gap lines for requests and answers that the app cannot read, also for a hand-off whose topic never comes on a WebSocket. Give the reader the response event of each POST to the AI product. A redirect can send a request that the reader reads to an address that it does not read. Then end the request, so that the reader writes the prompt line that it holds. Write a gap line for an upload that the reader cannot read: a response with no file ID or upload address, or a file with no name or size. Rule 13 gives the exact cases. The owner decisions of 5 December 2026, the four constraints and the result are below. | A request that the app cannot read is recorded as a gap. An answer that the app cannot read is recorded as a gap. | Done. See the result below. |
| 10 | Stop and start the capture again after a crash, a detach or a failed `Network.enable`, with a `capture-stopped` gap line (rule 14). Give each CDP command a time limit of 5 seconds, and write a `not-available` gap line for a body that is lost. At a stop and at quit, write the lines that the reader holds. The owner decisions of 5 December 2026 and the four constraints are below. | The capture starts again after the page crashes; An answer that has not ended is recorded when the employee quits; The capture starts again after the debugger detaches, and reads the answers on the open WebSocket | Done. See the result below. |
| 11 | Do the live run, by hand. See below. | None | Done on 6 December 2026, except step 5: the account had no company workspace. See the result below. |
| 12 | The traffic recorder: a test build of the app records the browser traffic for Phase 0 tasks 14 and 15, with the rules of the brief. See below. | The test build records the traffic with no token and no ID | Done on 6 December 2026. The owner accepted the decisions. See the result below. The recordings of tasks 14 and 15 wait for a test workspace. |

### Item 12: the traffic recorder

Phase 0 tasks 14 and 15 use a development build to study connectors and skills.
Item 0 used a Chrome HAR file. The owner approved the recorder on 6 December
2026. The procedure below includes the later changes for multiple products.

**Use only synthetic test data.** Keep traffic files private and outside the
repository. These risks concern the local traffic file. The normal audit log
uses a separate path. The redaction has limits today: step 4 names them.

**Use only local test sites until the owner's check passes.** Use synthetic
accounts, prompts, files and links on these sites. The
[recording precautions](../multi-product/multi-product-and-claude-web-app.md#recording-precautions)
ask for the same check. It tests the two fixes of the review of 16 December 2026 (see the history
after step 7):

- **The recording.** The owner records a synthetic Claude prompt with an inline
  file. The prompt text also has a separate HTTPS link, with test query values
  and a fragment.
- **The file.** In the `PerformAction` request line, field `2.15.4` has only a
  byte count.
- **The link.** No saved reading shows the test query values or the fragment
  of the link.

Keep existing recordings on the owner's laptop. Never copy them into fixtures,
reports or tickets.

1. **Start one product.** Set `LUCIDIO_PRODUCTS=chatgpt-webapp` or
   `LUCIDIO_PRODUCTS=claude-webapp` and the matching test URL (rule 17).
   Set `LUCIDIO_TRAFFIC_RECORD` to a private folder. Keep capture on. If you
   request a recording with two products or with `LUCIDIO_CAPTURE=off`, the
   app exits with code 1. An empty or unset `LUCIDIO_TRAFFIC_RECORD` turns
   recording off.
   The packaged app ignores all these settings.
2. **Check the output.** The shell creates one `traffic-<start time>.jsonl`
   file per start with mode `0600`. It creates missing folders with mode `0700`.
   The recorder replaces the reader and event log. There is no OTEL export,
   subagent lookup, title menu or New Window command. Sign-in windows stay
   outside the recording.
3. **Check what the recorder includes.** The selected product declares the
   paths and sign-in hosts in its [`WebProduct`](../../../../src/lucidio-app/capture/web-product.ts).
   Never point ChatGPT's address at Claude to record
   Claude. That would apply ChatGPT's broader rules.
   - **Hosts.** The product host with its port and its subdomains are eligible
     for bodies. Sign-in hosts produce no lines. Other hosts produce request
     and response metadata only. The tap excludes headers, cookies, outgoing
     WebSocket frames and HTTP error response bodies (400–599).
   - **ChatGPT.** The recorder reads both bodies except for `/api/auth/session`
     (neither body) and static files such as `.js` and `.png` (request only).
     It keeps JSON, `+json`, event streams and plain text as text. Other
     response media types give only a byte count. Incoming WebSocket text
     frames can include their contents.
   - **Claude.** The recorder reads only the request or response bodies
     listed in [Claude's recording rules](../../../../src/lucidio-app/capture/claude/claude-product.ts).
     It excludes the account response and keeps only the response of the
     upload endpoint. Incoming WebSocket text frames give only a byte count.
     On protobuf paths, `application/proto` gives one tree. Event streams and
     `application/connect+proto` responses give an ordered list, one entry per
     event or frame. Unreadable entries retain their size and reason. See
     [rule 15](../multi-product/multi-product-and-claude-web-app.md#rules).
   - **Size.** The recorder cuts redacted text at 1 MiB. It stops a protobuf
     list before the first entry that would exceed 1 MiB of JSON. Both cuts
     set `truncated: true`. A single tree over 1 MiB gives only `bytes` and
     `unread`. The recorder keeps no part of a text body, a text frame or a
     protobuf message of more than 4 MiB (tickets ER25 and ER28).
4. **Recognized values.** The table shows the substitutions. The recorder
   keeps the mapping in memory and gives the same value the same placeholder
   within one file. Some values stay: see the limits of today after the table.

   | Value | Placeholder |
   |---|---|
   | A JSON string whose key contains `token`, `secret`, `password`, `authorization`, `cookie`, `credential` or `signature`, or `api`, `access` or `private` with `key`, also with `_` or `-` between them, as in `x-api-key`. In capital letters or not. | `<secret-1>` |
   | A JSON web token: `eyJ`, and two dots | `<jwt-1>` |
   | The value after `Bearer `, of 8 characters or more | `<secret-1>` |
   | The query and the fragment of an `http`, `https`, `ws` or `wss` address in a body or a frame | `?<query>` in the place of the query. The fragment is removed. |
   | An email address | `<email-1>` |
   | A UUID | `<uuid-1>` |
   | The random part of an ID with a prefix: 16 or more letters and digits after a prefix and `_` or `-`, for example `file_…` or `g-…` | `file_<id-1>`: the prefix stays |
   | 16 or more hex digits | `<hex-1>` |
   | Another string of 32 or more letters, digits, `+`, `/`, `_` or `-`, with at least one letter and one digit | `<secret-1>` |

   The rules apply to the bodies, the frames and the path of each address. They also apply to the JSON form of a value, for example an address with `\/`.

   **The limits of today.** These values stay in a recording:

   - **An address with no origin.** For example, `/path?sig=…#part` keeps its query and its fragment. Only the rules of the IDs, the hex digits and the long strings apply to it.
   - **Short values.** A short value of another key, for example `x-auth`, stays. A value after `Bearer ` with fewer than 8 characters stays.
   - **Names.** The rules cannot find a name, a phone number or a postal address in a text.
   - **Escapes.** After an escaped backslash, as in `C:\\bob@example.com`, the rules cannot know if `\b` is an escape. They read `b`, `f`, `n`, `r` or `t`, or `u` and four hex digits, as the end of an escape, and check the value from the next character. For example, this address becomes `C:\\b<email-1>`, and a UUID that starts with `f` stays.

   The size limits of step 3 also apply. A recording can have only a part of a large body, or no part of a body of more than 4 MiB. Thus the rule of the brief stays: test accounts, test prompts and test files only.
5. **The lines.** The file has one JSON object for each line, in the order of the events. `id` is the browser's ID of the request or of the WebSocket. It is not an ID of the AI product.

   | Line | When | Fields |
   |---|---|---|
   | `request` | The browser sends the request | `time`, `id`, `method`, `url`. Text can add `body` and `truncated`. Protobuf can add `bytes` with `protobuf` or `unread`. |
   | `response` | The request ends | `time` of the status, `endTime`, `id`, `status`, `contentType`. A recorded body can add `bytes`, `body`, `protobuf`, `unread` or `truncated`. A failure after the status adds `errorText`. |
   | `failed` | The request fails before the status | `time`, `id`, `errorText` |
   | `lost` | The tap cannot get a body | `time`, `id`, `body`: `request` or `response` |
   | `frame` | The page receives a text frame | `time` and WebSocket `id`. ChatGPT adds `data` and, if cut, `truncated`. A ChatGPT frame of more than 4 MiB also adds `bytes`, and its `data` is empty. Claude adds `bytes`. |
   | `capture-stopped` | The tap stops (rule 14) | `time`, `cause`. Before this line, the recorder writes each open response with the data so far and `errorText: "capture stopped"`. |

6. **WRITER.** The original spike did not cover WRITER. Adding it requires its own product declaration and sign-in hosts.
7. **After a recording.** Inspect the complete serialized output locally, including every alternate protobuf reading. A token search alone does not prove that the file is safe. Create fixtures in `test/fixtures/` with made-up values only. The owner deletes the traffic file after fixture review.

**History: the limits of the review of 16 December 2026.** The review found
two limits in the development recorder. Tickets ER01 (#117) and ER02 (#119)
fixed them. The owner's check before step 1 tests the two fixes.

- **Inline files.** Claude's upload request body is excluded. Claude can also
  send file text inside a `PerformAction` prompt. The recorder could save that
  text. Since ER01, the line has only the byte count of field `2.15.4`.
- **Embedded URLs.** The tap strips the query and fragment from the request
  address. A URL inside a body or frame could retain later query parameters or
  a fragment after a token was replaced. If the same protobuf bytes could be
  read as text and as a nested message, either reading could expose part of
  the URL. Since ER02, the rule of the query and the fragment comes before the
  rules that put a placeholder in a text. The two readings compare the bytes
  that each reading removes.

**Original live check.** Item 12 ended when the scenario passed. The live checks for tasks 14 and 15 were deferred until a ChatGPT Enterprise test workspace with connectors and skills was available.

### Item 12: the four constraints

| Constraint | Decision | Check |
|---|---|---|
| Behavior | The new scenario "The test build records the traffic with no token and no ID" has the tag `@wip` until the work starts. The employee "alex@example.com" starts the app with the setting. The employee attaches the file "expenses.csv" and sends the prompt "Hello". The AI product answers through a WebSocket, after a hand-off. Then the file has the conversation request with "Hello", the answer stream and the frames of the answer. It has the upload to the storage host, with no body. No line has a token of the page, the resume token, the email or a UUID. No line has the signed query of the upload. No line has a header. The line of `GET /api/auth/session` has no body. The app wrote no event log. Unit tests check each rule of decision 4, and the same placeholder for the same value. They also check each line of decision 5, the choice of the hosts, and the values of the setting. | `bun run test:acceptance`, `bun run test:node` and `bun run test:bun` |
| Observability | No new signal and no service objective. The recorder is a tool for Phase 0, not a part of the product. The app writes one console message at the start, with the path of the file. The `capture-stopped` lines show a stop of the tap. | The scenario checks the file. No test checks the console message. |
| Architecture | A new folder, `src/lucidio-app/traffic-record/`, has `TrafficRecorder`, which is a `NetworkReader`, and `Redaction`. It has no input or output. It writes the lines to a port, `TrafficSink`. `shell/traffic-file.ts` writes them to the file. `main.ts` gives the recorder to the tap in the place of `ChatGptReader`, and gives the file to `CaptureSession`, which closes it at quit. Two rule changes: `traffic-record/` imports only its own files and `capture/network-event.ts`, and `audit-log/` does not import `traffic-record/`. The rule of `capture/` already stops it from importing `traffic-record/`. The component map does not change. | `bun run boundaries`. Break each new rule once with a temporary import, and see it fail. |
| Interface | The line contract of the event log does not change. `NetworkReader` and the tap do not change. The new development setting is `LUCIDIO_TRAFFIC_RECORD` (decision 1 and rule 17). The lines of a recording are a format for the team, not a boundary of the product. Thus they have no TypeSpec contract. A TypeScript type gives them. | The unit tests of `LaunchSettings` and `TrafficRecorder` |

### Item 12: the result

- **The scenario.** "The test build records the traffic with no token and no ID" passed. Before `main.ts` used the recorder, it failed: the folder had no file.
- **The checks fail when they must.** Each of these changes made a step fail:
  - no redaction, or no rule for the email, the UUIDs or the query;
  - a line with a `headers` field, or with the headers of a request;
  - the body of the session request;
  - a body of another host;
  - no body of the conversation request, no answer stream, or no frames;
  - an event log next to the file;
  - a JSON web token in the file.
- **A development setting of the person who runs the tests.** The driver drops `LUCIDIO_TRAFFIC_RECORD`. When the driver did not drop it, the scenarios of the event log failed.
- **Starts by hand.** A folder with no permission, or a path to a file, stopped the start with code 1 and the message "Lucidio did not start. …". So did the setting with `LUCIDIO_CAPTURE=off`. A correct folder gave the console message, a folder with mode `0700` and a file with mode `0600`.
- **What the test site showed.**
  - Playwright attaches the file from memory. Then CDP gave the body of the `PUT` to the storage host. The recorder did not keep it, because the storage host is another host. The fact in "Where the facts are" is for a file on the disk.
  - The test page reads `/api/auth/session` with a synchronous request. For it, the tap gave an empty body and no `lost` event. The recorder reads no body of this request (decision 3), so this does not change the result.
  - The browser's `OPTIONS` request before an upload to another origin gets a line with no body.
  - Some IDs of the browser's requests have 32 hex digits. The recorder does not replace the `id` of a line, because it is not an ID of the AI product (decision 5).
- **The review of the pull request.** It found two values that the redaction did not replace. New unit tests failed before the fixes:
  - A value after an escaped backslash that starts with `u`, as in `C:\\user@example.com`. A `u` now starts an escape only with four hex digits after it.
  - `Bearer` after an escaped backslash, as in `C:\\Bearer …`. The `i` flag of the pattern also applied to the escape letters of the start of a value. The pattern now has no `i` flag.
- **Not done.** A recording of chatgpt.com. It needs a test workspace with connectors and skills (tasks 14 and 15).

### Item 10: the four constraints

| Constraint | Decision | Check |
|---|---|---|
| Behavior | Two scenarios, with the `@wip` tag until their work starts. "The capture starts again after the page crashes": the AI product sent the first part "Once upon a time", and then the page crashes. The log has the prompt line, the response line with that text, which is not complete, and the `capture-stopped` gap line, in this order. The app shows the AI product again, and a prompt after the crash is recorded. The new outline "An answer that has not ended is recorded when the employee quits" runs in the conversation stream and after a hand-off. The log has the prompt line and the response line with the text so far, which is not complete, and no gap line. Unit tests check each held line of rule 14 at a stop, a due topic gap, the upload gap, a lost body, and that each `seq` from 1 to n has one line. | `bun run test:acceptance`, `bun run test:node`, `bun run test:bun` |
| Observability | The `capture-stopped` gap line is the signal: each stop of the capture gives one, and the next line shows when the reading started again. A `not-available` gap line with an `endpoint` shows a body that the browser did not give. A console error shows that the app stopped its tries. No service objective. The live run (item 11) quits the app while an answer streams. | The scenarios and item 11 |
| Architecture | No new dependency rule. A new class in `shell/`, `CaptureSession`, owns the life of the capture. It attaches `NetworkTap`, listens for `render-process-gone` of the page and `detach` of the debugger, loads the page again after a crash, tries the attach again, and stops the reader at quit. `main.ts` only connects the parts. `capture/` stays with no input or output and no timer: the shell gives the time of a stop. | `bun run boundaries` |
| Interface | `NetworkReader` gets `captureStopped(time, cause)`, with the type `CaptureStop`. `NetworkEvent` gets the kind `lost`, for a body that the tap could not get. [network-event.ts](../../../../src/lucidio-app/capture/network-event.ts) documents both. The line contract changes only two descriptions, as the owner approved: `capture-stopped` ("The app stopped reading, for example because the page crashed or the app quit.") and `not-available` ("or get it from the browser"). The log structure gets the new meanings, an example of a `capture-stopped` gap line, and what a quit gives. | `bun run contracts`. Electron interface tests of `NetworkTap`: the time limit and a lost body. Electron interface tests of `CaptureSession`: a crash (the test kills the process of the page), a detach, the tries, and quit. |

**Owner decisions of 5 December 2026:**

- **A late or failed command (option "Lose that body only").** Each CDP command of the tap has a time limit of 5 seconds. When a command for one body fails or does not end in time, only that request loses its body, with a `not-available` gap line. Only a crash, a detach or a failed `Network.enable` stops the capture.
- **The tries (option "3 tries, then at next load").** The app tries to attach at once, after 1 second and after 5 seconds. Then it waits for the next load of the page, with no timer.
- **An upload with a `PUT` and no claim (option "capture-stopped").** At a stop or at quit, it gives a `capture-stopped` gap line with its `fileId`. The contract text of `capture-stopped` changes.
- **An open answer at quit (option "Not complete, no gap").** The response line has the text so far, and is not complete, as after a reload. The quit gives no gap line for it.

**Facts from the Electron 45.5.0 types, 5 December 2026.** `webContents` emits `render-process-gone` with a `reason` and an `exitCode`. `webContents.forcefullyCrashRenderer()` makes the page crash. The debugger emits `detach` with a reason when the page closes or DevTools opens. On Windows, `before-quit` and `will-quit` do not come at a shutdown or a logout of the system.

**Facts from the Electron interface tests, 6 December 2026.**

- After `forcefullyCrashRenderer()`, the debugger stays attached, and no `detach` event comes. `render-process-gone` gives the reason `killed` and the exit code 2 on macOS.
- On Linux, `forcefullyCrashRenderer()` makes the process of the page crash itself. On the Linux x86_64 runners of CI, that process did not end in 10 seconds: no `render-process-gone` came. In a Linux arm64 container, it ended at once. Thus the tests kill the process of the page from the main process with `SIGKILL`, as the system can do when it has no memory. A killed process ends at once on each system. `getURL()` still gives the address of the page that crashed. A CDP command that waits at the crash never ends, so the time limit ends it. Since the review below, the stop ends the wait for a body command at once. `Network.enable` still waits for its time limit.
- `Network.enable` stays on for the page that loads again. A second `Network.enable` is accepted. The session sends it at each try.
- `debugger.detach()` by the app gives the same reason, "target closed", as a page that closes. Thus the session uses the state of the window and of the quit, not the reason.
- After a detach and a new `Network.enable`, the browser sends no `Network.webSocketCreated` and no handshake event for a WebSocket that stayed open. It sends `Network.webSocketFrameReceived` for each later frame, with the same ID as before the detach. The timestamps of these frames have the same base as before, so the clock from the handshake gives their times.
- Playwright's `application.close()` calls `app.quit()`, so `before-quit`, `will-quit` and `quit` come. The app holds the quit until the log is closed, and Playwright waits for the app to end.

**The work.** Two workers, at the same time, in this checkout. Each owned its files:

- **Reader** (`capture/`): `ChatGptReader.captureStopped()`, the `lost` event, and their unit tests and fixtures. The hardest case is an answer after a hand-off that has no `done`: it must not go through the usual end of the answer, because that end adds a "no content" gap and sends the subagent requests. A due topic gap must be written before the answer is cut off.
- **Shell** (`shell/`, the Electron tests and the acceptance tests): the time limits and the `lost` event in `NetworkTap`, `CaptureSession`, `main.ts`, the closing of the event log, the test site and the steps of the two scenarios.

**The result of 6 December 2026.**

- **Code.** `ChatGptReader.captureStopped()` writes, in this order: the late-topic gaps that are due, the lines of each cut-off answer, the gaps of the uploads, and the `capture-stopped` gap line of the cause. A cut-off answer is a new kind of end, so it gets no "no content" gap and sends no subagent request. In `shell/`, the new `CaptureSession` owns the tries, the crash, the detach and the quit. `NetworkTap` has the 5-second limit on each command, gives the `lost` event, and puts each stop in its queue after the events that came before. `VendorWindow.load()` takes the address to load after a crash, only on the origin of the AI product. `main.ts` only connects the parts.
- **Tests.** 26 new unit tests check each held line at a stop, the late-topic gap, the uploads, a lost body, a new prompt after a stop, and that each `seq` from 1 to n has one line. New Electron tests check the time limits, the lost bodies, a crash (the test kills the process of the page), a detach, the tries and the quit. The two scenarios run in CI, with three examples.
- **The fixed messages.** "The page crashed.", "The debugger of the page detached.", "The command Network.enable failed or did not end in 5 seconds.", the messages of a lost body (rule 14), and "The app stopped reading before the claim of the upload, so it does not know the file name."
- **Details that the work decided:**
  - When the reader names the body of a request, and the request event has no body, the reader holds the request until the next event. If that event is the `lost` event of the request, only the `not-available` gap line is written. Else the request starts as before, with the time of its event. The tap gives the `lost` event in the same step as the request event.
  - A failed attach stops the capture with the cause `detach`, because `CaptureStop` has no cause for an attach.
  - Each period with no capture has one `capture-stopped` gap line. A failed try adds no second line. Each failed try writes a console error.
  - At the next load of the page after three failures, a new series of three tries starts.
  - A cut-off answer gets no gap for a subagent with no thread. A stop request after a stop gives no error line for a cut-off answer.
  - A claim with a body that the reader cannot read, or that is lost, counts as the claim. Its reservation then gets no `capture-stopped` gap, because it has its own gap line.
  - A lost response body can hold the queue of the tap for up to 10 seconds: the stream command and the fallback each have 5 seconds. Since the review below, a stop other than a quit ends this wait at once. The quit waits for the queue.
  - One tap lives for the whole session. It forgets its open requests at each stop. Since the fix below, it keeps the WebSockets that it reads at a detach or a failed `Network.enable`: see "The open WebSocket after a detach".
- **Limits.** A page that crashes at each load is loaded again with no limit. A failed attach at the start gives the message of a detach. After three failed tries, the next try starts when the page starts to load, so the first requests of that page can come before the domain is on, and the app does not read them. The live run (item 11) does not crash the page.

**The review of PR 24, 6 December 2026.** The owner's review found one bug and two smaller problems. The work fixed all three.

- **A try of an earlier series stopped the capture for good (a bug).** `CaptureTries` checked its series only after a try ended, but the try had already changed the state. A crash while `Network.enable` waited started a new series, and that series started the capture again. Then the time limit ended the old `Network.enable`, and the old try stopped the capture with the cause `enable`. No series ran after that, so the capture stayed off until the app quit. In the reverse order, an old try that succeeded while the new series failed gave a second stop. Now a try only attaches and gives its result. `CaptureTries` gives that result to the session only when the try is of the series that runs. Two new Electron tests check both orders, and both failed before the fix. For them, the probe can hold only the next command of a method (`holdNext()`).
- **A body command at a stop.** At a crash, a body command that waits never ends. The tap waited 5 seconds for it, and then up to 5 more for the fallback `Network.getResponseBody`. Then it gave a `lost` event, so the reader wrote a `not-available` gap line before the `capture-stopped` gap line. Meanwhile, the events of the page that loaded again waited in the queue. Now a stop other than a quit ends the wait for each body command at once. Until the stop has its turn in the queue, the tap sends no new body command: the worker found that the events in the queue behind the ended command could send new commands to the dead page. The tap gives no `lost` event for these bodies, and forgets their requests (rule 14). Thus the log has fewer `not-available` gap lines at a stop: a request that waited for its request body has no line, and an answer whose response waited for its body has no response line, because no answer message came. The `capture-stopped` gap line covers both. At a quit, the tap still waits for each body command, so that the reader gets the data that the page has. Three new Electron tests check a request body at a crash, a response body at a detach, and a request in the queue at a crash. Each failed before the change, after the 5-second limit. A changed test checks that the quit still waits, also for the requests in the queue.
- **The kill in the tests.** The tests kill the process of the page only when its process ID is more than 0. `process.kill(0)` kills the process group of the test runner, and `process.kill(-1)` kills each process of the user.

**CI on PR 24, 6 December 2026.** After the review fixes, the crash scenario failed once in the `electron-linux` job: the app did not show the AI product again after the crash. The cause is older than the review fixes. In a Linux arm64 container, the scenario failed in 2 of 100 runs on 1f42e3f, and in 4 of 100 runs on 4ad1802. The events of the page showed the cause. After the empty page loaded, the load of the AI product started, and Chromium stopped it about 20 ms later, with no error and no error page. Then Electron rejects `loadURL()` with `ERR_FAILED (-2)`, and the page stayed on the empty page. The cause in Chromium is not known: a short script with the same steps did not show it. Now `VendorWindow.load()` loads the AI product again when its load stops and the page still shows the empty page with no load, up to three loads in all (rule 14). It does not load again after an error page, a crash, or a load of another address, so it cannot fight a navigation of the page. Three new Electron tests check one more load, the limit of three loads, and no new load after an error page. The first two failed before the change. With the change, the scenario passed in 100 of 100 runs in the same container. When the page does not show the AI product after a crash, the step now gives the events of the page and the last lines of the error output of the app.

**The rebase of PR 24 on main, 6 December 2026.** PR 24 now comes after the fixes of the reviews of items 8, 5b, 7 and 6 (PRs 25 to 30). A review of the combined code found one bug. Since item 6b, a claim gives the file only to the first reservation with its file ID, and the uploads keep each upload by its upload address and by its file ID. At a stop, the uploads look at each upload in both maps. Thus a second reservation with the same file ID and a PUT gave a `capture-stopped` gap line that said that no claim came, although the claim came. Now the claim covers each reservation with its file ID: only the first reservation gets the file, and no reservation with that file ID gives a gap line at a stop. A new unit test failed before the fix. The review also found that rule 14 and the note "A body command at a stop" said that a response whose body the tap did not get at a stop has a response line with no text. The code writes no response line when no answer message came, and a unit test checks this. Both texts are corrected.

**The open WebSocket after a detach, 6 December 2026.** The review of PR 24 asked if the capture still reads a WebSocket that the page keeps open after a detach. It did not. At each stop, `NetworkTap.stop()` forgot the WebSockets that it read, and their clocks. After a detach, the page does not load again, so ChatGPT keeps its WebSocket open, and sends each later answer after a hand-off on it. The new `Network.enable` does not tell the tap about that WebSocket, so the tap ignored its frames until the page loaded again. Each such answer got only the late-topic gap line (rule 13), with no response line. A new Electron test showed the problem: after a detach, the reader got no frame of an answer on the open WebSocket. A diagnostic run showed that the browser still sent the frames, with the same ID (see the facts above).

- **The fix.** At a stop for a detach or a failed `Network.enable`, the tap keeps the WebSockets that it reads, with their clocks (rule 14). At a crash and at quit, it forgets them, as before. A WebSocket that closes while the domain is off gives no `Network.webSocketClosed`. Its ID stays until a later crash stop or the quit. A crash while the capture is stopped, for example after a detach, gives no second stop (one `capture-stopped` gap line for each period), so the IDs of the page that crashed also stay. Both do no harm: the browser does not use an ID again, and `Network.webSocketCreated` forgets an ID first. The reader does not change. It forgets its topics at the stop, so it ignores the later messages of an answer that the stop cut off. It reads the topic of each new hand-off.
- **Tests.** A new Electron test of `CaptureSession` sends a frame, detaches the debugger, and then sends a prompt that the site hands off. The reader gets the frames of the answer on the same WebSocket, each at its time. A new Electron test of `NetworkTap` checks that the tap reads a WebSocket again after a stop for a detach and after a stop for a failed `Network.enable`. Both tests failed before the fix. A second new `NetworkTap` test checks that the tap ignores the frames of a WebSocket after a crash stop. It passed before and after the fix, because the fix keeps the behavior at a crash.
- **Behavior.** A new scenario, "The capture starts again after the debugger detaches, and reads the answers on the open WebSocket". The AI product sends its answers after a hand-off, and the page has its WebSocket open. Then the debugger of the page detaches. The log has the `capture-stopped` gap line. When the capture reads again, a prompt that the employee sends is recorded, with its complete response line. The test site checks that the page opened only one WebSocket, so the answer came on the WebSocket from before the detach. The step detaches the debugger through the main process of the app, as Playwright can do, so the app needs no hook for the test. To know that the capture reads again, the step waits until the debugger is attached, and then until the page's request to a page that the reader does not read gives a `Network.requestWillBeSent` event. The scenario failed before the fix. Check: `bun run test:acceptance` and `bun run test:electron`.
- **Observability.** No change. The `capture-stopped` gap line still shows each stop. Now an answer after a hand-off, after a detach, has its response line, and no late-topic gap line.
- **Architecture.** No change. Only `NetworkTap` in `shell/` changes.
- **Interface.** No type changes. The text of `NetworkReader.captureStopped()` in [network-event.ts](../../../../src/lucidio-app/capture/network-event.ts) now tells which stops keep the WebSockets. The line contract and [log-structure.md](../../../spec/log-structure.md) do not change: the lines and their meanings stay the same.

### Item 6b: the retro review of item 6

On 6 December 2026, the team reviewed the change of item 6 (pull request 18) again, after item 9. These are its findings, and the decision for each.

| # | Finding | Decision |
|---|---|---|
| 1 | The reader accepts an `upload_url` that is not an `http` or `https` address, for example `data:`. When a response has no file ID, its body keeps the signed query until the reader drops the response. | Fix. Such an `upload_url` is not an upload address: the response gives its `unreadable-response` gap line (rule 13). The response clears its body at its end and when it fails. The reader drops the response then, so this is a second safeguard, with no test. |
| 2 | The prompt line has no text when the first part of the prompt is not a text, for example an image. | Fix. The text is the parts that are a text, joined in order with nothing between them (fixtures README). A prompt with no part that is a text has no text. The log structure now names this case. No sample of the owner's account has an image: the live run (item 11) checks the form. |
| 3a | The file-upload line has no media type when the `mime_type` is empty or absent, but the body has `client_resolved_mime_type`. | Fix (rule 5). |
| 3b | The reader does not decode the file ID in the path of a claim. | Fix (rule 5). A path segment that does not decode stays as it is. |
| 3c | A claim finds its upload with a search of all uploads. The uploads use only the origin and the path of the upload address as the key. | Fix the search: the uploads also keep each upload by its file ID. The key stays: the tap gives the address of a `PUT` with no query (rule 3), so the origin and the path are all that the reader can match. The uploads stay until the app quits, as the owner decided for item 7. |
| 4a | No scenario checks that the log has no upload address and no signed query. | Fix. The scenario "An attached file is recorded when it is uploaded" gets this step, in both flows. |
| 4b | No Electron test of a request that the reader names with no body. | Done in item 9. |
| 4c | No scenario has a file that the prompt names with another name, or a file with more than one `PUT`. | No change. The reader links a file only by its file ID, and the unit tests check more than one `PUT`. No sample shows how ChatGPT divides a large file, so the test site sends one `PUT`. |
| 5a | The unit tests of the uploads are in `chatgpt-reader.test.ts`, which has more than 1,400 lines. | Fix. They move to `chatgpt-uploads.test.ts`. |
| 5b | The test page keeps the promise of an upload with no rejection handler until the employee sends the prompt. | No change. No test fails an upload in the page. Add a handler when a scenario does. |

### Item 6b: the four constraints

| Constraint | Decision | Check |
|---|---|---|
| Behavior | The scenario outline "An attached file is recorded when it is uploaded" gets the step "no line has the upload address of the file or its signed query". The step looks for the origin of the storage host, the path of the upload address, `sig=` and the fake signature of the test site. It also makes sure that the storage host got the `PUT` with the signed query, so that the address was in the traffic of the page. Unit tests check the other fixes. | `bun run test:acceptance`, `bun run test:node` and `bun run test:bun`. Break the step once, and make sure that it fails. |
| Observability | No change. The event log is the signal. | The scenarios |
| Architecture | No new dependency rule. `capture/` cannot import `WebAddress` from `shell/`, so the upload response checks the protocol itself. | `bun run boundaries` |
| Interface | The line contract does not change, and no gap message changes. The prompt line has its `text` in more cases, and the file-upload line has its `mediaType` in more cases. The log structure says when the `text` of a prompt line is absent. The fixture `conversation-with-image.request.json` gives the form of a prompt with an image. | `bun run contracts` and the unit tests |

**The result of 6 December 2026.**

- **Tests.** Each new unit test failed before its fix. The new step failed when a test version of the log had the origin, the path, `sig=` or the signature, and passed on the real log in both flows. An existing gap test expected no text for a prompt with an image: it now expects the text.
- **Details that the work decided:** a `blob:` address also gives the gap line, because its origin can be `https`. The retro review of item 7 added the same map by file ID first. The rebase on it kept its rule: the uploads keep the first upload for a file ID. The map by address now also keeps the first upload, so that the PUT and the claim of a reservation that comes again find the same upload. Two unit tests check this. ChatGPT makes the upload path from the file ID, so two uploads never have the same file ID.
- **Not checked.** The form of a prompt with an image on chatgpt.com (item 11). The body is cleared at the end of a response, but no test can see the body.

### Item 9: the four constraints

| Constraint | Decision | Check |
|---|---|---|
| Behavior | Two scenarios have no `@wip` tag. "A request that the app cannot read is recorded as a gap" has two examples: the test site changes the form of its conversation request, or moves it to a new address. Then the log has the gap line, and no prompt line and no response line. "An answer that the app cannot read is recorded as a gap" is now an outline, with the answer in the conversation stream and after a hand-off. The test site puts the answer message on another channel. Then the log has the prompt line and the gap line, with one thread ID, and no response line. Each scenario checks that the page answers as usual, and that the message of the gap does not contain the prompt. Unit tests check the other cases of rule 13. An Electron interface test checks the redirect events of `NetworkTap`. | `bun run test:acceptance`, `bun run test:node`, `bun run test:bun` and `bun run test:electron` |
| Observability | The gap line is the signal. No service objective. The live run (item 11) looks at each `unknown-request` gap line on chatgpt.com. An address that is not a prompt gets added to the plan, so that the reader does not name it. | The scenarios and item 11 |
| Architecture | No new dependency rule. The new rules stay in `capture/chatgpt/`. `NetworkTap` in `shell/` gives the events of a redirect. The 60-second limit needs no timer, so `capture/` stays with no input or output. | `bun run boundaries` |
| Interface | `NetworkEvent` and `NetworkReader` keep their types. Two meanings change, and `capture/network-event.ts` documents them: a reader can name a request with no body to get its response events, and a redirect gives a response and an end. The line contract gets an optional `fileId` on the `gap` line, as the owner approved on 5 December 2026. The descriptions of the reasons also name uploads. The log structure gets the `fileId` row and examples of gap lines. | `bun run contracts`. The interface test of `LocalFileEventLog` writes a gap line with `fileId`. The Electron interface test of `NetworkTap` checks a redirect. |

**Owner decisions of 5 December 2026:**

- **The hand-off topic (option "60 s, at next event").** The reader writes the gap line when no item of the topic came in 60 seconds. It checks the limit at each later event, with no timer.
- **The gap line of an upload (option "Add optional fileId").** The line contract gets an optional `fileId` on the `gap` line.
- **An answer with no text (option "Empty response line").** An answer message with no text gives a complete response line with an empty text. The app writes a gap line only when the stream has no answer message, no tool message and no subagent marker.

**The result of 5 December 2026.**

- **Tests.** Unit tests check each case of rule 13, also the cases that are not gaps. After each gap test, a check sends one more prompt and makes sure that the lines have each `seq` from 1 to n. Another test checks that no gap message has the prompt, an ID, a file name or a path. Three new Electron tests check the events of `NetworkTap` at a redirect, and for a request that the reader names with no body.
- **The test site** can change the form of the conversation request, its address, and the channel of the answer. In each case, the page shows the answer as usual.
- **Details that the work decided:**
  - The data of a `delta_encoding` event must be the JSON text `"v1"`. The event-stream parser now gives the name of each event.
  - After a stop, a hand-off topic that does not come is not a gap. After an abort or a reload, it is still a gap, because the page aborts the conversation request after `[DONE]` in each hand-off.
  - A topic that comes after the 60 seconds can have a form that the reader cannot read. Then the answer keeps its one gap line, and gets a response line with the text so far, which is not complete.
- **Not checked.** A redirect of a `POST` (307 or 308), because the test site has only a 302. The other streamed `POST`s of chatgpt.com: the live run (item 11) checks each `unknown-request` gap line.

### Item 8: the four constraints

The setting is for development and for the scenario of item 8. The scenario shows that the capture does not change what the AI product receives.

| Constraint | Decision | Check |
|---|---|---|
| Behavior | The scenario "The capture does not change what the AI product receives" has no `@wip` tag. The employee sends "Hello" two times to one test site: first with the capture on, then with the capture off. Each time is a new start of the app, with a new data folder. The test site keeps each request that it receives, also a WebSocket upgrade. Of each request, it keeps the method, the path and the query, the headers in their order, and the body. The step replaces the IDs and the times that the page makes with placeholders, and then compares the two lists. It ignores no header. A new step checks that the app writes no event log with the capture off. Another step checks that the app attaches no debugger with the capture off. Unit tests check the values of the setting, and the test code that keeps and compares the requests. The review of 6 December 2026 (below) changed some of these parts. | `bun run test:acceptance`, `bun run test:node` and `bun run test:bun` |
| Observability | No new signal and no service objective. With the capture off, the app writes no line. In development, it writes one console message that says that the capture is off, so that a developer does not look for missing lines. | None. The message is for a developer. It was checked by hand on 5 December 2026. |
| Architecture | No new dependency rule. `LaunchSettings` in `shell/` reads the setting. When the capture is off, `main.ts` does not start the capture: no debugger, no `NetworkTap`, no `SignedInRequests`, no reader and no event log. `VendorWindow.load()` still loads the empty page first, so the page loads in the same way both times. | `bun run boundaries` |
| Interface | The line contract does not change. The new development setting `LUCIDIO_CAPTURE` (rule 17): `off` turns the capture off. `on`, an empty value or no variable keeps it on. Another value stops the start of the app, as a wrong `LUCIDIO_PRODUCT_URL` does: the app writes an error that names the variable to the console, and exits with code 1, with no error dialog. A packaged app ignores the variable and always captures. The test driver of the app does not pass a `LUCIDIO_CAPTURE` of the person who runs the tests. | The unit tests of `LaunchSettings`, also for a packaged app with wrong values |

**The app's own request.** The prompt of the scenario starts no subagent. With a subagent, the AI product gets one more request when the capture is on: the request of rule 18. This is the only difference that the owner allowed (rule 1).

**The result of 5 December 2026.**

- **The same requests.** Each run sent the same five requests: `GET /`, `GET /api/auth/session`, the WebSocket upgrade, `GET /backend-api/me` and `POST /backend-api/f/conversation`. The header names, the order of the headers and the number of requests did not change.
- **IDs and times only.** A run with the capture on and a run with the capture off had these differences:
  - the `oai-device-id` and the ID of the prompt message, which are UUIDs;
  - the `create_time` of the prompt;
  - the `Sec-WebSocket-Key`;
  - the `Content-Length`, because the number of digits of the time changes.
  Two runs with the capture on had the same differences. The step replaces these values with placeholders. A comment in the step file lists them.
- **The order.** The WebSocket upgrade and `GET /api/auth/session` came in either order. Thus the step sorts the requests by their request line.
- **The event log.** The step looks for the file of the event log after the app quits, and before the driver deletes the data folder.
- **The step fails when it must.** With an extra header or an extra request, the comparison failed and showed the difference. When the app started the capture with `LUCIDIO_CAPTURE=off`, the step of the event log failed.
- **Limits.** The step does not see a request that the app sends after it quits, or the frames that the page sends on the WebSocket. The storage host keeps no requests, because the prompt has no file.

**The review of 6 December 2026.** The team reviewed PR 22 after the merge. These are the decisions:

- **One reader for each body.** The test site kept each body with a `data` listener, while the handlers read the same body with `for await`. This operated only because each handler started to read at once. Now one helper, `RequestBody`, reads each body once, in one mode, and keeps it. The handlers and the list of requests use that helper. A body that stops before its end now gives an error, not the bytes so far. The site keeps requests and frames only with the option `keepReceived`, so the other scenarios keep nothing.
- **No race at the quit.** The page sends `GET /backend-api/me` and opens the WebSocket while it loads, and the load does not wait for them. Before each quit, the run now waits until the site has the five requests of the result above. The comparison step checks that both lists have them, so that two empty lists cannot pass.
- **The debugger.** A new step checks that the app attaches no debugger with the capture off. The run with the capture on checks that the debugger is attached, so that the check cannot pass by mistake.
- **The console message.** No test checks it. The check column of Observability now says this.
- **Narrow placeholders.** The step replaces a time only in a `create_time` field of compact JSON, and only when the number is in seconds. It does not replace each number of 10 digits. It replaces the `Sec-WebSocket-Key` only when the value has the form of RFC 6455.
- **Unit tests of the test code.** The code that makes the text of the requests moves to `test/fixtures/`. Unit tests check it and the list of requests.
- **A clean quit in the driver.** `LucidioAppDriver.quit()` does nothing when the app has quit. The run clears the app of the world after it closes the app.
- **A wrong setting.** A wrong development setting now writes the error to the console and exits with code 1, with no error dialog of Electron. A unit test checks that a packaged app ignores wrong values.
- **The WebSocket frames.** The page sends a `connect` frame each time that its WebSocket opens. The comparison step now also compares the frames that the page sends, with the same placeholders. Before each quit, the run waits for the `connect` frame too.
- **Not done.** A separate check that no own subagent request goes out with the capture off. With no debugger, the app has no sign-in and no reader, so it cannot send the request. The debugger step checks this. The exit with code 1 has no automated test: it was checked by hand on 6 December 2026. With `LUCIDIO_CAPTURE=banana`, the app wrote "Lucidio did not start. LUCIDIO_CAPTURE must be on or off." and ended in less than 1 second. Before the fix, it did not end in 8 seconds.
- **The checks fail when they must.** A debugger with the capture off, a missing request, two empty lists and a different frame each made the scenario fail. A handler that reads its body after an `await` got none of the body with the old `data` listener, and the whole body with `RequestBody`.

### Item 5b: the subagent sample

On 4 December 2026, the owner sent a prompt on chatgpt.com in the app, with a diagnostic hook that was not committed. The model started two subagents. The hook kept the subagent markers of the stream. For the page's requests for a subagent, it kept the query, the header names and the response form, with the IDs and the text replaced. It kept no header value. It also kept short parts of the page's code around `itemsView`. As the owner allowed, it sent three requests of its own, copies of the page's request. The hook and its output were deleted after this section was written.

- **Two subagents at the same time.** One turn started `/root/opening` and `/root/middle`. The stream had their start markers, and then their end markers, in the order in which they ended. It had no `wait` marker this time.
- **The IDs.** The `agentThreadId` of a marker is the `threadId` of the request. The `id` of an end marker is `subagent-completed-` and the ID of the subagent's turn, which is the `id` of `data[0]` in the response. All the subagents of the turn had the same `rootTurnId`. It is not the `turn_id` of the stream.
- **The page's request.** `GET /backend-api/flora/subagent/thread/turns?conversationId=<conversation>&threadId=<agentThreadId>&limit=1`. The page sent it only when the owner opened a subagent, minutes after the answer. It had an `authorization` header with a Bearer value, `chatgpt-account-id`, and `oai-device-id`, `oai-did` and `oai-language`.
- **The sign-in.** A copy with the cookies of the partition only got HTTP 401. A copy with the cookies, the `authorization` header and the `oai-*` headers of the page got HTTP 200 and the same body as the page.
- **Only the final response.** A copy with `itemsView=full` got the same body: `itemsView: "summary"`, and one item, the final response. The page's code reads only the item with `phase: "final_answer"`, or else the last `agentMessage`. The page's code uses `itemsView` values `full`, `summary` and `notLoaded` for the thread of the conversation, but not for a subagent. Thus no request of the page, and no value of `itemsView`, gives the task or the steps of a subagent.

### Item 5b: the four constraints

| Constraint | Decision | Check |
|---|---|---|
| Behavior | Two new scenarios have no `@wip` tag. The first one checks the four lines of rule 18, and that no line has the page's token. The second one checks the `auth` error line in the subagent's thread. The test site streams subagent markers. Its page sends a fake Bearer token on its requests to `/backend-api/`. Its server refuses the request for a subagent without that token. Unit tests check the other cases of rule 18. | `bun run test:acceptance`, `bun run test:node` and `bun run test:bun` |
| Observability | The new fields and the `not-available` gap reason are the signal. The share of subagents that have a response line in their thread shows whether the own request works. No service objective, as for the other items. | Each scenario checks the lines. |
| Architecture | `capture/product-request.ts` defines the port `ProductRequests`. It sends a GET request to an address of the AI product. The result is the status and the body, a failure, or no sign-in. It has no code for one AI product. `capture/chatgpt/chatgpt-subagents.ts` reads the markers and writes the lines of rule 18. `shell/signed-in-requests.ts` gives the port. It is the only code that reads a request header. It reads only the `authorization`, `chatgpt-account-id` and `oai-*` headers of the page's requests to `/backend-api/`. `main.ts` connects them. No new dependency rule: the rules that `capture/` and `audit-log/` import no other part already keep the headers in `shell/`. | `bun run boundaries` |
| Interface | The line contract changes, as the owner decided (see below): `tool-call` and `tool-response` get an optional `subagent` and `subagentThreadId`. `response`, `gap` and `error` get an optional `parentThreadId`. The gap reason `not-available` is new. The log structure says how to read a conversation with its subagents. `ProductRequests` stays inside the app. | `bun run contracts`. The interface test of `LocalFileEventLog` writes lines with the new fields. The Electron interface test of `SignedInRequests` checks the port against local test servers. |

### Item 5b: the security review

The manager reviewed the design on 4 December 2026. The asset is the page's access token: with it, anyone can use the employee's ChatGPT account until the token expires. The threat model of the brief is a rogue agent. The app must not give it a new way to get the token.

| Risk | Control | Check |
|---|---|---|
| The token gets to the log, a console message, an error line or a file. | Only `SignedInRequests` in `shell/` reads headers. It keeps them in a private field, and gives them only to its own `session.fetch`. The port gives the reader the status and the body, never a header. A failure gives only the browser's error text, never the request. Nothing writes the headers to disk. | A scenario checks that no line has the token of the test site. The Electron interface test checks that the result of the port has no header value. The live run searches the log for `eyJ` and `Bearer`. |
| The token goes to another host. | `SignedInRequests` sends only `GET` to the origin of the AI product and to the paths that `main.ts` allows: only `/backend-api/flora/subagent/thread/turns`. It refuses each other address without a request. It sets `redirect: "error"`, so a redirect cannot take the token to another host. The IDs from the stream go into the query through `URLSearchParams`, never into the path or the host. | The Electron interface test: another origin, another path and a redirect give a failure, and the other server gets no request. |
| The app sends a request that the employee did not cause, or sends many. | One request for each `agentThreadId` that the answer names, when the answer ends. The query has the same form as the page's request. It reads one turn (`limit=1`). At most two requests are open at the same time. The other requests wait. Each request has a time limit of 30 seconds from when it goes. | Unit tests of the reader count the requests. The Electron interface test counts the open requests. |
| The app reads the session token from its source. | The app never reads `GET /api/auth/session` (rule 2). It takes the token from the header of the page's own requests to `/backend-api/`, which already go to the AI product. | The tap test that the tap gives no body that the reader did not name. |
| A frame of another origin in the page sends a request with a token to `/backend-api/` of the AI product. | The app keeps the headers by the address of the request, not by the frame that sent it. Such a token still goes only to the one allowed path on the origin of the AI product, so it cannot leak. The app could also check the `documentURL` of the request. The spike does not. | None. Accepted for the spike. |
| An old or wrong token. | The latest request of the page with a token replaces the headers. A value of only `Bearer ` does not replace them. The headers stay in memory only, and go away when the app quits. An expired token gives HTTP 401, and an `auth` error line. HTTP 401 or 403 to an own request makes the app forget the headers that it used, until the page sends a token again. After a sign-out, the headers stay until the page sends a new token, or the app quits (review of 6 December 2026). | The second scenario. The Electron interface test. |
| ChatGPT sees a request that the page did not send. | The request uses the session of the page, its cookies, its user agent and the page's own header values. It is a read of the employee's own conversation. Some browser headers are different: Electron sends `sec-fetch-site: none` and `sec-fetch-mode: no-cors`, and no `referer` and no `sec-ch-ua*` headers. | The live check of item 5b: ChatGPT answered each of the three requests. The live run checks again, with no new bot check. Vendor terms: Phase 0 task 10. |

**Owner decisions of 4 December 2026:**

- **Subagents (option "Also own request, with the token").** The app writes the start and the end of each subagent. It requests the final response with the page's sign-in, in memory only. It writes a gap line for the task and the steps, because ChatGPT does not give them.
- **The line contract (approved).** `tool-call` and `tool-response` get an optional `subagent` and `subagentThreadId`. `response`, `gap` and `error` get an optional `parentThreadId`. The gap reason `not-available` is new.

### Item 5b: the live check

On 5 December 2026, the owner sent a story prompt to chatgpt.com in the app, with this code and with no diagnostic hook. The prompt asked for subagents. The model started three subagents at the same time: `/root/mystery`, `/root/family` and `/root/comedy`.

- **The lines of rule 18:** each subagent had a tool-call line and a tool-response line in the turn's thread, with `tool: "subagent"`, its name and its thread. The thread of each subagent had a `not-available` gap line, with the time of the tool-call line and the next `seq`. The subagents ended in a different order from their start. The tool-response lines kept the order of the end markers.
- **The own requests:** when the answer ended, the app sent one request for each subagent. ChatGPT answered each request. The thread of each subagent had a complete response line, with `parentThreadId` set to the turn's thread and the time of its end marker. The texts had 532, 637 and 861 characters. The log had no error line.
- **The same text as the page:** the owner opened `/root/family` in the page and copied its final response. The response line had the same text. The only difference was Markdown: the log has `*June, three o’clock*`, and the page shows the words in italics. The response lines of the turn also keep Markdown.
- **The order:** the response lines of the subagents came after the response line of the turn by `seq`, because the app wrote them after the answer ended. By time, they came before it. Sorted by time and `seq`, each response line comes after the tool-response line of its subagent.
- **The contract:** each of the 25 lines matched the JSON Schema of the line contract. `seq` went from 1 to 25, with no gap. Each line had the account email.
- **Clean log:** no `eyJ`, `Bearer`, `authorization`, `oai-device`, `chatgpt-account-id`, cookie or query of the own request (`conversationId=`). The app wrote no error message to its console.
- **The page:** the answer came as usual, and the owner opened a subagent. The owner did not report a bot check.
- **Not checked live:** a failed own request, for example with an expired token. The second scenario and the unit tests check it with the test site.

### Item 5b: the review of 6 December 2026

This review records the single-window build after PR #21 and items 8 and 9.
The fixes passed `bun run check`. Item 11 later covered the app's requests
in a live run. Rows 3c and 4b below describe that earlier design. In the
current app, each ChatGPT page has its own queue and two-request limit
(rule 18). When a window closes, its pages send no more lookups. A lookup
that already went ends, and the app writes its line before the capture of
the page ends (ticket ER14).

| # | Finding | Decision |
|---|---|---|
| 1 | The four constraints of item 5b say that the interface test of `LocalFileEventLog` writes lines with the new fields. It does not. Thus no test checks the `parentThreadId` of an error line against the JSON Schema. | Fix. The test writes each subagent line. It checks that an empty `subagent`, `subagentThreadId` or `parentThreadId` does not match the JSON Schema. The log structure gets an example of an error line of a subagent. |
| 2 | The app requests the final response of a subagent only once while it runs. If a later answer starts the same subagent again, that answer gets no response line and no gap line for it. A subagent with only an end marker gets no request. | Fix. The app sends one request for each subagent of an answer (rule 18). A subagent with only an end marker also gets a request. |
| 3a | The kept sign-in stays in memory after ChatGPT refuses it, or after the employee signs out. | Fix for a refusal. When the AI product answers the app's own request with HTTP 401 or 403, `SignedInRequests` forgets the sign-in that it used. A sign-out: no change for the spike. The app sends no own request until the page sends a new token. To find a sign-out, the app must know the main frame of the page, and the `Network` domain does not give it. Check it before a release, with the `documentURL` check below. |
| 3b | An `authorization` header with only `Bearer ` replaces a good sign-in. | Fix. The value must be `Bearer ` and then a token with no white space. The browser removes a space at the end of a header, so the page cannot send exactly `Bearer `. The real gap was a value with white space in the token. |
| 3c | The app sends all the requests of an answer at the same time. | Fix. `SignedInRequests` sends at most two requests at the same time. The other requests wait, in their order. The time limit of a request starts when the request goes. |
| 4a | The timer of the time limit keeps the event loop of Node.js open. | Fix. The timer does not keep it open, as in `NetworkTap`. |
| 4b | `SignedInRequests` has no `close()`. The app does not stop its own requests at quit. The body of a response has no size limit. | No change. The app makes one `SignedInRequests` while it runs, also with item 10, so it never adds a second listener. Item 10 decides what occurs to an own request at quit. The body comes from the API of the AI product: one turn, in the summary form. At most two requests are open at the same time. |
| 5 | Two classes have the rule for the subagent markers. A marker whose `codex_sub_agent_activity` the app cannot read gives no line. | Fix. Only `SubagentMarker` has the rule. Such a marker gives an `unreadable-response` gap line in the turn's thread (rule 18). |
| 6 | Some cases have no test. | Fix. The Electron interface test adds a path with `..`, a 307 redirect to the same origin, and an empty Bearer value. The steps check `complete: true`, and an `endpoint` with no query in the error line. The second scenario also checks that no line has the token. The step that refuses the subagent requests no longer starts the app. |
| 6b | The app does not check the `documentURL` of a request with a token. | No change. The security review accepts it for the spike. Check it before a release. |
| 7 | A status that is not from 200 to 299 or from 400 to 599 gives the gap message "has no agentMessage". The reader writes no line when the port gives `net::ERR_ABORTED`, although the port never gives it now. The `threadId` rows of the log structure do not name the thread of a subagent. | Fix. Such a status gives its own gap message. A failed own request always gives a `network` error line. The rows name the thread of a subagent. |

**The four constraints of the fixes:**

| Constraint | Decision | Check |
|---|---|---|
| Behavior | No new scenario. The second subagent scenario also checks that no line has the token. Unit tests check findings 2, 5 and 7. | `bun run test:acceptance`, `bun run test:node` and `bun run test:bun` |
| Observability | The new gap line for a marker that the app cannot read, and the new gap message for an unexpected status, are the signals. No new field. | Unit tests check the lines. |
| Architecture | No new module. The rule for the subagent markers moves to `SubagentMarker`. The limit of two open requests is in `SignedInRequests`, because each own request goes through it, with the token. | `bun run boundaries` |
| Interface | The line contract does not change. The port `ProductRequests` can wait before it sends a request. The interface test of `LocalFileEventLog` checks the subagent lines against the JSON Schema. The Electron interface test of `SignedInRequests` checks findings 3 and 6. | `bun run contracts`, `bun run test:node` and `bun run test:electron` |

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

### Item 7: the retro review

The team reviewed the merged item 7 (pull request 20) on 6 December 2026. Items 5b, 8 and 9 came after it. This table gives the decision for each finding, on the code after item 9.

| Finding | Decision |
|---|---|
| 1. `NetworkTap` asks the browser for the body of an HTTP error, which the reader drops. This can make the app slow to quit, and gives false errors in the console when the body is empty. | Fix. The tap does not ask for the body of a response with a status from 400 to 599 (rules 4 and 11). |
| 2. A failed connection after `message_stream_complete`, or after a `stream_handoff`, gives a `network` error line for an answer that did not fail. | Fix. Such a failure gives no error line (rule 11), as a stop after the end of an answer gives none (rule 12). The hand-off must have a topic that the reader follows. |
| 3. To find the reservation of a claim, the uploads copy all uploads to a list and search it. The uploads stay until the app quits. | Fix the search: the uploads keep a map by file ID. Keep each upload until the app quits, as rule 5 says: a later `PUT` can fail, and an upload uses little memory. |
| 4. `RequestFailure` has no unit test of its own. Abort detection uses only the error text, not the `canceled` field of CDP. | Add the unit test. An error text with only white space gives no `detail`. Do not add `canceled`: it gives the same information, and the Electron interface test of `NetworkTap` already checks that an abort gives `net::ERR_ABORTED`. |
| 5. The scenario of a failed request does not check the `httpStatus`, the `detail`, the `endpoint`, that there is no response line, or the thread ID of the conversation. The test page leaves a failed request as an unhandled rejection. | Fix both. Do not add more examples: unit tests check a drop before the response and a drop during the answer. |
| 6. `ChatGptReader.start()` replaces an open request with the same request ID. | No change. Since item 9, the tap ends a request at a redirect before the request to the new address starts (rule 3). |
| 6. No unit test fails a new conversation, with held lines, with a real connection failure. The JSON Schema test does not refuse an empty `fileId` or an `httpStatus` out of range. | Add both tests. |
| 6. A failed `process_upload_stream` gives no error line, but a failed `claim_and_finish` does. | No change. The reader does not read `process_upload_stream` (rules 5 and 13). |

| Constraint | Decision | Check |
|---|---|---|
| Behavior | The scenario "A failed request is recorded as an error line" also checks the `httpStatus` of the `auth` example, the browser's error text in the `detail` of the `network` example, the `endpoint`, the thread ID of the conversation, and that the log has no response line. The test page shows an error when a request fails, and leaves no unhandled rejection. Unit tests check the two failures that are not errors, a failure of a new conversation with held lines, and `RequestFailure`. | `bun run test:acceptance`, `bun run test:node` and `bun run test:bun` |
| Observability | No new signal. The change removes false `network` error lines, and false console errors of the tap. | The scenario and the unit tests |
| Architecture | No change to the rules. The decision to skip the body of an HTTP error stays in `NetworkTap`, in `shell/`. The decision that a late failure is not an error stays in `capture/chatgpt/`. | `bun run boundaries` |
| Interface | The line contract does not change. The log structure says that a failed connection after the end of an answer, or after the answer moved to another connection, gives no error line. `NetworkEvent` and `NetworkReader` keep their types. One meaning changes, and `capture/network-event.ts` documents it: the tap gives no data of an HTTP error. The JSON Schema test also refuses an empty `fileId` and an `httpStatus` out of range. | `bun run contracts`. The interface test of `LocalFileEventLog`. The Electron interface test of `NetworkTap` checks that the tap asks for no body of an HTTP error. |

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

Later on 2 December 2026, a sample of a stopped story found a bug: ChatGPT sent most of the text of the longer answer in the short form `{"v": "text"}`, which repeats the path and the op of the event before it. The reader skipped it, and kept only 106 of the 1,186 characters. The reader now carries the path and the op, as the [fixtures README](../../../../test/fixtures/chatgpt/README.md) says. The test site sends the short form too.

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
2. **Sign-in hosts.** The check used `auth.openai.com`, `accounts.google.com` and `accounts.youtube.com`. Google went to `accounts.youtube.com` after 2-Step Verification. At that time, `main.ts` listed the hosts. The current declarations are in rule 15.

### Item 2: the restart result

On 1 December 2026, the owner checked the persistent partition with chatgpt.com. After a sign-in, a quit with Cmd+Q, and a new start, the app still showed the owner signed in.

The first try showed the owner signed out after the restart. The partition was new then, because the earlier sign-ins were only in memory. The cause of that first result is not known. A quit that is not clean can be the cause: see the risks.

### Item 11: the live run

This is the historical macOS checklist. It called for `bun run app`, a new data folder, the normal event log and no Playwright. For current settings see rule 17.

1. Sign in to chatgpt.com.
2. Send a prompt. Send a prompt that makes ChatGPT search the web, and one that makes it start a subagent. Attach a small file and a file larger than 20 MB, and send a prompt that uses them. Attach an image, and send a prompt with text that uses it. Stop one answer. Copy one answer with the Copy button. At the end, ask for a long story, and quit the app while the answer streams. Then start the app again with the same data folder.
3. Check the event log:
   - Each prompt has a prompt line and a response line, with the same thread ID.
   - Each response line has the full text that the page shows.
   - The web search has a tool-call line and a tool-response line.
   - Each subagent has a tool-call line, a gap line, a tool-response line and a response line with its final response (rule 18). The response line has the text that the page shows when the employee opens the subagent.
   - Each file has exactly one file-upload line, and the prompt has an attachment line that lists the files.
   - The prompt with the image has a prompt line with the text that the owner typed, and an attachment line that lists the image (item 6b). If it does not, look at the same request in Chrome's DevTools, and correct `conversation-with-image.request.json` and the reader.
   - The stopped answer has a response line that is not complete, and then a `user-stopped` error line.
   - The answer that streamed at the quit has a response line with the text so far, which is not complete, and no gap line.
   - Each line has the account email. Sorted by time and `seq`, the lines are in the order of the events.
   - There are no gap lines, other than the `not-available` gap line of each subagent. If a gap line has the reason `unknown-request`, look at its `endpoint`. If that address is not a prompt, the reader must not name it (rule 13): add it to the plan.
   - The log has no access token. Search it for `eyJ` and for `Bearer`.
   - The log has no signed query. Search it for `sig=`. The address of the storage host is only in the `endpoint` of the error line of a failed `PUT`.
4. Check that sign-in, prompts, uploads, answers and Copy operate as they do in Chrome, with no extra checks for bots. Quit the app after the stopped answer: it must quit in a few seconds.
5. Find out how the requests show a personal or a company workspace. If a header shows it, the line format needs a new field.
6. Write the result in this plan.

### Item 11: the live run result

On 6 December 2026, as the owner asked, Claude did the steps on the owner's Mac, with main at 50c7af5. The owner signed in. Claude used the window as an employee does, with clicks and keys, and the macOS file dialog for the files. It used no Playwright, no page script and no hook. The data folder was new. A script in the scratch folder read the event log and checked step 3. The log stays on the owner's Mac, outside the repository.

- **The lines:** 8 prompts in 8 conversations, in two app runs: 52 lines in the first run and 3 in the second. Each of the 55 lines matched the JSON Schema. In each run, `seq` went from 1 up by one, with no gap. Each line had the account email. The account is a personal account. The prompts used `gpt-6-2-thinking` with medium effort, and one used `gpt-6-pro`.
- **Prompts and answers:** each prompt had a prompt line and a response line with the same thread ID. Claude copied one answer with the Copy button (591 characters). The response line had the same text, with the same Markdown.
- **Web search:** one tool-call line and two tool-response lines of `web.run`, with the queries and the list of results.
- **Subagents:** with medium effort, the model started no subagent. It wrote that it had no access to subagents, and wrote the stories itself. With `gpt-6-pro`, the same prompt started three subagents: `/root/mystery`, `/root/comedy` and `/root/family`. Each had a tool-call line, a `not-available` gap line in its thread, a tool-response line, and a complete response line with `parentThreadId`. Claude opened `/root/comedy` in the page. Its final response had the same text as its response line.
- **Files:** a text file (434 bytes) and a CSV file (21,500,002 bytes) in one prompt. Each file had one file-upload line, with its name, size and media type. The attachment line of the prompt listed both files, with the file IDs of the file-upload lines.
- **The image:** Claude attached a PNG file of 199,350 bytes. The page changed it to WebP before the upload, so the file-upload line has `live-run-picture.webp`, 22,474 bytes and `image/webp`. The prompt line had the text that Claude typed, and the attachment line listed the image. Thus `conversation-with-image.request.json` and the reader need no change (item 6b).
- **The stopped answer:** Claude stopped an essay with the Stop button. Sorted by `seq`, the log had a response line with the text so far (1,615 characters) and `complete: false`, and then a `user-stopped` error line. In the file, the error line came first, as in the live check of item 4.
- **The quit while an answer streams:** Claude quit the app with Cmd+Q while a long story streamed. The response line had the text so far (1,340 characters) and `complete: false`. There was no gap line and no error line. The app started again with the same data folder, and was still signed in.
- **Markup:** the two long answers started with ChatGPT's markup `:::writing{variant="document" …}`, which the page showed as a document card. Rule 9 keeps this markup as ChatGPT sent it.
- **Gap and error lines:** the only gap lines were the three `not-available` gap lines of the subagents. The only error line was the `user-stopped` line. Each answer got its response line, so the run showed no sign of a request in a worker, or of `resume_sse_endpoint`.
- **Clean log:** no `eyJ`, `Bearer`, `authorization`, `oai-` header name, `chatgpt-account-id`, `cookie`, `conversationId=` or signed query (`sig=`, `se=`, `sp=`). No address of the storage host, because no `PUT` failed.
- **The page (step 4):** sign-in, prompts, uploads, answers, the subagent panel and Copy operated as in Chrome. No bot check came. The app quit in 0.98 seconds after the stopped answer, and in 0.62 seconds while an answer streamed. The app wrote no error to its console in any run.
- **A kill after the sign-in:** the first app process got a SIGTERM soon after the sign-in, before the first prompt. Chromium had written the cookies, and the next start was signed in.
- **The workspace (step 5): not done.** The account has only one workspace, "Personal account". Thus the run cannot show how the requests of a company workspace differ. The item 5b sample showed a `chatgpt-account-id` header on the page's requests to `/backend-api/`. Do step 5 with an account that has a company workspace, to find out if this header, or another, tells the workspace.
- **How the run was done:** a click through the accessibility interface did not open the file dialog. Chromium opens it only after a real click. For the files, and for the steps while the window was on another desktop, Claude used full-screen control, with the owner's approval.

### The late answer of 6 Pro: the finding of 8 December 2026

**The question.** The live check of item 8 of the plan "Policy file and records to OTEL" ([pull request 40](https://github.com/tomer-mayara/lucidio/pull/40)) sent a prompt with `gpt-6-pro`. The thinking line and the response line came about 38 seconds after the prompt line. A screenshot of the page still showed "Thinking". Does the reader write the response line too early, and does the real answer then get no line?

**The answer.** No. The reader writes the lines at the correct time, with the full answer. The model takes more than 30 seconds before its first visible text. The screenshot showed an old picture of the window.

**Historical check.** On 8 December 2026, Claude used the development recorder and the former `LUCIDIO_PRODUCT_URL` setting to open ChatGPT with `gpt-6-pro` and “Hello” in the prompt box. That setting now stops startup (rule 17). Claude clicked Send twice, each time in a new chat. A script in the scratch folder gave the events of each recording to `ChatGptReader` in order and kept the lines. Claude deleted the recordings after the check.

**What the page sends and gets for 6 Pro.** The two runs had the same order of events. The times are from the prompt.

1. `POST /backend-api/f/conversation` with the model `gpt-6-pro`. Its stream has the delta encoding, `resume_conversation_token`, `stream_handoff` and `[DONE]`. The request ends after 13 seconds with `net::ERR_ABORTED`.
2. The reply to the subscribe command of the topic has the same three items in its `catchups`.
3. At 13 to 14 seconds, the topic sends a new delta encoding, and the prompt again, as a user message.
4. Until 30 seconds, the topic sends only `heartbeat` messages. Then it sends a hidden message (`model_editable_context`) and a `thoughts` message with no thoughts.
5. At 33 and 34.5 seconds, the topic sends the `reasoning_recap` and the answer, within 0.1 seconds. The `server_ste_metadata` item has `server_ttfvt_ms` 33,019 and 34,386: the time to the first visible text, in ms.
6. About 3.5 seconds later, the topic sends `message_stream_complete`, `[DONE]` and `done`. Then the page reads the conversation with `GET /backend-api/conversations/<id>`.

This is the form of `conversation-handoff.frames.json`, from the live check of 2 December 2026. The reader tests "after a hand-off, …" and the scratch-pad tests use that fixture.

**The lines that the app writes.** Each run gave three lines, with one thread ID and `seq` 1 to 3, and no gap line or error line. The times are from the prompt line.

| Line | `time` | Written | Content |
|---|---|---|---|
| `prompt` | 0 | At the `resume_conversation_token` event, which gives the conversation ID of the new chat | "Hello" and `gpt-6-pro` |
| `thinking`, `recap` | 33.2 s and 34.5 s | When the answer message comes | "Worked for a couple of seconds" and "Worked for a few seconds" |
| `response` | 33.2 s and 34.6 s | At `message_stream_complete`: 36.9 s and 37.8 s | The full answer, a short greeting of 30 and 31 characters, with `complete: true` |

The recap and the answer come together, so the two lines have almost the same time. The item 8 check also had a thinking line and a response line at the same time. Its 38 seconds is the same wait of 6 Pro. The wait changes from one prompt to the next.

**Why the page showed "Thinking".** In the second run, Claude minimized the window while the page showed "Thinking". After `done`, a screenshot of the minimized window still showed "Thinking". When the window came back on screen, the page showed the answer, with the text of the response line. For an Electron app, the screenshot tool shows a minimized window as it was when it was put away. Thus the most likely cause of the item 8 finding is an old picture of a window that was not on screen.

**Result.**

- The reader needs no change, and no new fixture.
- No answer comes after the response line. The answer on the page is the answer of the response line.
- In a live check, do not use a screenshot of a minimized or hidden window to tell what the page shows. Bring the window on screen first, or read the event log.
- The messages of 6 Pro have poll settings in their metadata: `poll_interval_ms` 10,000 and `poll_on_websocket_inactivity_ms` 30,000. In the two runs, the page did not poll during the answer. See "Risks".

## Risks

| Risk | Action |
|---|---|
| Sign-in fails in Electron. Google can block its sign-in in embedded browsers. On 1 December 2026, Google sign-in worked in the app. | Phase 0 task 11 tests the sign-in method that the employees use. The launcher in the brief is the fallback. |
| A sign-in host is missing from the list. The app sends that step to the default browser, which has no sign-in state, and the sign-in fails. Each sign-in method has its own hosts, for example Microsoft, Apple or the company's single sign-on. | The app prints each blocked host in development. Add the hosts of each sign-in method. Later, the policy gives them. |
| The app is killed soon after the sign-in, before a clean quit. Chromium writes cookies to disk at a clean quit, or later on its own. | The employee signs in again. Item 2 showed that a clean quit keeps the sign-in. |
| Passkeys. Synced passkeys in the app need the relying party (OpenAI or the identity provider) to name the app in its `apple-app-site-association` file. They are not likely to do this for Lucidio. | Use an account with no passkey. Phase 0 task 11 tests the sign-in method that the employees use. |
| The tap asked for the response body of each request that the reader reads. When the page never reads that body, the app was slow to close: about 10 seconds in a test with the stop request. On chatgpt.com, the app quit in 0.43 seconds after three stops. | Item 6 reads only the request body of the stop, and of the claim of an upload. Since the retro review of item 7, the tap does not ask for the body of an HTTP error. Item 10 gives each CDP command a time limit. The live run checks the quit again. |
| ChatGPT changes its upload flow. It used a new flow on 2 December 2026, and both flows on 4 December 2026. | A gap line shows an upload that the reader cannot read (item 9). The live run attaches files again. |
| `NetworkTap` handles the CDP events one at a time, in their order. If a CDP command never ends, the capture stops, and the events after it stay in memory. `Network.enable` already has a 5-second limit. | Item 10 gives each command a time limit. |
| CDP marks `streamResourceContent` experimental. A Chromium update can change it. | The interface test of `NetworkTap` checks it in Electron. Run it for each Electron update. |
| ChatGPT changes its requests. | Gap lines show it (rule 13). Later, the reading rules become signed data, as "Updates of the app" in the brief says. |
| ChatGPT moves the requests to a worker. The tap does not see them, and no gap shows it. | The live check of item 3 found no worker. The live run checks again. If it occurs, attach to workers with `Target.setAutoAttach`. |
| The page uses the other way that the hand-off offers, `resume_sse_endpoint`, instead of the WebSocket. The live check did not see it. | The live run of item 3b checks that response lines appear. If the page uses the endpoint, read it as an answer stream. |
| The page gets a long answer of 6 Pro from a poll, not from the topic. The messages of 6 Pro have `poll_interval_ms` and `poll_on_websocket_inactivity_ms` in their metadata. The reader does not read `GET /backend-api/conversations/<id>`. The catch-up items of the topic come in the first second, so the 60-second limit of rule 13 gives no gap line. Then the answer has no response line and no gap line. | On 8 December 2026, the page did not poll during two short answers (see "The late answer of 6 Pro"). A live check with a long 6 Pro answer, while the WebSocket is down for more than 30 seconds, finds out if the page polls. |
| ChatGPT's bot checks refuse the app. | Only the `Network` domain, and no page scripts. The live run checks this, because Playwright changes what the page sees in CI. |
| The page gets only the start and the end of a subagent. The app's own request for the final response can fail, change, or look unusual to ChatGPT. | The owner allowed the request (rule 1). Item 5b keeps it to one request for each subagent, in the form of the page's request, and writes an error line when it fails. In the live check of item 5b, ChatGPT answered each of the three requests. The live run checks again. |
| The app's own request needs the page's sign-in. A mistake could write the token to the log or to a file, or send it to another host. | See the security review of item 5b. |
| A personal account and a company account with the same email look the same in the log. | The live run finds how the requests show the workspace. The live run of 6 December 2026 had only a personal workspace: do step 5 again with a company account. |
| Vendor terms | Phase 0 task 10. |

In the spike, the lines contain prompts, answers, tool outputs and the employee's email. They are in a local file on the owner's laptop, and hold only prompts written for the tests. Open decision 10 is closed: by default, a record has the facts and the text, and the customer can turn off the text. The legal check in the brief covers the lines about each employee.

## Sources

- [Electron Debugger](https://www.electronjs.org/docs/latest/api/debugger): `sendCommand`, and the end of the session when DevTools opens.
- [Electron security](https://www.electronjs.org/docs/latest/tutorial/security): permission requests, navigation and new windows.
- [Electron app API](https://www.electronjs.org/docs/latest/api/app): `app.isPackaged` and `app.configureWebAuthn`.
- [CDP Network domain](https://chromedevtools.github.io/devtools-protocol/tot/Network): `streamResourceContent`, `getResponseBody` and the timestamps.

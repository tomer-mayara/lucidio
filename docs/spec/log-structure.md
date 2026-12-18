# Lucidio app event log line structure

Draft · Format version 2 · 17 December 2026

Lucidio records activity in its own browser on the employee's laptop. It evaluates the policy in observe mode and lets each action proceed. This guide describes the event log of the current build.

| Build | Web products offered by default | Default event log folder on macOS |
|---|---|---|
| Packaged app | ChatGPT Web and Claude Web | `~/Library/Application Support/Lucidio/event-log/` |
| Development app (`bun run app`) | ChatGPT Web and Claude Web | `~/Library/Application Support/Lucidio Development/event-log/` |

The packaged app offers ChatGPT Web and Claude Web, and ignores `LUCIDIO_PRODUCTS`. In development, `LUCIDIO_PRODUCTS` can restrict the list. An unset or empty value offers both web products. Mac apps are disabled in both builds.

Each window loads only the selected product at first. Once a page loads, capture continues when the employee switches to another product. All pages in one run share the policy, event log and sequence counter. Each page tracks its own account, even when two windows share a product's sign-in.

## Contents

- [The files](#the-files)
- [Rules for all lines](#rules-for-all-lines)
- [Fields on each line](#fields-on-each-line)
  - [The user of a line](#the-user-of-a-line)
- [Line types](#line-types)
  - [prompt](#prompt)
  - [attachment](#attachment)
  - [response](#response)
  - [tool-call](#tool-call)
  - [tool-response](#tool-response)
  - [thinking](#thinking)
  - [file-upload](#file-upload)
  - [error](#error)
  - [gap](#gap)
- [How to read a conversation](#how-to-read-a-conversation)
- [Records in OTEL](#records-in-otel)
  - [Find lost lines](#find-lost-lines)
- [What the log contains](#what-the-log-contains)
- [Limits of format version 2](#limits-of-format-version-2)
- [Changes from format version 1](#changes-from-format-version-1)
  - [Products that your program does not know](#products-that-your-program-does-not-know)
- [The exact definition](#the-exact-definition)

## The files

- The `event-log/` folder contains line files and run files. In development, `LUCIDIO_DATA_DIR` changes the data folder and `LUCIDIO_EVENT_LOG` sets the log folder directly. Turning capture off or using the separate [traffic recorder](../../README.md#run-the-lucidio-app) writes no event log.
- The app creates the folder with permissions `0700` and the files with `0600`. It keeps the permissions of an existing folder.
- Each `.jsonl` file uses UTF-8 [JSON Lines](https://jsonlines.org/). The app appends one JSON object per line as soon as the reader writes it.
- The app closes the file at 1 MiB or 1,000 lines. A line that would exceed the limit starts a new file. A single larger line gets its own file. When the sender has no older files to send, it checks for new lines every five seconds and closes the open file for delivery.
- Each start of the app is a run, with a new random run ID. Each run has a run file. Its name ends with `.run.json`. It has one JSON object, with the run ID (`runId`), the start time (`start`) and the version of the app (`appVersion`).
- The app reads only `runId` and `appVersion` from a run file, and ignores the other fields. Thus a later version of the app can add fields to the run file. When the run file of a run is missing, is not JSON, or has another run ID, the app sends the lines of that run with no `service.version`.
- The file name starts with the run's UTC start time, with `-` in place of each `:`, followed by the run ID. Line files add a nine-digit number, as in `2026-12-01T14-02-55.120Z_5b1f0c9e-2d7a-4c1e-9a43-0f6d2b8e7a10_000000001.jsonl`. Sorting by name gives the file order within a run.
- The sender recognizes this file name format across versions. After a rollback, it can send lines that a later version left in the folder. Each line keeps its original format. The active policy can remove text before transmission (see [Records in OTEL](#records-in-otel)).
- The app does not change a line after it writes it.
- The folder is a send buffer. The app deletes a file after your log tool accepts it through OpenTelemetry (OTEL). If the sender splits a file into smaller requests, it replaces the file with the remaining lines after each accepted request. [Records in OTEL](#records-in-otel) explains partial success and refused records.
- The limit for the line files of all runs together is `records.localLimitMiB` in the [policy file](policy-file.md), or 100 MiB without an active policy. The app keeps earlier lines and counts new lines that do not fit. It reserves space for a `log-full` gap line with that count. It writes the gap just before the next line that fits or when the app quits. Reducing the limit preserves existing lines. If the folder exceeds the new limit, the app counts further losses until space becomes available.
- When the app deletes the last line file of an earlier run, it also deletes the run file of that run. At the start, it deletes the run file of each earlier run that has no line file. It keeps the run file of the current run.
- The employee can change or delete the files. Do not use them as proof against the employee.

## Rules for all lines

1. **Identify the run.** One app start gives one run. The pair of run ID and `seq` identifies one line across all products and windows. In OTEL the run ID is `service.instance.id`. Locally, use the run ID in the file name.
2. **Sort by `time`, then by `seq` within a run.** File order can differ. For example, the first ChatGPT prompt can wait for the conversation ID. Each line has one type. A prompt and its answer are separate lines.
3. **Link the lines.**
   - Group conversations by `product` and `threadId`. Each product assigns its own IDs.
   - Within a conversation, match the attachment line to its prompt by `messageId`. A response has no `messageId`.
   - Within a product, match a file-upload line to an attachment by `fileId` when both have it. File names alone can be ambiguous.
   - A Claude file-upload line with no `fileId` and with the time of a prompt line is a file that the page sent inside that prompt (see [File references](#how-to-read-a-conversation)). A Claude upload line has no `fileId` only when the upload response gave none.
   - The error line of a failed upload has the `fileId` of the file, when the app knows it.
   - A ChatGPT subagent has its own thread. Its start and end appear in the conversation with a `subagentThreadId`. Its own lines use that ID as `threadId` and the conversation ID as `parentThreadId`.
4. **No null values.** An optional field that has no value is absent. It is never `null`.
5. **No other fields.** A line has only the fields in this document. A later format version can add fields or types, or change a meaning. It then changes `formatVersion`. A later version of the app can add a value of `product` with no new format version (see [Products that your program does not know](#products-that-your-program-does-not-know)).

## Fields on each line

| Field | Type | Present | Meaning |
|---|---|---|---|
| `formatVersion` | number | Always | The current build writes `2`. Earlier lines can have `1` (see [Changes from format version 1](#changes-from-format-version-1)). |
| `time` | string | Always | When the event occurred in UTC, with milliseconds, for example `"2026-12-01T14:03:07.412Z"`. Each line type says which moment this is. |
| `seq` | number | Always | The run's counter starts at 1 and advances by one per line. The app can reserve a number before it writes a line. |
| `product` | string | Always | `"chatgpt-webapp"` for ChatGPT Web or `"claude-webapp"` for Claude Web. |
| `source` | string | Always | `"browser"` for the app's browser. |
| `user` | string | Always | The email of the employee's account as known to the page's reader when the work of the line started, or `"unknown"` when it has no email. See [the user of a line](#the-user-of-a-line). |
| `type` | string | Always | One of `prompt`, `attachment`, `response`, `tool-call`, `tool-response`, `thinking`, `file-upload`, `error` or `gap`. |
| `threadId` | string | Each type says | The AI product's ID of the conversation, or of the thread of a subagent. |

**ChatGPT** supplies the ID of a new conversation in the answer stream. If the first request ends or capture stops before the ID arrives, the reader uses `new:` followed by the prompt's message ID, for example `"new:22222222-2222-4222-8222-222222222201"`. The prompt and any error for that request share this ID.

**Claude** supplies the conversation ID in the prompt request. The reader uses it as `threadId` from the first prompt.

### The user of a line

Each page has its own reader, and each reader keeps the email of the last account response of its page.

- **Claude.** A successful sign-out, an account response with a null account or an account with no email resets `user` to `"unknown"`. A sign-out with a status from 200 to 299 resets it also when the browser did not give its body. Then a `not-available` gap comes first.
- **ChatGPT.** An empty email resets the user, but a missing email field leaves it unchanged.
- **The order.** A late response of an account request does not change the user after a Claude sign-out that succeeded after its request. It also does not change the user when the response of a newer account request already set the user. A newer request that failed or gave no user does not stop it.
- **Work that ends later.** A line names the user at the start of its work, also when the line comes after a sign-out or a change of account. The lines of an answer name the user of its prompt line. An error line names the user at its request. The lines of the app's own request for the result of a ChatGPT subagent name the user of the turn. A Claude upload line names the user at the upload request.

## Line types

### prompt

The employee sends a prompt or asks for another answer. The time is when the browser sent the request.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `threadId` | string | Always | The conversation. |
| `messageId` | string | When the request supplies it | The AI product's ID of the prompt's message. |
| `model` | string | When known | The model named in the request or, for Claude, the last known model of that conversation. |
| `text` | string | When the request has text and the policy keeps it | The text that the employee sent. |
| `policy` | object | When the app has a policy | What the policy would decide for this prompt. See the table below. |
| `textRemoved` | boolean | When the policy removed the text | Always `true`. The policy turned off the text of the records, so the line has no `text`. |

```json
{"formatVersion":2,"time":"2026-12-01T14:05:12.031Z","seq":21,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"prompt","threadId":"11111111-1111-4111-8111-111111111111","messageId":"22222222-2222-4222-8222-222222222203","model":"gpt-6-2","text":"Compare these files"}
```

**ChatGPT** can send an empty text part with an image. Then `text` is empty. A request for another answer or a message with no text parts has no `text`. With web search on, the text can start with `@Web search `.

**Claude** sends the text that the employee typed. When the employee pastes a long text, the page of Claude can show it as an attached file and send it inside the prompt with no name. The `text` then has the typed text, one line feed (`\n` in JSON) and the pasted text. Two pasted texts come in the order of the request, each after one line feed. A pasted text gets no attachment line and no file-upload line. It is not known from which length the page sends a pasted text in this way. A prompt line needs text: a request with no typed text and no pasted text gives an `unreadable-request` gap. A prompt with files and no text gives only this gap: its files get no attachment line, and a file inside the prompt gets no file-upload line. A prompt with only a pasted text gives a prompt line whose text starts with the pasted text.

When the request omits the model, the reader uses the last model it saw for this conversation on this page. It takes the model from a prompt, a model change, a conversation event, or a list of the messages of the conversation (see [gap](#gap)). It omits `model` if none is known. A failed model change gives an error line and the reader keeps the requested model. Later decisions can therefore use a model the service did not apply.

Claude can retry a prompt. The reader skips a duplicate prompt, with its attachment and file-upload lines, when the last prompt line of the page has the same conversation ID, message ID, text, model and files. The text includes each pasted text. The files must have the same order, names and IDs, and each file must come the same way: uploaded, or sent inside the prompt. Without a message ID, each attempt gives a prompt line. Each failed attempt gives its own error line, with the user who sent that attempt.

**Policy fields**

| Field | Type | Present | Meaning |
|---|---|---|---|
| `decision` | string | Always | Either `permit` or `would-block`. The request proceeds in both cases. |
| `rule` | string | When a rule applies | The `id` of the rule that gave the decision. |
| `policyId` | string | Always | The `id` of the policy file. It tells you which version of the policy decided. |

The [policy file](policy-file.md) can have one model rule for each product. If the product has no rule or the prompt line has no `model`, the decision is `permit` with no `rule`. Otherwise an exact match, including case, gives `permit` and any other model gives `would-block`.

In this example, the model is outside the allowed list and the policy turns off text.

```json
{"formatVersion":2,"time":"2026-12-01T14:12:20.004Z","seq":50,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"prompt","threadId":"11111111-1111-4111-8111-111111111111","messageId":"22222222-2222-4222-8222-222222222209","model":"gpt-6-pro","policy":{"decision":"would-block","rule":"finance-chatgpt-models","policyId":"finance-2026-12-07"},"textRemoved":true}
```

### attachment

The reader writes one attachment line when the prompt has a message ID and at least one recognized file with a name. The line takes the prompt's time and the next `seq`. Files without names are omitted.

In Claude, the page uploads some files and sends others inside the prompt. The line lists the uploaded files first, and then the files sent inside the prompt, each in the order of the request. A file sent inside the prompt has no `fileId`. A prompt with a message ID and only such files also gets an attachment line. A text that the employee pasted is part of the prompt's `text`, not a file.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `threadId` | string | Always | The conversation. |
| `messageId` | string | Always | The ID of the prompt's message. The prompt line has the same `messageId`. |
| `files` | array | Always | The files, in the order of the request. It has one item or more. |

**Fields of each item in `files`**

| Field | Type | Present | Meaning |
|---|---|---|---|
| `name` | string | Always | The file name, as the prompt names it. It can be different from the name in the file-upload line, for example `expenses(1).csv` for `expenses.csv`. |
| `fileId` | string | When known | The AI product's ID of the file. Use it to find a matching file-upload line for the same product. |

```json
{"formatVersion":2,"time":"2026-12-01T14:05:12.031Z","seq":22,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"attachment","threadId":"11111111-1111-4111-8111-111111111111","messageId":"22222222-2222-4222-8222-222222222203","files":[{"name":"expenses.csv","fileId":"file-AbC123"},{"name":"budget, final.xlsx","fileId":"file-DeF456"}]}
```

### response

The app writes the response when the answer ends. Its time is when the first nonempty text arrived. If an answer message has no text, Claude uses the first event of that message and ChatGPT uses the end of the answer.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `threadId` | string | Always | The conversation, or the thread of a subagent when the line has a `parentThreadId`. |
| `text` | string | Always, except when the policy removed the text | The text of the answer that the app received. ChatGPT marks a citation with characters that most programs do not show. The app writes such a marker in a readable form, for example `[cite: turn0search1]`. Other markup, for example `:::writing{…}` around a story, stays as ChatGPT sent it. |
| `complete` | boolean | Always | `true` when the reader saw the answer finish normally. A cut-off answer or a stopped Claude answer has `false`. |
| `parentThreadId` | string | Only for the final response of a subagent | The conversation of the turn that started the subagent. The `threadId` is then the thread of the subagent. |
| `textRemoved` | boolean | When the policy removed the text | Always `true`. The policy turned off the text of the records, so the line has no `text`. |

The final response of a ChatGPT subagent has its own thread. Its time is when the subagent ended, or when the main answer ended if the app missed the subagent's end. The app requests the result at the end of the main answer. Its `seq` can therefore be higher than the `seq` of later events.

**Claude** takes the text of the response only from the text blocks of the answer. Two text blocks are separated by an empty line (`\n\n` in JSON), in the order of their first nonempty text. The output of a command goes to its [tool-response](#tool-response) line and not to the response.

An [error](#error) in the same conversation can explain an incomplete answer. Closing the page or quitting during an answer can give a partial response without an error. A page crash also gives a `capture-stopped` gap. An unreadable event can replace the response with a [gap](#gap). In ChatGPT and Claude, an event of the answer stream that is larger than 4 MiB also ends the answer: the response has the text so far, `complete` is `false`, and one `unreadable-response` [gap](#gap) follows in the same thread.

In Claude, an answer that started but did not finish gets its response with the text so far and `complete: false` in four cases:

- No open stream of its conversation that the reader can read is left, because the last one ended, failed, was aborted or was [lost](#gap). A stream that sent its last frame no longer counts, and its later end or abort does not end the answer: the page opens the next stream at the same time, and the answer can go on in it.
- An event of the answer stream is larger than 4 MiB (see above).
- The next prompt of the conversation comes with another answer message ID. A try of the same prompt keeps the answer open.
- Capture stops.

```json
{"formatVersion":2,"time":"2026-12-01T14:05:14.270Z","seq":23,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"response","threadId":"11111111-1111-4111-8111-111111111111","text":"expenses.csv has 54 data rows. budget, final.xlsx has 12.","complete":true}
```

### tool-call

The AI agent calls a tool while it answers, for example a web search. The time is when the call came.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `threadId` | string | Always | The conversation. |
| `tool` | string | Always | The name of the tool, as the AI product gives it. ChatGPT's web search is `web.run`. |
| `input` | string | When the AI product sends it, and the policy keeps the text | The input of the call, for example the code that ChatGPT runs. ChatGPT does not send the input of its web search. The app writes ChatGPT's markers in a readable form, as in the `text` of a response line. |
| `subagent` | string | Only for the start of a subagent | The name of the subagent, for example `"/root/story_review"`. The `tool` is then `"subagent"`. |
| `subagentThreadId` | string | Only for the start of a subagent | The thread of the subagent. The lines in that thread have this `threadId`. |
| `textRemoved` | boolean | When the policy removed the input | Always `true`. The policy turned off the text of the records, so the line has no `input`. |

In Claude, each tool block of the answer gives a call. Its name can be short, such as `search_web`, or include the connector, as in `mcp__<connector>__<tool>`. The call keeps the time of the first event of the block, even if the input arrives later.

A ChatGPT subagent is a second agent that starts during an answer. Its start is a tool-call line with the tool `subagent`, and its end is a tool-response line with the same `subagent` and `subagentThreadId`. ChatGPT does not give the task of a subagent, so its tool-call line has no `input`.

```json
{"formatVersion":2,"time":"2026-12-01T14:03:09.105Z","seq":12,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"tool-call","threadId":"11111111-1111-4111-8111-111111111111","tool":"web.run"}
```

### tool-response

A tool gives its result to the AI agent. Use the product, conversation, tool name and event order to associate results with calls. The format has no tool call ID. A ChatGPT call can have multiple responses.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `threadId` | string | Always | The conversation. |
| `tool` | string | Always | The name of the tool. |
| `output` | string | When the reader recognizes output and the policy keeps it | The result as text. A tool-response line can name the tool without giving its output. |
| `subagent` | string | Only for the end of a subagent | The name of the subagent, for example `"/root/story_review"`. The `tool` is then `"subagent"`. |
| `subagentThreadId` | string | Only for the end of a subagent | The thread of the subagent. The lines in that thread have this `threadId`. |
| `textRemoved` | boolean | When the policy removed the output | Always `true`. The policy turned off the text of the records, so the line has no `output`. |

**ChatGPT** uses the time of the tool response. The app makes file references readable, for example `[filecite: turn0file0, L20-L30]`. For web search, one response lists the queries, one per line. The next lists results such as `[turn627807news0] Snow in Paris — https://www.example.com/snow`. The reference matches the citation in the answer. A subagent's final text is a response in its own thread.

**Claude** gives one tool-response line per completed tool block. A block still running when the answer ends has only its call. The line takes its `seq` when the block finishes. It uses the time of the output event, or the finish time if no output arrives. The reader extracts two forms of output:

- **A list of pages,** for example of a web search or of the tool that reads a page. Each page with an address gives one line of text in the form `title — address`, or the address alone if the title is missing.
- **The output of a command,** as one text. The tool-call line has the command as its `input`.

The reader does not read other forms, so their lines have no `output`. Such forms are the output of a tool of a connector, so the log does not have the data that a connector gave to Claude, and the output of a tool that writes or edits a file. An empty output, a list with no page that has an address, and a block that finishes with no output also give no `output`.

```json
{"formatVersion":2,"time":"2026-12-01T14:03:10.250Z","seq":13,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"tool-response","threadId":"11111111-1111-4111-8111-111111111111","tool":"web.run","output":"genui_run result of <WeatherLiveSource location \"Paris, France\" />:\n\nParis, France: cloudy, 7 °C (45 °F)."}
```

### thinking

The `thinking` line represents a scratch pad entry that the product supplies for display during an answer. Its time is when the entry first appeared in the stream. The reader assigns `seq` when the entry is ready to write.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `threadId` | string | Always | The conversation. |
| `kind` | string | Always | ChatGPT uses `note` for a short note, `thought` for a step summary and `recap` for elapsed time. Claude uses only `thought`. |
| `text` | string | Always, except when the policy removed the text | The text that the page shows. |
| `textRemoved` | boolean | When the policy removed the text | Always `true`. The policy turned off the text of the records, so the line has no `text`. |

ChatGPT writes a line only for an entry that the page shows: an entry of an assistant message that the last metadata of the message does not hide.

Claude writes one `thought` line per thinking block with text. The reader joins nonempty parts with one line feed (`\n` in JSON). It writes a completed block once. If the answer ends first, it writes the parts received so far. An empty block gives neither a line nor a gap.

```json
{"formatVersion":2,"time":"2026-12-01T14:03:08.512Z","seq":10,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"thinking","threadId":"11111111-1111-4111-8111-111111111111","kind":"note","text":"I'll search the web for today's weather in Paris."}
{"formatVersion":2,"time":"2026-12-01T14:03:09.020Z","seq":11,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"thinking","threadId":"11111111-1111-4111-8111-111111111111","kind":"thought","text":"Searched for the weather in Paris"}
{"formatVersion":2,"time":"2026-12-01T14:03:11.004Z","seq":14,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"thinking","threadId":"11111111-1111-4111-8111-111111111111","kind":"recap","text":"Worked for 4s"}
```

### file-upload

The browser starts to upload a file. The file can go to the product even if the employee never sends the prompt. A file-upload line has the time the browser started sending the file and has no `threadId`. Use a matching [attachment](#attachment) to find the prompt.

- **ChatGPT** can have both a file-upload line and an error for the same file. The upload line alone does not establish success.
- **Claude** sends a file in one of two ways.
  - **An upload.** The reader gets the name, size and optional file ID and media type from the upload response. It writes the line at the end of the response and assigns its `seq` then. The line has the time of the upload. A response with no file ID gives a line with no `fileId`. A failed upload gives an error with no `fileId` and no file-upload line.
  - **Inside the prompt.** The page sends the file in the prompt request, with no upload. The line has the name, size and optional media type from the request, and no `fileId`. It has the time of the prompt line. The lines of these files come in the order of the request, right after the attachment line of the prompt, or right after the prompt line when the prompt has no message ID. A file with no size in the request has `sizeBytes` 0. The log does not have the text of the file. See [File references](#how-to-read-a-conversation) to link the line to its prompt.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `fileId` | string | When known | The AI product's ID of the file. |
| `name` | string | Always | The file name. |
| `sizeBytes` | number | Always | The size of the file, in bytes. |
| `mediaType` | string | When known | The media type, for example `"text/csv"`. |

```json
{"formatVersion":2,"time":"2026-12-01T14:04:51.884Z","seq":18,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"file-upload","fileId":"file-AbC123","name":"expenses.csv","sizeBytes":2048,"mediaType":"text/csv"}
```

### error

An error line records a request failure or an attempt to stop an answer. The time is when the browser received HTTP status 400 to 599, the connection failed or the employee sent the stop request. A refusal in the model's own text belongs in a response. If the page cancels a browser request, for example during a reload, the cancellation gives no error line.

**ChatGPT** writes an error for a failed prompt request. If the answer started, a response with the text so far and `complete: false` can precede the error. A connection failure after the answer finished or moved to a WebSocket gives no error for the original request. A stop can give one `user-stopped` error for the latest incomplete answer in a thread.

**Claude** sends the prompt and receives the answer on separate requests.

- The page can send a failed prompt again with the same IDs. Each failed attempt gives its own error line. Before the answer starts, a failed attempt drops the pending answer only when no other attempt is pending and none succeeded. After a failed attempt, the reader also drops it when the last pending attempt ends with an abort, a redirect or a status that is not from 200 to 299. Then the answer gets no line. If the answer already started, the reader keeps reading the stream. The log can then have both an error and a complete response.
- A stop affects only an open answer with the matching answer message ID. The first stop gives a `user-stopped` error. The reader keeps any later text and marks the response incomplete. If no event identifies that answer, the stop gives no response line and no gap for the missing answer. An event that the reader cannot read, or a list of the messages while the answer is open, still gives its gap. A stop after the answer ended gives no `user-stopped` error.
- A failed stop request gives its own error. If all stops fail before the answer ends, the answer can finish normally. The original `user-stopped` error stays in the log, and a new stop gives another `user-stopped` error. A failure after the answer ended leaves the response unchanged.
- A failed account or sign-out request gives no error line. A failed stream that already delivered an event gives no error if its conversation has no open answer. A failed stream that already sent its last frame gives no error.
- In a break of the network, each stream request that fails before it delivers an event gives an error with the category `network`, also when the app lost no data. The page tries again while the network is off, so a long break can give many error lines.

Upload errors have no `threadId`. A failed ChatGPT request that sends or claims the file includes the `fileId` when known. A large file can use several requests. Each failed request gives its own error. The upload `endpoint` can be on a storage host.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `threadId` | string | When known | The conversation of the request, or the thread of a subagent when the line has a `parentThreadId`. |
| `category` | string | Always | The kind of error. See the table below. |
| `endpoint` | string | Always | The method, the origin and the path of the request. It has no query string. |
| `httpStatus` | number | When the AI product answered with an error | The HTTP status, from 400 to 599. |
| `detail` | string | When the connection failed and the browser supplied a detail | The browser's error text, for example `"net::ERR_CONNECTION_RESET"`. |
| `fileId` | string | When the request of an upload failed, and the app knows the file | The AI product's ID of the file. The file-upload line of the file has the same `fileId`. |
| `parentThreadId` | string | Only when the app's request for the final response of a subagent failed | The conversation of the turn that started the subagent. The `threadId` is then the thread of the subagent. |

| `category` | Meaning |
|---|---|
| `auth` | The AI product returned HTTP 401 or 403, for example after a sign-in expired. |
| `rate-limit` | The AI product refused because of too many requests, with HTTP status 429. |
| `server` | The AI product's service failed, with an HTTP status from 500 to 599. |
| `network` | The connection to the AI product failed. |
| `other` | Another HTTP status from 400 to 499. |
| `user-stopped` | The employee requested a stop. The request itself can still fail. |

```json
{"formatVersion":2,"time":"2026-12-01T14:07:30.016Z","seq":30,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"error","threadId":"11111111-1111-4111-8111-111111111111","category":"auth","endpoint":"POST https://chatgpt.com/backend-api/f/conversation","httpStatus":401}
```

In this ChatGPT example, the connection failed after the browser started to send the file.

```json
{"formatVersion":2,"time":"2026-12-01T14:04:51.884Z","seq":18,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"file-upload","fileId":"file-AbC123","name":"expenses.csv","sizeBytes":2048,"mediaType":"text/csv"}
{"formatVersion":2,"time":"2026-12-01T14:04:53.402Z","seq":19,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"error","category":"network","endpoint":"PUT https://files.example.com/files/00000000-0000-4000-8000-000000000001/raw","detail":"net::ERR_CONNECTION_RESET","fileId":"file-AbC123"}
```

### gap

A gap identifies data that the reader missed or the sender lost. The app cannot detect every loss, so a log without gaps can still be incomplete.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `reason` | string | Always | Why the app missed it. See the table below. |
| `message` | string | Always | What the app could not read, and why, for people. It names field names and URL paths. It never contains a prompt, an answer or another value from the traffic. |
| `threadId` | string | When known | The conversation, or the thread of a subagent when the line has a `parentThreadId`. |
| `endpoint` | string | When there is a request | The method, the origin and the path of the request. It has no query string. |
| `fileId` | string | For an upload request, when the app knows the file | The AI product's ID of the file. The attachment line of the file has the same ID. |
| `parentThreadId` | string | Only in the thread of a subagent | The conversation of the turn that started the subagent. The `threadId` is then the thread of the subagent. |
| `lostLines` | number | Only for the reasons `log-full` and `refused-by-otel` | How many lines the app lost, from 1. The app gave each lost line a `seq`. Thus each lost line is a hole in `seq`. |

| `reason` | Meaning |
|---|---|
| `unknown-request` | An unrecognized POST received a successful event stream, or Claude sent an unfamiliar action to the known `PerformAction` endpoint. The latter gap can include a thread ID. |
| `unreadable-request` | A known request has an unexpected form. A prompt that the app cannot read gives no prompt or response line. A ChatGPT upload with no name or size can give this gap. |
| `unreadable-response` | A response or event has an unexpected form. The gap can replace an answer. A ChatGPT upload can lack an ID or upload address. A successful Claude upload response can lack a valid name or size. An event of an answer stream that is larger than 4 MiB also gives this gap. So do a missing Claude answer and a list of the messages of a Claude conversation while an answer is open (see below). |
| `capture-stopped` | The page crashed, its debugger detached or capture could not start. This gap covers outstanding requests at that stop. A started answer can give a partial response. At quit, this gap occurs only for a ChatGPT upload still awaiting a claim. It has the `fileId`. |
| `not-available` | The product did not supply the data, or the app could not get or decode a body. For a lost body, the message names the cause: the browser did not give the body in 5 seconds, the browser did not give the body, the body has a content encoding that the app cannot read, or the body is larger than 16 MiB. Only the first message names a time. A prompt in a Claude conversation whose answer stream the app lost also gives this gap (see below). So does the result of a ChatGPT subagent that the app did not ask for (see [Subagent results](#how-to-read-a-conversation)). |
| `log-full` | The event log on the laptop was full, so the app did not keep some lines. It keeps the earlier lines. `lostLines` tells how many lines the app did not keep. |
| `refused-by-otel` | Your log tool refused some lines that the app sent through OpenTelemetry (OTEL), and the app must not send them again. `lostLines` tells how many lines the log tool refused. The lines can be from an earlier run of the app. Then the hole in `seq` is in that earlier run. |

The first three reasons can indicate that a product changed its site. An event that is larger than 4 MiB is an exception. The time of a gap can differ from the time of the original request.

- **ChatGPT hand-off.** If a WebSocket sends no readable item or end signal within 60 seconds of a hand-off, the reader can write an `unreadable-response` gap with the hand-off time. A late answer can still give a response. An unreadable subagent marker gives a gap without suppressing the main answer.
- **ChatGPT reload after a hand-off.** When the page loads a new document after the hand-off, for example at a reload, the new page can continue the answer. If no readable item or end signal comes within 60 seconds of the new document, the answer is cut off: its response has the text so far and `complete: false`. The cut-off itself gives no gap. If nothing readable came on the topic since the hand-off, the answer also gets the `unreadable-response` gap of the hand-off, with the hand-off time. An answer with no text gets no response line.
- **Claude stream events.** An event that the reader cannot read, for a reason other than its size, gives an `unreadable-response` gap and ends any open answer in that conversation without a response line. The reader suppresses further such gaps until the next prompt request in that conversation.
- **A list of the messages of a Claude conversation.** An event with more than one message lists the earlier messages of its conversation. In the samples, the page asked for such a list when the employee opened a conversation from the list or loaded the page. The list gives no line, because the page only shows these messages again, and the reader takes the model of the conversation from it. If the conversation has an open answer, from its prompt to its end, the list gives an `unreadable-response` gap with the message "The stream lists the messages of the conversation while an answer is open." That answer ends without a response line.
- **A binary Claude stream.** At a load of the page, the stream can come as binary frames of the type `application/connect+proto`, with no event stream. The reader reads each frame as an event. No line tells which form a stream had.
- **Missing Claude answer.** If the stream delivered events after a prompt but none identified its answer, the next prompt in that conversation can trigger an `unreadable-response` gap. Its time is the next prompt's time. A failed stream, a stop that still applies or a stop of capture suppresses this missing-answer gap. After a failed attempt of the prompt, the gap also needs an attempt that succeeded.
- **An event larger than 4 MiB.** In ChatGPT and Claude, when one event of an answer stream passes 4 MiB before it ends, the app stops reading that response. In a binary Claude stream, a frame larger than 4 MiB does the same. The answer gets its response line with the text so far and `complete: false`, and one `unreadable-response` gap in the same thread. The message of the gap names the limit. An answer with no answer message yet gets only the gap. The response keeps the `seq` of its first text, so in ChatGPT the gap can come before the response in the file. In Claude, the page can keep sending answers in that stream. If no other open stream of that conversation can be read, each later prompt in that conversation gets an `unreadable-response` gap after any attachment and file-upload lines, until the reader sees a new stream request. If that request fails, or the page aborts it, before its response, the gaps start again.
- **Lost Claude stream.** The reader cannot read a stream that was open when capture stopped, or a stream whose response body the browser did not give. A stream that already sent its last frame does not count. The lost body gives a `not-available` gap that names its cause. When no other open stream of that conversation can be read, an answer that started ends with its response and `complete: false`. Then each new prompt line in that conversation gets a `not-available` gap after any attachment and file-upload lines, until the reader sees a new stream request. If that request fails, or the page aborts it, before its response, the gaps start again. The message tells which loss it is: "The answer stream of the conversation was open when the app stopped reading. The app cannot read this answer." or "The app lost the answer stream of the conversation. The app cannot read this answer."
- **Claude connectors.** A `POST /v1/toolbox/shttp/mcp/<connector ID>` with exactly one nonempty ID segment gives no line. A tool call in an answer still has its own tool line.

```json
{"formatVersion":2,"time":"2026-12-01T14:09:15.402Z","seq":33,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"gap","reason":"unreadable-request","message":"The body has no messages[0].content.parts.","threadId":"11111111-1111-4111-8111-111111111111","endpoint":"POST https://chatgpt.com/backend-api/f/conversation"}
```

This ChatGPT upload claim has no file name.

```json
{"formatVersion":2,"time":"2026-12-01T14:09:40.118Z","seq":35,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"gap","reason":"unreadable-request","message":"The body has no file_name.","endpoint":"POST https://chatgpt.com/backend-api/files/upload_reservations/file-AbC123/claim_and_finish","fileId":"file-AbC123"}
```

After a page crash, the app reloads the page and tries to resume capture.

```json
{"formatVersion":2,"time":"2026-12-01T14:11:02.540Z","seq":48,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"gap","reason":"capture-stopped","message":"The page crashed."}
```

In this example, the full buffer lost three lines. The gap comes just before the next line that fit. It takes its `seq` when written, so its number can be higher than that next line's. The gap uses the `product`, `source` and `user` of the last lost line.

```json
{"formatVersion":2,"time":"2026-12-01T14:12:30.118Z","seq":55,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"gap","reason":"log-full","message":"The send buffer on the laptop was full. The app did not keep the next lines.","lostLines":3}
```

Here the log tool refused two lines. The gap uses the `product`, `source` and `user` of the last line in the request. For this gap, a version 1 product of `"chatgpt"` or an unrecognized product becomes `"chatgpt-webapp"`.

```json
{"formatVersion":2,"time":"2026-12-01T14:13:05.007Z","seq":57,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"gap","reason":"refused-by-otel","message":"OTEL refused the lines. The app does not send them again.","lostLines":2}
```

## How to read a conversation

Select the `product` and `threadId` together. For a conversation that spans an upgrade, [include the earlier product ID](#changes-from-format-version-1). Remove redeliveries by run ID and `seq`. Sort by `time` and use `seq` to break ties within one run. Two windows can use the same conversation. The log has no window ID or direct link from a response to a prompt.

**Claude Web examples**

This synthetic conversation shows a search. The page named `claude-a` earlier in the conversation. The thinking line has two parts separated by a single line feed. The tool returns a list with one page.

```json
{"formatVersion":2,"time":"2026-12-16T14:00:00.100Z","seq":61,"product":"claude-webapp","source":"browser","user":"alex@example.com","type":"prompt","threadId":"33333333-3333-4333-8333-333333333333","messageId":"44444444-4444-4444-8444-444444444444","model":"claude-a","text":"When does the library open on Monday?"}
{"formatVersion":2,"time":"2026-12-16T14:00:00.400Z","seq":62,"product":"claude-webapp","source":"browser","user":"alex@example.com","type":"thinking","threadId":"33333333-3333-4333-8333-333333333333","kind":"thought","text":"Checking library hours.\nLooking for the Monday schedule."}
{"formatVersion":2,"time":"2026-12-16T14:00:01.100Z","seq":63,"product":"claude-webapp","source":"browser","user":"alex@example.com","type":"tool-call","threadId":"33333333-3333-4333-8333-333333333333","tool":"search_web","input":"library hours Monday"}
{"formatVersion":2,"time":"2026-12-16T14:00:02.100Z","seq":64,"product":"claude-webapp","source":"browser","user":"alex@example.com","type":"tool-response","threadId":"33333333-3333-4333-8333-333333333333","tool":"search_web","output":"Library hours — https://example.org/hours"}
{"formatVersion":2,"time":"2026-12-16T14:00:02.700Z","seq":65,"product":"claude-webapp","source":"browser","user":"alex@example.com","type":"response","threadId":"33333333-3333-4333-8333-333333333333","text":"The library opens at 9 a.m. on Monday.","complete":true}
```

In this synthetic prompt, the page uploaded `expenses.csv` and sent `notes.md` inside the prompt. The employee also pasted a text, which follows the typed text after one line feed. The file-upload line of `expenses.csv` has the time of its upload. The file-upload line of `notes.md` has no `fileId`. It comes right after the attachment line, with the time of the prompt. Claude then runs a command. Its output is in the tool-response line, and the response has only the text of the answer.

```json
{"formatVersion":2,"time":"2026-12-16T14:05:01.250Z","seq":70,"product":"claude-webapp","source":"browser","user":"alex@example.com","type":"file-upload","fileId":"55555555-5555-4555-8555-555555555501","name":"expenses.csv","sizeBytes":2048,"mediaType":"text/csv"}
{"formatVersion":2,"time":"2026-12-16T14:05:10.000Z","seq":71,"product":"claude-webapp","source":"browser","user":"alex@example.com","type":"prompt","threadId":"33333333-3333-4333-8333-333333333333","messageId":"44444444-4444-4444-8444-444444444446","model":"claude-a","text":"Compare these files with my notes\nQ1 notes: the sales rose in March."}
{"formatVersion":2,"time":"2026-12-16T14:05:10.000Z","seq":72,"product":"claude-webapp","source":"browser","user":"alex@example.com","type":"attachment","threadId":"33333333-3333-4333-8333-333333333333","messageId":"44444444-4444-4444-8444-444444444446","files":[{"name":"expenses.csv","fileId":"55555555-5555-4555-8555-555555555501"},{"name":"notes.md"}]}
{"formatVersion":2,"time":"2026-12-16T14:05:10.000Z","seq":73,"product":"claude-webapp","source":"browser","user":"alex@example.com","type":"file-upload","name":"notes.md","sizeBytes":300,"mediaType":"text/markdown"}
{"formatVersion":2,"time":"2026-12-16T14:05:11.500Z","seq":74,"product":"claude-webapp","source":"browser","user":"alex@example.com","type":"tool-call","threadId":"33333333-3333-4333-8333-333333333333","tool":"run_command","input":"wc -l expenses.csv"}
{"formatVersion":2,"time":"2026-12-16T14:05:12.100Z","seq":75,"product":"claude-webapp","source":"browser","user":"alex@example.com","type":"tool-response","threadId":"33333333-3333-4333-8333-333333333333","tool":"run_command","output":"55 expenses.csv"}
{"formatVersion":2,"time":"2026-12-16T14:05:12.900Z","seq":76,"product":"claude-webapp","source":"browser","user":"alex@example.com","type":"response","threadId":"33333333-3333-4333-8333-333333333333","text":"expenses.csv has 54 data rows. Your notes say that the sales rose in March.","complete":true}
```

In this break of the network, the page tried the stream of the conversation two times while the network was off. Each failed stream request gives an error line, although the app lost no data.

```json
{"formatVersion":2,"time":"2026-12-16T14:20:30.000Z","seq":90,"product":"claude-webapp","source":"browser","user":"alex@example.com","type":"error","threadId":"33333333-3333-4333-8333-333333333333","category":"network","endpoint":"POST https://claude.ai/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/StreamTimeline","detail":"net::ERR_INTERNET_DISCONNECTED"}
{"formatVersion":2,"time":"2026-12-16T14:21:00.000Z","seq":91,"product":"claude-webapp","source":"browser","user":"alex@example.com","type":"error","threadId":"33333333-3333-4333-8333-333333333333","category":"network","endpoint":"POST https://claude.ai/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/StreamTimeline","detail":"net::ERR_INTERNET_DISCONNECTED"}
```

**ChatGPT Web examples**

This request led to a web search.

```json
{"formatVersion":2,"time":"2026-12-01T14:03:07.412Z","seq":11,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"prompt","threadId":"11111111-1111-4111-8111-111111111111","messageId":"22222222-2222-4222-8222-222222222201","model":"gpt-6-2","text":"@Web search What is the weather in Paris?"}
{"formatVersion":2,"time":"2026-12-01T14:03:09.105Z","seq":12,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"tool-call","threadId":"11111111-1111-4111-8111-111111111111","tool":"web.run"}
{"formatVersion":2,"time":"2026-12-01T14:03:10.250Z","seq":13,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"tool-response","threadId":"11111111-1111-4111-8111-111111111111","tool":"web.run","output":"genui_run result of <WeatherLiveSource location \"Paris, France\" />:\n\nParis, France: cloudy, 7 °C (45 °F)."}
{"formatVersion":2,"time":"2026-12-01T14:03:10.877Z","seq":14,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"response","threadId":"11111111-1111-4111-8111-111111111111","text":"Paris, France, is currently cloudy with a temperature of 45°F (7°C).","complete":true}
```

The employee stopped this answer after the first words.

```json
{"formatVersion":2,"time":"2026-12-01T14:06:39.120Z","seq":25,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"prompt","threadId":"11111111-1111-4111-8111-111111111111","messageId":"22222222-2222-4222-8222-222222222205","model":"gpt-6-2","text":"Write a 3000-word story about a lighthouse keeper."}
{"formatVersion":2,"time":"2026-12-01T14:06:40.508Z","seq":26,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"response","threadId":"11111111-1111-4111-8111-111111111111","text":"The Last Light of Blackwater Point","complete":false}
{"formatVersion":2,"time":"2026-12-01T14:06:41.973Z","seq":27,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"error","threadId":"11111111-1111-4111-8111-111111111111","category":"user-stopped","endpoint":"POST https://chatgpt.com/backend-api/f/conversation"}
```

This prompt started a subagent. To include its lines, also select lines for the same product whose `parentThreadId` is the conversation ID.

```json
{"formatVersion":2,"time":"2026-12-01T14:10:01.006Z","seq":40,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"prompt","threadId":"11111111-1111-4111-8111-111111111111","messageId":"22222222-2222-4222-8222-222222222207","model":"gpt-6-pro","text":"Write a 600-word story about a lighthouse keeper"}
{"formatVersion":2,"time":"2026-12-01T14:10:05.118Z","seq":41,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"tool-call","threadId":"11111111-1111-4111-8111-111111111111","tool":"subagent","subagent":"/root/story_review","subagentThreadId":"66666666-6666-4666-8666-666666666601"}
{"formatVersion":2,"time":"2026-12-01T14:10:05.118Z","seq":42,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"gap","reason":"not-available","message":"ChatGPT does not give the task and the steps of a subagent to the browser.","threadId":"66666666-6666-4666-8666-666666666601","parentThreadId":"11111111-1111-4111-8111-111111111111"}
{"formatVersion":2,"time":"2026-12-01T14:10:31.904Z","seq":43,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"tool-response","threadId":"11111111-1111-4111-8111-111111111111","tool":"subagent","subagent":"/root/story_review","subagentThreadId":"66666666-6666-4666-8666-666666666601"}
{"formatVersion":2,"time":"2026-12-01T14:10:31.904Z","seq":45,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"response","threadId":"66666666-6666-4666-8666-666666666601","parentThreadId":"11111111-1111-4111-8111-111111111111","text":"The story is clear and complete.","complete":true}
{"formatVersion":2,"time":"2026-12-01T14:10:33.020Z","seq":44,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"response","threadId":"11111111-1111-4111-8111-111111111111","text":"Here is your story.","complete":true}
```

If the request for the subagent's final response fails, its thread has an error at the time of failure. This alternative example shows an HTTP 401 response from ChatGPT.

```json
{"formatVersion":2,"time":"2026-12-01T14:10:34.617Z","seq":45,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"error","threadId":"66666666-6666-4666-8666-666666666601","parentThreadId":"11111111-1111-4111-8111-111111111111","category":"auth","endpoint":"GET https://chatgpt.com/backend-api/flora/subagent/thread/turns","httpStatus":401}
```

**Subagent results**

- When an answer ends, the app asks for the final response of each subagent that the answer started or ended. It skips this step, with no line, when the answer is cut off: at a stop of capture, at a new document of the page with no readable answer in 60 seconds, or at an event larger than 4 MiB. A request that still waits when capture stops or the window closes does not go, and gives no line. The app writes a `not-available` gap, and sends no request, when it does not know the conversation ID, has no sign-in of the page, may not send the request, or when the account of the page changed after the turn started. A failed request gives an error line, as in the example above. A later answer can start the same subagent again. Its thread can therefore have several gap lines and response lines.
- If the app cannot read the start or the end of a subagent, the conversation has an `unreadable-response` gap line at that time. The app writes no other line for that start or end. The answer has its other lines as usual.

**File references**

To find which prompt used a file, look for the upload's `fileId` in the `files` of attachment lines for that product. Match the attachment to a prompt with the same `product`, `threadId` and `messageId`. If a retry reused the message ID, use the matching time and consecutive sequence numbers to distinguish the attempts.

A Claude file-upload line with no `fileId` and with the time of a prompt line is for a file that the page sent inside that prompt. The lines of these files come in the order of the request, right after the attachment line of the prompt. In the `files` of that attachment line, these files are the last items, after the uploaded files, in the same order. Match the lines and the items by this order, because two files can have the same name. When the prompt has no message ID, there is no attachment line, and these lines come right after the prompt line. A Claude upload line has no `fileId` only when the upload response gave none. It then has the time of the upload, not of a prompt.

## Records in OTEL

The [policy file](policy-file.md) gives the OTLP/HTTP logs endpoint and headers for your OpenTelemetry (OTEL) collector or log tool. Before the app loads a valid policy, it keeps the lines locally and sends nothing. If a later check finds a missing or invalid file, the running app keeps its last valid policy until it loads a replacement or exits.

Each line becomes one OTEL log record. Decode the JSON in `body.stringValue` to read `formatVersion` and `seq`.

| OTLP field | Value |
|---|---|
| `body` | The line as it is in the line file, as a string (`stringValue`), with no line break at the end. When the policy file turns off the text, the line with no text (see [What the log contains](#what-the-log-contains)). |
| `timeUnixNano` | The `time` of the line, in nanoseconds after 1 January 1970 00:00 UTC, as a decimal string. |
| `severityNumber` and `severityText` | `13` and `"WARN"` for error and gap lines. `9` and `"INFO"` for the other lines. |
| Attribute `lucidio.type` | The `type` of the line. |
| Attribute `user.email` | The `user` of the line. Absent when the `user` is `"unknown"`. |
| Attribute `lucidio.product` | The `product` of the line. |
| Resource attribute `service.name` | `"lucidio-app"`. |
| Resource attribute `service.version` | The app version recorded for the run, when available. It does not identify the line format reliably. |
| Resource attribute `service.instance.id` | The run ID of the run that wrote the line. Each start of the app has a new random run ID. |
| Scope | The name `"lucidio-app"` and the app version for the run, when available. |

**Delivery and retries**

- A request contains lines from one file. A full batch has at most 1 MiB of stored lines, or a single larger line.
- The request is JSON (`Content-Type: application/json`) with gzip (`Content-Encoding: gzip`). It has the headers of the policy file, and `User-Agent: Lucidio/<version>`.
- The app sends one request at a time, the oldest line file first. Thus your log tool gets the lines in the order of the files. The line files of an earlier run go first, with the resource of that run.
- The app retries after a missing reply or HTTP 408, 429, 502, 503 or 504. It keeps the file and does not follow redirects to avoid sending lines and headers to another host.
- Your log tool can accept a request, but refuse some of its records (a partial success). Then the app deletes the lines of the request, because it must not send the request again. It writes a `refused-by-otel` gap line with the count of the refused records, but not more than the number of lines in the request.
- When your log tool refuses a request with the status 400 or 413, the app does not send that request again. It cuts the lines of the request in two halves, and sends each half as a new request, the first half first. When your log tool accepts a half, the app deletes the lines of that half. A single line that your log tool still refuses goes away, with a `refused-by-otel` gap line with `lostLines` 1. But only when two conditions are true. First, your log tool accepted a request after the current policy file came, and kept 1 or more of its lines. Second, fewer than 10 lines went away since your log tool last accepted a request. Else the app keeps the line and stops sending, as after a wrong key. Thus a log tool that refuses each request cannot empty the folder.
- When each line of a refused request is a `refused-by-otel` gap line, the app writes no new gap line. It writes one error in its console. Thus a refused gap line cannot start a loop of new gap lines.
- For other HTTP errors in the 400 to 599 range, such as an invalid key, the app keeps the file, stops sending and writes a console error. It resumes when it loads a new policy or starts again.
- No header value of the policy file goes to a line or to the console of the app. An error in the console names only the status and the host of the address. It does not name the path or the query, because they can have a key.

### Find lost lines

Check the entire run across all products, windows, users and line types. First remove redeliveries using `service.instance.id` and `seq` together. Then look for missing numbers starting at 1. A filtered view or an answer still in progress can have missing numbers even when no data was lost.

- The `refused-by-otel` gap line is in the run that got the answer of your log tool. When the refused lines are from an earlier run, the hole is in the earlier run, and its gap line is in a later run.
- Quitting during a request or waiting more than 30 seconds for a reply can cause a retry. The collector may already have stored those lines.

Compare the missing numbers with the `lostLines` counts on gap lines. The `log-full` gap can have a higher `seq` than the next line that fit. One gap can cover more than one product, even though it names only one.

After a crash of the app, the last part of its run can also have holes that no gap line explains. The app loses the lines that it did not write before the crash. If the crash occurred while the app wrote a line, the line file ends with a part of that line. The app does not send the part. It deletes the part with the line file.

## What the log contains

By default, the event log keeps the prompt, answer, scratch pad and tool text that the reader can extract. This can include passwords, tokens, text quoted from a file and text that the employee pasted into a prompt. Protect the log as you protect the conversations themselves.

When the active [policy](policy-file.md#text-in-the-records) sets `records.text` to `false`, the app removes the following fields before writing each new line.

- `text` of prompt, response and thinking lines,
- `input` of tool-call lines,
- `output` of tool-response lines.

Removing a field, even one with empty text, adds `textRemoved: true`. A line without one of these fields stays unchanged. The log still contains metadata such as account emails, model IDs, file names, sizes and media types. Error and gap lines keep their endpoints and diagnostics.

The sender applies the text setting in effect at the start of each request. A policy that turns off text removes those fields from the outgoing copy, including lines saved before the policy took effect. The stored copy keeps its original text until the line leaves the buffer. A prompt written without a valid policy has no `policy` field, even when sent later.

If a new policy turns text back on, the sender can send text still in the buffer. It cannot restore text removed before writing a line.

In this ChatGPT web search, the policy turned off text. The tool-call line had no `input`, so it has no `textRemoved`.

```json
{"formatVersion":2,"time":"2026-12-01T14:13:02.118Z","seq":51,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"prompt","threadId":"11111111-1111-4111-8111-111111111111","messageId":"22222222-2222-4222-8222-222222222211","model":"gpt-6-2","policy":{"decision":"permit","rule":"finance-chatgpt-models","policyId":"finance-2026-12-07"},"textRemoved":true}
{"formatVersion":2,"time":"2026-12-01T14:13:03.270Z","seq":52,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"thinking","threadId":"11111111-1111-4111-8111-111111111111","kind":"note","textRemoved":true}
{"formatVersion":2,"time":"2026-12-01T14:13:03.802Z","seq":53,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"tool-call","threadId":"11111111-1111-4111-8111-111111111111","tool":"web.run"}
{"formatVersion":2,"time":"2026-12-01T14:13:05.016Z","seq":54,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"tool-response","threadId":"11111111-1111-4111-8111-111111111111","tool":"web.run","textRemoved":true}
{"formatVersion":2,"time":"2026-12-01T14:13:06.430Z","seq":55,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"response","threadId":"11111111-1111-4111-8111-111111111111","complete":true,"textRemoved":true}
```

The event log omits request and response headers, the content of files and query strings from request endpoints. The content of files includes the text of a file that the page of Claude sends inside a prompt. Links in recorded text can still include query strings. The development traffic recorder writes a separate file in place of this log. Its capture rules differ. It leaves out the text of a file or of a pasted text that the page of Claude sends inside a prompt.

## Limits of format version 2

**Interpreting a line**

- A personal account and a company account with the same email look the same. Each page keeps its own user: after a sign-out in one window, a second window of the same product keeps its user until its next account request. Treat `user` as the reader's attribution (see [the user of a line](#the-user-of-a-line)).
- The `thinking` line is for scratch pad entries intended for display. Hidden model reasoning is outside the contract. The log alone cannot confirm exactly which entries appeared on screen.
- A tool may give no readable input or output. ChatGPT omits the input of its web search and the task and steps of a subagent. The latter gives a `not-available` gap in the subagent's thread. Claude sends the output of a tool of a connector and of a tool that writes or edits a file, but the reader does not read these forms, so their tool-response lines have no `output`.
- A Claude response has only the text of the text blocks that the samples show. If Claude adds another kind of block with text of the answer, the response does not have that text, and no line shows it.
- The log has no fingerprint of a file's content. Event times depend on the laptop's clock.

**Known limits of the current readers**

The [multi-product plan](../tracks/phase1/multi-product/multi-product-and-claude-web-app.md) tracks these observations. A missing line does not prove that the employee or the product took no action.

| Case | What the log can show |
|---|---|
| ChatGPT Chat mode, interrupted HTTP answer (T34) | The page asks for the rest of the answer at `POST /backend-api/f/conversation/resume`. When a resume gets the rest in 60 seconds after the break, the answer has one response line with all of its text and no error line. When each try of the resume fails, the page gets the rest later from a load of the conversation, which the reader does not read. Then the log has a response line with the text before the break and `complete: false`, and a `network` error line with the time of the break. The log misses the rest of the answer. A resume that does not name the answer that broke gives an `unreadable-response` gap, and that answer gets the same two lines. |
| Claude answer that the employee leaves (T37) | When the employee goes to another conversation during an answer, the page stops the stream of the answer. An answer that started then has its response with the text so far and `complete: false`. The list of the messages, when the employee opens the conversation again, gives no line, so the rest of the answer is in no line. An answer with no event yet stays open: the list then gives the gap "The stream lists the messages of the conversation while an answer is open." and the answer gets no response line (see [gap](#gap)). |
| Claude network break | Each stream request that fails before it delivers an event gives an error line, also when the app lost no data. A long break can give many error lines. |
| Claude answer that ends with an error | No sample shows such an answer. If no event identifies it, the next prompt can give the gap "No event of the answer stream names the answer message of the prompt." although Claude gave no answer. |

## Changes from format version 1

The `v0.2.0` tag writes format version 1. The current source writes version 2 even though the package version is still `0.2.0`. Read `formatVersion` from each line. The policy file has a separate format version, which remains `1`.

The line types and fields are unchanged. Two rules differ between formats.

- **The values of `product`.** The value `"chatgpt"` is now `"chatgpt-webapp"`. The new value `"claude-webapp"` is the Claude web app. The ID of a web app ends in `-webapp`. A later local app of the same vendor gets an ID of its own.
- **The product of a gap line of the send buffer.** A `log-full` or `refused-by-otel` gap line has the product of the last line that it counts. When the app lost lines of two products, the gap line names only one of them. In format version 1, a `refused-by-otel` gap line always had `"chatgpt"`.

Buffered lines retain their original `formatVersion` and `product`. An upgrade or rollback can therefore deliver both formats to the same collector. Decode the body of each OTEL record before choosing the schema.

**A query that counts the lines of ChatGPT must accept `"chatgpt"` and `"chatgpt-webapp"`.** The lines of format version 1 have `"chatgpt"`.

### Products that your program does not know

The app can add a `product` value without changing `formatVersion`. The JSON Schema lists the products known to that build. Use the matching schema or allow unknown product IDs in your reader.

## The exact definition

Run `bun run contracts` in the matching checkout to generate `dist/contracts/CaptureRecord.json` from [the line contract](../../contracts/lucidio-app/capture-record.tsp). The schema defines the allowed fields and their types. The [interface tests](../../test/interface/capture-record.test.ts) check the examples in this guide against it.

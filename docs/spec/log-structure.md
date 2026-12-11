# Lucidio app event log: line structure

Draft · Format version 2 · 10 December 2026

This document tells you how to read the event log of the Lucidio app. The app runs on the employee's laptop. It shows the AI products of your company in its own browser. It writes one line to the log for each event that it sees. It records only: it does not block an action.

## Contents

- [The files](#the-files)
- [Rules for all lines](#rules-for-all-lines)
- [Fields on each line](#fields-on-each-line)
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

- The event log is the folder `~/Library/Application Support/Lucidio/event-log/` on the employee's Mac. The folder has line files and run files.
- Only the employee's macOS account can open the folder, and read and write its files.
- A line file has the lines. Its name ends with `.jsonl`. The format is [JSON Lines](https://jsonlines.org/), in UTF-8. Each line is one JSON object.
- The app writes each line at once at the end of the open line file. Thus the line stays in the file also when the app stops after a crash.
- The app closes the open line file when the file has 1 MiB or 1000 lines. It also closes the open line file to send its lines to OTEL, at most each 5 seconds (see [Records in OTEL](#records-in-otel)). Then it writes the next line to a new line file. A line that does not fit in the open file also goes to a new line file. Thus a line file has 1 MiB or less, or one line that is larger than 1 MiB.
- Each start of the app is a run, with a new random run ID. Each run has a run file. Its name ends with `.run.json`. It has one JSON object, with the run ID (`runId`), the start time (`start`) and the version of the app (`appVersion`).
- The app reads only `runId` and `appVersion` from a run file, and ignores the other fields. Thus a later version of the app can add fields to the run file. When the run file of a run is missing, is not JSON, or has another run ID, the app sends the lines of that run with no `service.version`.
- The name of each file starts with the start time of its run, in UTC, and the run ID. The time has `-` in the place of each `:`. The name of a line file then has the number of the file in its run, with nine digits. Example: `2026-12-01T14-02-55.120Z_5b1f0c9e-2d7a-4c1e-9a43-0f6d2b8e7a10_000000001.jsonl`. When you sort the names, the line files are in the order that the app wrote them.
- The names of the line files and of the run files keep this form in each later version of the app. The app sends only the line files with a name of this form. Thus an earlier version of the app can send the lines that a later version left in the folder, for example after IT goes back to the earlier version. It sends each line as it is (see [Records in OTEL](#records-in-otel)).
- The app does not change a line after it writes it.
- The app sends the lines to your log tool through OpenTelemetry (OTEL). When your log tool accepts the lines of a line file, the app deletes that file. When your log tool accepts only the first lines of a line file, the app writes the other lines, in their order, to a new file that takes the place of the line file. Thus the folder keeps only the lines that your log tool did not accept yet. With no policy file, the app sends no line and deletes no line.
- The folder has a size limit: `records.localLimitMiB` of the [policy file](policy-file.md), or 100 MiB with no policy file. The limit counts the line files of each run. When a line does not fit in the limit, the app does not write it. It keeps the lines that it has, because they are the earlier lines. Then it writes a `log-full` gap line with the count of the lines that it did not keep: just before the next line that fits, or when the app quits. The app keeps space for this gap line in the limit. When a new policy file makes the limit smaller than the lines in the folder, the app deletes no line. It writes no line until your log tool has accepted enough lines.
- When the app deletes the last line file of an earlier run, it also deletes the run file of that run. At the start, it deletes the run file of each earlier run that has no line file. It keeps the run file of the current run.
- The employee can change or delete the files. Do not use them as proof against the employee.

## Rules for all lines

1. **One event, one line.** Each line has one type. For example, a prompt and its answer are two lines.
2. **Sort by `time`, and then by `seq`.** This gives the order of the events. The order of the lines in the files can be different. For example, the prompt line of a new conversation waits until the AI product gives the conversation its ID.
3. **Link the lines.**
   - All lines of one conversation have the same `threadId`.
   - A prompt line and its attachment line have the same `messageId`.
   - A file-upload line and the attachment line that lists the file have the same `fileId`.
   - The error line of a failed upload has the `fileId` of the file, when the app knows it.
   - A subagent has its own thread. The tool-call and tool-response lines of its start and its end are in the conversation, and their `subagentThreadId` is the thread of the subagent. The lines in the thread of the subagent have a `parentThreadId`: the conversation.
4. **No null values.** An optional field that has no value is absent. It is never `null`.
5. **No other fields.** A line has only the fields in this document. A later format version can add fields or types, or change a meaning. It then changes `formatVersion`. A later version of the app can add a value of `product` with no new format version (see [Products that your program does not know](#products-that-your-program-does-not-know)).

## Fields on each line

| Field | Type | Present | Meaning |
|---|---|---|---|
| `formatVersion` | number | Always | The version of the line format. Now `2`. The versions of the app up to 0.2.0 wrote `1` (see [Changes from format version 1](#changes-from-format-version-1)). |
| `time` | string | Always | When the event occurred, in UTC, with milliseconds. Example: `"2026-12-01T14:03:07.412Z"`. Each line type says which moment this is. |
| `seq` | number | Always | Goes up by one for each event, in the order of the events. It starts at 1 when the app starts. Use it to order lines that have the same time. |
| `product` | string | Always | The ID of the AI product and of its kind of app: `"chatgpt-webapp"` for the ChatGPT web app, or `"claude-webapp"` for the Claude web app. Now the app reads only ChatGPT. |
| `source` | string | Always | Where the app saw the event. Now always `"browser"`: the app's browser saw what the page sent and received. |
| `user` | string | Always | The email of the employee's account in the AI product. For an action of the AI agent, it is the employee whose agent did the action. The value is `"unknown"` when the app does not know the email yet. |
| `type` | string | Always | The line type: `prompt`, `attachment`, `response`, `tool-call`, `tool-response`, `thinking`, `file-upload`, `error` or `gap`. |
| `threadId` | string | Each type says | The AI product's ID of the conversation, or of the thread of a subagent. |

The thread ID has one special form. A new conversation gets its ID from the AI product. If its first request ends before that, the thread ID is `new:` and the ID of the prompt's message. Example: `"new:22222222-2222-4222-8222-222222222201"`. The prompt line and the error line of that request then have the same thread ID.

## Line types

### prompt

The employee sends text to the AI product. The time is when the browser sent the request.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `threadId` | string | Always | The conversation. |
| `messageId` | string | When the request has a message | The AI product's ID of the prompt's message. |
| `model` | string | When the request names it | The model that the request names, for example `"gpt-6-2"`. |
| `text` | string | When the request has text, and the policy keeps the text | The text that the employee sent. It can be empty. When the prompt also has images, the text is only the text that the employee typed. It is absent when the employee asks for a new answer to the same prompt, and when no part of the message is a text, for example a prompt with only an image. If the page sends an empty text part with an image, the text is empty. The live run (item 11) checks this form. When the employee turns on web search, the text starts with `@Web search `. |
| `policy` | object | When the app has a policy | What the policy would decide for this prompt. See the table below. |
| `textRemoved` | boolean | When the policy removed the text | Always `true`. The policy turned off the text of the records, so the line has no `text`. |

```json
{"formatVersion":2,"time":"2026-12-01T14:05:12.031Z","seq":21,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"prompt","threadId":"11111111-1111-4111-8111-111111111111","messageId":"22222222-2222-4222-8222-222222222203","model":"gpt-6-2","text":"Compare these files"}
```

The `policy` field has these fields:

| Field | Type | Present | Meaning |
|---|---|---|---|
| `decision` | string | Always | What the policy would decide: `permit` or `would-block`. The app does not block. It permits the request in each case. |
| `rule` | string | When a rule applies | The `id` of the rule that gave the decision. |
| `policyId` | string | Always | The `id` of the policy file. It tells you which version of the policy decided. |

The policy can have one model rule for each AI product: the models that the group can use. If the rule lists the `model` of the prompt, the decision is `permit`. If not, the decision is `would-block`. The comparison is exact, with the same case. When the policy has no model rule for the AI product, or the line has no `model`, the decision is `permit`, with no `rule`. The [policy file](policy-file.md) tells the admin how to write the rules.

A prompt with a model that the policy does not permit. The policy also turned off the text:

```json
{"formatVersion":2,"time":"2026-12-01T14:12:20.004Z","seq":50,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"prompt","threadId":"11111111-1111-4111-8111-111111111111","messageId":"22222222-2222-4222-8222-222222222209","model":"gpt-6-pro","policy":{"decision":"would-block","rule":"finance-chatgpt-models","policyId":"finance-2026-12-07"},"textRemoved":true}
```

### attachment

The files that one prompt uses. There is one attachment line for each prompt that uses one file or more. A prompt that uses no files has no attachment line. The time is the same as on the prompt line.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `threadId` | string | Always | The conversation. |
| `messageId` | string | Always | The ID of the prompt's message. The prompt line has the same `messageId`. |
| `files` | array | Always | The files, in the order of the request. It has one item or more. |

Each item of `files` has these fields:

| Field | Type | Present | Meaning |
|---|---|---|---|
| `name` | string | Always | The file name, as the prompt names it. It can be different from the name in the file-upload line, for example `expenses(1).csv` for `expenses.csv`. |
| `fileId` | string | When known | The AI product's ID of the file. The file-upload line of the file has the same `fileId`. Use the `fileId`, not the name, to find the file-upload line. |

```json
{"formatVersion":2,"time":"2026-12-01T14:05:12.031Z","seq":22,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"attachment","threadId":"11111111-1111-4111-8111-111111111111","messageId":"22222222-2222-4222-8222-222222222203","files":[{"name":"expenses.csv","fileId":"file-AbC123"},{"name":"budget, final.xlsx","fileId":"file-DeF456"}]}
```

### response

The AI product answers. The time is when the first text of the answer came.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `threadId` | string | Always | The conversation, or the thread of a subagent when the line has a `parentThreadId`. |
| `text` | string | Always, except when the policy removed the text | The text of the answer that the app received. ChatGPT marks a citation with characters that most programs do not show. The app writes such a marker in a readable form, for example `[cite: turn0search1]`. Other markup, for example `:::writing{…}` around a story, stays as ChatGPT sent it. |
| `complete` | boolean | Always | `true` when the AI product finished the answer. `false` when the answer did not reach its end. |
| `parentThreadId` | string | Only for the final response of a subagent | The conversation of the turn that started the subagent. The `threadId` is then the thread of the subagent. |
| `textRemoved` | boolean | When the policy removed the text | Always `true`. The policy turned off the text of the records, so the line has no `text`. |

The final response of a subagent is a response line in the thread of the subagent. The time is when the subagent ended. If the app did not see the end, the time is the end of the answer. The app asks the AI product for it when the answer of the turn ends. Thus its `seq` can be higher than the `seq` of later lines.

When `complete` is `false`, an error line in the same conversation can say why, for example `user-stopped` or `network`. When the employee reloads or closes the page, or quits the app, during an answer, there is no error line. When the page crashes during an answer, a `capture-stopped` gap line comes after the response line.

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

A subagent is a second AI agent that the AI agent starts. Its start is a tool-call line with the tool `subagent`, and its end is a tool-response line with the same `subagent` and `subagentThreadId`. ChatGPT does not give the task of a subagent, so its tool-call line has no `input`.

```json
{"formatVersion":2,"time":"2026-12-01T14:03:09.105Z","seq":12,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"tool-call","threadId":"11111111-1111-4111-8111-111111111111","tool":"web.run"}
```

### tool-response

A tool gives its result to the AI agent. The time is when the result came. One tool call can have more than one tool response. Nothing links a tool response to its call, except the conversation and the order.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `threadId` | string | Always | The conversation. |
| `tool` | string | Always | The name of the tool. |
| `output` | string | When there is output, and the policy keeps the text | The result of the tool, as text. ChatGPT marks a reference, for example to a part of a file, with characters that most programs do not show. The app writes such a marker in a readable form, as in the `text` of a response line, for example `[filecite: turn0file0, L20-L30]`. For ChatGPT's web search, the first tool response has the search queries, one on each line. The next one has one line for each result: its reference in square brackets, its title and its address, for example `[turn627807news0] Snow in Paris — https://www.example.com/snow`. The reference is the same as in the citations of the answer, for example `[cite: turn627807news0]`. The end of a subagent has no `output`: its final response is a response line in its thread. |
| `subagent` | string | Only for the end of a subagent | The name of the subagent, for example `"/root/story_review"`. The `tool` is then `"subagent"`. |
| `subagentThreadId` | string | Only for the end of a subagent | The thread of the subagent. The lines in that thread have this `threadId`. |
| `textRemoved` | boolean | When the policy removed the output | Always `true`. The policy turned off the text of the records, so the line has no `output`. |

```json
{"formatVersion":2,"time":"2026-12-01T14:03:10.250Z","seq":13,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"tool-response","threadId":"11111111-1111-4111-8111-111111111111","tool":"web.run","output":"genui_run result of <WeatherLiveSource location \"Paris, France\" />:\n\nParis, France: cloudy, 7 °C (45 °F)."}
```

### thinking

One entry of the scratch pad that the AI product shows while it works on an answer: a short note before the work, the summary of a step of the work, or how long the work took. The app records only what the page shows. It never records the model's hidden reasoning. The time is when the entry came. In a conversation, the thinking lines come after the prompt line and before the response line.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `threadId` | string | Always | The conversation. |
| `kind` | string | Always | `note`: a short note before the work. `thought`: the summary of one finished step. `recap`: how long the work took. |
| `text` | string | Always, except when the policy removed the text | The text that the page shows. |
| `textRemoved` | boolean | When the policy removed the text | Always `true`. The policy turned off the text of the records, so the line has no `text`. |

```json
{"formatVersion":2,"time":"2026-12-01T14:03:08.512Z","seq":10,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"thinking","threadId":"11111111-1111-4111-8111-111111111111","kind":"note","text":"I'll search the web for today's weather in Paris."}
{"formatVersion":2,"time":"2026-12-01T14:03:09.020Z","seq":11,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"thinking","threadId":"11111111-1111-4111-8111-111111111111","kind":"thought","text":"Searched for the weather in Paris"}
{"formatVersion":2,"time":"2026-12-01T14:03:11.004Z","seq":14,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"thinking","threadId":"11111111-1111-4111-8111-111111111111","kind":"recap","text":"Worked for 4s"}
```

### file-upload

A file goes to the AI product. The upload starts when the employee attaches the file, before the employee sends a prompt. Thus a file can go to the AI product also when the employee never sends the prompt. The time is when the browser started to send the file.

A file-upload line has no thread ID, because a new conversation has no ID yet.

A file-upload line does not tell you that the upload was successful. When an upload request fails, there is an error line, with the same `fileId` when the app knows it.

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

A request did not end normally: the connection failed, the AI product refused the request or its service failed, or the employee stopped the answer. Text that the model writes, for example a refusal, is a response line, not an error line. When the page itself cancels a request, for example when the employee reloads the page, there is no error line. The time is when the request failed, or when the employee stopped the answer. A request fails when an HTTP status from 400 to 599 comes, or when the connection fails.

When the request of a prompt fails, its error line comes after the prompt line. If the answer started, the response line of the answer so far comes between them, with `complete: false`. The connection can fail after the answer is complete, or after the AI product moved the answer to another connection. Then there is no error line, because the log has all of the answer that the page got.

When an upload request fails, the error line has no thread ID. If the request sends the file or ends the upload, the line has the `fileId` of the file. The request that sends the file goes to the storage host of the AI product. Thus its `endpoint` has the address of that host, with no query string. A large file can use more than one such request, and each request that fails gives an error line. The file-upload line can come before the error line, because the app can write the file-upload line when the browser starts to send the file.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `threadId` | string | When known | The conversation of the request, or the thread of a subagent when the line has a `parentThreadId`. |
| `category` | string | Always | The kind of error. See the table below. |
| `endpoint` | string | Always | The method, the origin and the path of the request. It has no query string. |
| `httpStatus` | number | When the AI product answered with an error | The HTTP status, from 400 to 599. |
| `detail` | string | When the connection failed | The browser's error text, for example `"net::ERR_CONNECTION_RESET"`. |
| `fileId` | string | When the request of an upload failed, and the app knows the file | The AI product's ID of the file. The file-upload line of the file has the same `fileId`. |
| `parentThreadId` | string | Only when the app's request for the final response of a subagent failed | The conversation of the turn that started the subagent. The `threadId` is then the thread of the subagent. |

| `category` | Meaning |
|---|---|
| `auth` | The AI product refused the sign-in or the access, with HTTP status 401 or 403. Example: the sign-in expired. |
| `rate-limit` | The AI product refused because of too many requests, with HTTP status 429. |
| `server` | The AI product's service failed, with an HTTP status from 500 to 599. |
| `network` | The connection to the AI product failed. |
| `other` | Another HTTP status from 400 to 499. |
| `user-stopped` | The employee stopped the answer before its end. If the answer was already complete, there is no error line. |

```json
{"formatVersion":2,"time":"2026-12-01T14:07:30.016Z","seq":30,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"error","threadId":"11111111-1111-4111-8111-111111111111","category":"auth","endpoint":"POST https://chatgpt.com/backend-api/f/conversation","httpStatus":401}
```

An upload that failed after the browser started to send the file:

```json
{"formatVersion":2,"time":"2026-12-01T14:04:51.884Z","seq":18,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"file-upload","fileId":"file-AbC123","name":"expenses.csv","sizeBytes":2048,"mediaType":"text/csv"}
{"formatVersion":2,"time":"2026-12-01T14:04:53.402Z","seq":19,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"error","category":"network","endpoint":"PUT https://files.example.com/files/00000000-0000-4000-8000-000000000001/raw","detail":"net::ERR_CONNECTION_RESET","fileId":"file-AbC123"}
```

### gap

The app knows that it missed something. The page continued as usual, but the log does not show all of it. The app cannot know about all that it misses, so a log with no gap lines can still be incomplete.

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
| `unknown-request` | The page sent a request to an address of the AI product that the app does not know, and got a streamed answer. There is no prompt line and no response line for it. |
| `unreadable-request` | The app knows the address, but the request does not have the expected form. For a prompt, there is no prompt line and no response line. For an upload, the body has no file name or size, and there is no file-upload line for the file. |
| `unreadable-response` | The response does not have the expected form. For an answer, there is a prompt line, but no response line. This also occurs when ChatGPT hands the answer off to a WebSocket, and nothing that the app can read comes there in 60 seconds. If the answer comes later, the log also has its response line. When the app cannot read the start or the end of a subagent, the answer has its other lines as usual. For an upload, the response has no file ID or no upload address, and there is no file-upload line for the file. |
| `capture-stopped` | The app stopped reading, for example because the page crashed or the app quit. After a crash, it loads the page again and starts to read again. Events in that time are not in the log. A request whose body the browser had not given at the stop gets no `not-available` gap line: this gap line covers it. An answer that was open at the stop has a response line with the text so far, which is not complete. At quit, this gap line occurs only for an upload that had no claim yet: the line has the `fileId`, but the app does not know the file name. |
| `not-available` | The AI product does not give the data to the browser, or the app could not ask for it or get it from the browser. Examples: ChatGPT does not give the task and the steps of a subagent, so each subagent has such a gap line in its thread. The browser did not give the body of a request in 5 seconds. |
| `log-full` | The event log on the laptop was full, so the app did not keep some lines. It keeps the earlier lines. `lostLines` tells how many lines the app did not keep. |
| `refused-by-otel` | Your log tool refused some lines that the app sent through OpenTelemetry (OTEL), and the app must not send them again. `lostLines` tells how many lines the log tool refused. The lines can be from an earlier run of the app. Then the hole in `seq` is in that earlier run. |

The first three reasons can occur after the AI product changes its site. Many such gap lines in a short time tell you that the app needs an update.

```json
{"formatVersion":2,"time":"2026-12-01T14:09:15.402Z","seq":33,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"gap","reason":"unreadable-request","message":"The body has no messages[0].content.parts.","threadId":"11111111-1111-4111-8111-111111111111","endpoint":"POST https://chatgpt.com/backend-api/f/conversation"}
```

A claim of an upload whose body has no file name:

```json
{"formatVersion":2,"time":"2026-12-01T14:09:40.118Z","seq":35,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"gap","reason":"unreadable-request","message":"The body has no file_name.","endpoint":"POST https://chatgpt.com/backend-api/files/upload_reservations/file-AbC123/claim_and_finish","fileId":"file-AbC123"}
```

The page crashed. The app loaded the page again, and the next lines show when it started to read again:

```json
{"formatVersion":2,"time":"2026-12-01T14:11:02.540Z","seq":48,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"gap","reason":"capture-stopped","message":"The page crashed."}
```

The folder of the event log was full, and the app did not keep three lines. The gap line comes just before the next line that the app kept. Its `seq` is the next `seq` when the app wrote it, so it can be higher than the `seq` of the next line. Its `product`, `source` and `user` are those of the last line that the app did not keep:

```json
{"formatVersion":2,"time":"2026-12-01T14:12:30.118Z","seq":55,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"gap","reason":"log-full","message":"The send buffer on the laptop was full. The app did not keep the next lines.","lostLines":3}
```

Your log tool refused two lines. The gap line has the `product`, the `source` and the `user` of the last line of the refused request. A line of format version 1 with the product `"chatgpt"` counts as `"chatgpt-webapp"`. When the app cannot read the product of that line, the gap line has `"chatgpt-webapp"`:

```json
{"formatVersion":2,"time":"2026-12-01T14:13:05.007Z","seq":57,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"gap","reason":"refused-by-otel","message":"OTEL refused the lines. The app does not send them again.","lostLines":2}
```

## How to read a conversation

Select the lines with its `threadId`, and sort them by `time` and then by `seq`.

A prompt that made the AI agent do a web search:

```json
{"formatVersion":2,"time":"2026-12-01T14:03:07.412Z","seq":11,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"prompt","threadId":"11111111-1111-4111-8111-111111111111","messageId":"22222222-2222-4222-8222-222222222201","model":"gpt-6-2","text":"@Web search What is the weather in Paris?"}
{"formatVersion":2,"time":"2026-12-01T14:03:09.105Z","seq":12,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"tool-call","threadId":"11111111-1111-4111-8111-111111111111","tool":"web.run"}
{"formatVersion":2,"time":"2026-12-01T14:03:10.250Z","seq":13,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"tool-response","threadId":"11111111-1111-4111-8111-111111111111","tool":"web.run","output":"genui_run result of <WeatherLiveSource location \"Paris, France\" />:\n\nParis, France: cloudy, 7 °C (45 °F)."}
{"formatVersion":2,"time":"2026-12-01T14:03:10.877Z","seq":14,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"response","threadId":"11111111-1111-4111-8111-111111111111","text":"Paris, France, is currently cloudy with a temperature of 45°F (7°C).","complete":true}
```

An answer that the employee stopped:

```json
{"formatVersion":2,"time":"2026-12-01T14:06:39.120Z","seq":25,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"prompt","threadId":"11111111-1111-4111-8111-111111111111","messageId":"22222222-2222-4222-8222-222222222205","model":"gpt-6-2","text":"Write a 3000-word story about a lighthouse keeper."}
{"formatVersion":2,"time":"2026-12-01T14:06:40.508Z","seq":26,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"response","threadId":"11111111-1111-4111-8111-111111111111","text":"The Last Light of Blackwater Point","complete":false}
{"formatVersion":2,"time":"2026-12-01T14:06:41.973Z","seq":27,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"error","threadId":"11111111-1111-4111-8111-111111111111","category":"user-stopped","endpoint":"POST https://chatgpt.com/backend-api/f/conversation"}
```

A prompt that made the AI agent start a subagent. The subagent's lines have its own `threadId`, and their `parentThreadId` is the conversation. To read a conversation with its subagents, also select the lines whose `parentThreadId` is the conversation.

```json
{"formatVersion":2,"time":"2026-12-01T14:10:01.006Z","seq":40,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"prompt","threadId":"11111111-1111-4111-8111-111111111111","messageId":"22222222-2222-4222-8222-222222222207","model":"gpt-6-pro","text":"Write a 600-word story about a lighthouse keeper"}
{"formatVersion":2,"time":"2026-12-01T14:10:05.118Z","seq":41,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"tool-call","threadId":"11111111-1111-4111-8111-111111111111","tool":"subagent","subagent":"/root/story_review","subagentThreadId":"66666666-6666-4666-8666-666666666601"}
{"formatVersion":2,"time":"2026-12-01T14:10:05.118Z","seq":42,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"gap","reason":"not-available","message":"ChatGPT does not give the task and the steps of a subagent to the browser.","threadId":"66666666-6666-4666-8666-666666666601","parentThreadId":"11111111-1111-4111-8111-111111111111"}
{"formatVersion":2,"time":"2026-12-01T14:10:31.904Z","seq":43,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"tool-response","threadId":"11111111-1111-4111-8111-111111111111","tool":"subagent","subagent":"/root/story_review","subagentThreadId":"66666666-6666-4666-8666-666666666601"}
{"formatVersion":2,"time":"2026-12-01T14:10:31.904Z","seq":45,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"response","threadId":"66666666-6666-4666-8666-666666666601","parentThreadId":"11111111-1111-4111-8111-111111111111","text":"The story is clear and complete.","complete":true}
{"formatVersion":2,"time":"2026-12-01T14:10:33.020Z","seq":44,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"response","threadId":"11111111-1111-4111-8111-111111111111","text":"Here is your story.","complete":true}
```

If the app's request for the final response of a subagent fails, its thread always has an error line, not a response line. The time is when the request failed. Here, ChatGPT refused the request with HTTP 401:

```json
{"formatVersion":2,"time":"2026-12-01T14:10:34.617Z","seq":45,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"error","threadId":"66666666-6666-4666-8666-666666666601","parentThreadId":"11111111-1111-4111-8111-111111111111","category":"auth","endpoint":"GET https://chatgpt.com/backend-api/flora/subagent/thread/turns","httpStatus":401}
```

More rules for the lines of a subagent:

- When an answer ends, the app asks for the final response of each subagent that the answer started or ended. A later answer can start the same subagent again. Then the thread of the subagent can have more than one gap line and more than one response line. Each of them has the conversation as its `parentThreadId`.
- If the app cannot read the start or the end of a subagent, the conversation has an `unreadable-response` gap line at that time. The app writes no other line for that start or end. The answer has its other lines as usual.

To find which prompt used a file, find the `fileId` of its file-upload line in the `files` of the attachment lines. The prompt line with the same `messageId` is the prompt.

## Records in OTEL

The app sends the lines to the OTLP/HTTP logs endpoint of your OpenTelemetry (OTEL) collector or log tool. The [policy file](policy-file.md) of the laptop gives the address and the headers. With no policy file, the app sends no line. It keeps the lines in the folder, and sends them when a policy file comes.

Each line is one OTEL log record:

| OTLP field | Value |
|---|---|
| `body` | The line as it is in the line file, as a string (`stringValue`), with no line break at the end. When the policy file turns off the text, the line with no text (see [What the log contains](#what-the-log-contains)). |
| `timeUnixNano` | The `time` of the line, in nanoseconds after 1 January 1970 00:00 UTC, as a decimal string. |
| `severityNumber` and `severityText` | `13` and `"WARN"` for error and gap lines. `9` and `"INFO"` for the other lines. |
| Attribute `lucidio.type` | The `type` of the line. |
| Attribute `user.email` | The `user` of the line. Absent when the `user` is `"unknown"`. |
| Attribute `lucidio.product` | The `product` of the line. |
| Resource attribute `service.name` | `"lucidio-app"`. |
| Resource attribute `service.version` | The version of the app that wrote the line. |
| Resource attribute `service.instance.id` | The run ID of the run that wrote the line. Each start of the app has a new random run ID. |
| Scope | The name `"lucidio-app"`, and the version of the app that wrote the line. |

The requests:

- One request has the lines of one line file. Thus it has 1 MiB of lines or less, or one line that is larger than 1 MiB.
- The request is JSON (`Content-Type: application/json`) with gzip (`Content-Encoding: gzip`). It has the headers of the policy file, and `User-Agent: Lucidio/<version>`.
- The app sends one request at a time, the oldest line file first. Thus your log tool gets the lines in the order of the files. The line files of an earlier run go first, with the resource of that run.
- When your log tool does not answer, or tells the app to try again, the app keeps the line file and sends it again later. It does not follow a redirect, because a redirect can send the lines and the headers to another host.
- Your log tool can accept a request, but refuse some of its records (a partial success). Then the app deletes the lines of the request, because it must not send the request again. It writes a `refused-by-otel` gap line with the count of the refused records, but not more than the number of lines in the request.
- When your log tool refuses a request with the status 400 or 413, the app does not send that request again. It cuts the lines of the request in two halves, and sends each half as a new request, the first half first. When your log tool accepts a half, the app deletes the lines of that half. A single line that your log tool still refuses goes away, with a `refused-by-otel` gap line with `lostLines` 1. But only when two conditions are true. First, your log tool accepted a request after the current policy file came, and kept 1 or more of its lines. Second, fewer than 10 lines went away since your log tool last accepted a request. Else the app keeps the line and stops sending, as after a wrong key. Thus a log tool that refuses each request cannot empty the folder.
- When each line of a refused request is a `refused-by-otel` gap line, the app writes no new gap line. It writes one error in its console. Thus a refused gap line cannot start a loop of new gap lines.
- When your log tool refuses a request with another status, for example because the key is not correct, the app keeps the line file and stops sending. The app writes one error in its console. It sends again when the policy file changes, or when the app starts again.
- No header value of the policy file goes to a line or to the console of the app. An error in the console names only the status and the host of the address. It does not name the path or the query, because they can have a key.

### Find lost lines

The records of one run have the same `service.instance.id`. In the lines of one run, `seq` starts at 1 and has no hole, except where a gap line with `lostLines` explains the hole. Thus your log tool can find lost lines. There are two exceptions:

- The `refused-by-otel` gap line is in the run that got the answer of your log tool. When the refused lines are from an earlier run, the hole is in the earlier run, and its gap line is in a later run.
- Your log tool can get a line more than one time, with the same `service.instance.id` and `seq`. When the app quits during a request, it stops the request, and sends the same line file again at the next start. Also, each request has a time limit of 30 seconds. When your log tool keeps the lines of a request, but does not answer in that time, the app sends the lines again later. In both cases, your log tool can have the lines already. When your log tool holds each request for a long time, it can get the same line one time for each request.

The `log-full` gap line comes just before the next line that the app kept, but its `seq` can be higher than the `seq` of that line. Thus compare the holes with the `lostLines` of the gap lines, not with the place of each gap line.

After a crash of the app, the last part of its run can also have holes that no gap line explains. The app loses the lines that it did not write before the crash. If the crash occurred while the app wrote a line, the line file ends with a part of that line. The app does not send the part. It deletes the part with the line file.

## What the log contains

By default, the lines contain the full text of prompts, answers and the scratch pad, and the full input and output of tools. This text can contain anything that the employee or the AI product wrote, also passwords or tokens. Protect the log as you protect the conversations themselves.

The [policy file](policy-file.md#text-in-the-records) can turn off the text. When its `records.text` is `false`, the app removes these fields from each line before the app writes the line to a line file:

- `text` of prompt, response and thinking lines,
- `input` of tool-call lines,
- `output` of tool-response lines.

When the app removes one of these fields from a line, also a field with an empty text, the line gets `textRemoved: true`. A line that has none of these fields stays as it is, for example the tool-call line of a ChatGPT web search. The other fields stay, for example the `model` of a prompt, and the names, sizes and media types of files. Error and gap lines have no text from the traffic. Thus they stay as they are. The text does not go to the disk of the laptop or to your log tool.

When `records.text` is `false`, the app also removes this text from each line before it sends the line to your log tool. This includes the lines that the app wrote before it read the policy file: with no policy file, or with a policy that kept the text. In the folder, these lines keep their text until your log tool accepts them. Your log tool gets them with no text. A line that lost a text has `textRemoved: true`. A prompt line from before the policy file has no `policy` field. With no policy file, the app sends no line.

When a new policy file keeps the text again, the lines that the app wrote with no text stay with no text.

The lines of a prompt with web search, when the policy turns off the text. The tool-call line had no `input`. Thus it has no `textRemoved`:

```json
{"formatVersion":2,"time":"2026-12-01T14:13:02.118Z","seq":51,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"prompt","threadId":"11111111-1111-4111-8111-111111111111","messageId":"22222222-2222-4222-8222-222222222211","model":"gpt-6-2","policy":{"decision":"permit","rule":"finance-chatgpt-models","policyId":"finance-2026-12-07"},"textRemoved":true}
{"formatVersion":2,"time":"2026-12-01T14:13:03.270Z","seq":52,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"thinking","threadId":"11111111-1111-4111-8111-111111111111","kind":"note","textRemoved":true}
{"formatVersion":2,"time":"2026-12-01T14:13:03.802Z","seq":53,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"tool-call","threadId":"11111111-1111-4111-8111-111111111111","tool":"web.run"}
{"formatVersion":2,"time":"2026-12-01T14:13:05.016Z","seq":54,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"tool-response","threadId":"11111111-1111-4111-8111-111111111111","tool":"web.run","textRemoved":true}
{"formatVersion":2,"time":"2026-12-01T14:13:06.430Z","seq":55,"product":"chatgpt-webapp","source":"browser","user":"alex@example.com","type":"response","threadId":"11111111-1111-4111-8111-111111111111","complete":true,"textRemoved":true}
```

The app never copies:

- the headers of a request or of an HTTP response, and thus no cookies or sign-in tokens,
- the content of a file,
- the query string of the address of a request. Links in a prompt, an answer or a tool output, for example the address of a search result, stay as the text has them.

## Limits of format version 2

- The app reads only ChatGPT, in its Chat mode.
- `user` is the email of the ChatGPT account. A personal account and a company account with the same email look the same.
- The app sees a tool call only when the AI product shows it in its answer. ChatGPT does not send the input of its web search.
- The log does not record the model's hidden reasoning. It records only the scratch pad that the page shows, as thinking lines.
- The log does not have the task or the steps of a ChatGPT subagent, because ChatGPT does not give them to the browser. A gap line in the thread of each subagent shows this. To get the final response of a subagent, the app sends one request of its own to ChatGPT, with the page's sign-in. It never writes the sign-in.
- The log has no fingerprint (hash) of a file's content.
- The `time` comes from the laptop's clock. If that clock is wrong, all times on that laptop are wrong by the same amount.

## Changes from format version 1

The versions of the app up to 0.2.0 write format version 1. The later versions write format version 2. Format version 2 has the same fields and the same line types as format version 1. It has two changes:

- **The values of `product`.** The value `"chatgpt"` is now `"chatgpt-webapp"`. The new value `"claude-webapp"` is the Claude web app. The ID of a web app ends in `-webapp`. A later local app of the same vendor gets an ID of its own.
- **The product of a gap line of the send buffer.** A `log-full` or `refused-by-otel` gap line has the product of the last line that it counts. When the app lost lines of two products, the gap line names only one of them. In format version 1, a `refused-by-otel` gap line always had `"chatgpt"`.

The app does not change the `formatVersion` or the `product` of a line that waits in the send buffer. Thus after an update of the app, your log tool can get lines of the two format versions. In an OTEL record, the `formatVersion` is in the body. The attribute `lucidio.product` and the resource attribute `service.version` also tell the two forms apart.

**A query that counts the lines of ChatGPT must accept `"chatgpt"` and `"chatgpt-webapp"`.** The lines of format version 1 have `"chatgpt"`.

### Products that your program does not know

A later version of the app can add a value of `product`, with no new format version. The JSON Schema of a release has the products of that release. Thus a program that reads the log has two options:

- It checks a line with the schema of the release that wrote the line.
- It accepts a product that it does not know.

## The exact definition

Each format version has a JSON Schema, `CaptureRecord.json`, that defines each field of each line. Lucidio makes it from its contract, `capture-record.tsp`, and gives it with each release of the app. If this document and the schema do not agree, the schema is correct.

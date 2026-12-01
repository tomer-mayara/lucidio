# Lucidio app event log: line structure

Draft · Format version 1 · 1 December 2026

This document tells you how to read the event log of the Lucidio app. The app runs on the employee's laptop. It shows the AI products of your company in its own browser. It writes one line to the log for each event that it sees.

The first version reads ChatGPT, in its Chat mode.

## Contents

- [The file](#the-file)
- [Rules for all lines](#rules-for-all-lines)
- [Fields on each line](#fields-on-each-line)
- [Line types](#line-types)
  - [prompt](#prompt)
  - [attachment](#attachment)
  - [response](#response)
  - [tool-call](#tool-call)
  - [tool-response](#tool-response)
  - [file-upload](#file-upload)
  - [error](#error)
  - [gap](#gap)
- [How to read a thread](#how-to-read-a-thread)
- [What the log never contains](#what-the-log-never-contains)
- [Limits of format version 1](#limits-of-format-version-1)
- [The exact definition](#the-exact-definition)

## The file

- The log is a text file in UTF-8, in the [JSON Lines](https://jsonlines.org/) format.
- Each line is one JSON object.
- The app adds lines to the end of the file. It does not change or remove lines.
- The file is on the laptop, in the data folder of the Lucidio app.

A later version of the app will also send the same lines to your log tools through OpenTelemetry (OTEL).

## Rules for all lines

1. **One event, one line.** Each line has one type. The app never puts two types in one line. For example, a prompt and its answer are two lines.
2. **Sort by time.** The `time` field gives the order of the events. The app can write a line after a line that comes later in time. For example, the prompt line of a new conversation waits until the AI product gives the conversation its ID. Thus always sort the lines by `time`.
3. **Two lines can have the same time.** The time has milliseconds, so this is rare. Then the order of the two lines is not defined. An exception: an `attachment` line always has the same time as its `prompt` line. Link these two lines with `messageId`.
4. **Link lines with the thread ID.** All lines of one conversation have the same `threadId`.
5. **No null values.** An optional field that has no value is absent. It is never `null`.
6. **No other fields.** A line has only the fields in this document. A later format version can add fields or types, and it changes `formatVersion`.

## Fields on each line

| Field | Type | Present | Meaning |
|---|---|---|---|
| `formatVersion` | number | Always | The version of the line format. Now `1`. |
| `time` | string | Always | When the event occurred, in UTC, with milliseconds. Example: `"2026-12-01T14:03:07.412Z"`. Each line type says which moment this is. |
| `vendor` | string | Always | The AI product. Now always `"chatgpt"`. |
| `user` | string | Always | The employee in charge of the event, also for an event that the AI agent does. In format version 1, it is the email of the account that the employee uses in the AI product. The value is `"unknown"` when the app does not know it. |
| `type` | string | Always | The line type: `prompt`, `attachment`, `response`, `tool-call`, `tool-response`, `file-upload`, `error` or `gap`. |
| `threadId` | string | Each type says | The AI product's ID of the conversation. |

The thread ID has one special form. A new conversation gets its ID from the AI product. If its first request fails before that, the thread ID is `new:` and the ID of the prompt's message. Example: `"new:22222222-2222-4222-8222-222222222201"`. The prompt line and the error line of that request then have the same thread ID.

## Line types

### prompt

The employee sends text to the AI product. The time is when the browser sent the request.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `threadId` | string | Always | The conversation. |
| `model` | string | When the request names it | The model that the request names, for example `"gpt-6-2"`. |
| `text` | string | When there is text | The text that the employee sent. It is absent when the employee asks for a new answer to the same prompt. When the employee turns on web search, the text starts with `@Web search `. |
| `messageId` | string | When the request has a message | The AI product's ID of the prompt's message. The `attachment` line of this prompt has the same `messageId`. |

```json
{"formatVersion":1,"time":"2026-12-01T14:05:12.031Z","vendor":"chatgpt","user":"alex@example.com","type":"prompt","threadId":"11111111-1111-4111-8111-111111111111","messageId":"22222222-2222-4222-8222-222222222203","model":"gpt-6-2","text":"Compare these files"}
```

### attachment

The files that one prompt uses. The app writes one attachment line for each prompt that uses one file or more. A prompt that uses no files has no attachment line. The time, the thread ID and the message ID are the same as on the prompt line.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `threadId` | string | Always | The conversation. |
| `messageId` | string | Always | The ID of the prompt's message. The `prompt` line has the same `messageId`. |
| `files` | array | Always | The files, in the order of the request. It has one item or more. |

Each item of `files` has these fields:

| Field | Type | Present | Meaning |
|---|---|---|---|
| `name` | string | Always | The file name. |
| `fileId` | string | When known | The AI product's ID of the file. The `file-upload` line of the file has the same `fileId`. |

`files` is a JSON array, not a text with commas between the names. A file name can contain a comma, as in the example. A log tool can search the items of an array without more parsing.

```json
{"formatVersion":1,"time":"2026-12-01T14:05:12.031Z","vendor":"chatgpt","user":"alex@example.com","type":"attachment","threadId":"11111111-1111-4111-8111-111111111111","messageId":"22222222-2222-4222-8222-222222222203","files":[{"name":"expenses.csv","fileId":"file-AbC123"},{"name":"budget, final.xlsx","fileId":"file-DeF456"}]}
```

### response

The AI product answers. The time is when the first part of the answer came.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `threadId` | string | Always | The conversation. |
| `text` | string | Always | The text of the answer that the app received. |
| `complete` | boolean | Always | `true` when the AI product finished the answer. `false` when the answer did not reach its end. Then an `error` line in the same thread says why, for example `user-stopped`. |

```json
{"formatVersion":1,"time":"2026-12-01T14:05:14.270Z","vendor":"chatgpt","user":"alex@example.com","type":"response","threadId":"11111111-1111-4111-8111-111111111111","text":"The file has 54 data rows.","complete":true}
```

### tool-call

The AI agent calls a tool while it answers, for example a web search. The time is when the call came.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `threadId` | string | Always | The conversation. |
| `callId` | string | When the AI product gives one | The ID that links the call to its `tool-response` line. ChatGPT gives none. |
| `tool` | string | Always | The name of the tool, as the AI product gives it. ChatGPT's web search is `web.run`. |
| `input` | string | When the AI product sends it | The input of the call, as text. ChatGPT does not send the input of its web search. |

```json
{"formatVersion":1,"time":"2026-12-01T14:03:09.105Z","vendor":"chatgpt","user":"alex@example.com","type":"tool-call","threadId":"11111111-1111-4111-8111-111111111111","tool":"web.run"}
```

### tool-response

A tool gives its result to the AI agent. The time is when the result came.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `threadId` | string | Always | The conversation. |
| `callId` | string | When the AI product gives one | The ID of the `tool-call` line. ChatGPT gives none. Then link the lines by thread and time. |
| `tool` | string | Always | The name of the tool. |
| `output` | string | When there is output | The result of the tool, as text. |

```json
{"formatVersion":1,"time":"2026-12-01T14:03:10.250Z","vendor":"chatgpt","user":"alex@example.com","type":"tool-response","threadId":"11111111-1111-4111-8111-111111111111","tool":"web.run","output":"Paris, France: cloudy, 7 °C (45 °F)."}
```

### file-upload

A file goes to the AI product. The upload starts when the employee attaches the file, before the employee sends a prompt. Thus a file can go to the AI product also when the employee never sends the prompt. The time is when the browser sent the file.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `threadId` | string | When a conversation is open | The conversation that was open in the page. In a new conversation, there is no ID yet. Then use `fileId` to find the `attachment` line that lists the file. |
| `fileId` | string | When known | The AI product's ID of the file. |
| `name` | string | Always | The file name that the AI product received. |
| `sizeBytes` | number | Always | The size of the file, in bytes. |
| `mediaType` | string | When known | The media type, for example `"text/csv"`. |
| `sha256` | string | When the app could read the file | The SHA-256 of the file content, in lowercase hexadecimal. Use it to find the same file on other laptops or in other tools. |
| `contentGap` | string | Only when `sha256` is absent | Why the app could not read the file. |

```json
{"formatVersion":1,"time":"2026-12-01T14:04:51.884Z","vendor":"chatgpt","user":"alex@example.com","type":"file-upload","threadId":"11111111-1111-4111-8111-111111111111","fileId":"file-AbC123","name":"expenses.csv","sizeBytes":2048,"mediaType":"text/csv","sha256":"5edd57c75eb0ff25f1dca8b54eca5a0005463dd1fa6ac46e7a04b985c07fab55"}
```

### error

A request did not end normally. The network failed, the AI product's service failed, or the employee stopped the answer. An error from the model itself is not an error line. The time is when the request failed, or when the employee stopped the answer.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `threadId` | string | When known | The conversation of the request. |
| `category` | string | Always | The kind of error. See the table below. |
| `endpoint` | string | Always | The method, the origin and the path of the request that did not end normally. It has no query string. |
| `httpStatus` | number | When the AI product answered | The HTTP status, from 400 to 599. |
| `detail` | string | When the connection failed | The browser's error text, for example `"net::ERR_CONNECTION_RESET"`. |

| `category` | Meaning |
|---|---|
| `auth` | The AI product refused the sign-in or the access, with HTTP status 401 or 403. Example: the sign-in expired. |
| `rate-limit` | The AI product refused because of too many requests, with HTTP status 429. |
| `server` | The AI product's service failed, with an HTTP status from 500 to 599. |
| `network` | The connection failed before an answer came. |
| `other` | Another HTTP status from 400 to 499. |
| `user-stopped` | The employee stopped the answer before its end. The `response` line of the answer has the text that came, and `complete` is `false`. If the answer was already complete, there is no error line. |

```json
{"formatVersion":1,"time":"2026-12-01T14:07:30.016Z","vendor":"chatgpt","user":"alex@example.com","type":"error","threadId":"11111111-1111-4111-8111-111111111111","category":"auth","endpoint":"POST https://chatgpt.com/backend-api/f/conversation","httpStatus":401}
```

The employee stopped an answer:

```json
{"formatVersion":1,"time":"2026-12-01T14:06:41.973Z","vendor":"chatgpt","user":"alex@example.com","type":"error","threadId":"11111111-1111-4111-8111-111111111111","category":"user-stopped","endpoint":"POST https://chatgpt.com/backend-api/f/conversation"}
```

### gap

The app missed something. The page continued as usual, but the log does not show all of it. Count the gap lines to know how complete the log is.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `reason` | string | Always | Why the app missed it, as a code. See the table below. |
| `message` | string | Always | What the app could not read, and why, for people. It starts with the fixed text of its reason. It names fields and addresses only. It never contains a prompt, an answer or any other value from the traffic. |
| `threadId` | string | When known | The conversation. |
| `endpoint` | string | Except for `capture-stopped` | The method, the origin and the path of the request. It has no query string. |

| `reason` | `message` starts with | Meaning |
|---|---|---|
| `unknown-request` | `Unknown request: ` | The AI product sent a request to an address that the app does not know, and got a streamed answer. There is no prompt line and no response line for it. This can occur when the AI product moves its conversation request to a new address. |
| `unreadable-request` | `Cannot read request: ` | The app knows the address, but the request does not have the expected form. There is no prompt line and no response line for it. |
| `unreadable-response` | `Cannot read response: ` | The app read the prompt, but the answer does not have the expected form. There is a prompt line, but no response line. |
| `capture-stopped` | `Capture stopped: ` | The app stopped reading for a short time, for example because the page crashed. The app loaded the page again and started to read again. Events in that time are not in the log. |

The first three reasons can occur after the AI product changes its site. Many such gap lines in a short time tell you that the app needs an update.

```json
{"formatVersion":1,"time":"2026-12-01T14:09:15.402Z","vendor":"chatgpt","user":"alex@example.com","type":"gap","reason":"unreadable-request","message":"Cannot read request: the body has no messages[0].content.parts.","threadId":"11111111-1111-4111-8111-111111111111","endpoint":"POST https://chatgpt.com/backend-api/f/conversation"}
```

```json
{"formatVersion":1,"time":"2026-12-01T14:08:02.660Z","vendor":"chatgpt","user":"alex@example.com","type":"gap","reason":"capture-stopped","message":"Capture stopped: the page crashed. The app loaded the page again."}
```

## How to read a thread

To see one conversation, select the lines with its `threadId`, and sort them by `time`.

This example shows one prompt that made the AI agent do a web search:

```json
{"formatVersion":1,"time":"2026-12-01T14:03:07.412Z","vendor":"chatgpt","user":"alex@example.com","type":"prompt","threadId":"11111111-1111-4111-8111-111111111111","messageId":"22222222-2222-4222-8222-222222222201","model":"gpt-6-2","text":"@Web search What is the weather in Paris?"}
{"formatVersion":1,"time":"2026-12-01T14:03:09.105Z","vendor":"chatgpt","user":"alex@example.com","type":"tool-call","threadId":"11111111-1111-4111-8111-111111111111","tool":"web.run"}
{"formatVersion":1,"time":"2026-12-01T14:03:10.250Z","vendor":"chatgpt","user":"alex@example.com","type":"tool-response","threadId":"11111111-1111-4111-8111-111111111111","tool":"web.run","output":"Paris, France: cloudy, 7 °C (45 °F)."}
{"formatVersion":1,"time":"2026-12-01T14:03:10.877Z","vendor":"chatgpt","user":"alex@example.com","type":"response","threadId":"11111111-1111-4111-8111-111111111111","text":"Paris, France, is currently cloudy with a temperature of 45°F (7°C).","complete":true}
```

This example shows an answer that the employee stopped:

```json
{"formatVersion":1,"time":"2026-12-01T14:06:39.120Z","vendor":"chatgpt","user":"alex@example.com","type":"prompt","threadId":"11111111-1111-4111-8111-111111111111","messageId":"22222222-2222-4222-8222-222222222205","model":"gpt-6-2","text":"Write a 3000-word story about a lighthouse keeper."}
{"formatVersion":1,"time":"2026-12-01T14:06:40.508Z","vendor":"chatgpt","user":"alex@example.com","type":"response","threadId":"11111111-1111-4111-8111-111111111111","text":"The Last Light of Blackwater Point","complete":false}
{"formatVersion":1,"time":"2026-12-01T14:06:41.973Z","vendor":"chatgpt","user":"alex@example.com","type":"error","threadId":"11111111-1111-4111-8111-111111111111","category":"user-stopped","endpoint":"POST https://chatgpt.com/backend-api/f/conversation"}
```

To find which prompt used a file, find the `fileId` of its `file-upload` line in the `files` of the `attachment` lines. The `prompt` line with the same `messageId` is the prompt.

## What the log never contains

- The content of a file. A `file-upload` line has only the name, the size, the media type and the SHA-256.
- Cookies, sign-in tokens and passwords.
- The query string of a URL, because it can contain tokens.

The log does contain conversation text: prompts, answers, and the inputs and outputs of tools. In format version 1, this text is as the employee and the AI product wrote it. If an employee types a secret in a prompt, the secret is in the log. Protect the log as you protect the conversations themselves.

## Limits of format version 1

- The app reads only ChatGPT, in its Chat mode.
- The `user` is the email of the AI product account. A later version gets it from the employee's sign-in to the Lucidio app.
- The app sees a tool call only when the AI product shows it in its answer. Tools that the AI product runs fully in its own cloud can be missing.
- ChatGPT does not send the input of its web search, and no ID links a tool response to its call. Then a `tool-call` line has no `input` and no `callId`. Link the tool lines by thread and time.
- The log does not record the model's hidden reasoning. ChatGPT sends it in the stream, but it is not the answer.
- The `time` comes from the laptop's clock. If that clock is wrong, all times on that laptop are wrong by the same amount.
- The app records only. It does not block an action.

## The exact definition

The contract [capture-record.tsp](../../contracts/lucidio-app/capture-record.tsp) is the exact definition of each line. `bun run contracts` makes a JSON Schema file for each type in `dist/contracts/`. If this document and the contract do not agree, the contract is correct.

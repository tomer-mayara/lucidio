# Policy file and records to OTEL

**Current builds · 16 December 2026.** Policy files still use format 1.
The [event log](../../../spec/log-structure.md#changes-from-format-version-1)
now uses format 2. The policy example and product checks below use the
current web IDs. The dated results and original contract excerpts record
the earlier build. For a new run, follow the [system policy check](live-check.md).
For an update or rollback, check [product ID compatibility](../../../spec/policy-file.md#product-ids-and-earlier-versions-of-the-app)
before starting the app.

Plan · 7 December 2026 · Version 4 · The owner accepted the recommendations of P1 to P11 on 7 December 2026, and of P12 on 8 December 2026. Items 1 to 8 are done. The owner skipped step 9 of item 8 (the laptop offline). Version 3 has the changes from the review of PR 40: rules 2, 4, 9, 10, 11 and 13, scenario 5, and decision P10. Version 4 has decision P12 of 8 December 2026: the sender removes the text from the lines from before a policy that turns off the text. It changes rules 4, 5, 7 and 10, and P8. See [The text of the lines from before the policy](text-of-earlier-lines.md).

This plan is the part of build item 3 that needs no ChatGPT workspace. See "Work for phase 1" in the [product brief](../../../brief/product-brief.md#work-for-phase-1), and section 6 of the [phase 1 checklist](../checklist.md#6-build-item-3-the-policy-file-the-checks-and-the-records).

## Contents

- [Goal](#goal)
- [Scope](#scope)
- [Answers to the four questions](#answers-to-the-four-questions)
- [Facts](#facts)
- [Design](#design)
- [The changed contracts](#the-changed-contracts)
- [The four constraints](#the-four-constraints)
- [Scenarios](#scenarios)
- [Tests and CI](#tests-and-ci)
- [Work](#work)
- [Decisions for the owner](#decisions-for-the-owner)
- [Risks](#risks)
- [Sources](#sources)

## Goal

An admin puts a policy file for a group on the laptop. The Lucidio app reads it. Then:

- Each line of the event log has `source: "browser"`.
- The prompt line says what the policy would decide for its model: `permit` or `would-block`, and the rule (check 2, in observe mode).
- The app sends each line to the company's OTEL over OTLP/HTTP. The body of each OTEL log record is the line as it is.
- The local event log is the send buffer. The app deletes a line when OTEL accepts it. When the laptop is offline, the app keeps the lines and tries again. The local log has a size limit.
- The policy can turn off the text of the records.

The app still does not block. The decision is always "permit" (see "Observe mode" in the brief).

## Scope

| Topic in the brief | This plan |
|---|---|
| Open decision 18: the policy file | All of it, except the company's workspaces (P2) and the limits of the detections (phase 1.25). |
| Open decision 16: `source` | All of it, with the value `browser`. The value `mcp-proxy` comes with build item 4 (P4). |
| Open decision 16: `policy` | The field, and check 2 on the prompt line (P1). Check 3 on tool-call lines waits for Phase 0 tasks 2 and 14. Check 4 waits for the `approval` line (task 5). |
| Open decision 16: one OTEL log record for each line | All of it. |
| Open decision 10: text in the records | All of it: the policy can turn off the text (P7). |
| Open decision 16: `workspace` | Not in this plan. It waits for Phase 0 task 11 (P2). |
| Tests "Records offline" and "Policy file" | The parts that need no installer and no log tool of the customer. See "What waits for build item 1 and Phase 0 task 1". |

**Not in this plan:** the `workspace` field, the `skill` and `approval` lines, checks 1, 3 and 4, the detections, the installer, signed versions, WRITER, and a store of records.

## Answers to the four questions

### 1. Can check 2 come in this part?

Yes (P1). Check 2 compares the model of the prompt line with the model rule of the policy. The prompt line already has the model that the request names. The check needs no other data from the page.

Phase 0 task 5 can change two things, but not the design of the check:

- **The model IDs in ChatGPT Enterprise.** The policy names models by the ID that the request sends, for example `gpt-6-2`. Task 5 confirms that Enterprise sends the same IDs. If not, the admin writes other IDs in the policy file. The code does not change.
- **The model that answered.** The answer stream also names a model: `model_slug` in the metadata of each message (fixture `conversation-web-search-results.response.sse`). When the employee selects an automatic model, the request and the answer can name different models. If task 5 shows this, check 2 also reads the model of the answer. That is a change of the response line, and a new decision.

When the prompt line has no model, check 2 gives `permit` with no rule. Open decision 2 decides before phase 3 what the app does then.

### 2. Add `workspace` now as optional, or wait?

Wait (P2). Add the line field and the list in the policy file together, after Phase 0 task 11. The reasons:

- The app has no value to put in the field. The samples show a `chatgpt-account-id` header and a `plan_type` in the answer stream. But the tap drops all headers (spike, rule 3), and we do not know which value names the Enterprise workspace. A personal account possibly also sends a `chatgpt-account-id`.
- The admin must write the workspace IDs in the policy file. We cannot tell the admin which ID to write before task 11.
- An optional field that the app never writes is a field with no test.
- The log structure and the policy file have no release. Thus a field that comes later needs no new format version.

### 3. Build item 3 depends on build item 1. How does this part start before item 1?

The brief says that item 3 depends on item 1, and that item 1 depends on Phase 0 tasks 1 and 11. "Work for phase 1" still puts this part in the time while we wait for the workspace. This plan handles it so:

- **This part uses only the app in development** (`bun run app`), as the spike did. It needs from item 1 only two things: the system folder for the policy file, and a packaged app. It does not wait for them:
  - The path of the policy file is fixed in the code: `/Library/Application Support/Lucidio/policy.json`. An app in development reads the same path, with the same owner check (rule 3). The owner can make the folder by hand with `sudo` for the live check (item 8).
  - The development setting `LUCIDIO_POLICY_FILE` gives another path, for the tests. It has a smaller owner check (rule 13).
- **Item 1 adds the rest.** The installer makes the folder, with the owner `root`. MDM puts the file there. The tests "Policy file" and "Bad update" then run with a packaged app.
- **Phase 0 task 1 can change two parts.** If the customer's log tools do not accept OTLP/HTTP from laptops, the brief says: add a second record format. If the customer's MDM gives settings only as a configuration profile, the policy can come from managed preferences (P3). Each of these is in one class: `OtlpLogExporter` and `PolicyFileSource`. A change replaces that class, and the rest stays.
- **The checklist.** This part closes the checklist items of section 6 that need no workspace. The tests "Records offline" and "Policy file" in section 7 stay open until item 1 and the log tool of the customer. See "What waits for build item 1 and Phase 0 task 1".

### 4. How do the tests check OTLP/HTTP?

With a test receiver that we write, in `test/fixtures/otel-receiver.ts`. It uses `node:http` and `node:zlib`, and no package, as the test site of the spike does. It accepts `POST /v1/logs`, and checks each request against the OTLP rules in "Facts" (O1 to O9). A test can tell it to answer with each status of rule 11, or to stop.

This has one weak point: the receiver and the app use the same reading of the specification. Two checks find the errors that both have:

- **A manual check with the real OpenTelemetry Collector (P11).** It needs the Docker image `otel/opentelemetry-collector-contrib`, at a fixed version, on the owner's laptop. The owner said yes on 7 December 2026, for a manual check only, with no CI change. Item 7 pulls the image.
- **The live run with the customer's log tool,** after Phase 0 task 1.

No new package is necessary. The app sends OTLP/HTTP with JSON (O1, O2), which needs no protobuf package.

## Facts

Claude read these pages on 7 December 2026 through a fetch tool. Context7 refused its API key. M1 and M2 are what we saw on the owner's Mac on the same day. We did not test O1 to O12 with a log tool.

| # | Fact | Source |
|---|---|---|
| O1 | OTLP 1.12.0 is "Stable" for logs. OTLP/HTTP sends protobuf in binary form (`application/x-protobuf`) or in JSON form (`application/json`). A server "SHOULD accept" both. Thus a server can refuse JSON. | [OTLP specification](https://opentelemetry.io/docs/specs/otlp/), sections "OTLP/HTTP" and "OTLP/HTTP Connection" |
| O2 | JSON rules: field names are lowerCamelCase. 64-bit integers, for example `timeUnixNano`, are decimal strings. Enum values are integers. | Same page, "JSON Protobuf Encoding" |
| O3 | Logs go by `POST` to the default path `/v1/logs`. | Same page, "OTLP/HTTP Request" |
| O4 | The client may send gzip, with `Content-Encoding: gzip`. Each server must accept gzip. | Same page, "OTLP/HTTP Request" and "Protocol Details" |
| O5 | Success is HTTP 200. A partial success is also HTTP 200, with a count of the records that the server refused. The client must not send that request again. | Same page, "Full Success" and "Partial Success" |
| O6 | 408, 429, 502, 503 and 504 "SHOULD be retried". The client must not send the request again after 400, or after another 4xx or 5xx status. The client should obey `Retry-After`. Without it, the client waits more after each failure (exponential backoff), with a random part (jitter). After a lost connection, the client sends the same request again. | Same page, "Retryable Response Codes", "All Other Responses", "OTLP/HTTP Throttling" |
| O7 | A server must limit the size of a request, and answers HTTP 413 to a larger request. The recommended limit is 64 MiB. The client should also limit its requests. | Same page, "OTLP/HTTP Request" |
| O8 | The signal endpoint `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` is used as it is: the client adds no `/v1/logs`. The headers go as name and value pairs (`OTEL_EXPORTER_OTLP_HEADERS`). An exporter should send a `User-Agent`. | [OTLP exporter](https://opentelemetry.io/docs/specs/otel/protocol/exporter/) |
| O9 | A LogRecord has Timestamp, ObservedTimestamp, SeverityText, SeverityNumber, Body, Attributes, EventName, Resource and InstrumentationScope. The body can be a string. SeverityNumber 9 is INFO and 13 is WARN. | [Logs data model](https://opentelemetry.io/docs/specs/otel/logs/data-model/). [logs.proto](https://github.com/open-telemetry/opentelemetry-proto/blob/main/opentelemetry/proto/logs/v1/logs.proto) |
| O10 | `user.email` is a semantic convention attribute, with the stability "development". | [User attributes](https://opentelemetry.io/docs/specs/semconv/registry/attributes/user/) |
| O11 | `service.name` (required), `service.version` and `service.instance.id` (required) are stable. The instance ID must be unique for each instance. SDKs should make it a random UUID. | [Service attributes](https://opentelemetry.io/docs/specs/semconv/resource/service/) |
| O12 | Electron's `net.fetch()` and `ses.fetch()` run in the main process and use Chromium's network stack. `net` reads the system proxy settings, WPAD and PAC files. Node's `fetch` uses Node's own HTTP stack. `ses.fetch()` sends from a given session. `net.isOnline()` returning `false` is "a pretty strong indicator" of no connection. The docs do not say which certificate store `net` uses. | [Electron `net`](https://www.electronjs.org/docs/latest/api/net). [Electron `session`](https://www.electronjs.org/docs/latest/api/session) |
| M1 | On macOS 27.2.1, `/`, `/Library` and `/Library/Application Support` have the owner `root`, and no group or other account can write to them (modes 755). `/Applications` has the group `admin` with write access. | `ls -ld` on the owner's Mac |
| M2 | The owner's account is in the group `admin`. Thus a program that runs as the employee can be in the group `admin`, but it cannot use `sudo` without the password. | `id -Gn` on the owner's Mac |

## Design

### Parts

The data goes in one direction, as in the spike:

Chromium → `NetworkTap` → `ChatGptReader` → `ObserveModePolicy` → `BufferedEventLog` (local files) → `OtelSender` → `OtlpLogExporter` → `LogTransport` → the company's OTEL

| Part | Folder | What it does | Input or output |
|---|---|---|---|
| `Policy` | `policy/` (new) | Reads a policy document from `unknown`, and gives the policy or a list of errors. It has the model rule of check 2. | None |
| `ObserveModePolicy` | `policy/` | A `RecordSink` between the reader and the event log. It adds the `policy` field to each prompt line (rule 6). It removes the text when the policy turns it off (rule 7). The app can give it a new policy at any time. | None |
| `RecordSequence` | `audit-log/` | The counter of `seq`. It moves out of `ChatGptExchange`, so that the reader and the event log use one counter (rule 9). The reader uses it through the port `SeqCounter` in `capture-record.ts`. Thus the rule of `capture/` does not change. | None |
| `BufferedEventLog` | `audit-log/` | Takes the place of `LocalFileEventLog`. It writes each line to the send buffer, a folder of small files (rule 8). It keeps the size limit (rule 9). | Files |
| `OtlpLogExporter` | `audit-log/` | The wrapper of the OTLP/HTTP API. It makes one request from a list of lines (rule 10), and reads the answer (rule 11). It sends through the port `LogTransport`. | Through the port |
| `OtelSender` | `audit-log/` | Takes the oldest file of the buffer, sends it, and deletes it when OTEL accepts it. It waits and tries again (rule 11). It stops when the app quits (rule 11). When the policy turns off the text, it removes the text from each line that it sends (rule 7, P12). | Through the buffer and the exporter |
| `PolicyFileSource` | `shell/` | Reads the policy file, checks its owner and mode (rule 3), and reads it again each 60 seconds (rule 4). | Files |
| `ElectronLogTransport` | `shell/` | The `LogTransport` of the app: `ses.fetch()` of its own session, with no cookies (rule 11, O12). | Network |
| `main.ts` | `shell/` | Connects the parts. Gives each new policy to `ObserveModePolicy` and to `OtelSender`. | — |
| `ChatGptReader` | `capture/chatgpt/` | Adds `source: "browser"` to each line (rule 6), and takes `seq` from `RecordSequence`. | None |

`LocalFileEventLog` goes. The traffic recorder of spike item 12 does not change: it writes no event log.

### Rules

#### The policy file

1. **One file for each group.** The security admin writes one policy file for each group. MDM puts the file of the laptop's group on each laptop. In pilot mode, the person puts it there with admin rights. Each laptop has one file.

2. **The fields.** The file is JSON in UTF-8 (P3). The [policy guide](../../../spec/policy-file.md) describes the [contract](../../../../contracts/lucidio-app/policy-file.tsp). This example checks the model on ChatGPT Web.

   ```json
   {
     "formatVersion": 1,
     "id": "finance-2026-12-07",
     "records": {
       "text": true,
       "localLimitMiB": 100
     },
     "otel": {
       "logsEndpoint": "https://otel.example.com/v1/logs",
       "headers": {
         "Authorization": "Bearer <a key that can only add records>"
       }
     },
     "rules": [
       { "id": "finance-chatgpt-models", "product": "chatgpt-webapp", "models": ["gpt-6-2"] }
     ]
   }
   ```

   | Field | Present | Meaning |
   |---|---|---|
   | `formatVersion` | Always | Now `1`. The app refuses a file with another version. |
   | `id` | Always | The name of this policy, 1 to 64 letters, digits, `.`, `_` or `-`. Each policy result has it (rule 6). The admin changes it when the admin changes the file. |
   | `records.text` | Optional | `false` removes the text from the records (rule 7). The default is `true` (open decision 10). |
   | `records.localLimitMiB` | Optional | The size limit of the send buffer, from 1 to 1024 MiB. The default is 100 (P6). |
   | `otel.logsEndpoint` | Always | The full address of the logs endpoint. The app uses it as it is, and adds no path (O8). It must be `https`. Only an address on the laptop itself (`localhost`, `127.0.0.1` or `[::1]`) can be `http`, for a collector that runs on the laptop. The app refuses an address with a user name or a password, because then a secret is in the address. |
   | `otel.headers` | Optional | The headers of each request, as names and values, for example the key. The app refuses the names that it sets itself: `Content-Type`, `Content-Encoding`, `Content-Length`, `Host` and `User-Agent`. The comparison ignores the case of the letters, as HTTP does. The app also refuses two names that differ only in case. It refuses a name that is not a valid HTTP header name. A value can have only tabs, spaces and visible ASCII characters (U+0009, and U+0020 to U+007E). |
   | `rules` | Always | An empty list disables model checks. A model rule names a unique `id`, a `product` (`chatgpt-webapp` or `claude-webapp`) and the permitted `models`. Use at most one rule per product. An unsupported product invalidates the file. |

   The key goes in a header. Each program on the laptop can read the file, so the key must only add records (brief, open decision 18). `docs/spec/policy-file.md` says this.

   Future work covers workspaces, action and approval rules, and detection limits. Check compatibility with earlier releases before introducing new fields or values.

3. **Only a file that the employee cannot change.** The path is `/Library/Application Support/Lucidio/policy.json` (P3). The app uses the file only when these conditions are true for the file and for each folder in its path, up to `/`: the owner is `root`, and no group and no other account can write to it. The app opens the file one time, and checks the owner and the mode of the open file. Thus the file cannot change between the check and the read. A symbolic link in the path is refused. The app reads no file that is larger than 1 MiB. With M1, a program that runs as the employee cannot change the file, also when the employee is in the group `admin` (M2). The app never writes to the file.

4. **The app reads the file at the start, and again each 60 seconds.** At each check, the app does all of rule 3 again and reads the file. A change of the mode of the file or of a folder changes no content and no `mtime`. Thus the app does not compare times: it checks all again. The file is small, so this costs almost nothing. MDM can replace the file at any time. A new file that the app can use takes the place of the old policy at once. A new file that the app cannot use (it is missing, or has an error, or fails rule 3) does not change the policy: the app keeps the last policy that it read. Then it writes one console error each time that the result of the check changes. The error names the field and the rule, never a value of the file. The app does not keep a copy of the policy on the disk. The lines in the send buffer go to the OTEL address of the policy at the time of the send. A new text setting changes the lines that the app writes after it. It also changes each line that the app sends after it: a policy that turns off the text removes the text from the lines that wait in the buffer when the app sends them (rule 7, P12).

5. **No policy file at the start (P8).** The app captures and writes the lines to the send buffer, as usual. The lines have no `policy` field, and keep their text (the default of open decision 10). The app sends nothing, because it has no OTEL address. The size limit is the default. When a policy file comes, the app sends the lines that it kept. When that policy turns off the text, the sender removes the text from these lines when it sends them (rule 7, P12). In the buffer, they keep their text until OTEL accepts them. The app writes a console error at the start, and each 60 seconds it checks the file again (rule 4).

#### The lines

6. **`source` and `policy`.**
   - Each line has `source: "browser"`. The reader sets it, as it sets `product`.
   - Each prompt line has a `policy` field when the app has a policy. It has three fields:

     | Field | Present | Meaning |
     |---|---|---|
     | `decision` | Always | `permit` or `would-block`: what the policy would decide. The app permits the request in each case (observe mode). |
     | `rule` | When a rule applies | The `id` of the rule that gave the decision. |
     | `policyId` | Always | The `id` of the policy file (P4). |

   - **Check 2 (P1).** Take the model rule of the line's product. If there is no model rule, or the line has no model, the decision is `permit` with no `rule`. If the rule lists the model of the line, the decision is `permit`, with the rule. Else the decision is `would-block`, with the rule. The comparison is exact, with the same case.
   - Only prompt lines get the field in this plan. Check 3 adds it to tool-call lines, and check 4 to approval lines, later.
   - The check is in `ObserveModePolicy`, after the reader. It holds no line: the reader already holds a prompt line until its thread ID comes. Thus the check adds no delay to the page.

7. **The policy can turn off the text (P7).** When `records.text` is `false`, `ObserveModePolicy` removes these fields before the line goes to the send buffer: `text` of prompt, response and thinking lines, `input` of tool-call lines, and `output` of tool-response lines. A line that lost a field gets `textRemoved: true`. File names, sizes and media types stay, because phase 1 shows them. Error and gap lines have no text from the traffic. Thus the line in the send buffer is the line that OTEL gets, with no text. The text never goes to the disk.

   The sender also removes these fields before each request, when the current policy turns off the text (P12). Thus OTEL gets no text also from a line that the app wrote before the policy: with no policy (rule 5), or with a policy that kept the text (rule 4). The line gets `textRemoved: true` in the same way. A prompt line from before the policy has no `policy` field. The lines in the buffer do not change: they keep their text until OTEL accepts them. Rule 11 counts the lines as before. A request that started before the new policy came has the text setting of the policy before it. The sender always uses the text setting of the current policy. Thus when a new policy keeps the text again, a line that still has its text in the buffer goes with its text.

#### The send buffer

8. **A folder of small files (P5).** The send buffer is the folder `event-log/` in the data folder of the app: `~/Library/Application Support/Lucidio/event-log/`. It takes the place of the file `event-log.jsonl`.
   - The app writes each line at the end of the open file of the folder, at once, as `LocalFileEventLog` does now. A line that the app took is on the disk also after a crash.
   - The app closes the open file at 1 MiB or 1000 lines, and when the sender asks for it (rule 11). Then it opens a new file. Thus each closed file is one request to OTEL.
   - A file name has the start of the app run, the run ID and a number. Thus the names sort in the order of the lines. A small file of the run has the app version. When the last line file of a run goes, its run file goes too.
   - When OTEL accepts a file, the app deletes the file. When OTEL accepts a part of a file (rule 11), the app writes the rest to a new file, and replaces the old file. Thus the app deletes each line that OTEL accepted.
   - The folder has mode `0700`, and each file `0600`. Only the employee's account can read them, as now.
   - At the start, the files of an earlier run are lines that OTEL did not accept. The app sends them first, with the resource of their own run (rule 10). Thus a new app version also sends the lines of the version before it (test "Bad update").

9. **The size limit (P6).** The limit is `records.localLimitMiB`, and 100 MiB with no policy.
   - When a line does not fit in the limit, the app does not write it, and counts it. It keeps the lines that it already has, because they are the earlier evidence. A line that is larger than the limit never fits, so the app counts it at once.
   - The app keeps space for one gap line in the limit. Other lines cannot use it. While the count is more than 0, the app writes no line before the gap line. It also counts each next line that does not fit.
   - The app keeps the bytes of the line files in memory. When a line does not fit, the app counts the bytes of the folder again, because the employee can delete a file. It counts at once for the first line that does not fit. While the count is more than 0, the app counts the folder again at most each 5 seconds. Thus a full buffer does not read the folder for each line. A line that is larger than the limit is not a reason to count again. The review of PR 40 on 8 December 2026 added the count while the count is more than 0. Before the review, a full buffer did not count again. It lost each next line, also after the employee deleted the files.
   - The app writes one gap line with the reason `log-full` and the count in `lostLines`. It writes it just before the next line that fits, or when the app quits. Then the count starts again at 0. Thus no line comes after a hole in `seq` before its gap line.
   - The reader gave each line that the app did not keep a `seq`. Thus the `log-full` line explains the holes in `seq`.
   - Each gap line of the event log takes its `seq` from `RecordSequence`, the counter that the reader also uses. The counter starts at 1 at each start of the app, as now.
   - The other fields of a gap line of the event log (`log-full` and `refused-by-otel`): `product`, `user` and `source` come from the last line that it counts. Thus the app knows them also at the start, before it knows the user. `time` is the time when the app writes the gap line. `message` is a fixed text, with no value from the traffic or from OTEL.

#### Records to OTEL

10. **One OTEL log record for each line (P9).**

    | OTLP field | Value |
    |---|---|
    | Body | The line as it is in the send buffer, as a string (`stringValue`), with no line break at the end. When the current policy turns off the text, the line with no text (rule 7, P12) |
    | Timestamp (`timeUnixNano`) | The `time` of the line, as a decimal string (O2) |
    | SeverityNumber and SeverityText | `13` and `WARN` for error and gap lines. `9` and `INFO` for the other lines |
    | Attribute `lucidio.type` | The `type` of the line |
    | Attribute `user.email` | The `user` of the line. Absent when the user is `unknown` (O10) |
    | Attribute `lucidio.product` | The `product` of the line |
    | Resource attribute `service.name` | `lucidio-app` |
    | Resource attribute `service.version` | The version of the app that wrote the line |
    | Resource attribute `service.instance.id` | The run ID: a random UUID at each start of the app (O11) |
    | Scope | Name `lucidio-app`, and the version of the app |

    - The request is JSON (`application/json`) with gzip (O1, O2, O4), and has the headers of the policy and `User-Agent: Lucidio/<version>` (O8). If Phase 0 task 1 shows that the log tool accepts only binary protobuf, we add it then (O1).
    - One request has the lines of one file of the buffer, thus at most 1 MiB of lines before gzip. A single line can be larger. It then goes alone.
    - The log tools can find lost lines: for each `service.instance.id`, `seq` goes from 1 with no hole, except where a gap line with `lostLines` explains the hole. There are two exceptions. When OTEL refuses lines of an earlier run, the `refused-by-otel` gap line is in the run that got the answer (rule 11). Thus a hole in one run can have its gap line in a later run. And the log tools can get a line more than one time, with the same `service.instance.id` and `seq` (rule 11: the quit, and an answer after the time limit). `docs/spec/log-structure.md` gives this check and these exceptions (item 4).

11. **Send, wait and try again (P10).**
    - The sender sends when a file closes, and at most each 5 seconds. It sends one request at a time, the oldest file first. Thus the log tool gets the lines in order.
    - Each request has a time limit of 30 seconds. A log tool can keep the lines of a request, but answer after the limit. Then the app sends the lines again, and the log tool gets them more than one time: one time for each request that it kept (rule 10). Item 8 found this with a paused Collector: after a pause of 5 minutes, two lines came 6 times.
    - The answers:

      | Answer | What the app does |
      |---|---|
      | 200, and the body is empty or a JSON object with no refused records | Deletes the file. A `partialSuccess` that is absent, is empty, or has `rejectedLogRecords` 0 is a full success. `rejectedLogRecords` is a 64-bit integer, so it can be a number or a decimal string (O2). |
      | 200, and the body is a JSON object with `rejectedLogRecords` of 1 or more | Deletes the file: the client must not send the request again (O5). Writes a gap line `refused-by-otel`. Its `lostLines` is the count, but not more than the number of lines in the request. When the count is equal to or more than the number of lines, OTEL kept no line of the request. Then this answer is not an accepted request for the row of 400 and 413. The review of PR 40 on 8 December 2026 added this. |
      | 200 with another body, for example an HTML page, or a body of more than 64 KiB | Keeps the file, and tries again as after a lost connection. A captive portal or a proxy can give such a page. The transport reads at most 64 KiB of the body of a 200. A larger body is not an OTLP answer: the transport stops to read the body, and rejects, as with no answer. Thus a server cannot make the app keep a large body in memory. The review of PR 40 on 8 December 2026 added this limit. |
      | A redirect (3xx) | Keeps the file, and tries again as after a lost connection. The transport does not follow a redirect (see below). |
      | No connection, time limit, 408, 429, 502, 503 or 504 | Keeps the file. Tries again after the time of `Retry-After`. With no `Retry-After`, it waits 1, 2, 4 … seconds, up to 5 minutes. Each wait has a random part of up to 20 % (O6). While the transport says that the laptop is offline, the app does not try. `ElectronLogTransport` uses `net.isOnline()` for this (O12). |
      | 401, 403, 404, 405, 415, or another 4xx that is not 400, 408, 413 or 429 | Keeps the file. The key, the address or the format is wrong. For example, 415 tells that the server does not accept JSON (O1). The app stops sending until the policy file changes or the app starts again. One console error. |
      | 500, or another 5xx that is not 502, 503 or 504 | Keeps the file, because the lines are evidence. The app stops sending until the policy file changes or the app starts again, as after 401. It does not try again after a time (O6). One console error. The owner chose this on 7 December 2026. |
      | 400 or 413 | Does not send that request again (O6, O7). Cuts the file in two halves, and sends each half as a new request. A single line that still gets 400 or 413 goes away, with a gap line `refused-by-otel` and `lostLines: 1`. But only when two conditions are true: OTEL accepted a request after the current policy came, and fewer than 10 lines went away since OTEL last accepted a request. A request is accepted only when OTEL kept 1 or more of its lines. Else the app keeps the line, and stops sending as after 401. Thus a server that refuses each request cannot empty the buffer. |

    - The app writes no `refused-by-otel` gap line when each line of the refused request is a `refused-by-otel` gap line. It writes one console error. Thus a refused gap line cannot start a loop of new gap lines.
    - A gap line about refused lines is in the run that got the answer. It can be in a later run than the lines that it counts (rule 10).
    - The transport is `ses.fetch()` of a session of its own, which is not on the disk. It has no cookies of the AI product. Chromium's network stack reads the system proxy settings (O12). The transport does not follow a redirect, because a redirect can send the lines and the headers of the policy to another host. Item 4 checked this on 8 December 2026 with Electron 45.5.0. `ses.fetch()` rejects each redirect (301, 302, 303, 307 and 308) with `redirect: "error"` and with `"manual"`, and the target of the redirect gets no request. The transport uses `redirect: "error"`. It also uses `credentials: "omit"`, because the default sends the cookies of the session.
    - **Quit.** When the app quits, it stops `PolicyFileSource` and `OtelSender` before it closes the event log. It stops the request in progress, and does not wait for the network. The file of that request stays in the buffer, and the app sends it at the next start. Thus OTEL can get those lines two times. After the event log closes, `OtelSender` writes no gap line.

12. **Data rules.**
    - No header value of the policy goes to a line, a gap message, a console message or a file of the buffer. Thus the key goes to none of them.
    - A console message about a request names the status and the host of the address. It never names the path or the query, because an address can have a key in it.
    - The answer body of OTEL never goes to a line, because the server writes it. The app reads only if the body is a JSON object, and the count of refused records. The app reads only the body of a 200, and at most 64 KiB of that body. It cancels the body of an answer with a different status, and does not read that body.

13. **Development settings.** These add to rule 17 of the spike. Only an app that is not packaged reads them.
    - `LUCIDIO_POLICY_FILE=<path>` reads the policy file from that path. Then rule 3 checks only the file, not its folders. The owner of the file must be the employee's account or `root`, and no group and no other account can write to it. Tests use a file in a new temporary folder. Without the setting, an app in development uses the path and the full check of rule 3.
    - `LUCIDIO_EVENT_LOG` now names the folder of the send buffer, not a file. The single-instance lock of item 6 is on the data folder, not on this folder. Thus do not give one folder of the send buffer to two apps with different data folders.
    - `LUCIDIO_POLICY_CHECK_MS=<milliseconds>` sets the time between two checks of the policy file (rule 4). The default is 60000. The scenarios use a short time, so that no step waits 60 seconds.
    - `LUCIDIO_OTEL_RETRY_MS=<milliseconds>` sets the longest wait of the sender before it tries again (rule 11). The default is 300000, which is 5 minutes. The scenarios use 500, so that a step does not wait minutes after the test receiver did not answer. Item 4 added it.
    - The test driver `LucidioAppDriver` removes `LUCIDIO_POLICY_FILE`, `LUCIDIO_POLICY_CHECK_MS` and `LUCIDIO_OTEL_RETRY_MS` from the environment of the test, as it does for `LUCIDIO_EVENT_LOG`. It sets `LUCIDIO_POLICY_FILE` to a path in the temporary folder of the scenario. No file is at that path, unless the scenario writes one. Thus a real policy file on the Mac of a developer (item 8) does not change a test.
    - The tests use the test receiver at `http://127.0.0.1:<port>/v1/logs`. Rule 2 permits `http` for this address.
    - A packaged app ignores these settings.

## The changed contracts

### The line contract

This excerpt describes the original format 1 work. T01 in the multi-product plan introduced format 2. Use the [current contract](../../../../contracts/lucidio-app/capture-record.tsp) for new integrations.

```tsp
/** Where the app saw the event. */
enum Source {
  /** The app's browser saw what the page sent and received. */
  browser: "browser",
}

model RecordBase {
  // The fields of today stay.
  /** Where the app saw the event. */
  source: Source;
}

/** What the policy would decide. The app permits the request in each case, until phase 3. */
enum Decision {
  permit: "permit",
  wouldBlock: "would-block",
}

/** The result of the checks of the policy, on the line of the event. */
model PolicyResult {
  ...Record<never>;
  decision: Decision;

  /** The `id` of the rule that gave the decision. Absent when no rule applies. */
  rule?: Text;

  /** The `id` of the policy file. */
  policyId: Text;
}

model Prompt {
  // The fields of today stay.
  /** What the policy would decide. Absent when the app has no policy. */
  policy?: PolicyResult;

  /** True when the policy removed the text. Then `text` is absent. */
  textRemoved?: true;
}

// Response and Thinking: `text` becomes optional, and the lines get `textRemoved?: true`.
// The app's tests check that `text` is absent only with `textRemoved`.
// ToolCall and ToolResponse get `textRemoved?: true`.

enum GapReason {
  // The reasons of today stay.

  /** The send buffer was full. The app did not keep some lines. */
  logFull: "log-full",

  /** OTEL refused some lines, and the client must not send them again. */
  refusedByOtel: "refused-by-otel",
}

model Gap {
  // The fields of today stay.
  /** How many lines the app lost. Only for the reasons `log-full` and `refused-by-otel`. */
  @minValue(1)
  lostLines?: safeint;
}
```

The value `mcp-proxy` of `Source` comes with build item 4 (P4). The TypeScript types in `audit-log/capture-record.ts` change in the same way.

### The policy file contract

A new file, `contracts/lucidio-app/policy-file.tsp`, gives `PolicyFile.json`:

```tsp
import "@typespec/json-schema";
import "./capture-record.tsp";

using JsonSchema;

/** The policy file of one group. docs/spec/policy-file.md describes it for admins. */
@jsonSchema
namespace Lucidio.App.Policy;

@pattern("^[A-Za-z0-9._-]{1,64}$")
scalar PolicyName extends string;

model PolicyFile {
  ...Record<never>;
  formatVersion: 1;
  id: PolicyName;
  records?: RecordSettings;
  otel: OtelSettings;
  rules: ModelRule[];
}

model RecordSettings {
  ...Record<never>;
  /** False removes the text of the records. The default is true. */
  text?: boolean;

  /** The size limit of the send buffer, in MiB. The default is 100. */
  @minValue(1)
  @maxValue(1024)
  localLimitMiB?: int32;
}

model OtelSettings {
  ...Record<never>;
  /** The full address of the OTLP/HTTP logs endpoint. The app adds no path. */
  @format("uri")
  @pattern("^https?://")
  logsEndpoint: string;

  /** The headers of each request, for example the key. */
  headers?: Record<HeaderValue>;
}

/** A header value: only tabs, spaces and visible ASCII characters. */
@pattern("^[\\t\\x20-\\x7E]*$")
scalar HeaderValue extends string;

/** The models that the group can use in one AI product (check 2). */
model ModelRule {
  ...Record<never>;
  id: PolicyName;
  product: Lucidio.App.Capture.Product;

  @minItems(1)
  models: Lucidio.App.Capture.Text[];
}
```

The schema cannot check six rules. `Policy` checks them, and its unit tests cover each one:

- a host in the address, because the `uri` format accepts `https://` with no host,
- no user name or password in the address,
- `http` only for an address on the laptop,
- the refused header names,
- one model rule for each product,
- a unique `id` for each rule.

### The log structure

`docs/spec/log-structure.md` changes. The document must agree with the app after each item, so each part changes with the item that builds it:

- "Fields on each line": `source`. Item 1.
- "prompt": `policy` and `textRemoved`. "response", "thinking", "tool-call" and "tool-response": `textRemoved`. Item 1 writes them with the contract. The app writes `policy` from item 3, and `textRemoved` from item 5.
- "gap": the reasons `log-full` and `refused-by-otel`, and `lostLines`. Item 1 writes them with the contract. The app writes them from item 6.
- Each example line gets `"source":"browser"`. Item 1.
- "The file", now "The files": the folder `event-log/`, the files, and the deletion of the lines that OTEL accepted (rule 8). "The file only grows" goes. Item 2 wrote the folder, and item 4 writes the deletion.
- A new section, "Records in OTEL": rule 10, the check for lost lines, and its two exceptions: a gap line in a later run, and a line that comes more than one time. Item 4.
- "What the log contains": the text, and the policy that removes it. Item 5.

## The four constraints

All changes are in the component `lucidio-app`.

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | A new feature file with the seven scenarios in "Scenarios", each with the tag `@wip` until its work starts. The test site acts as ChatGPT, and the test receiver acts as the company's OTEL. The scenarios of the spike do not change, but each line that they check must now match the new schema, with `source`. The owner does the live check by hand (item 8). | `test/acceptance/policy-and-otel.feature`, written in item 1 from "Scenarios" | `bun run test:acceptance` |
| Observability | The records in the log tool are the signal. For each `service.instance.id`, `seq` has no hole that a gap line does not explain (rule 10). `service.version` shows the app version of each laptop, and `policyId` shows its policy. Gap lines `log-full` and `refused-by-otel` count the lost lines. The console tells a developer why the app does not send. No service objective in this plan: the app has no metric store, and the log tool of the customer is not known before Phase 0 task 1. The spike plan names the first objective of build item 3: "the share of prompts that the app records with no gap". It comes with the first pilot, from its data, and so does an objective for the time until OTEL accepts a line. | Rules 9 to 11. The section "Records in OTEL" of the log structure | Scenarios 1, 2 and 6 check the records in the test receiver and the holes in `seq`. |
| Architecture | `policy/` imports only its own files and `audit-log/capture-record.ts`. Capture and the audit log remain independent of policy. The shell passes OTEL settings to the sender. `LogTransport` keeps Electron out of `audit-log/`. | The [dependency rules](../../../../.dependency-cruiser.json) include `lucidio-app-policy-is-pure` and `lucidio-app-audit-log-uses-no-other-part-and-no-electron`. The [component map](../../../../src/lucidio-app/component.yaml) lists the plan, scenarios and contracts. | Run `bun run boundaries` and `bun run unused`. Verify each changed rule rejects a prohibited import. |
| Interface | The line contract changes (see "The changed contracts"). The policy file is a new boundary that the project owns, with its own contract and customer document. The OTLP/HTTP boundary belongs to OpenTelemetry: no TypeSpec. The log structure gives our part of it (rule 10). The development setting `LUCIDIO_POLICY_FILE` is new, and `LUCIDIO_EVENT_LOG` now names a folder. `NetworkReader` and the tap do not change. | `capture-record.tsp`, `policy-file.tsp`, `docs/spec/log-structure.md`, `docs/spec/policy-file.md` | `bun run contracts` compiles both contracts, with warnings as errors (item 1 adds the second file to the script). Interface tests: each line type and each example of the log structure against `CaptureRecord.json`; each example of `policy-file.md` and each file in `test/fixtures/policy/` against `PolicyFile.json` and against `Policy`, which must agree. The test receiver checks each request against O1 to O9. Unit tests of `LaunchSettings`. |

### What waits for build item 1 and Phase 0 task 1

| Check | Waits for | Until then |
|---|---|---|
| Test "Policy file": a program that runs as the employee cannot change the file | Build item 1: the installer makes the folder | Unit tests of rule 3 with a fake file system. The live check by the owner with `sudo` (item 8). |
| Test "Records offline": 30 minutes offline, with the customer's log tool | Phase 0 task 1: the log tool and its OTEL address | Scenario 2 with the test receiver. The manual check with the Collector (P11). |
| Test "Bad update": the app sends the lines of the version before it | Build item 1: signed versions and MDM | Unit tests of the run files (rule 8). |
| Binary protobuf | Phase 0 task 1, if the log tool needs it | JSON (O1) |

## Scenarios

The [acceptance scenarios](../../../../test/acceptance/policy-and-otel.feature) run with a local test site and receiver. An invalid replacement file keeps the last valid policy in this run. On a fresh start with an invalid file the app has no policy, keeps text locally and sends nothing.

```gherkin
Feature: Policy file and records to OTEL

  The admin puts a policy file for the group on the laptop. The Lucidio app
  reads it. The app adds what the policy would decide to the line of each
  prompt, and sends each line to the company's OTEL. The local event log is
  the send buffer: the app deletes a line when OTEL accepts it.

  The scenarios run against the test site, which acts as ChatGPT, and a test
  receiver, which acts as the company's OTEL. The app reads the policy file
  from a temporary folder (development setting).

  The wip tag marks a scenario that is not implemented yet. CI does not run
  it. Remove the tag when you start to implement the scenario.

  Scenario: The app sends each line to the company's OTEL, and deletes the lines that OTEL accepted
    Given the policy file of the group sends the records to the test receiver with a test key
    When the employee "alex@example.com" sends the prompt "Hello", and the AI product answers
    Then the test receiver gets one record for the prompt line and one for the response line, in this order
    And the body of each record is the line as the app wrote it, with the source "browser"
    And each record has the line type, the email "alex@example.com" and the AI product "chatgpt-webapp" as attributes
    And each request has the test key in its header, and no record has the test key
    And the send buffer has no line

  Scenario: The app keeps the lines while OTEL cannot be reached, and sends them later
    Given the policy file of the group sends the records to the test receiver
    And the test receiver does not answer
    When the employee sends the prompts "One", "Two" and "Three", and the AI product answers each one
    Then the send buffer has the six lines
    When the test receiver answers again
    Then the test receiver gets the six lines one time each, in this order, with no hole in seq
    And the send buffer has no line

  Scenario Outline: The prompt line says what the policy would decide for the model
    Given the policy "finance-2026-12-07" permits only the model "gpt-6-2" in ChatGPT, in the rule "finance-chatgpt-models"
    When the employee sends a prompt with the model "<model>"
    Then the AI product gets the prompt
    And the prompt line has the decision "<decision>", the rule "finance-chatgpt-models" and the policy "finance-2026-12-07"

    Examples:
      | model     | decision    |
      | gpt-6-2   | permit      |
      | gpt-6-pro | would-block |

  Scenario: The policy turns off the text of the records
    Given the policy file of the group turns off the text
    When the employee sends the prompt "My salary is 5000", the AI agent searches the web, and the AI product answers
    Then no line in the send buffer or in the test receiver has the text of the prompt, the tool output, the scratch pad or the answer
    And each line that had text says that the policy removed the text
    And the prompt line still has the model

  Scenario Outline: The app keeps its policy when the new policy file is not correct
    Given the app uses the policy "finance-2026-12-07"
    When the admin replaces the policy file with a file that <problem>
    Then the app writes a console error about the policy file, with no value of the file
    When the employee sends a prompt
    Then the prompt line has the policy "finance-2026-12-07"

    Examples:
      | problem                                    |
      | has a field that the app does not know     |
      | other accounts can change                  |
      | has a model rule for the product "chatgpt" |

  Scenario: The app keeps the earlier lines when the send buffer is full, and records the lines that it lost
    Given the policy file of the group sets a send buffer of 1 MiB
    And the test receiver does not answer
    When the employee sends prompts with more text than 1 MiB
    Then the send buffer has no more than 1 MiB
    When the test receiver answers again
    Then the test receiver gets the first lines, and a gap line "log-full" with the number of lines that the app lost
    And the lost lines and the gap line explain each hole in seq

  Scenario: Without a policy file, the app keeps the lines and sends them when the file comes
    Given the laptop has no policy file
    When the employee sends the prompt "Hello", and the AI product answers
    Then the send buffer has the two lines, with no policy decision
    When the admin puts the policy file of the group on the laptop
    Then the test receiver gets the two lines

  Scenario: The lines from before the policy file go to OTEL with no text when the policy turns off the text
    Given the laptop has no policy file
    When the employee sends the prompt "My salary is 5000", and the AI product answers
    Then the send buffer has the two lines, with no policy decision
    When the admin puts a policy file of the group that turns off the text on the laptop
    Then the test receiver gets the two lines with no text, and each line says that the policy removed the text
```

P12 added the last scenario on 8 December 2026.

Unit and interface tests cover the cases that no scenario covers:

- each answer of rule 11, also a partial success with a count of 0 or as a string, a 200 with an HTML page, and a redirect,
- the split after 400 and 413, with its limit of 10 lines,
- no gap line for a refused gap line,
- `Retry-After`, and the quit during a request,
- the run files, and the lines after a hole in `seq` (rule 9),
- the owner check of rule 3, with a fake file system,
- each error of the policy file, also each refused header name in each case of the letters.
- with a policy that turns off the text, the sender removes the text from each line that waits in the buffer, also from the lines of an earlier policy that kept the text (P12).

## Tests and CI

| Level | Subject | How it runs |
|---|---|---|
| Acceptance | The seven scenarios | Playwright starts the app, as in the spike. The test site and the test receiver run on local ports. |
| Integration | `ObserveModePolicy`, `BufferedEventLog`, `OtelSender` and `OtlpLogExporter`, wired together, with a Node transport to the test receiver | In Node and Bun |
| Interface | `OtlpLogExporter` | In Node and Bun, with the test receiver and with a fake transport for each answer of rule 11 |
| Interface | `BufferedEventLog` | In Node and Bun, with a temporary folder: the files, the limit, the run files, a crash between two writes |
| Interface | `PolicyFileSource` | In Node and Bun, with real files in a temporary folder for the development check, and a fake file system for the full check of rule 3 |
| Interface | `ElectronLogTransport` | In Electron, with the test receiver: no cookie goes, the transport does not follow a redirect, and it gives the status, the `Retry-After` and the body |
| Unit | `Policy`, `ObserveModePolicy`, `OtelSender`, `RecordSequence`, `LaunchSettings` | In Node and Bun |

The fixtures go to `test/fixtures/`: the test receiver (`otel-receiver.ts`), the policy files (`policy/`), and a fake file system for rule 3. `test/fixtures/event-log-file.ts` reads all files of the send buffer in their order, so that the scenarios of the spike keep their steps.

CI runs `bun run check`, as now. No new workflow. The `electron-linux.yml` workflow already runs when `shell/`, `audit-log/` or the tests change. From item 1, it also runs `bun run contracts` after the build, and it also runs when the contracts change. The acceptance scenarios need the JSON Schema, because they check each line against it.

## Work

Do one scenario at a time, with red, green and refactor. The manager reviews the change after each item. `bun run check` must pass after each item.

| # | Work | Scenarios | Can run with |
|---|---|---|---|
| 0 | The owner decides P1 to P11. Done on 7 December 2026: the owner accepted each recommendation. | — | — |
| 1 | Write the feature file, the two contracts, the dependency rules, the component map and the two customer documents. Add `source` to each line, and move the `seq` counter to `RecordSequence`. The scenarios of the spike must still pass. Done on 7 December 2026. See "Result of item 1". | None new. Each scenario of the spike checks `source` through the schema. | — |
| 2 | The send buffer: `BufferedEventLog` in the place of `LocalFileEventLog`, and the fixture that reads the folder (rule 8, with no sending). Done on 8 December 2026. See "Result of items 2 and 3". | None new | Item 3 |
| 3 | The policy file and check 2: `Policy`, `PolicyFileSource`, `ObserveModePolicy` with the `policy` field, `LUCIDIO_POLICY_FILE` (rules 1 to 4, 6 and 13). Done on 8 December 2026. See "Result of items 2 and 3". | The prompt line says what the policy would decide for the model. Then: the app keeps its policy when the new policy file is not correct. | Item 2 |
| 4 | Records to OTEL: `OtlpLogExporter`, `OtelSender`, `ElectronLogTransport`, the test receiver (rules 10 to 12). Done on 8 December 2026. See "Result of item 4". | The app sends each line to the company's OTEL. Then: the app keeps the lines while OTEL cannot be reached. Then: without a policy file, the app keeps the lines (rule 5). | — |
| 5 | Text off (rule 7). Done on 8 December 2026. See "Result of items 5 and 6". | The policy turns off the text of the records | Item 6 |
| 6 | The size limit and the refused lines (rules 9 and 11). The single-instance lock (see "Risks"). Done on 8 December 2026. See "Result of items 5 and 6". | The app keeps the earlier lines when the send buffer is full | Item 5 |
| 7 | The manual check with the OpenTelemetry Collector. The owner said yes on 7 December 2026 (P11). A script in `test/manual/` starts the app's exporter against the Collector, and the Collector writes what it got. Done on 8 December 2026. See "Result of item 7". | — | — |
| 8 | The live check on the owner's Mac, by hand. The steps are in [Item 8: the live check](live-check.md). The helper `test/manual/otel-collector-live.ts` runs the local Collector of the check, and shows each record with no text of the conversations. The owner makes `/Library/Application Support/Lucidio/` with `sudo`, with the owner `root` and the mode `755`, and the file with the mode `644`. The owner starts `bun run app` with no `LUCIDIO_POLICY_FILE`, and a local Collector or the test receiver. Then: a prompt with a permitted model and with another model; a program that runs as the employee tries to write to the file, and fails; the network goes off for 5 minutes and comes back. Write the result in this plan. Update the checklist. Done on 8 December 2026. The owner skipped step 9, the network off. See "Result of item 8". | — | — |

Items 2 and 3 change different files, except `main.ts` and `launch-settings.ts`. The manager merges those two files. Items 5 and 6 are the same.

### Result of item 1

Done on 7 December 2026, on the branch `claude/policy-otel-plan`.

- **Contracts.** `capture-record.tsp` has `source`, `policy`, `textRemoved`, the gap reasons `log-full` and `refused-by-otel`, and `lostLines`, with format version 1. The `text` of a response line and of a thinking line is now optional, for `textRemoved`. `policy-file.tsp` is new. `bun run contracts` compiles both.
- **Code.** Each line has `"source":"browser"`. `RecordSequence` in `audit-log/` gives each `seq`. `capture/` uses it through the port `SeqCounter` in `capture-record.ts`, so the rule of `capture/` did not change. `main.ts` makes one counter and gives it to the reader. Item 2 gives the same counter to the event log, for its gap lines.
- **Tests.** The test fixture `ContractSchema` loads each contract. `EventLogFile` checks each line that a scenario reads against `CaptureRecord.json`, so each scenario of the spike checks `source`. New interface tests check each field of the two contracts, the refusals, and each JSON example of the two customer documents. New unit tests check `RecordSequence`, and that the reader takes each `seq` from the counter of the app.
- **Documents.** `docs/spec/policy-file.md` is new, as a draft: the app does not read the file yet. `docs/spec/log-structure.md` has the parts of item 1 (see "The log structure").
- **A new rule for `Policy`.** The JSON Schema accepts `https://` with no host, because the `uri` format of Ajv does. Thus `Policy` also checks that the address has a host. Item 3 builds this check and its unit test.
- **CI.** The first CI run failed in `electron-linux.yml`: that workflow did not run `bun run contracts`, so the acceptance scenarios had no JSON Schema. The workflow now runs it after the build, and runs when `contracts/` or `tspconfig.yaml` changes.
- **Checks.** `bun run check` passed with Node 26.13.1 and Bun 1.4.4: 527 Node tests, 527 Bun tests, 88 Electron tests, and 36 acceptance scenarios with 365 steps. The 7 new scenarios have the tag `@wip`, so they do not run yet. Both contracts compile with warnings as errors. Typecheck, lint, boundaries, knip and jscpd (0 clones) passed. A temporary import broke each new or changed dependency rule one time, and `bun run boundaries` failed as it must.

### Result of items 2 and 3

Done on 8 December 2026. Two workers built the items at the same time, each in its own worktree. The manager merged them, and did the shared files.

- **Item 2, the send buffer.** `BufferedEventLog` takes the place of `LocalFileEventLog`. It writes each line at once to the open line file of the folder `event-log/`, and closes the file at 1 MiB or 1000 lines. A line larger than 1 MiB is alone in its file. The names are `<start of the run>_<run ID>_<number>.jsonl`, so they sort in the order of the lines. The run file `<start of the run>_<run ID>.run.json` has the run ID, the start time and the app version. `LUCIDIO_EVENT_LOG` names the folder. The test fixture `EventLogFile` reads all line files in the order of their names. The section "The file" of the log structure is now "The files".
- **Item 3, the policy file and check 2.** `Policy` checks each rule of the contract by hand, because the app has no Ajv when it runs. It also checks the rules that the schema cannot check. `ObserveModePolicy` adds the `policy` field to each prompt line. `PolicyFileSource` does rules 3 to 5, with a port for the file system. Its interface tests use real files for the development check, and a fake file system for the full check. `LUCIDIO_POLICY_FILE` and `LUCIDIO_POLICY_CHECK_MS` are new. The test driver sets the policy file to `policy.json` in the data folder of the scenario, and checks each 100 ms. Two scenarios now run: "The prompt line says what the policy would decide for the model", and "The app keeps its policy when the new policy file is not correct". The test site has the models `gpt-6-2` and `gpt-6-pro`.
- **Checks of the merged change.** `bun run check` passed with Node 26.13.1 and Bun 1.4.4: 584 Node tests, 584 Bun tests, 88 Electron tests, and 40 acceptance scenarios with 395 steps. After the follow-up commit bf9f808: 588 Node tests and 588 Bun tests, and the same Electron and acceptance results. Typecheck, lint, boundaries (204 modules), knip and jscpd (0 clones) passed. A temporary import broke `lucidio-app-policy-is-pure`, and `bun run boundaries` failed as it must.

Deviations and notes for the next items:

- The event log does not get `RecordSequence` yet, because item 2 writes no gap line. Item 6 gives it the counter.
- The app writes the run file at the start, also for a run with no line. Item 4 deletes the run file of an earlier run that has no line file, and keeps the run file of the current run.
- A crash in the middle of a line can leave a part of a line at the end of a file. The fixture ignores it. The sender of item 4 must also handle it.
- A folder `event-log/` that exists keeps its mode. The app gives mode 0700 only to a folder that it makes.
- `Policy` reads `records` and `otel`, but does not keep them yet. Items 4 to 6 use them.
- `PolicyFileSource` starts with the capture. Thus with the capture off, or during a traffic recording, the app reads no policy file. These modes write no line.
- An error about an unknown field or a header does not name it. The name comes from the file, and it can have data (rule 12).
- The last step of the scenario "The app keeps its policy" checks only `policyId`. The model of the test page is `auto`, so the decision is `would-block`.
- The manager decided three open questions of the worker. `Policy` refuses a header value with a character that is not a tab or visible ASCII. It refuses an address with a user name or a password. `PolicyFileSource` refuses a file larger than 1 MiB. The follow-up commit bf9f808 adds them. The JSON Schema now also checks the header values, with the scalar `HeaderValue`. A macOS ACL is a new risk (see "Risks").

### Result of item 4

Done on 8 December 2026. One worker built the item in its own worktree. The manager reviewed it, merged it, and added one fix.

- **The parts.** `OtlpLogExporter` makes one OTLP/HTTP request in JSON with gzip from the lines of one file (rule 10), and reads the answer (rule 11). `OtelSender` sends the oldest closed file first, one request at a time, and deletes the file when OTEL accepts it. Each 5 seconds, when it has nothing else to send, it asks the event log to close the open file. `ElectronLogTransport` uses `ses.fetch()` of the session `lucidio-otel`, which is only in memory. `Policy.otel` gives the address and the headers as plain values, and `main.ts` gives them to the sender. At quit, `main.ts` stops `PolicyFileSource` and `OtelSender`, and then closes the event log.
- **The send buffer.** `BufferedEventLog` closes the open file when the sender asks, and gives the oldest closed file with only its complete lines. It deletes the run file of an earlier run with its last line file. At the start, it deletes the run file of each earlier run that has no line file.
- **The redirect check.** See rule 11: `ses.fetch()` in Electron 45.5.0 rejects each redirect with `"error"` and with `"manual"`. The check also showed that the default credentials of `ses.fetch()` send the cookies of the session. Thus the transport uses `credentials: "omit"`.
- **A new development setting.** `LUCIDIO_OTEL_RETRY_MS` sets the longest wait before the sender tries again (rule 13). The test driver sets 500 ms.
- **The test receiver.** `test/fixtures/otel-receiver.ts` checks each request against O1 to O9, keeps the records, and can answer with each status of rule 11. To stop answering, it closes each connection.
- **Scenarios.** Three more scenarios run: "The app sends each line to the company's OTEL", "The app keeps the lines while OTEL cannot be reached", and "Without a policy file, the app keeps the lines". The worker ran the feature three more times, with no failure.
- **The fix of the manager.** In the JSON form of protobuf, `null` is the default value of each field. Thus a 200 with `"partialSuccess": null` is now a full success. Before the fix, the sender sent the accepted lines again and again.
- **Documents.** The log structure has the deletion in "The files", and a new section "Records in OTEL" with "Find lost lines". The draft note of `docs/spec/policy-file.md` says that the app sends the records.
- **Checks.** `bun run check` passed with Node 26.13.1 and Bun 1.4.4: 646 Node tests, 646 Bun tests, 95 Electron tests, and 43 acceptance scenarios with 466 steps. Typecheck, lint, boundaries (219 modules), knip and jscpd (0 clones) passed. No dependency rule changed.

Decisions of the worker, which the manager accepted:

- Until item 6, a 200 with refused records deletes the file, and writes one console error with the count, but no gap line. A 400 or a 413 keeps the file, and stops the sender as after 401. The log structure says this. Item 6 changes both.
- The sender ignores `net.isOnline()` for an address on the laptop (`localhost`, `127.0.0.1` or `[::1]`). Thus the scenarios do not depend on the network of the CI runner. Nobody tested `net.isOnline()` on Ubuntu with xvfb.
- The random part of a wait only makes the wait shorter, so a wait is never more than 5 minutes. The wait of `Retry-After` is from 1 second to the longest wait, with no random part.
- The sender tries again, as after a lost connection, after these answers: another 2xx, a 3xx, a 200 that is not an answer of OTLP, or a `partialSuccess` that is not correct.
- When a new policy comes during a request, the answer to the old policy does not stop the sender. It sends again at once, with the new policy.
- When the sender cannot read or delete a file of the buffer, it stops until the next policy. The console error names only the error code, because the message of the error has the path.
- The run file of an earlier run can be missing or not correct. Then the sender takes the run ID from the name of the line file, and sends no `service.version`.
- The scope of each record has the version of the app that wrote the lines. The `User-Agent` has the version of the app that sends them.
- A part of a line after a crash does not go to OTEL. It goes away with its file. It can leave a hole in `seq` that no gap line explains. The lines that the reader held in memory at the crash are also lost, as before item 4. "Find lost lines" in the log structure says this.

Notes for the next items:

- Item 6 adds the split after 400 and 413, the gap line `refused-by-otel`, and the size limit. It also adds a single-instance lock (see "Risks").
- An open question for the owner: should the app tell the log tool about a crash, for example with a gap line at the next start? The app cannot count the lines that it held in memory. Thus such a line could have no `lostLines`.

### Result of items 5 and 6

Done on 8 December 2026. Two workers built the items at the same time, each in its own worktree. Before they started, the manager added `Policy.records`: the text setting and the size limit, with their default values. Thus the workers did not change the same lines. The manager reviewed both items, merged them, and added one fix.

- **Item 5, text off.** When `records.text` is `false`, `ObserveModePolicy` removes the fields of rule 7 before the line goes to the event log. The line of the reader does not change. The scenario "The policy turns off the text of the records" runs. "What the log contains" in the log structure tells what the app removes, with an example.
- **Item 6, the size limit.** `BufferedEventLog` keeps the lines of all line files of the folder in the limit (rule 9). `main.ts` gives it the limit of each new policy, and the same `RecordSequence` as the reader. It keeps 1024 bytes free for one gap line. It writes the `log-full` gap line just before the next line that fits, or when it closes. The scenario "The app keeps the earlier lines when the send buffer is full" runs.
- **Item 6, the refused lines.** `OtelSender` does all of rule 11. After a partial success, it deletes the lines of the request and writes a `refused-by-otel` gap line. After 400 or 413, it cuts the lines in two halves and sends the first half first. When OTEL accepts a half, the event log writes the other lines to a new file (`<name>.new`) and renames it over the line file in one step. The limit of 10 lines and the condition about the current policy apply to a single line that OTEL still refuses.
- **Item 6, the lock.** `main.ts` calls `app.requestSingleInstanceLock()` of Electron just after it sets the data folder. The lock is on the data folder. A second app with the same data folder writes one console error and stops with exit code 1, before it captures or sends. A lock that a crash left does not stop the next start. An Electron test starts the built app two times to check this.
- **The fix of the manager.** A single refused line can go away only after OTEL accepted a request with the current policy. When a new policy came during a request, the answer of the old address set this condition. Now only an answer to a request of the current policy sets it. A unit test covers it.
- **Documents.** The log structure has the size limit and the partial files in "The files", an example of each new gap line, and the answers of rule 11 in "Records in OTEL". The manager added a note to "Find lost lines": the `seq` of a `log-full` gap line can be higher than the `seq` of the next line. `docs/spec/policy-file.md` says that the app uses both `records` fields. The README tells about the lock.
- **Checks.** `bun run check` passed on the merged change with Node 26.13.1 and Bun 1.4.4: 687 Node tests, 687 Bun tests, 97 Electron tests, and 45 acceptance scenarios with 486 steps. Typecheck, lint, boundaries (222 modules), knip and jscpd (0 clones) passed. No dependency rule changed. Each worker ran the feature three more times, and the manager ran it two more times on the merged change, with no failure. The workers made sure that the new tests fail when the lock, the limit in `main.ts`, or the partial delete is removed.

Decisions of the workers, which the manager accepted:

- An empty text also counts as text. Thus its line gets `textRemoved: true`. Else a response line with an empty text would have no `text` and no `textRemoved`, and the contract refuses that.
- The limit counts the bytes of each line file of the folder, of each run, also the open file and a part of a line after a crash. Run files and `.new` files do not count. The log keeps the count in memory. It counts the folder again at the first line that does not fit, because the employee can delete a file. After the review of PR 40, it also counts again while the count is more than 0, at most each 5 seconds (rule 9).
- A gap line `log-full` or `refused-by-otel` always goes to the buffer, also when it does not fit. It tells which lines went.
- A `log-full` gap line takes its `seq` when the app writes it. Thus its `seq` can be higher than the `seq` of the line after it. The log structure says this.
- In format 1 the `refused-by-otel` gap used the last refused line's `user` and the fixed product `chatgpt`. In format 2 both `refused-by-otel` and `log-full` name the last product counted, even if the gap covers several products. See [the contract](../multi-product/multi-product-and-claude-web-app.md#the-contract).
- A crash after OTEL accepted a half, but before the rename, can send that half again at the next start. This is the same as the quit during a request (rule 10).
- The test receiver of the scenario of item 5 does not answer until the step has read the send buffer. Else the send buffer can be empty before the check, and the check proves nothing.

Notes for the next items:

- The lock does not cover two apps with different data folders and one `LUCIDIO_EVENT_LOG` folder (rule 13). Only a developer can do this.
- A second app does not bring the window of the first app to the front. A handler of the event `second-instance` can do this later.
- The open question about a crash gap line (see "Result of item 4") stays open.

### Result of item 7

Done on 8 December 2026. One worker built the check in its own worktree. The manager reviewed it, merged it, and ran it again. The owner also ran it.

- **The image.** `otel/opentelemetry-collector-contrib:0.166.0`, the latest release on 8 December 2026, pinned by the digest of its index: `sha256:3e18fe04181de50bdd72e23ad4a4d6214b54351e63d496f1c58127cc4541ad7f`. It is 105 MB to download, and 488 MB on the disk. The check does not pull the image. The comment at the top of the script gives the pull command.
- **The script.** `test/manual/otel-collector-check.ts`. Run it after `bun run build` with `node dist/test/manual/otel-collector-check.js`. Its logic is in `test/fixtures/otel-collector/`. CI does not run it. The script:
  - starts the Collector in Docker, on a free port of `127.0.0.1` only, with the `otlp` receiver (HTTP only), the `bearertokenauth` extension and the `file` exporter;
  - makes a random test key for each run, and gives it only to the environment of the container;
  - writes 4504 lines of 9 line types to a real `BufferedEventLog`, in 5 line files, with lines of the user `unknown`, and a `log-full` and a `refused-by-otel` gap line;
  - sends them with the real `OtelSender` and `OtlpLogExporter` through a Node transport;
  - compares each record that the Collector wrote with rule 10;
  - sends one request with a wrong key, and checks the 401, the stop of the sender, and the lines that it kept;
  - removes the container and the temporary folder, also after a failure and after Ctrl+C.
- **The result.** The 18 checks passed in each run: five runs of the worker, one run of the manager, and one run of the owner in the terminal of the owner's Mac on 8 December 2026. The run of the owner left no container and no temporary folder. The Collector accepted each request in JSON with gzip. It wrote one record for each line, in the order of the send buffer, with the line as the body. It kept `timeUnixNano` as a decimal string, the severity, the three attributes, the resource and the scope, and added no field. It answered the wrong key with 401, and the sender stopped and kept the lines. The check found no error in the app, and the app did not change.
- **Differences from the test receiver.** The Collector answers a success with `{"partialSuccess":{}}`, and the test receiver with `{}`. The exporter takes both as a full success. The Collector answers a wrong or missing key with 401 and a JSON body with `code` 16. It checks the key before the method, so a GET with no key gets 401. It does not batch: each request is one export.
- **What the check did not cover.** The Collector never answers with refused records. Thus the partial success with a count above 0 is tested only with the test receiver. The check uses a Node transport, not `ElectronLogTransport`. Item 8 sends through the real app. The worker tested the check only with Colima, not with Docker Desktop.
- **Checks.** `bun run check` passed on the merged change with Node 26.13.1 and Bun 1.4.4: 723 Node tests, 723 Bun tests, 97 Electron tests, and 45 acceptance scenarios with 486 steps. Typecheck, lint, boundaries (240 modules), knip and jscpd (0 clones) passed. No dependency rule changed. The new unit and integration tests need no Docker. The worker stopped three runs with Ctrl+C at different times, and each run removed its container and its temporary folder.

Decisions of the worker, which the manager accepted:

- The files go into the container with `docker cp --archive`, not with a mount, because Colima shares only the home folder. The output comes out with `docker cp` after `docker stop`.
- The sender of the check sends each 100 ms, and waits at most 2 seconds, so that a run takes about 3 seconds.
- A test with a fake Collector runs the whole check in `bun run check`, with no Docker. It adds about 5 seconds to the Node tests and to the Bun tests.

### Result of item 8

Done on 8 December 2026. The owner skipped step 9. The owner asked the manager to do the steps of [the live check](live-check.md). The manager used the app window in the background, and the owner typed the `sudo` password. The app read the real policy file `/Library/Application Support/Lucidio/policy.json` with the full check of rule 3. It captured the real ChatGPT, and sent its records through `ElectronLogTransport` to the local Collector 0.166.0 of the helper.

Differences from the steps:

- The first policy, `live-check-a`, permitted `gpt-6-2` and not `model-to-replace`. Thus one policy gave `would-block` and `permit`, and step 5 needed no second policy file. Step 11 used the policy `live-check-c`.
- The background window could not open the model menu. The December 8 build used the former `LUCIDIO_PRODUCT_URL` setting to select `gpt-6-2` and `LUCIDIO_POLICY_CHECK_MS=5000` to check the file every five seconds. The URL setting is obsolete. Use the normal window and model menu for a new check.
- One script did the `sudo` part of steps 7 and 11. It set the mode `666`, and waited until the manager sent a prompt. Then it set the mode `644`, and put the policy `live-check-c` in place with `install -S`, which writes a new file and renames it.
- The manager did not do step 9, because Wi-Fi off also stops the connection of the manager. Then the owner skipped step 9.

The result of each step:

- **Step 2.** `ls -le` showed the folder `drwxr-xr-x`, with the owner `root` and the group `admin`. It showed the file `-rw-r--r--`, with the owner `root` and the group `wheel`. Neither item had an ACL entry.
- **Step 4.** The model `gpt-6-pro` (the menu shows "6 Pro") got `would-block`, with the rule `live-check-models` and the policy `live-check-a`. The `thinking` line and the `response` line came after it, in order.
- **Step 5.** The model `gpt-6-2` (the menu shows "6.2 Instant") got `permit`, with the same rule and policy.
- **Step 6.** The three writes as the employee failed with "Permission denied". The SHA-256 of the file did not change.
- **Step 7.** Within 5 seconds of the mode `666`, the app wrote one error in its console. The error said that a group or other accounts can write to the file, and that the app keeps the last policy. A prompt then got the policy `live-check-a`.
- **Step 8.** The Collector was paused from 19:32:50 to 19:37:53 UTC. The lines of three prompts (`seq` 3 to 8) stayed in the send buffer, and the Collector got no record. 6 seconds after the resume, the Collector had each line in order, and the send buffer had no line file. The lines with `seq` 3 and 4 came 6 times, because the paused Collector kept each request that it held. The docs said "two times". Rules 10 and 11, the log structure and the steps now say "more than one time".
- **Step 10.** The second app wrote "Lucidio did not start. Another Lucidio app uses the same data folder." and stopped with exit code 1. The first app kept its one window.
- **Step 11.** With the policy `live-check-c`, the prompt line and the response line had `textRemoved: true`. The records that the Collector wrote had no `text` field. The lines before the change kept their text.
- **Step 12.** The app quit with no line file in the send buffer. The summary of the helper: 25 records of 2 runs. The app started three times, but the second start sent no prompt, thus it has no record. In each run, `seq` has no hole. Only `seq` 3 and 4 came more than one time, from step 8. The helper removed the container and its temporary folder.
- **Step 14.** The owner removed the policy folder with `sudo rm -r`. The send buffer had no line file, only the run file of the last run.

The app wrote no other error in its console. The check found no error in the app.

Other findings:

- With the model `gpt-6-pro`, the `response` line came 38 seconds after the prompt, while a screenshot still showed "Thinking". A later check found that the reader is correct: 6 Pro waits more than 30 seconds before its first text, and a screenshot of a window that is not on screen can show an old picture. The finding is in the [browser capture plan](../browser-capture/lucidio-app-browser-capture.md), "The late answer of 6 Pro", on the branch `claude/wizardly-easley-5a3460`, which is not merged.
- The check did not cover step 9 (the laptop offline), Docker Desktop, and a partial success with refused records from a real Collector.

## Decisions for the owner

The owner accepted each recommendation of P1 to P11 on 7 December 2026, and of P12 on 8 December 2026. The other options stay here as a record.

| # | Decision | Recommendation | Other options |
|---|---|---|---|
| P1 | Does check 2 come in this part? (Question 1) | Yes, with the model of the prompt line (rule 6). Task 5 confirms the model IDs in Enterprise, and if the check must also read the model of the answer. | Wait for task 5. Then the `policy` field has no check that fills it. |
| P2 | Does `workspace` come now? (Question 2) | No. Add the line field and the list in the policy file together, after task 11. | Add an optional field now. It has no value until task 11, and the admin does not know which ID to write. |
| P3 | What is the policy file, and where is it? | A JSON file at `/Library/Application Support/Lucidio/policy.json`, with the owner `root`. MDM tools can put a file there, and in pilot mode the person can put it there with `sudo`. | An MDM configuration profile, which macOS keeps in its managed preferences. Most MDM tools prefer profiles. But a person in pilot mode must also install a profile, and the app then reads macOS preferences. Decide again after Phase 0 task 1, if the customer's MDM needs it. |
| P4 | What does the `policy` field have? | `decision`, `rule` (absent when no rule applies) and `policyId`. `policyId` is new: it tells which version of the policy decided. Only prompt lines in this plan. Add the value `mcp-proxy` of `source` with build item 4, not now. | Only `decision` and `rule`, as decided on 7 December 2026. Then a rule ID must change with each change of the rule. |
| P5 | What form has the send buffer? | A folder of small files (rule 8). The app deletes a whole file when OTEL accepts it. | One file, as the brief says. To delete lines at its start, the app must copy the rest of the file. After a long time offline, this copies much data. |
| P6 | How large is the send buffer, and what goes when it is full? | 100 MiB by default, from 1 to 1024 MiB in the policy. When it is full, the app keeps the earlier lines, does not keep the new lines, and counts them in a `log-full` gap line. Thus a rogue agent cannot push the earlier evidence out with many events. | Delete the earliest lines. Then the newest events stay, but a flood of events can remove the earlier ones. |
| P7 | What does "turn off the text" remove? | The text of prompts, answers and the scratch pad, and the input and the output of tools. The line gets `textRemoved: true`. File names stay. | Also remove the file names. A file name can tell much, but phase 1 says that it shows the name of each upload. |
| P8 | What does the app do with no policy file? | It captures, keeps the lines in the send buffer with their text, and sends them when the file comes (rule 5). If that file turns off the text, the lines from before it still have their text. P12 changed this on 8 December 2026: the sender removes their text when it sends them. | It does not capture. Then a laptop with no file records nothing, and no text is on its disk. Or it captures, but removes the text until a policy file comes. |
| P9 | What is the form of the OTEL records? | JSON with gzip. The attributes `lucidio.type`, `user.email` and `lucidio.product`. The resource attributes `service.name`, `service.version` and `service.instance.id` (rule 10). Binary protobuf only if Phase 0 task 1 needs it. | Binary protobuf now: each server must accept it, but we write its encoder ourselves or add a package. Or put the line type in EventName (O9) instead of an attribute. |
| P10 | When does the app send a request again? | As rule 11: wait and try again after a lost connection, a redirect, a 200 that is not an OTLP answer, and 408, 429, 502, 503 and 504. Stop after 401, 403, 404, 405, 415 and the other 4xx until the policy changes. After 500 and the other 5xx, also stop until the policy changes or the app starts again. After 400 and 413, cut the request in two, and drop only a single line that still fails, at most 10 in a row. The owner accepted a first form on 7 December 2026. The review of PR 40 changed it: 405, 415 and 5xx no longer drop lines. For 5xx, the owner chose to wait for a new policy or a new start of the app, with no try after a time. | Drop the whole request after each error that the specification does not retry (O6). That is simpler, but one bad line loses up to 1000 lines. |
| P11 | Can we use the OpenTelemetry Collector for a manual check? (Question 4) | Yes. The Docker image `otel/opentelemetry-collector-contrib`, at a fixed version, on the owner's laptop only. No CI change. We do not pull the image before the owner's yes. | No. Then only the test receiver and the live run with the customer's log tool check the records. |
| P12 | What does the app do with the text of the lines that it wrote before a policy that turns off the text? Added on 8 December 2026. See [The text of the lines from before the policy](text-of-earlier-lines.md). | The sender removes the text when it sends, also from the lines from before the policy (rules 4, 5, 7 and 10). These lines keep their text in the buffer until OTEL accepts them. The owner accepted this on 8 December 2026. | No text while the app has no policy. Or hold the lines with no policy apart. Or both. Or keep P8 as it was. |

## Risks

| Risk | Action |
|---|---|
| The test receiver and the app share an error in our reading of OTLP. | The manual check with the Collector (P11), and the live run with the customer's log tool (Phase 0 task 1). Item 7 found no such error with the Collector 0.166.0. It could not check a partial success with refused records, because the Collector does not send one. |
| The customer's log tool does not accept JSON, or not from laptops (O1). | Phase 0 task 1 asks it. Binary protobuf, or a second record format, as the brief says. |
| A corporate gateway inspects TLS with its own certificate. The docs do not say which certificate store `net` uses (O12). | The live run in the customer's network (Phase 0 tasks 1 and 8). |
| Each program on the laptop can read the OTEL key in the policy file, and send false records. | A key that can only add records (open decision 18). `docs/spec/policy-file.md` says this. |
| An admin employee replaces the policy file with `sudo`. | Not in the threat list: the employee who attacks the app. A rogue agent cannot use `sudo` without the password (M2). |
| The model IDs or the model that decides are different in Enterprise. | Phase 0 task 5 (question 1). The admin changes the policy file. |
| A secret in a prompt reaches the log tool until phase 1.25 (brief, "Risks"). | The policy can turn off the text (rule 7). |
| A laptop with no policy file sends nothing, and the admin sees no records from it. Phase 1 has no admin screen. | MDM shows which laptops have the file. The `service.instance.id` of each laptop shows in the log tool when it sends. |
| The send buffer uses up to 1 GiB of the laptop's disk. | The default is 100 MiB. |
| A macOS access control list (ACL) can let an account write to an item that has the owner `root` and the mode `755` or `644`. `PolicyFileSource` checks only the owner and the mode bits. | Only `root` can add an ACL to these items. Thus a rogue agent cannot add one without `sudo` (M2). Item 8 found no ACL on the folder and the file on the owner's Mac (`ls -le`). Build item 1 decides if the installer or the app must check them. |
| Two instances of the app use the same data folder. The sender of one instance takes the line files of the other instance as the files of an earlier run. It can send the open file of the other instance, and delete it while the other instance writes to it. Then lines go. | macOS opens one instance of an app from the Finder or the Dock, but not when the program starts directly. Item 6 added the single-instance lock of Electron on the data folder. A second app with the same data folder stops before it captures or sends. Item 8 checked this with the real app. Only the development setting `LUCIDIO_EVENT_LOG` can give one send buffer to two apps with different data folders (rule 13). |
| `/Applications` is writable by the group `admin` (M1). Thus an admin employee can replace the app without `sudo`. | Not in this plan: build item 1 must look at it (signed versions, and how MDM installs the app). |

## Sources

- [Product brief](../../../brief/product-brief.md), version 15: "Phase 1: Local Only", "Observe mode", "Build order", "Tests", "Updates of the app", "Open decisions".
- [Phase 1 checklist](../checklist.md), sections 6 and 7.
- [Browser capture spike](../browser-capture/lucidio-app-browser-capture.md), version 18: rules 3, 14, 16 and 17, and "The four constraints".
- [Line contract](../../../../contracts/lucidio-app/capture-record.tsp) and [log structure](../../../spec/log-structure.md).
- [New feature planning](../../../engineering-guidelines/new-feature-planning.md), [coding principles](../../../engineering-guidelines/coding-principles.md) and [Gherkin guide](../../../engineering-guidelines/gherkin-guide.md).
- The pages in "Facts", read on 7 December 2026.

# Claude traffic fixtures

These files are samples of the traffic of the Claude web app (`claude.ai`). They come from the second traffic sample (G1b) of the [plan of more AI products](../../../docs/tracks/phase1/multi-product/multi-product-and-claude-web-app.md). The owner recorded it on 12 December 2026, with the traffic recorder of ticket T28. The samples are the contract for the reader of Claude (tickets T14 to T23).

- The form of each body is real: the paths, the field numbers, the types of the values and the order of the events.
- Each value is fake: each ID, name, text, model, tool, time, email and address. No value comes from the recording.
- The samples keep the fields that the reader can use. They leave out most other fields. See [What the samples leave out](#what-the-samples-leave-out).
- The counts of bytes of the frames that the recorder did not read are near the counts of the recording, but not the same.
- Never add a real body, a recording or a real token here.

**The account of the recording.** The owner could not make a new test account. On 12 December 2026, the owner decided to record with an account in use. Thus M7 of the plan does not apply to these samples. The recording had the first name of the owner, the name of a connected device and the tools of the connectors of the owner. No sample has them. The samples have a short fake list of tools, and no field of a device.

## The recordings

| Recording | What it has |
|---|---|
| First | Steps 1 to 9 of the sample list of G1b. Then the owner reloaded the page with the network off. The page did not load: two `GET /chat/<conversation ID>` failed with `net::ERR_INTERNET_DISCONNECTED`, and then the app quit. |
| Second | Only the load of the page. It gave no sample. |
| Third | A new start of the app with the network on, then the extra step and step 10. The page loaded with the sign-in. Claude Code did these steps in the app, on the owner's request: it opened the conversation of step 2 from the list, sent a prompt, and signed out. |

## The form of a sample

The name of a sample is `<what>.<request or response>.<form>`. The end of the name tells the form of the body.

| End of the name | The body | The file |
|---|---|---|
| `.message.json` | One protobuf message. | The tree of the message. |
| `.frame.json` | A frame of the Connect protocol, with the flag 0 and a message. | The tree of the message. |
| `.events.json` | An event stream. Each event has one `data` line, with base64 of a frame. | A list with one item for each event: the tree of the message of its frame, or `{"unread": "frame flag N", "bytes": n}` for a frame that the recorder did not read. `bytes` is the count of the bytes of the message of the frame. |
| `.json` | A JSON body. | The body. |

A tree has the form of rule 15 (`MessageTree` in `src/lucidio-app/traffic-record/traffic-line.ts`): one key for each field number. When the recording had two readings of a value, the sample has the reading that the page used. That is the text for the locale, the time zone and the media type of a file. It is the message for the file of the draft (`15.1.4`) and for the thinking (`1.1.5.12` and `1.2.6`).

A path such as `2.3` names field 3 in the message of field 2. We have no schema, so a field has a number and no name. The names in this README are our guesses from the samples.

`claude-fixtures.ts` gives each sample by its name. For a protobuf sample, it gives the bytes that the page sends or receives. It makes the message from the tree, and puts it in a frame or in an event stream. For a frame that the recorder did not read, it gives a frame with the same flag, and with as many zero bytes as the sample tells.

## The paths

Each path is on `https://claude.ai`. `<org>` is the organization ID.

| Request | Body of the request | Body of the response |
|---|---|---|
| `POST /claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/PerformAction` | One protobuf message: an action on a conversation. | `application/proto`: one message. |
| `POST /claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/StreamTimeline` | A frame with the flag 0. | `text/event-stream`. |
| `POST /api/<org>/upload` | The file. The recorder does not keep it. | JSON. |
| `PATCH /api/organizations/<org>/model_selector_state/chat` | JSON. | JSON. |
| `POST /api/auth/logout` | None. | JSON. |
| `GET /edge-api/bootstrap/<org>/app_start` | None. | JSON with the account (F7). The recorder does not keep it. |
| `GET /edge-api/bootstrap` | None. | JSON. The page sent it after the sign-out. The recorder does not keep it. |

The recorder also keeps the bodies of `GetNewConversationDefaults` and `ReadConversation` (rule 15). The page sent `GetNewConversationDefaults` at each load of the page, and before a new conversation. Its response is a message of about 90 bytes, with no field that the reader uses. The page sent no `ReadConversation`. It opened a conversation again with `StreamTimeline`.

## The actions of PerformAction

Field 1 is the head of each action.

| Field | What it is |
|---|---|
| `1.1` | `{1: the ID of the page, 2: the counter}`. Only in a prompt, a stop and the action of field 9. The page makes the ID. The recording had a different ID in each conversation, and again after a new start of the app. The counter adds 1 for each of these actions. The stream gives the same two values back, in `1.14.1` and `1.5.1`. Treat the ID as a secret. It has 20 characters. The samples have a fake value of the same form. |
| `1.2` | The conversation ID. It is the thread ID. |
| `1.3` | 3 in each action. |
| `1.7` | Flags. Each flag is a varint 1. |
| `1.14` | The locale. |
| `1.15` | 32 bytes, in the same actions as `1.1`. Treat them as a secret. The samples have 32 zero bytes. |
| `1.19` | 1 in a prompt to a conversation that already has messages. |

Then the action has one more field. Its number tells the action.

| Field | The action |
|---|---|
| `2` | A prompt. See the next table. |
| `3` | A stop. `3.1` is the ID of the answer message, and `3.2` is 1. |
| `9` | A setting of the conversation. In the recording, `9.1.17` was a word for the effort of the thinking. There is no sample. |
| `15` | The settings of the draft. `15.1.4.1` is the file ID of an attached file, `15.1.7.2` is the model before the first prompt, `15.1.8` has the tools, `15.1.12` is the time zone and `15.1.13` is the locale. It is not a prompt. |

The reader knows these four actions (ticket T19). A body with field 2 is a prompt. Else a field 3, 9 or 15 tells the action. Another field next to one of these four does not change the action. When no field after field 1 is one of these four, the reader does not know the action. Then it writes an `unknown-request` gap line, with the number of the first field after field 1. A body with only field 1 is a body that the reader cannot read.

The prompt, field 2:

| Field | What it is |
|---|---|
| `2.1` | The ID of the prompt message. The page makes it. |
| `2.2` | The ID of the answer message. The page makes it. |
| `2.3` | The text of the prompt. |
| `2.4` | A file: `2.4.1` the file ID, `2.4.2` the name, `2.4.3` the size in bytes, `2.4.4` the media type. The file ID is the `file_uuid` of the upload response. Each sample prompt has one file. Protobuf repeats a field for a list, so the reader reads each value of `2.4` as one file, in their order. The samples do not show a prompt with more than one file. The attachment line has only the name and the file ID (ticket T23). |
| `2.7.2` | The model. Only in the first prompt of a new conversation. |
| `2.8` | The tools of the connectors. `2.8.1.8.1` is a list, and `.1` of each item is the name of a tool. Only in the first prompt of a new conversation. |
| `2.12` | The time zone. |
| `2.13` | The locale. |
| `2.18`, `2.21`, `2.54`, `2.59`, `2.63` | Flags. `2.21` came only in the first prompt of a new conversation. `2.59` came in a prompt to a conversation with messages, and `2.63` in a prompt with a file. |

The response of each action is `{6: n}`: `n` is a time of the server, in milliseconds since 1970.

## The request of StreamTimeline

The request is a frame with the flag 0. Its message has these fields: `1` the conversation ID, `3`, `4` flags, `5` the locale, `6`, `8` the time zone and `15`. When the page opens a stream again in the same page, for the next prompt, the request also has `2.1`: the position after which the stream starts. A position has 13 digits, `-` and one digit or more. Treat a position as a secret. The samples have fake positions of the same form.

The stream stays open after the answer. It ends with a frame with the flag 2, or the page aborts it.

## How to read an answer stream

The response is an event stream. Each event has one `data` line, with base64 of a frame. The flag of the frame tells its form:

- **Flag 0.** A message. The samples have its tree.
- **Flag 1.** A compressed message. The recorder did not read it. The Connect protocol compresses a message with the encoding that the page and the server agree on. The recorder does not keep the headers, so we do not know the encoding.
- **Flag 2.** The end of the stream.

Each message has field 1. A message with a conversation event also has field 4: `{1: a counter, 2: one character}`.

| Field | What it is |
|---|---|
| `1.10.1` | The position of the event. A secret. |
| `1.11` | A small number: 1 at the start of the stream of a new conversation, then 2. It was 3 in the third recording. The reader does not need it. |
| `1.6` | A heartbeat: a counter in `1.6.1`, a position in `1.6.2.1`, or no field. |
| `1.14.1` | The action of the page came: `{1: the ID of the page, 2: the counter}`, as in `1.1` of the action. |
| `1.5.1` | The server applied the action: the same two values, and `1.5.2` is 1. After the stop, a second `1.5` came, with `1.5.4` = 1. |
| `1.23.1` | 2. We do not know what it is. |
| `1.1.2` | The conversation: `.1` the ID, `.2` the title, `.3` 1 when no answer runs and 2 while an answer runs, `.4` and `.5` the times of the start and of the last change, `.6.2` the model, `.7` the last message, `.23` the last prompt message, `.24` the last answer message. |
| `1.1.3` | A message of the answer: `.1` the ID of the answer message, `.2` the conversation ID, `.3` 2, `.4` the place of the message in the conversation, `.9` a time, `.11` the ID of the prompt message. |
| `1.1.4` | A group of blocks: `.1` the group ID, `.2` the ID of the answer message, `.4` 1 for text and 2 for a tool or the thinking, `.5` a title, `.6` 1 when the group is done. One group, or a list of groups. |
| `1.1.5` | A block: `.1` the block ID, `.2` the group ID, `.4` 1 when the block is complete, `.10.1` the kind (1 the thinking, 2 text). One block, or a list of blocks. |
| `1.1.5.9` | All the text of a text block so far. |
| `1.1.5.12.1` | The text of a thinking block. `.21` has the times of its start and its end. |
| `1.1.5.40` | The name of the tool of a tool block. `.41` is the ID of the tool call, `.15` is the name that the page shows, `.16` is the input, `.13` is the output, and `.8` is 1 while the tool runs and 2 when it is done. The output of a page that Claude read is `.13.4.1`: `1` the title, `3` the address, `5` a summary, `6` the name of the site. The output of the weather tool of a connector is `.13.13`. |
| `1.1.11`, `1.1.12` | The IDs of the next group and of the next block. |
| `1.2` | A part of a block: `.1` the block ID, `.2` more text of a text block, `.6.1` more text of the thinking. |
| `1.4` | The limits of use of the account. The reader does not need it. |

**Links.** The answer of a prompt has the answer message ID of the prompt: `2.2` of the prompt is `1.1.3.1` and `1.1.4.2` in the stream. `1.1.3.11` is `2.1` of the prompt. A block names its group in `1.1.5.2`, and a part names its block in `1.2.1`. The conversation ID is `1.2` of an action, `1` of the stream request and `1.1.2.1` in the stream.

**The text of an answer.** Keep the last `1.1.5.9` of each text block, and add each `1.2.2` of the block that comes after it, in order. In the samples, a later `1.1.5.9` always had the text of the parts before it.

**The model of a prompt.** The first prompt of a new conversation has the model in `2.7.2`. Another prompt has no model. The conversation event of the stream has the model of the conversation in `1.1.2.6.2`, also when the person opens the conversation again.

## The end of an answer

The samples do not show an event that ends an answer, in the frames that the recorder read.

- At the end of each of the nine answers, the stream has a compressed frame (flag 1). The recorder did not read it.
- Four answers have `1.1.5.4` = 1 on their last text block: steps 2, 3, the image of step 8, and the extra step. Two answers do not have it on their last text block that the recorder read: steps 4 and 6.
- In two answers, all the text was in compressed frames: step 7, and the CSV file of step 8.
- Our guess is that the compressed frame after an answer has the conversation event with `1.1.2.3` = 1, or the end of the message. The samples cannot confirm it.

Thus the reader cannot find the end of an answer, or all of its text, in the frames that the recorder read. See [Open points](#open-points).

**A stopped answer.** After the stop, the stream had `1.14` and `1.5` with the counter of the stop, a second `1.5` with `1.5.4` = 1, the tool block again, and then a compressed frame. The answer had no text, because Claude had started a tool.

## Files

| File | Step | The fact that it shows |
|---|---|---|
| `app-start.response.json` | 1 | The account: `account.uuid` and `account.email_address`. It comes from the field names of F7, not from the second sample, because the recorder keeps no body of this request (rule 15). |
| `draft-settings.request.message.json` | 2 | The action of field 15 before the first prompt: the model in `15.1.7.2`, and the tools in `15.1.8`. It is not a prompt. |
| `stream-open.request.frame.json` | 2 | The first request of the stream of a conversation: a frame with the conversation ID in `1`, and no position. |
| `prompt-new-conversation.request.message.json` | 2 | The first prompt of a new conversation, with the model in `2.7.2` and the tools in `2.8`. |
| `perform-action.response.message.json` | 2 | The response of each action: `6` is a time of the server, in milliseconds. |
| `answer-complete.response.events.json` | 2 | A complete answer with text only: the conversation, the message, a text block, a part of the text, the complete block, the limits, a compressed frame and the end of the stream. |
| `stream-resume.request.frame.json` | 3 | The request of the stream for the next prompt in the same page, with the position in `2.1`. |
| `prompt-next.request.message.json` | 3 | The next prompt in the same conversation. It has no model. |
| `model-selector-state.request.json` | 4 | The model that the person selected. |
| `model-selector-state.response.json` | 4 | The response has the same model. The sample leaves out the settings of the thinking for each model. |
| `prompt-other-model.request.message.json` | 4 | The first prompt of a new conversation, with the other model in `2.7.2`. |
| `prompt-to-stop.request.message.json` | 5 | The prompt of the answer that the person stopped. |
| `stop.request.message.json` | 5 | The stop: the action of field 3, with the ID of the answer message in `3.1`. |
| `answer-stopped.response.events.json` | 5 | The stopped answer: a tool block that runs, the stop in `1.14` and `1.5`, the second `1.5` with `1.5.4` = 1, and a compressed frame. It has no text. |
| `answer-thinking-and-tool.response.events.json` | 6 | An answer with a thinking block, a tool of a connector with its input and its output, and text. Its last text block has no `1.1.5.4`. The prompt asked for a web search, and Claude used the weather tool of a connector. |
| `answer-web-search.response.events.json` | 7 | An answer with the thinking on: a web search, a page that Claude read with its output, and two parts of the thinking. The text of the answer was only in the compressed frames at the end. |
| `upload.response.json` | 8 | The response of the upload of a CSV file, with `file_uuid`, `file_name`, `size_bytes` and `media_type`. |
| `attach-file.request.message.json` | 8 | The action of field 15 that attaches the file to the draft, with the file ID in `15.1.4.1`. |
| `prompt-with-file.request.message.json` | 8 | A prompt with a CSV file in `2.4`. |
| `prompt-with-image.request.message.json` | 8 | A prompt with an image in `2.4`. |
| `conversation-opened.response.events.json` | Extra | The stream when the person opens a conversation from the list, after a new start of the app. It has the title and the model of the conversation before a prompt, and then the end of the stream. |
| `prompt-reopened-conversation.request.message.json` | Extra | A prompt in the opened conversation. It has no model, and a new ID of the page with the counter 1. |
| `answer-reopened-conversation.response.events.json` | Extra | The answer in the opened conversation. Its conversation event has the model of the conversation in `1.1.2.6.2`, and its text block ends with `1.1.5.4` = 1. |
| `logout.response.json` | 10 | The response of the sign-out: `success`. |
| `bootstrap-signed-out.response.json` | 10 | The account after the sign-out is `null`. It comes from F7, because the recorder keeps no body of this request. |

**Steps with no sample.**

- **Step 1.** The load of the page sent `GetNewConversationDefaults`, `ListRecents` and `GET /edge-api/bootstrap/<org>/app_start`. Only the account has a sample, from F7.
- **The answers of steps 3 and 4, and the image of step 8.** They have the form of `answer-complete.response.events.json`.
- **The answer to the CSV file of step 8.** Claude used a terminal tool. The text of the answer was only in compressed frames.
- **Step 9, the network off.** No body. The prompt request and the stream request failed with `net::ERR_INTERNET_DISCONNECTED`, as failed lines. The page sent the prompt 8 times, with the same `1.1`, `2.1`, `2.2` and text. A test can send the same prompt sample again.
- **Step 10, the request of the chat after the sign-out.** The page sent no request of the chat after the sign-out. It went to `/login`, and the stream of the conversation stayed open until the app quit. There was no status 401.

## Facts C1 to C5 and F1 to F10

| # | Does the second sample confirm it? |
|---|---|
| C1 | No. The sample has no sign-in: the data folder was signed in before the recording. G1 stays the source for the sign-in. |
| C2 | Yes, it is old. The sample has no `chat_conversations/<conversation ID>/completion` request. The chat uses the RPC service (F2). The page sent `GET /api/organizations/<org>/chat_conversations_v2`, but that is not a prompt. |
| C3 | In part. The organization ID is in the paths of the upload, of the model and of the account. The sample does not show the sign-in, because the tap drops each header and each cookie. |
| C4 | Yes. Claude did not refuse the browser of the app in each step of the three recordings. |
| C5 | Yes, and the form is now known. The answer stream is an event stream. Each `data` is base64 of a frame of the Connect protocol. See [How to read an answer stream](#how-to-read-an-answer-stream). |
| F1 | Yes. The page and its API are on `claude.ai`. The static files come from `assets-proxy.anthropic.com` and `s-cdn.anthropic.com`. The upload goes to `claude.ai`. The sample also has `api.anthropic.com/api/directory/servers` (a list of connectors) and images from `thumbs.frame.claudeusercontent.com`. |
| F2 | Yes. Each body of `PerformAction` was one message that the recorder read: no body had gzip. The response is `application/proto`, with `{6: a time in milliseconds}`. |
| F3 | Yes. The request is a frame with the flag 0. Most events are frames with the flag 0. Some frames have the flag 1 (compressed), and a stream can end with a frame with the flag 2. |
| F4 | Yes, with one more field: `2.4.3` is the size of the file. The prompt in an opened conversation also has no model. |
| F5 | Yes. `3.1` is the ID of the answer message. |
| F6 | In part. The `PATCH` has `{"model": …}`. The sample shows a change of the model only before a new conversation, so that prompt also had the model in `2.7.2`. The stream has the model of the conversation in `1.1.2.6.2`. The sample does not show a change of the model inside a conversation. |
| F7 | No. The recorder keeps no body of the account request. `app-start.response.json` and `bootstrap-signed-out.response.json` come from the field names of F7. The page sent `GET /edge-api/bootstrap` after the sign-out. |
| F8 | Yes for the path and the JSON response. The recorder does not keep the body of the upload request, so the sample does not show `multipart/form-data`. Then the action of field 15 attached the file, and the prompt named it in `2.4`. |
| F9 | Yes. The page sent the same prompt 8 times: the first time and seven times again. |
| F10 | In part. `POST /api/auth/logout` has no body, and its response is `{"success": true}`. There was no status 401: see step 10 in [Steps with no sample](#files). |

## Sign-in hosts

The sign-in hosts are those of T07: `ClaudeProduct.signInHosts` has `accounts.google.com` and `accounts.youtube.com`. The samples do not show a sign-in.

## Differences from the reader of ChatGPT

The reader of Claude follows rules 1 to 14 of the [browser capture plan](../../../docs/tracks/phase1/browser-capture/lucidio-app-browser-capture.md), as the reader of ChatGPT does (rule 11 of the plan of more AI products). In two points, the reader of Claude is different. Ticket T24 also writes them in the log structure.

- **The user (ticket T16).** An account response with an account that has no email gives the user "unknown". The reader of ChatGPT keeps the user that it had when the response of its account request has no email. Thus a line of Claude never names an earlier account.
- **The error lines (tickets T18, T19 and T22).** Rule 11 of the browser capture plan gives an error line for a failed request that the reader reads. The reader of Claude gives an error line only for these failed requests:
  - a request of `PerformAction` that can be a prompt: a prompt request, a request with an `unreadable-request` gap line, or a request whose body the tap could not get;
  - the upload of a file, `POST /api/<org>/upload` (ticket T22). Its error line has no thread ID and no file ID.

  No error line comes for a failed account request, sign-out, change of the model, action of the fields 3, 9 and 15, or unknown action. Such a request has no prompt and no answer. The reader of ChatGPT writes an error line for its account request. The reader now reads the upload, and a failed upload gives an error line, as rule 11 says. The reader does not read the stream request yet (ticket T15). It follows rule 11: a failed request gives an error line. Ticket T17 decides the error line of a failed stop.

## What the samples leave out

- **The conversation event.** It had about 30 more fields: settings, a list of features with long texts in `1.1.2.8`, and the device of the person in `1.1.2.42` and `1.1.2.43`. These two fields had the name of a connected device and its status. The reader must not read them.
- **The tools.** The real lists of tools in `2.8` and `15.1.8` were long. The samples have two fake tools.
- **Flags.** `1.7` of an action and `4` of the stream request had more flags.
- **The limits.** The words in `1.4` are fake.
- **The image of step 8.** Its upload response also had addresses of a thumbnail and of a preview, and the size of the image. The samples have only the response of the CSV file.

## Open points

These points needed a decision of the manager and the owner before T14 to T23 use them. On 12 December 2026, the owner decided points 2 to 4: see "The owner's decisions after T06" in [the Claude web app: what we know](../../../docs/tracks/phase1/multi-product/multi-product-and-claude-web-app.md#the-claude-web-app-what-we-know), in the plan. Point 1 stays open until T30.

1. **The compressed frames.** Open. The reader cannot find the end of an answer, or all of its text, in frames with the flag 0 only. The recorder and the reader must read the frames with the flag 1, and a new sample must show what they have.
2. **The status 401 after the sign-out** (F10, T18). The sample has none. Decided (decision 2): no new recording. An error of the prompt request is an HTTP status, and the test site of Claude answers the prompt request with 401.
3. **The account request** (F7, T16). The recorder keeps no body of it, so the sample comes from F7. Decided (decision 3): no new recording. The fixture comes from the field names of F7, and the live run (G2) checks the user of a line.
4. **A change of the model inside a conversation** (F6, T14). The sample does not show it. Decided (decision 4): the model of a prompt is the last model that the page named before the prompt: in `2.7.2` of a prompt, in the `PATCH` of `model_selector_state`, or in `1.1.2.6.2` of a conversation event of a stream. One step of G1c confirms it for a change of the model inside a conversation.

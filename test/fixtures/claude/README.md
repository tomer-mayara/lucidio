# Claude traffic fixtures

These files are samples of the traffic of the Claude web app (`claude.ai`). They come from four traffic samples of the [plan of more AI products](../../../docs/tracks/phase1/multi-product/multi-product-and-claude-web-app.md): the second sample (G1b), the third sample (G1c), the fourth sample (G2c) and the fifth sample (G2d). The owner recorded G1b on 12 December 2026, with the traffic recorder of ticket T28. The owner recorded G1c on 13 December 2026, with the recorder of ticket T29, which also reads the compressed frames of an answer stream. The owner recorded G2c on 16 December 2026, with a recorder that also reads the compressed frames. The owner recorded G2d on 17 December 2026 (UTC), with the recorder of ticket T40, which also reads a response of the type `application/connect+proto`. Ticket T06 wrote the samples of G1b, ticket T30 added the samples of G1c, ticket T35 added the samples of G2c, and ticket T41 added the samples of G2d. The samples are the contract for the reader of Claude (tickets T14 to T23, and T36 to T39).

- The form of each body is real: the paths, the field numbers, the types of the values and the order of the events.
- Each value is fake: each ID, name, text, model, tool, time, email and address. No value comes from the recording.
- The samples keep the fields that the reader can use. They leave out most other fields. See [What the samples leave out](#what-the-samples-leave-out).
- The counts of bytes of the frames that the recorder did not read are near the counts of the recording, but not the same.
- Never add a real body, a recording or a real token here.

**The account of the recording.** The owner could not make a new test account. On 12 December 2026, the owner decided to record with an account in use. Thus M7 of the plan does not apply to these samples. The recording had the first name of the owner, the name of a connected device and the tools of the connectors of the owner. No sample has them. The samples have a short fake list of tools, and no field of a device. The third sample was also recorded with the account in use. It also had the requests of a sign-in, and the owner's own prompts and answers. No sample comes from the sign-in, and each text in the samples of G1c is fake. The fourth sample was also recorded with the account in use. It had no sign-in. It had the owner's own prompts, answers and files, and the tools of the connectors of the owner. No sample has them: each text, name, ID, time and position in the samples of G2c is fake. The fifth sample was also recorded with the account in use. It had no sign-in. Before the steps, the owner opened conversations of the account from the list: no sample comes from them, and the worker of T41 read only the field paths, the counts and the sizes of their streams. The steps used two test conversations. Each text, name, ID, time and position in the samples of G2d is fake.

## The recordings

The second sample (G1b) had three recordings.

| Recording | What it has |
|---|---|
| First | Steps 1 to 9 of the sample list of G1b. Then the owner reloaded the page with the network off. The page did not load: two `GET /chat/<conversation ID>` failed with `net::ERR_INTERNET_DISCONNECTED`, and then the app quit. |
| Second | Only the load of the page. It gave no sample. |
| Third | A new start of the app with the network on, then the extra step and step 10. The page loaded with the sign-in. Claude Code did these steps in the app, on the owner's request: it opened the conversation of step 2 from the list, sent a prompt, and signed out. |

The third sample (G1c) had one recording, in one start of the app. The owner signed in with the recorder on, did the five steps of G1c in one conversation, signed out, and quit the app.

| Step of G1c | What the recording has |
|---|---|
| Sign-in | The requests of the sign-in, and then the load of the page. No sample comes from them. |
| 1 | A prompt and its short answer, in a new conversation. |
| 2 | Two prompts in the same conversation: the owner sent one prompt more than the list. We do not know which of the two is step 2. One of the two answers had the thinking, three tools and text. |
| 3 | A change of the model in the conversation, and then a prompt. |
| 4 | A prompt for a long text, and the stop after the first words of the answer. |
| 5 | A prompt that made Claude think and search the web. |
| End | The sign-out. The open stream failed at the sign-out. |

The page opened the stream of the conversation before the prompt of step 1. Before the next prompt, it aborted that stream and opened a new stream with a position in `2.1`. The new stream stayed open until the sign-out.

The fourth sample (G2c) had one recording, in one start of the app. The page was signed in before the recording, so the recording has no sign-in. The recording ends with the line `capture-stopped`. [The fourth sample](#the-fourth-sample-g2c) tells its facts.

| Step of G2c | What the recording has |
|---|---|
| Load | The load of the page. |
| 1 | Two prompts with the same text, in a new conversation. Each answer had a thinking block and a text block. |
| 2 | A prompt in the same conversation that made Claude read a page, with the tool that reads a page. |
| 3 | One prompt with two files in the same conversation: a PDF file and a markdown file. |
| 4 | A new load of the page of the conversation, and then a prompt. |
| 5 | A break of about ten minutes, and then a prompt in the same conversation. |
| 6 | Two prompts in a new conversation, with another model. The first prompt had the text of step 1. The second prompt made Claude run a command. |

The fifth sample (G2d) had one recording, in one start of the app. The page was signed in before the recording, so the recording has no sign-in. The recording ends with the line `capture-stopped`, with the cause `quit`, and no line has `truncated`. The owner did one step more than the list of G2d: a load of the page between steps 3 and 4. The owner sent the pasted text of step 5 in the conversation of steps 1 to 4, and not in a new conversation. [The fifth sample](#the-fifth-sample-g2d) tells its facts.

| Step of G2d | What the recording has |
|---|---|
| Before step 1 | The owner opened conversations of the account from the list: 12 streams with no position, for 8 conversations, and 12 streams with a position. No sample comes from them. |
| 1 | The owner opened the first test conversation from the list. It had six messages. The owner said that the page showed its messages. |
| 2 | The owner opened the second test conversation from the list (four messages), and then the first one again. The owner said that the page showed the messages of each. |
| 3 | A short prompt in the first conversation, and its answer. |
| Extra | A load of the page of the first conversation (Cmd+R), and then a prompt. |
| 4 | Wi-Fi off and on again. Four stream requests and one action failed. Then a stream with a position, and a prompt. The owner said that the page showed an error of the network, which then went away. |
| 5 | A prompt with a pasted text of more than 5,000 characters, in the first conversation. The owner said that the page showed the pasted text as an attached file. |
| End | The quit of the app. The two streams that were open end with `capture stopped`. |

## The form of a sample

The name of a sample is `<what>.<request or response>.<form>`. The end of the name tells the form of the body.

| End of the name | The body | The file |
|---|---|---|
| `.message.json` | One protobuf message. | The tree of the message. |
| `.frame.json` | A frame of the Connect protocol, with the flag 0 and a message. | The tree of the message. |
| `.events.json` | An event stream. Each event has one `data` line, with base64 of a frame. | A list with one item for each event: the tree of the message of its frame, `{"compressed": "gzip", "message": …}` for a compressed message, or `{"unread": "frame flag N", "bytes": n}` for a frame that the recorder did not read. `bytes` is the count of the bytes of the message of the frame. |
| `.frames.json` | A response of the type `application/connect+proto`: frames of the Connect protocol, one after the other, with no `data` line (fifth sample). | A list with one item for each frame, in the form of the items of `.events.json`. |
| `.json` | A JSON body. | The body. |

A tree has the form of rule 15 (`MessageTree` in `src/lucidio-app/traffic-record/traffic-line.ts`): one key for each field number. A compressed message (`CompressedTree` in the same file) has the name of the compression, and the tree of the message after the removal of the compression. Only an event of a stream, or a frame of a `.frames.json` sample, can be a compressed message. When the recording had two readings of a value, the sample has the reading that the page used. That is the text for the locale, the time zone and the media type of a file. It is the message for the file of the draft (`15.1.4`) and for the thinking (`1.1.5.12` and `1.2.6`).

A path such as `2.3` names field 3 in the message of field 2. We have no schema, so a field has a number and no name. The names in this README are our guesses from the samples.

`claude-fixtures.ts` gives each sample by its name. For a protobuf sample, it gives the bytes that the page sends or receives. It makes the message from the tree, and puts it in a frame or in an event stream. For a compressed message, it compresses the message with the compression that the tree names (`gzip`, `zstd` or `br`), with `node:zlib`, and gives a frame with the flag 1. For a frame that the recorder did not read, it gives a frame with the same flag, and with as many zero bytes as the sample tells. For a `.frames.json` sample, it gives the frames one after the other, with no event stream (ticket T41).

## The paths

Each path is on `https://claude.ai`. `<org>` is the organization ID.

| Request | Body of the request | Body of the response |
|---|---|---|
| `POST /claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/PerformAction` | One protobuf message: an action on a conversation. | `application/proto`: one message. |
| `POST /claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/StreamTimeline` | A frame with the flag 0. | `text/event-stream`. The first stream after a load of the page had the type `application/connect+proto` (fourth and fifth samples): the same frames, one after the other, with no `data` line. The recorder of the fourth sample kept only its size. See [The fifth sample](#the-fifth-sample-g2d). The reader reads the two forms (ticket T37). |
| `POST /api/<org>/upload` | The file. The recorder does not keep it. | JSON. |
| `GET /api/<org>/files/<file ID>/thumbnail` | None. | `image/webp`: an image of an uploaded PDF file (fourth sample). The recorder does not keep it. |
| `PATCH /api/organizations/<org>/model_selector_state/chat` | JSON. | JSON. |
| `POST /api/auth/logout` | None. | JSON. |
| `GET /edge-api/bootstrap/<org>/app_start` | None. | JSON with the account (F7). The recorder does not keep it. |
| `GET /edge-api/bootstrap` | None. | JSON. The page sent it after the sign-out. The recorder does not keep it. |
| `POST /v1/toolbox/shttp/mcp/<connector ID>` | Not known. | `text/event-stream`. Not known. See the next paragraph. |

**The requests to a connector.** The page sends `POST /v1/toolbox/shttp/mcp/<connector ID>` to the connectors of the account. The ID is one segment of the path that is not empty, and nothing comes after it. The response is an event stream. The reader does not name this address: it reads no body of it, and writes no line for it (ticket T32). A request to a connector is not a prompt, and its response is not an answer of Claude. Each other `POST` under `/v1/toolbox/` is still a `POST` that the reader does not know. A streamed answer to it gives an `unknown-request` gap line.

- **Where the fact comes from.** The live run of 16 December 2026 (G2). At each load of the page, before a prompt, the page sent two such requests for each connector of the account. Before T32, each gave an `unknown-request` gap line. The recording of the fourth sample, of the same day, also has four such requests, between the answer of step 2 and the upload of step 3 (see [The fourth sample](#the-fourth-sample-g2c)).
- **No sample has such a request.** The tests use a fake ID of a connector.
- **The content of these requests is not known.** The recorder keeps no body of them, and the reader reads none. Thus we do not know what the page sends to a connector, or what the connector sends back.

The recorder also keeps the bodies of `GetNewConversationDefaults` and `ReadConversation` (rule 15). The page sent `GetNewConversationDefaults` at each load of the page, and before a new conversation. Its response is a message of about 90 bytes, with no field that the reader uses. In the second sample, the page sent no `ReadConversation`: it opened a conversation again with `StreamTimeline`. In the third sample, the page sent one `ReadConversation` at the load after the sign-in, for another conversation of the account. Its request has the conversation ID in `1`. Its response has the conversation in `2` and a list of messages in `3`. There is no sample, because the steps did not use that conversation. In the fifth sample, the page sent ten `ReadConversation`: seven while the owner opened conversations of the account before step 1, one just before the first open of step 1, and two at the load of the page. The page aborted three of them. Only the one of step 1 was for a test conversation. Its response had the fields `1` and `2`, and no list of messages in `3`. No sample comes from them.

## The actions of PerformAction

Field 1 is the head of each action.

| Field | What it is |
|---|---|
| `1.1` | `{1: the ID of the page, 2: the counter}`. Only in a prompt, a stop, a change of the model (field 27) and the action of field 9. The page makes the ID. The recording had a different ID in each conversation, and again after a new start of the app. The counter adds 1 for each of these actions. The stream gives the same two values back, in `1.14.1` and `1.5.1`. Treat the ID as a secret. It has 20 characters. The samples have a fake value of the same form. |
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
| `15` | The settings of the draft. `15.1.4.1` is the file ID of an attached file, `15.1.7.2` is the model before the first prompt, `15.1.8` has the tools, `15.1.12` is the time zone and `15.1.13` is the locale. It is not a prompt. In the fifth sample, the page sent it with an empty `15` when the person opened a conversation from the list, and with only `15.1.12`, `15.1.13` and `15.1.18` = 1 before each prompt. |
| `27` | A change of the model inside a conversation (third sample). `27.1.2` is the model, in the form of `2.7.2`. The conversation ID is in `1.2`. |

The reader knows these five actions (tickets T17, T19 and T31). A body with field 2 is a prompt. Else a body with field 27 is a change of the model. A body with field 2 and field 27 is a prompt, and the reader does not read its `27.1.2`: no sample has such a body, and a prompt names its model only in `2.7.2`. Else a body with field 3 is a stop. Else a field 9 or 15 tells the action. Another field next to one of these five does not change the action. When no field after field 1 is one of these five, the reader does not know the action. Then it writes an `unknown-request` gap line, with the number of the first field after field 1. A body with only field 1 is a body that the reader cannot read.

The change of the model (field 27) gives no line. Its model in `27.1.2` is the last model of the conversation in `1.2` from the time of the request (ticket T15). A failed action of field 27 gives an error line, with the conversation ID as its thread ID (see the error lines in [Differences from the reader of ChatGPT](#differences-from-the-reader-of-chatgpt)). The next prompt has no model in its request (F6 in [the third sample](#facts-f3-f6-and-f12-to-f14-in-the-third-sample)), so the log must show the failure before the prompt lines that it can make wrong. The reader keeps the model of a change that failed: after a closed connection, the server can have made the change. A body with field 27 and no model that the reader can read in `27.1.2`, or with no conversation ID that the reader can read in `1.2`, is a body that the reader cannot read: it gives an `unreadable-request` gap line, and no model changes. See points 4 and 5 of [Open points](#open-points).

The stop (field 3) names the answer message in `3.1` (ticket T17). When that answer is open and is not a stopped answer yet, the reader writes a `user-stopped` error line, with the time of the stop request, and with the thread ID and the endpoint of the prompt request. A stop for an answer that is not open gives no line. A failed stop gives an error line, with the conversation ID in `1.2` of the stop as its thread ID. [The end of an answer](#the-end-of-an-answer) tells when an answer is a stopped answer. A body with field 3 and no ID of the answer message that the reader can read in `3.1` is a body that the reader cannot read. A stop with a `1.2` of the wrong type, or with more than one value, is also such a body, and it stops no answer. Field 3 comes before the fields 9 and 15, so that such a stop gives its `unreadable-request` gap line.

The prompt, field 2:

| Field | What it is |
|---|---|
| `2.1` | The ID of the prompt message. The page makes it. |
| `2.2` | The ID of the answer message. The page makes it. |
| `2.3` | The text that the person typed. The prompt line has it, and then each pasted text of `2.15` (ticket T42). |
| `2.4` | A file: `2.4.1` the file ID, `2.4.2` the name, `2.4.3` the size in bytes, `2.4.4` the media type. The file ID is the `file_uuid` of the upload response. Each sample prompt has one `2.4` or none. Protobuf repeats a field for a list, so the reader reads each value of `2.4` as one file, in their order. The samples do not show a prompt with more than one `2.4`. The attachment line has only the name and the file ID (ticket T23). The files of `2.15` come after them in the attachment line (ticket T38). |
| `2.15` | A file that the page sends inside the prompt (fourth sample): `2.15.1` the name, `2.15.2` the size in bytes of its UTF-8 text, `2.15.3` the media type, `2.15.4` all the text of the file. It has no file ID. The page sent a markdown file in this form, with no upload. In the fifth sample, the page sent a pasted text in this form, with no name (no `2.15.1`), and with the word `txt` in `2.15.3` (see [The fifth sample](#the-fifth-sample-g2d)). The reader reads `2.15.1`, `2.15.2` and `2.15.3` of each value, in their order. A value with a name is a file, and the reader never reads its `2.15.4` (ticket T38). A value with no name, or with an empty name, is a pasted text, and the reader reads its `2.15.4` (ticket T42). See [A file inside a prompt](#a-file-inside-a-prompt). |
| `2.7.2` | The model. Only in the first prompt of a new conversation. The prompt after a change of the model inside a conversation has no model (third sample). |
| `2.8` | The tools of the connectors. `2.8.1.8.1` is a list, and `.1` of each item is the name of a tool. Only in the first prompt of a new conversation. |
| `2.12` | The time zone. |
| `2.13` | The locale. |
| `2.18`, `2.21`, `2.54`, `2.59`, `2.63` | Flags. `2.21` came only in the first prompt of a new conversation. `2.59` came in a prompt to a conversation with messages, and `2.63` in a prompt with a file or with a pasted text. |

The response of each action is `{6: n}`: `n` is a time of the server, in milliseconds since 1970.

## A file inside a prompt

The page can send a file inside the prompt, in `2.15`, with no upload (ticket T38). The fourth sample has a markdown file in this form (`prompt-with-two-files`), and the fifth sample has a pasted text (`prompt-pasted-text`). The owner decided on 16 December 2026 that the log gets the name, the size and the type of such a file, and not its text. On 17 December 2026, the owner decided that the text of a pasted text goes into the prompt line (ticket T42). The reader reads these fields of each value of `2.15`:

| Field | What the reader does with it |
|---|---|
| `2.15.1` | The name. A value with no name, or with an empty name, is not a file: it gets no file-upload line and no place in the attachment line, as a file of `2.4` with no name (ticket T23). It is a text that the person pasted (ticket T42). The pasted text of the fifth sample has no name. |
| `2.15.2` | The size in bytes. An absent size is 0, because protobuf can leave out a number that is 0 (plan version 27). |
| `2.15.3` | The media type. A media type that is absent or empty is not in the line. The reader does not check the word: the pasted text of the fifth sample has `txt`. |
| `2.15.4` | All the text. For a file with a name, the reader never reads it, so no line has it. For a pasted text, the reader reads it, and the prompt line has it (ticket T42). |

The lines of a prompt with such a file:

- **The attachment line** lists the files of `2.4` first, and then the files of `2.15`, each list in the order of the request. A file of `2.15` has its name and no file ID. A prompt with files only in `2.15` also gets an attachment line.
- **The file-upload line.** Each file of `2.15` gets one file-upload line, with its name, its size and its media type, and with no file ID and no thread ID. The line has the time of the prompt line, because the file went to Claude with the prompt. It comes right after the attachment line, with the next `seq`. Two such files give their lines in the order of `2.15`. A program links the line to the file of the attachment line right before it, by their place and their time.
- **The samples of the fourth sample** give four lines in this order: the file-upload line of the PDF file, at the time of its upload, then the prompt line, the attachment line with the two files, and the file-upload line of the markdown file.
- **A prompt with no ID of the prompt message** gets no attachment line (ticket T23). It still gets the file-upload line of each file of `2.15`, right after its prompt line.
- **A prompt that the page sends again.** A try that gives no new prompt line gives no attachment line (ticket T18), and no file-upload line. The reader compares the field, the name and the file ID of each file, and not the size or the media type. A file of `2.4` and a file of `2.15` are not the same file, also with the same name and no file ID: a try that moves a file from `2.4` to `2.15`, or from `2.15` to `2.4`, gives a new prompt line. Then a file that is now in `2.15` gets its file-upload line. The owner decided it on 17 December 2026.
- **A conversation with a lost stream.** The `not-available` gap line of the lost stream comes after the file-upload lines of the prompt (ticket T19).
- **A field that the reader cannot read.** A wrong type of `2.15`, or of `2.15.1`, `2.15.2` or `2.15.3` of a file, makes a prompt request that the reader cannot read. More than one value of one of these three fields does the same. This is also true for a file with no name. A file with a name and with a size larger than 9,007,199,254,740,991 (the largest whole number of a line) also does the same. The log gets an `unreadable-request` gap line, and no prompt line, as for each other field of a prompt (ticket T19). A `2.15.4` of a file with a name gives no gap line, also with the wrong type, because the reader does not read it. A wrong type of `2.15.4` of a pasted text, or more than one value, gives the gap line (ticket T42). A file with a name and with no size gives no gap line: its size is 0.
- **A text that the person pasted** (ticket T42). A value of `2.15` with no name, or with an empty name, is a pasted text. Its text goes into the text of the prompt line. The text of the line is the typed text of `2.3`, then one new line (U+000A), then the text of `2.15.4`. Each next pasted text comes after one more new line, in the order of `2.15`. A prompt with no typed text, or with an empty one, also gets a prompt line: its text starts with the first pasted text, with no new line before it. A pasted text with no text, or with an empty text, adds nothing and no new line. A prompt with no typed text and no pasted text with a text gives an `unreadable-request` gap line. The reader checks the type of `2.15.2` and `2.15.3` of a pasted text, but does not use them. A pasted text gets no file-upload line and no place in the attachment line. A try that the page sends again with another pasted text gives a new prompt line (ticket T18). When the policy turns off the text, the prompt line has no text, and thus no pasted text.
- **The pasted text of the fifth sample** (`prompt-pasted-text`) gives one prompt line, with the typed text, one new line and the pasted text. It gives no attachment line and no file-upload line.

Not known:

- **Which files the page sends inside the prompt.** The fourth sample has one markdown file in `2.15`. In the live run, a CSV file went to the upload address. The test site of Claude keeps a file whose name ends with `.md` for the prompt: that is a rule of the test site only. It also keeps each text that the employee pastes into the prompt box as a value of `2.15` with no name, also a short text (ticket T42). That is a rule of the test site only too.
- **An empty file.** Protobuf can leave out a number that is 0. Thus the reader takes an absent size as 0, and an empty file with no size gets a file-upload line with the size 0. No sample has an empty file, so the plan does not know if the page leaves the size out.

## The request of StreamTimeline

The request is a frame with the flag 0. Its message has these fields: `1` the conversation ID, `3`, `4` flags, `5` the locale, `6`, `8` the time zone and `15`. When the page opens a stream again in the same page, for the next prompt, the request also has `2.1`: the position after which the stream starts. A position has 13 digits, `-` and one digit or more. Treat a position as a secret. The samples have fake positions of the same form. In the fourth and fifth samples, the first stream request after a load of the page had no field 15. When the person opened a conversation from the list, the stream request had no position, and its response listed each message of the conversation (fifth sample).

The stream stays open after the answer. It ends with a frame with the flag 2, or the page aborts it. In the fourth sample, the page opened a new stream after each frame with the flag 2, with the last position of the stream before in `2.1`. The first event of the new stream was a heartbeat with that position in `1.6.2.1`. The first stream of the load of the page in step 4 had no position, and its response had the type `application/connect+proto`: see [The fourth sample](#the-fourth-sample-g2c). In the fifth sample, each stream with no position ended with a frame with the flag 2 after its list, and each stream with a position had no such frame: see [The fifth sample](#the-fifth-sample-g2d).

The reader reads the stream request (ticket T15): the bytes of the frame of the request and of the response. Field 1 of the frame is the conversation of the stream. The reader does not read the position in `2.1`. A failed stream request gives an error line, and a frame that the reader cannot read gives an `unreadable-request` gap line: see the error lines in [Differences from the reader of ChatGPT](#differences-from-the-reader-of-chatgpt). A stream that was open at a stop of the capture is a lost stream until the next stream request of its conversation (ticket T19): see [The end of an answer](#the-end-of-an-answer).

## How to read an answer stream

The response is an event stream. Each event has one `data` line, with base64 of a frame. A response of the type `application/connect+proto` has the same frames, one after the other, with no `data` line and no base64 (fifth sample). The reader reads each frame of such a response as the frame of an event (ticket T37). It compares the media type as for an event stream: the parameters and the case of the letters do not count. It reads each other stream response as an event stream. It cuts the frames with the general `ProtobufFrameCutter`, so a cut between two pieces can be at each place of a frame. A frame with a length of more than 4 MiB is an event over the limit of the app, as an event of an event stream that is larger than 4 MiB (ticket ER28). The reader reads no later frame of that response. A started answer gets its response line, not complete, and then one `unreadable-response` gap line comes. Until the next stream request of the conversation, each later prompt gets the gap line "An earlier event of the answer stream was larger than 4 MiB. The app cannot read this answer.", when no other readable stream of the conversation is open. Bytes at the end that are not a complete frame give nothing. An answer in such a response gives the same lines as in an event stream, and no line tells the form of a stream. The flag of the frame tells its form:

- **Flag 0.** A message. The samples have its tree.
- **Flag 1.** A compressed message. The Connect protocol compresses a message with the encoding that the page and the server agree on. The recorder does not get the headers, so the recorder of T29 tries gzip, zstd and brotli. In the third sample, each compressed message was gzip, and the recorder read each one. After the removal of gzip, the message has the same fields as a message in a frame with the flag 0. The samples of the second sample have `unread` for these frames, because the recorder of T28 did not read them.
- **Flag 2.** The end of the stream.

Each message has field 1. A message with a conversation event also has field 4: `{1: a counter, 2: one character}`. In the third sample, field 4 of the event at the end of an answer can also have `3` and `4`. In the fifth sample, `4.2` had two characters. The reader does not need field 4.

| Field | What it is |
|---|---|
| `1.10.1` | The position of the event. A secret. |
| `1.11` | A small number: 1 at the start of the stream of a new conversation, then 2. It was 3 in the third recording of G1b. In the fifth sample, it was 1 in each event of the steps. The reader does not need it. |
| `1.6` | A heartbeat: a counter in `1.6.1`, a position in `1.6.2.1`, or no field. |
| `1.14.1` | The action of the page came: `{1: the ID of the page, 2: the counter}`, as in `1.1` of the action. |
| `1.5.1` | The server applied the action: the same two values, and `1.5.2` is 1. After the stop, a second `1.5` came, with `1.5.4` = 1. |
| `1.23.1` | 2. We do not know what it is. |
| `1.1.1` | 1, in the event that lists the messages of a conversation (fifth sample). In the fifth sample, no other event had it. We do not know what it is. |
| `1.1.2` | The conversation: `.1` the ID, `.2` the title, `.3` 1 when no answer runs and 2 while an answer runs, `.4` and `.5` the times of the start and of the last change, `.6.2` the model, `.7` the last message, `.23` the last prompt message, `.24` the last answer message. |
| `1.1.3` | A message: `.1` the ID of the message, `.2` the conversation ID, `.3` 1 for the prompt message and 2 for the answer message, `.4` the place of the message in the conversation, `.6` 1 when the message is complete, `.7` 1 at the end of the answer, `.9` a time, `.11` the ID of the message before it. For an answer message, `.11` is the ID of its prompt message. For a prompt message, it is the ID of the answer message before it. `.12` is the list of the files of a prompt message (fourth sample, see [The files of step 3](#the-fourth-sample-g2c)). The second sample shows only the answer message, and no `.6` or `.7`. One message, or a list: the event that lists the messages of a conversation has each message of the conversation (fifth sample). |
| `1.1.4` | A group of blocks: `.1` the group ID, `.2` the ID of the message, `.3` the place of the group in the message (no field for the first group), `.4` 1 for text and 2 for a tool or the thinking, `.5` a title, `.6` 1 when the group is done, `.9` a summary of the tools of the group, which the reader does not need. One group, or a list of groups. |
| `1.1.5` | A block: `.1` the block ID, `.2` the group ID, `.3` the place of the block in its group (no field for the first block), `.4` 1 when the block is complete, `.5` a title, `.8` 1 while a thinking block or a tool block runs and 2 when it is done, `.10.1` the kind (1 the thinking, 2 text, 3 the output of the tool that runs a command; another tool block has no `.10`), `.24` 1 or 3 on a text block (we do not know what it is). One block, or a list of blocks. |
| `1.1.5.9` | All the text of a text block so far. In the fourth sample, the tool block of the tool that runs a command also has its output in `.9`, with 3 in `.10.1`. |
| `1.1.5.12` | The text of a thinking block: one `{1: the text}` for each part of the thinking (`1.2.6`), in their order. One item, or a list. `.21` has the times of its start and its end. |
| `1.1.5.40` | The name of the tool of a tool block. `.41` is the ID of the tool call, `.15` is the name that the page shows, `.16` is the input, `.13` is the output, and `.8` is 1 while the tool runs and 2 when it is done. `.28` is the kind of the tool: 2 for the tool that runs a command (fourth sample), 4 for the tool that writes a file and 5 for the tool that edits a file (fifth sample), 7 for a web search, 8 for the tool that reads a page (second and fourth samples), 10 for a tool of a connector, and 1 for a tool with no input and no output. `.29` is 6 for a web search, 2 for the tool that runs a command, and 3 for the tools that write and edit a file. For the tool that reads a page, it was 1 and then 5. The output of a web search is `.13.4`: each page in `.13.4.1` has `1` the title, `2` the host, `3` the address, `5` a summary and `6` the name of the site. The tool that reads a page has the address in `.16`, the host in `.36` and a status word in `.34`, and its output is one page in `.13.4.1`. The output of the weather tool of a connector is `.13.13`. The two tools of a connector in the third sample name themselves in two forms: with `.28` = 1, `.40` has the `mcp__` name and `.15` a short word; with `.28` = 10, `.40` has a short name and `.15` the `mcp__` name. T20 takes the name of the tool from `.40`, and that name can have the two forms. |
| `1.1.11`, `1.1.12` | A group ID and a block ID. In the samples of G1c and G2c, an event with these fields starts a new group, and the two fields name a thinking group and a thinking block that started in an earlier event and got no text. In the samples of G1b, the block that they name is in no event that the recorder read. Before T35, this README said that they are the IDs of the next group and of the next block: no sample shows that. The reader does not read them. |
| `1.1.20` | `{1: the ID of a page, 2: a counter}`, in the form of `1.1` of an action. In the fifth sample, it came only in events that list messages: in 12 of the 16 lists of the recording, and in 2 of the 4 lists of the steps. After the load of the page, it had the ID of the page before the load, and the counter of the last prompt of that page. The reader does not need it. |
| `1.2` | A part of a block: `.1` the block ID, `.2` more text of a text block, `.6.1` more text of the thinking. |
| `1.4` | The limits of use of the account. The reader does not need it. |

**Links.** The answer of a prompt has the answer message ID of the prompt: `2.2` of the prompt is `1.1.3.1` and `1.1.4.2` in the stream. `1.1.3.11` is `2.1` of the prompt. A block names its group in `1.1.5.2`, and a part names its block in `1.2.1`. The conversation ID is `1.2` of an action, `1` of the stream request and `1.1.2.1` in the stream.

**The prompt in the stream (third sample).** After the action of a prompt came, the stream gave the prompt back: a prompt message (`1.1.3.3` = 1), its own group, and a text block with the text of the prompt in `1.1.5.9`. Thus the reader takes the text of an answer only from the text blocks of the groups of the answer message: `1.1.4.2` of the group is the answer message ID.

**The text of an answer.** Keep the last `1.1.5.9` of each text block of the answer, and add each `1.2.2` of the block that comes after it, in order. In the samples, a later `1.1.5.9` always started with the text of the parts before it. The third sample confirms this rule for each text block, when the reader also reads the compressed frames. A `1.1.5.9` can be in a compressed frame, and it can have text that came in no part.

**The model of a prompt.** The first prompt of a new conversation has the model in `2.7.2`. Another prompt has no model. The conversation event of the stream has the model of the conversation in `1.1.2.6.2`, also when the person opens the conversation again. In the third sample, each answer had a conversation event with `1.1.2.6.2` before the first event of its answer message. A stream with a position names no model before the next prompt (sample `answer-reopened-conversation`). In the fifth sample, the event that lists the messages of an opened conversation has the model in `1.1.2.6.2`. After the load of the page, that list, in the response of the type `application/connect+proto`, is the only event that names the model before the next prompt (`reload-list`). The reader takes the model from a list, as from a conversation event (ticket T37).

The model of a prompt is the last model that the page named for the conversation of the prompt (the owner's decision of 13 December 2026, ticket T15). The page names it in three places, each with a conversation ID: `2.7.2` of a prompt (conversation ID in `1.2`), `27.1.2` of the action of field 27 (conversation ID in `1.2`), and `1.1.2.6.2` of a conversation event or of a list of the messages (conversation ID in `1.1.2.1`). The reader keeps the last model for each conversation. It no longer reads the `PATCH` of `model_selector_state`, because that request has no conversation ID. A prompt in a conversation for which the page named no model has no model in its line. Thus a prompt line never has the model of another conversation.

**A list of the messages (ticket T37).** An event with more than one message in `1.1.3` is a list of the messages of its conversation (fifth sample). Only the count of the messages tells it: the reader does not read `1.1.1`. An event with one message is an event of an answer. The page shows the messages of a list again, and Claude did not send them as a new answer. Thus the reader writes no line and no gap line for a list, and reads only `1.1.2` of it: the conversation ID and the model. It takes that model, as from a conversation event. It reads no message, no group, no block and no part of a list, so a wrong type inside them gives no gap line. A wrong type of `1.1.2`, or of the model in it, makes an event that the reader cannot read. When the conversation of the stream has an open answer, from its prompt to its end, a list gives one `unreadable-response` gap line with the message "The stream lists the messages of the conversation while an answer is open." It has the fields and the place of the gap line of an event that the reader cannot read: the thinking lines and the tool lines that wait come first, the answer gets no response line, and the reader writes one such gap line for a conversation before its next prompt. The reader also takes the model of that list. No sample has a list while an answer is open.

**A change of the model inside a conversation (third sample).** The page sent the action of field 27, with the new model in `27.1.2`. The stream gave `1.14` with the counter of the action, a compressed conversation event with `1.1.2.3` = 1 and the new model in `1.1.2.6.2`, and `1.5`. The next prompt had no model. The page also sent `PATCH /api/account/settings`, whose body the recorder does not keep. It sent no `PATCH` of `model_selector_state`.

## The end of an answer

The third sample shows the event that ends an answer. It came at the end of each of the six answers, also at the end of the stopped answer. It is a compressed message, and it has:

- the conversation `1.1.2`, with `1.1.2.3` = 1: no answer runs;
- the answer message `1.1.3`, with `.6` = 1 and `.7` = 1;
- the last group of the answer, with `.6` = 1;
- in two of the six answers, also the last text block: complete, with all its text in `1.1.5.9`, and `1.1.5.24` = 3.

The reader finds the end of an answer by `1.1.3.7` = 1 on the answer message. Only this event has `1.1.3.7`. `1.1.2.3` = 1 alone is not the end of an answer: it also came at the start of the first stream, and after the change of the model. The prompt message also gets `1.1.3.6` = 1, but it never has `1.1.3.7`.

**All the text of an answer** is in the text blocks of the answer, with the rule of [The text of an answer](#how-to-read-an-answer-stream). The reader must also read the compressed frames: in the third sample, a text block of one answer came first in a compressed frame, with all its text so far in `1.1.5.9`. In each answer of the third sample, the last `1.1.5.9` of each text block had all the text of the block, and no part came after it. In two of the six answers, that last `1.1.5.9` was in the event that ends the answer.

**A failed prompt request, and a prompt with no `2.2` (tickets T15 and ER10).** The reader opens the answer of a prompt from its request, with the ID of the answer message in `2.2`.

- A failed prompt request gives its error line. An answer that started stays open: its events come in the stream, and it ends as each other answer does, with its response line and all its text. Its response line has the seq of its first text, so no seq is without a line. An answer with no event of its answer message ends only on the rule of the tries, below.
- The page sends a failed prompt again with the same IDs (F9). Each prompt request with the ID of the open answer message of its conversation is a try of that answer. The tries share the answer: a new try keeps the answer as it is. Each try ends with one of three results (the owner's decisions of 17 December 2026):
  - **It succeeded.** The request finished after a status from 200 to 299. Only this result shows that Claude accepted the prompt. This is the same rule as for the gap line of a file upload (ticket T19).
  - **It failed.** The response has an HTTP error, or the connection closed. The try gives its error line.
  - **Its result is not known.** The page aborted the request, the request got a redirect, or the request finished after another status or with no status.
- The answer ends with no line when all four are true: no event of the answer message came, a try failed, no try is pending, and no try succeeded. Thus a failed try does not end the answer while another try is pending or after another try succeeded.
- An abort of a prompt request by the page is not a failure. It gives no error line. It ends the answer only when it is the last pending try after a failed try, and no try succeeded.
- A prompt with no `2.2`, or with an empty `2.2`, gives its prompt line. It ends the open answer of its conversation, as each other prompt does. No event can name its answer, so the events of its answer give no line. From ticket T19, the reader opens an answer with no ID for it: see [the answers that the reader cannot read](#the-end-of-an-answer), below.

**The answers that the reader cannot read (ticket T19).** These rules tell the gap lines of an answer:

- **An event that the reader cannot read.** There are four causes. The data of the event is not base64 of a frame. No compression gives the message of a compressed frame. The bytes are not a protobuf message. A field that the reader reads has the wrong type, or has more than one value where the reader reads one value. An event with only fields that the reader does not read is not such an event: the reader ignores it. A frame with the flag 2 is the end of the stream, and the reader does not read its bytes. For an event that it cannot read, the reader writes one `unreadable-response` gap line. The line has the time of the event, the endpoint of the stream request, the conversation ID as its thread ID, and the cause as its message. When the text of the open answer took a `seq`, the gap line takes that `seq`, so that no `seq` is without a line. The open answer of that conversation ends, and gets no response line. Its thinking lines that wait (ticket T21), and then its tool lines that wait (ticket T20), come before the gap line. This is also true for a stopped answer: its `user-stopped` error line stays. The reader writes no second such gap line for the conversation before its next prompt. It reads the events of the next answer as usual. Each of the four stream samples of the second sample with a compressed frame that the recorder did not read gives this gap line.
- **An answer that the stream does not name.** When Claude changes its field numbers, each event can be a correct message with no field that the reader knows. Then no event names the answer message. The reader finds this case at the next prompt of the conversation: the open answer has no event of its answer message. Then the reader writes one `unreadable-response` gap line, with the time of the next prompt, on two conditions. A stream of the conversation gave an event after the prompt request of the answer. And no stream of the conversation failed after that request: a failed stream has its error line. Else the answer gets no line. The gap line has the endpoint of the last stream of the conversation that gave an event, and the conversation ID as its thread ID. Its message is "No event of the answer stream names the answer message of the prompt." When the capture stops, the reader writes no such gap line: the app can stop before the first event of an answer. A stopped answer that the stream does not name gives no such gap line: its `user-stopped` error line shows why it has no response line. An answer is a stopped answer while one of its stop requests did not fail. When each stop request of the answer failed, the answer is not a stopped answer, and it gets the gap line on the two conditions. After a failed try of the prompt, the answer gets the gap line only when a try succeeded (ticket ER10, the owner's decision of 17 December 2026). A try that is still open, or a try whose result is not known, does not show that Claude accepted the prompt, so the answer gets no line. The order of an abort and the next prompt does not change this. When one try succeeded and another try failed, the answer gets the gap line on the two conditions. A try that is still open when its answer ends at the next prompt gives no line of that answer later: the events of that answer, the success of the try and its abort give no line. Its failure gives only its error line. A prompt that the page sends again with the same IDs after its answer ended opens a new answer with the same ID: when Claude sends that answer again, the reader records it with its response line. When no event names the new answer, the next prompt gives the gap line, although the first answer came. That gap line is the smaller error: with no new answer, the text of an answer that Claude sends again is lost with no line.
- **An answer with no ID.** A prompt with no `2.2`, or with an empty `2.2`, opens an answer with no ID. No event names such an answer, so the rule of an answer that the stream does not name applies to it, on the same two conditions. Its gap line names field `2.2` in its message: "The prompt has no ID of the answer message in field 2.2, so no event of the answer stream can name the answer." Two answers with no ID are never the same answer: the next prompt with no ID ends the open one.
- **A stream that the reader lost.** At a stop of the capture, the tap gives no more events of an open request. Thus the reader reads no stream that was open at the stop. After a detach of the debugger, or a failed `Network.enable`, the page does not load again. It keeps its open stream of a conversation, and the next answers of the conversation come in that stream (F3). The reader cannot read them. Thus, at each stop of the capture, a conversation with an open stream becomes a conversation with a lost stream. It stays one until a stream request of the conversation comes. For each prompt of such a conversation, the reader writes the prompt line, and then one `not-available` gap line. The gap line has the time of the prompt request, the endpoint of the lost stream request, and the conversation ID as its thread ID. Its message is "The answer stream of the conversation was open when the app stopped reading. The app cannot read this answer." It comes after the attachment line of the prompt, and a prompt that gives no new prompt line gives no such gap line. The reader opens no answer for that prompt, so the prompt gives no response line. After the next stream request of the conversation, the reader reads its answers as usual. After a crash, the page loads again, and a page that shows a conversation opens a stream of it. Thus a prompt after a crash gets no such gap line. The `capture-stopped` gap line of the stop does not change.
- **The frame that ends a stream (ticket ER12).** A frame with the flag 2 or 3 ends the stream for the rule of a stream that the reader lost, at once. Thus a stop of the capture after that frame, and before the HTTP end of the request, gives the conversation no lost stream. The stream counts one time only: the later HTTP end, failure or abort of the same request changes nothing. The open answer stays open at that frame: the page aborts the ended stream and opens the next stream at the same time (fourth and fifth samples), and the answer can go on in the next stream. Each list stream of the fifth sample ends with this frame.
- **A body that the tap could not get.** A stream request whose response body the tap could not get gives a `not-available` gap line, with the conversation ID as its thread ID, and no response line (ticket T15). From ticket ER09, the stream is then lost: the reader reads no event of it, and it is no longer a readable stream of the conversation, one time. The tap still gives the end of the request later. When no readable stream of the conversation is left, an answer that started ends at the loss with its response line, not complete, before the gap line of the loss. The conversation then has a lost stream until its next stream request, as after a stop of the capture: each prompt gets its prompt line and one `not-available` gap line, with the time of the prompt request, the endpoint of the lost stream request and the conversation ID as its thread ID. Its message is "The app lost the answer stream of the conversation. The app cannot read this answer." (the owner's decision 7 of 17 December 2026). When a second open stream of the conversation stays readable, the loss gives no such gap line, and the answers can come in that stream. A new stream request of the conversation ends the lost stream. But when that new stream fails, or also loses its body, while the lost stream is still open, the conversation has a lost stream again.

**A stopped answer with text (third sample, step 4).** The stop is the action of field 3. After the stop, the stream had `1.14` and `1.5` with the counter of the stop, and a second `1.5` with `1.5.4` = 1. Then more parts of the text came, the complete text block, the answer message, and the event that ends the answer. That event has the same form as for a complete answer: no field of it marks the stop. The parts after the stop are a part of the text of the answer.

**A stopped answer with no text (second sample, step 5).** After the stop, the stream had `1.14` and `1.5` with the counter of the stop, a second `1.5` with `1.5.4` = 1, the tool block again, and then a compressed frame that the recorder did not read. The answer had no text, because Claude had started a tool.

**A stopped answer in the reader (ticket T17).** No field of the stream marks a stopped answer, so the reader knows a stop only from the stop request. The stop finds its answer by the ID of the answer message in `3.1`, also when the stop has no conversation ID in `1.2`, or the conversation ID of another conversation. An answer is open from its prompt request, also before the first event of its answer message. These are the rules:

- An answer is a stopped answer while one of its stop requests did not fail. An abort of a stop request by the page is not a failure.
- A stop of an open answer that is not a stopped answer gives a `user-stopped` error line, with the time of the stop request, the conversation ID of the answer as its thread ID, and the endpoint of the prompt request.
- A stop of a stopped answer gives no second line.
- The text that comes after the stop is text of the answer. The response line of a stopped answer comes at the end of the answer, with all its text, and is not complete. A stopped answer with no text gives a response line with an empty text that is not complete. A stopped answer with no event of its answer message gives no response line, and no gap line at the next prompt (ticket T19).
- When each stop request of the answer failed, the answer is not a stopped answer: its response line is complete when its end comes. The `user-stopped` error line stays in the log. A stop that comes after that gives its own `user-stopped` error line.
- A stop request that fails after the end of the answer does not change the response line.

**The second sample.** Its recorder did not read the compressed frames, so its samples do not show the event that ends an answer. At the end of each of its nine answers, the stream has a compressed frame. In two of its answers, all the text was in compressed frames: step 7, and the CSV file of step 8. The loader gives each such frame with bytes that are all zero, and no compression gives a message from them. Thus each of these frames is an event that the reader cannot read (ticket T19).

## The tool lines

Each tool block of an answer gives tool lines (ticket T20). A tool block is a block of the answer with the name of a tool in `1.1.5.40`. The reader reads `.16`, `.8` and `.13` of a block only in an event that has this name. In the samples, each event of a tool block has it. An empty name, input, title or address is the same as no value.

- **The tool-call line.** It has the name of the tool in `.40` of the first event of the block, as it is, and the input in `.16`. The name can have the two forms of [the table](#how-to-read-an-answer-stream). The input can come in a later event than the start of the block: in the web search of the third sample, it came in the next event. Thus the reader writes the line at the first of three events: the block has its input, the block is done (`.8` = 2), or the answer ends. The line has the time of the first event of the block, and the `seq` of that event. A tool with no input gives a line with no input.
- **The tool-response line.** A tool block that is done gives one tool-response line, with the name of the tool and its output. The reader writes it at the first event in which the block is done and has its output in `.13`, with the time of that event. In the samples, the output of a web search came one event after the block was done, and the weather tool of a connector had `.13` from its first event. When no output came, the reader writes the line at the end of the answer, with the time of the event that made the block done. The line takes the `seq` of the event that made the block done, also when its output comes later. Thus no `seq` is without a line. A tool block that is not done at the end of the answer gives no tool-response line: for example, the tool of the stopped answer of the second sample.
- **The ends of an answer.** At each end of an answer, the reader writes the thinking lines that wait (ticket T21), and then the tool lines that wait, in the order of the blocks: for each block, its tool-call line and then its tool-response line. Then it writes the response line. The ends are the event that ends the answer, the next prompt of the conversation, a stop of the capture, and the end of the last stream of the conversation. An event that the reader cannot read also ends the answer: the thinking lines and the tool lines that wait come before its gap line. In the file, a line that waited can come after a line with a later time. Sorted by time and `seq`, the lines are in the order of the events.

**The output of a tool.** The output in `.13` is a message with no schema (F26). The reader reads one form: a list of pages in `.13.4`, the output of a web search and of the tool that reads a page. The output has one line for each page in `.13.4.1`, in their order: the title in `1`, then ` — `, then the address in `3`. A line break comes between two lines. A page with no title gives its address only, and a page with no address gives no line. Thus the tool that reads a page gives one line. This is the owner's decision 2 after T30. The web search of ChatGPT has the same form, with a reference before the title.

The reader does not read the other forms of the output. Then the tool-response line names the tool and has no output. These are the outputs that the reader does not read:

- the output of a tool of a connector, for example `.13.13` of the weather tool. Each such tool has its own fields, so the event log does not have the data that a connector gave to Claude;
- each field of `.13` other than `.13.4.1`, and the host in `2`, the summary in `5` and the name of the site in `6` of a page;
- a list of pages with no page that has an address.

A tool with no output, for example `mcp__fake__prepare` in `answer-thinking-and-tool`, gives a tool-response line with no output. A thinking block gives no tool line.

## The thinking lines

Each thinking block of an answer that has text gives one `thinking` line (ticket T21). The line has the kind `thought`, the conversation ID as its thread ID, and the text of the block. The page of Claude shows each thinking block as it is, so the reader gives no `note` and no `recap` line.

- **A thinking block.** It is a block of the answer with `.10.1` = 1. The reader reads `.4` and `.12` of a block only in an event in which the block has `.10.1` = 1. In the samples, each event of a thinking block has it. The reader reads `.10.1` of each block of an event: a block with no `.10`, for example a tool block, is not a thinking block.
- **The parts.** The parts of the block are the parts of its last `.12`, and each part of the thinking in `1.2.6.1` that comes after it. This is the rule of the text of a text block (ticket T15). A `.12` with no text makes the block have no part. An event with no `.12` keeps the parts so far. An empty part is no part. In the samples, the `.12` of the event that makes the block complete has all the parts that came before it, with the same texts in the same order.
- **The text and the new line.** The text of the line is the parts of the block in their order, with one new line (U+000A) between two parts (ticket T36). The text has no new line before the first part, and none after the last part. Thus one part gives no new line, and an empty part gives none. For example, the thinking line of `answer-thinking-first` has its two parts with one new line between them. Before T36, the line had nothing between two parts. In the live run of G2, each part was a full sentence, so the end of one sentence touched the start of the next. The reader does not change a part: it keeps the white space at the start or at the end of a part. We do not know what the page shows between two parts.
- **The text of an answer does not change.** The parts of the text of an answer are pieces of one text, so the response line still puts nothing between them. Only a thinking line has a new line between two parts.
- **The parts of the thinking.** A part in `1.2.6.1` is a part of a thinking block only when an event of the answer gave that block as a thinking block. This event can be the same event. A part of the thinking of a text block, or of a block of another message, gives nothing. A part of the thinking is never text of the answer.
- **When the line comes.** The reader writes the line at the event that makes the block complete (`.4` = 1). The line has the time of the first event of the block, and the `seq` of the event that makes it complete. A block with no text at that event gives no line, and takes no `seq`. A later event of a block that is complete gives no line: there is one line for each block, also when the event gives more parts.
- **The thinking first in an event.** One event can make a thinking block complete, and also start a tool block or give the first text of the answer. Event 6 of `answer-web-search` and event 21 of `answer-thinking-and-tool` are such events. Then the thinking line takes its `seq` first, and then the tool-call line and the text of the answer take theirs. The reader of ChatGPT does the same: in its message, the thinking comes before the tools and the text.
- **The ends of an answer.** A thinking block that is not complete at an end of the answer gives its line then, with the parts so far and one new line between two of them, in the order of the blocks. The ends are the ends of the [tool lines](#the-tool-lines): the event that ends the answer, the next prompt of the conversation, a stop of the capture, the end of the last stream of the conversation, and an event that the reader cannot read. The thinking lines come before the tool lines that wait, and before the response line or the gap line. A block with no text gives no line. For example, a thinking block of `answer-thinking-and-tool` never gets text or an end, so it gives no line. In `answer-page-read` of the second sample, the thinking block is not complete in the events that the recorder read, so its line comes at the end of the answer.
- **The gap line of an event that the reader cannot read, and the reader of ChatGPT.** At such an event, the answer ends (ticket T19): the thinking line of a block that is not complete takes its `seq` first, and then the gap line takes the next `seq`. When the text of the answer took a `seq` before the event, the gap line takes that `seq` (rule 13 of the browser capture plan). Then the thinking line takes the next `seq`, so it has a higher `seq` than the gap line. Thus each `seq` has one line. The reader of ChatGPT does another thing: at a `problem` in its stream, it writes the gap line at once, and the thinking that waits takes its `seq` at the end of the request. Thus, with no text before the event, the reader of ChatGPT gives the gap line `seq` k and the thinking line `seq` k+1, and the reader of Claude gives the thinking line `seq` k and the gap line `seq` k+1. The lines, their texts and their times are the same. Sorted by time and then by `seq`, the lines are in the same order, because the thinking line has the time of the first event of its block. This is the manager's decision for T21: at each end of an answer of Claude, the lines that wait come first, and then the response line or the gap line in its place, as for the tool lines (ticket T20). The reader of ChatGPT also gives the thinking its `seq` first at each end of an answer.
- **A thinking block with no text (F29).** The owner decided on 16 December 2026 that a thinking block with no text gives no line and no gap line, as before T36. In `answer-thinking-second`, a thinking block starts (event 6) and gets no part, no `.12` and no end. The next event (event 7) starts the text block, and names the thinking group and the thinking block in `1.1.11` and `1.1.12`. The answer gives a complete response line, no thinking line and no gap line. The reader does not read `1.1.11` and `1.1.12`: an event with them gives the same lines as the same event with no such field. We do not know what the page showed as thinking for this answer.
- **A stopped answer.** A stop does not change the thinking lines. In `answer-stopped-with-text`, the thinking block is complete before the stop: its line comes before the `user-stopped` error line.
- **An event that the reader cannot read.** A field of a thinking block or of a part of the thinking that has the wrong type, or more than one value where the reader reads one value, is the fourth cause of [an event that the reader cannot read](#the-end-of-an-answer). These fields are `1.1.5.10`, `1.1.5.10.1`, `1.1.5.4`, `1.1.5.12`, `1.1.5.12.1`, `1.2.6` and `1.2.6.1`. The reader reads `.10` of each block of an event, so a wrong `.10` of a text block is also such a cause.

**The test site of Claude (tickets T21 and T36).** `showThinking()` gives the next answer a thinking block before its text, in the form of the samples: the event that starts the block, one part of the thinking in `1.2.6.1` for each part that the test names, and the event that makes the block complete, with each part in `.12`. The block has the IDs of the first thinking block of `answer-web-search`. The scenario of T21 gives its thinking as one part. The scenario of T36 gives two parts.

## The fourth sample (G2c)

Ticket T35 wrote these facts for the tickets T36 to T39. Each fact tells field numbers, kinds of blocks and the order of the events. The numbers of the events are the places in the list of the sample, from 0. The recording had more heartbeats and more copies of the same group or block than the samples: thus the place of an event in the recording is not the same.

**The thinking of the first answer of step 1** (`answer-thinking-first`). The thinking is in one block, with 1 in `.10.1`, in its own group with 2 in `.4`.

- Event 12, a compressed event, gives the answer message and starts the thinking group and the thinking block. The block has `.8` = 1, a title in `.5` and the time of its start in `.21`. In the recording, the titles of the thinking groups and of the thinking blocks of G2c started with the same words. The samples have fake titles.
- Events 13 and 14 give the two parts of the thinking, each in `1.2.6.1`, with the block ID in `1.2.1`.
- Event 15 makes the block complete: `.4` = 1, `.8` = 2, and `.12` with the two parts. The same event starts the text group and the text block of the answer. It has a list of two groups and a list of two blocks, with the text group and the text block first.

The thinking of this answer is in the form of the thinking of G1c. Thus the reader of T21 gives a thinking line for it.

**The thinking of the second answer of step 1** (`answer-thinking-second`). A thinking block with 1 in `.10.1` and `.8` = 1 starts in a compressed event (event 6), as in the first answer. No part of the thinking comes, and the block never gets `.4`, `.8` = 2 or `.12`. The next event (event 7) starts the text group and the text block, and names the thinking group and the thinking block in `1.1.11` and `1.1.12`. Thus the stream that the recorder read has no text of the thinking of this answer, and the reader of T21 gives no thinking line. If the page showed thinking for this answer, that thinking was not in this stream.

**The tool of step 2** (`answer-read-page-done`). The answer has a thinking block that gets no text (event 4), and then the tool block of the tool that reads a page, with 8 in `.28`.

- Event 5 starts the tool block, with the name in `.40` and `.8` = 1. It names the thinking group and the thinking block in `1.1.11` and `1.1.12`.
- Event 6 gives the input in `.16`.
- Event 8 makes the block done, before the text of the answer: `.4` = 1, `.8` = 2, a status word in `.34` and the host in `.36`.
- Event 10, a compressed event, gives the output in `.13.4`: one page in `.13.4.1` (`1` the title, `3` the address, `5` a summary, `6` the name of the site), and 1 in `.13.4.3`. In this event, `.29` changes from 1 to 5.
- Event 14, the event that ends the answer, does not have the tool block. It has the group of the tool, with `.6` = 1.

Thus the tool block is done before the end of the answer, and its output is in `.13.4.1`, in the form that the reader reads (ticket T20). The tool block has no `.9` and no `.10`.

**The files of step 3** (`prompt-with-two-files`). The person attached a PDF file and a markdown file to one prompt.

| File of step 3 | The requests that the page sent for the file | Where the prompt names the file |
|---|---|---|
| The PDF file | `POST /api/<org>/upload`: the recorder kept no body of the request, and the response is JSON (`upload-pdf.response.json`). Then three `GET /api/<org>/files/<file ID>/thumbnail`, with responses of the type `image/webp`: the recorder kept no body of them. Then the action of field 15 with the file ID in `15.1.4.1` (`attach-pdf.request.message.json`). | `2.4`: `2.4.1` the file ID, `2.4.2` the name, `2.4.3` the size, `2.4.4` the media type. |
| The markdown file | No request of its own. The page did not send it to the upload address, and the action of field 15 does not name it. | `2.15`: `2.15.1` the name, `2.15.2` the size, `2.15.3` the media type `text/markdown`, `2.15.4` all the text of the file. The prompt has no file ID for it. |

The page sent only one upload in step 3. Between the answer of step 2 and the upload, the page also sent four requests to a path of the form `/v1/toolbox/shttp/mcp/<ID>`, and loaded images from hosts of Google. The recorder kept no body of them. We know no link between them and the files.

The stream gives the files back in `1.1.3.12` of the prompt message (event 2 of `answer-two-files`): a list of two items, first the markdown file and then the PDF file.

- The markdown file: a file ID in `.1` that the server made, the name in `.2`, the path `/api/organizations/<org>/files/<file ID>/contents` in `.5` and in `.24`, and 1 in `.26`.
- The PDF file: the file ID in `.1`, the name in `.2`, the size in `.3`, the media type in `.4`, the path of the `document_pdf` file in `.5` and in `.24`, the path of the thumbnail in `.6`, 3 in `.8`, and the width and the height of the thumbnail in `.15` and `.16`.

The answer of step 3 has a thinking block with six parts, complete in the event that starts the text block, and a text block.

**The event with more than one message.** No stream that the recorder read has such an event. In each event of G2c, `1.1.3` has one message or none. The lists of the recording were in `1.1.4`, `1.1.5`, `1.1.5.12`, `1.1.3.12` and `1.1.2.51`. The first stream of the load of step 4 can have such an event, but the recorder did not read it (see the next point). Thus no sample shows this event, and `conversation-opened.response.events.json` stays as it was. See point 6 of [Open points](#open-points).

**The streams of steps 4 and 5.**

- **Step 4, the load.** The page loaded again with `GET /chat/<conversation ID>`. Then it opened the stream of the conversation with no position (`stream-load.request.frame.json`): the fields 1, 3, 4, 5, 6 and 8, and no field 15. The response had the type `application/connect+proto`, and not `text/event-stream`. The recorder reads a body of protobuf only for `application/proto` and `text/event-stream`. Thus it kept only the size of this body: about 13 kB. About three seconds later, the page aborted this stream. At the same time, it opened a new stream with a position in `2.1`, and with field 15. Its response was an event stream. The prompt of step 4 came in this stream (`answer-after-load`), with a new ID of the page and the counter 1.
- **Step 5, the break.** About ten minutes after it opened, the server ended the stream of step 4 with a frame with the flag 2: the last event of `answer-after-load`. The page aborted that stream, and opened a new stream at once, with no action of the person (`stream-after-break.request.frame.json`). Thus the page opened a new stream in step 5. Its request has the same fields as the second stream of step 4: 1, `2.1`, 3, 4, 5, 6, 8 and 15. The position in `2.1` is the last `1.10.1` of the stream before. The first event of the new stream is a heartbeat with that position in `1.6.2.1`. Then more heartbeats came, and then the prompt of step 5, with the same ID of the page and the counter 2 (`answer-after-break`). Thus the stream of step 5 has the form of the event stream of step 4. It does not have the form of the first stream of step 4.
- **Steps 1 and 6.** After the first answer of each new conversation, the stream ended with a frame with the flag 2 (the last event of `answer-thinking-first`). Before the next prompt, the page opened a new stream with a position. The recording had seven stream requests: two in step 1, two in step 4, one in step 5 and two in step 6.

**The command of step 6** (`answer-command`). The tool block of the tool that runs a command has 2 in `.28` and 2 in `.29`.

- Event 10 makes the thinking block complete, and also starts the tool block, with `.8` = 1.
- Event 11, a compressed event, gives the input of the command in `.16`, with 3 in `.23`.
- Event 12, a compressed event, makes the tool block done: `.4` = 1, `.8` = 2, the output of the command in `.9`, and 3 in `.10.1`. The block had no `.9` and no `.10` before this event.
- The block has no `.13`, and no part in `1.2` gives its output. In the recording, only this block had 3 in `.10.1`.

These blocks of the answer have text in `.9`: the tool block (kind 3 in `.10.1`, the output of the command), and the text block (kind 2). The text block got all its text in `.9`, with no part in `1.2.2`. The thinking block (kind 1) has its text in `.12`, and not in `.9`. The text block of the prompt message also has `.9`, but it is not a block of the answer. Today the reader takes the text of an answer from `.9` of each block of the answer, so the output of the command is in the response line (ticket T39).

## The fifth sample (G2d)

Ticket T41 wrote these facts for the rule of T37. The numbers of the events are the places in the list of the sample, from 0. The recording had more heartbeats, more conversation events and more copies of the same group or block than the samples.

**The streams.** The recording has 37 stream requests. 24 came before step 1, for conversations of the account: the worker read only their field paths, counts and sizes. 13 came in the steps. This table tells the streams of the steps that gave a response.

| Stream | The request | Media type of the response | What the body has | How it ends | The next stream request |
|---|---|---|---|---|---|
| Step 1, the first open (`list-first`) | `stream-from-list`: no position, and field 15. | `text/event-stream` | Event 0, a compressed event, lists the six messages. Then three conversation events with no message, two heartbeats, and a frame with the flag 2. | The frame with the flag 2. About 2.6 seconds after the request, the page aborted the stream. | At the time of the abort: a stream with a position (`stream-after-list`). |
| Step 1, then (`after-list`) | `stream-after-list`: the last position of the stream before, and field 15. | `text/event-stream`, 148 bytes. | A heartbeat with the position of the request, then five empty heartbeats. | No end. The page aborted it about 5 seconds after it opened the next conversation. | The stream of the next conversation. |
| Step 2, the second conversation (`list-second`) | `stream-from-list-second`: no position, and field 15. | `text/event-stream` | Event 0, a compressed event, lists the four messages. Then two heartbeats, and a frame with the flag 2. | The frame with the flag 2. About 2.6 seconds after the request, the page aborted the stream. | At the time of the abort: a stream with a position, with the form of `after-list` (128 bytes, no sample). The page aborted it about 5 seconds after the next open. |
| Step 2, the first conversation again (`list-first-again`) | `stream-from-list`. | `text/event-stream` | Event 0, a compressed event, lists the six messages again. Then two heartbeats, and a frame with the flag 2. | The frame with the flag 2. About 2.6 seconds after the request, the page aborted the stream. | At the time of the abort: a stream with a position. Its request had the same bytes as after the first open (`stream-after-list`). |
| Step 3 (`answer-after-list`) | `stream-after-list`. | `text/event-stream` | A heartbeat with the position of the request, two empty heartbeats, then the prompt of step 3 and its answer, then only heartbeats. | No end: the line of its response ends at the quit, with `capture stopped`. | The first stream of the load of the page. |
| Extra, the load of the page (`reload-list`) | `stream-reload`: no position, and no field 15. | `application/connect+proto`, about 10.6 kB. | Frame 0, a compressed frame, lists the eight messages. Then two heartbeats, and a frame with the flag 2. | The frame with the flag 2. About 2.7 seconds after the request, the page aborted the stream. | At the time of the abort: a stream with the position of the list (`stream-after-reload`). |
| Extra, then (`answer-after-reload`) | `stream-after-reload`. | `text/event-stream` | A heartbeat with the position of the request, three empty heartbeats, then the prompt and its answer, then only heartbeats. | `net::ERR_NETWORK_CHANGED` when Wi-Fi went off, with no frame with the flag 2. | Four stream requests with the last position of this stream (`stream-after-network-change`). Each failed with `net::ERR_INTERNET_DISCONNECTED`. |
| Step 4 (`answer-after-network-change`) | `stream-after-network-change`: the same request. | `text/event-stream` | A heartbeat with the position of the request, then the prompt of step 4 and its answer, heartbeats, the prompt of step 5 and its answer, and heartbeats. | No end: the line of its response ends at the quit, with `capture stopped`. | None. |

Each stream with no position ended with a frame with the flag 2: the 16 frames with the flag 2 of the recording are the ends of the 16 streams with no position. No stream with a position had such a frame. The recorder read each frame of each stream, but not the message of a frame with the flag 2. No response had the item `frame not complete`.

**The event that lists the messages.** Each stream with no position had one compressed event that lists the messages of the conversation in `1.1.3`, as its first or its second event. These are the 16 streams with no position of the recording: the 12 before step 1 (with 2 to 24 messages) and the 4 of the steps. No other event of the recording had more than one message in `1.1.3`, and only these 16 events had `1.1.1`, with the value 1. In the samples, this event has:

- 1 in `1.1.1`;
- the conversation in `1.1.2`, with 1 in `.3` (no answer runs), and the model in `.6.2`;
- each message of the conversation in `1.1.3`, in their order: the prompt messages and the answer messages. Each message is complete (`.6` = 1), and each answer message also has `.7` = 1;
- each group of each message in `1.1.4`, each with `.6` = 1;
- each block of each message in `1.1.5`, each complete (`.4` = 1) and with all its text. A text block has all its text in `.9`, and the text block of each prompt message has the text of the prompt. A thinking block has its parts in `.12`. A tool block has its name, its input and its output, and the block of the tool that runs a command has its output in `.9`, with 3 in `.10.1`;
- the position in `1.10.1`, and 1 in `1.11`;
- after an open from the list, field 4 = `{1: 1}`. The list of the load had no field 4. Two lists also had `1.1.20`.

No part (`1.2`), no `1.14` and no `1.5` came in a stream with no position. The position of the list is the position of the last event of the conversation before the stream. At the first open, the three conversation events after the list had later positions, and the next stream had the position of the last of them. The list of the open again had that same position. The list of the load had the position of the last event of the answer of step 3.

**The second conversation** (`list-second`). Its first answer has a thinking block, text, and three tools: the tool that writes a file (`.28` = 4), the tool that runs a command (`.28` = 2), and the tool that edits a file (`.28` = 5). The output of the tool that writes a file is a file in `.13.27.1`, with the name in `.3` and the media type in `.4`. The output of the tool that edits a file is in `.13.23`, with the path in `.1` and the file in `.4`. The recording had 9 groups and 12 blocks in this list: the sample has 8 and 9.

**The model of the conversation.** Each list has it in `1.1.2.6.2`. At the first open, the conversation events after the list also have it. After the load of the page, the list in the response of the type `application/connect+proto` is the only event that names the model before the prompt of the extra step: the next event stream starts after the position of the list. The prompts of G2d have no model in `2.7.2`.

**The action of 117 bytes before each prompt** (`draft-before-prompt`). It is the action of field 15, with only the time zone in `15.1.12`, the locale in `15.1.13` and 1 in `15.1.18`. It has no `1.1`, no model, no tools and no file, and `1.7` had one flag more than in the other actions. The page sent it six times: before each of the four prompts, between 0.7 and 16 seconds before it, and two times with no prompt after it. The one before the prompt of step 4 failed, in the break of the network. Before T41, no sample had this form. `draft-settings` has the model and the tools, and `attach-file` and `attach-pdf` have a file. The G1c part of [Steps with no sample](#files) said that such settings have the form of `draft-settings`, with no model. When the person opened a conversation from the list, the page sent another form of the action of field 15, with an empty `15` (`open-from-list`, 86 bytes).

**The stream of step 3 after the load of the page** (`answer-after-list`). After the end of the answer of step 3, the stream has only heartbeats with 9 in `1.6.1`: 86 of them in the recording. It has no event with a position after the answer, and no event of the prompts after the load. The debugger gave no end of this request: the line of its response ends at the quit, with `capture stopped`. The recording has no time for each event, so it does not tell when the heartbeats stopped. After the prompt of step 3, the stream has 113 heartbeats in all. In the two other streams with a prompt, a heartbeat came about each 3 to 3.5 seconds. At that rate, 113 heartbeats take about 6 minutes: thus the last heartbeat came between about the load of the page and the break of the network, and long before the quit. This is a reading, not a fact of the recording.

**The stream after the break of the network** (`answer-after-network-change`). It lists no message that the page already had. Event 0 is a heartbeat with the position of the request in `1.6.2.1`. Then come `1.14` with the counter 2, `1.5`, and the prompt message of step 4 (place 10) in a compressed event. Then comes its answer (place 11). The stream has no list and no `1.1.1`. The position of the request was the last position of the stream that `net::ERR_NETWORK_CHANGED` ended. The page sent the same request five times. The first came about 0.2 seconds after the end of the stream before, and the next came about 30, 30, 2 and 16 seconds after the one before it. The first four failed, and the fifth got its response.

**A small response of a stream with a position** (`after-list`). Event 0 is a heartbeat with the position of the request in `1.6.2.1`. Then come four or five empty heartbeats (`1.6` with no field). It has no message, no conversation event and no frame with the flag 2. Two such streams came in steps 1 and 2, with 148 and 128 bytes. The 12 streams with a position before step 1 had 48 or 68 bytes, with one or two heartbeats.

**The pasted text of step 5** (`prompt-pasted-text`). The prompt has the pasted text in `2.15.4`, all of it, and the text that the person typed in `2.3`. `2.15` has no name: there is no `2.15.1`. `2.15.2` is the size of the text in UTF-8 bytes, and `2.15.3` is the word `txt`, and not a media type as in the fourth sample. The prompt also has 1 in `2.63`. The page sent no upload, and no action of field 15 with a file. The stream gives the text back as a file in `1.1.3.12` of the prompt message (event 17 of `answer-after-network-change`). It has a file ID that the server made in `.1`, a name in `.2`, the path `/api/organizations/<org>/files/<file ID>/contents` in `.5` and in `.24`, and 1 in `.26` and in `.36`. It has no size and no media type. No request of the page had that name, so the server made it: two words and the end `.txt`. The sample has a fake name. The answer has a thinking block with three parts, and a text block. The page showed the text as an attached file, so the prompt has a file with no name: see the risk "A long text that a person pastes" in the plan. A value of `2.15` with no name is a pasted text (ticket T42). Thus this prompt gives one prompt line, with the typed text, one new line and the pasted text. It gives no attachment line and no file-upload line.

**For T37, in short.**

- When the person opens a conversation from the list, the page opens a stream with no position. Its response is an event stream, and one compressed event of it lists each message of the conversation in `1.1.3`, with 1 in `1.1.1`. At a load of the page, the response has the type `application/connect+proto`, and one compressed frame has the same list.
- Each message, group and block in a list of G2d is complete. No answer ran in a list.
- No other event has more than one message in `1.1.3`.
- A stream with a position starts after its position and lists no message: also after a break of the network.
- In the steps, the page opened a stream with no position only at an open from the list and at the load of the page. It never opened one with no action of the person.

**What the reader does (ticket T37).** A list gives no line, and the reader takes the model of the conversation from it: see [A list of the messages](#how-to-read-an-answer-stream). The reader also reads a response of the type `application/connect+proto`: see [How to read an answer stream](#how-to-read-an-answer-stream). The frame with the flag 2 at the end of a list stream ends the stream for the rule of a stream that the reader lost (ticket ER12, see [The end of an answer](#the-end-of-an-answer)).

**The test site of Claude (ticket T37).** The test site answers a stream request with no position as Claude does in the fifth sample. For a conversation with messages, the response has the compressed event that lists them, in the form of `list-first` with the ID and the model of the conversation, then two heartbeats and the frame with the flag 2, and then the site ends the response. The conversation event of `list-first` after the list is not there, so only the list names the model. A conversation has messages when the site has it before the page opens, or after a prompt in it. When the request has no field 15, as `stream-reload`, the response has the type `application/connect+proto`, in the form of `reload-list`. Each open from the list of the test page sends a request with no position, as `stream-from-list`. The page waits for the end of the list, and then opens the stream with the position of the list, as `stream-after-list`. The test page can also load at the address of a conversation, `/chat/<conversation ID>`: its first stream request is then `stream-reload`, and the next one is `stream-after-reload`. The positions are the fake positions of the samples. At that load, the test page shows the address of the start page again, so that the driver of the app finds the page: that is a rule of the test page only. A stream request with no position for a conversation with no messages gets the start of the stream of a new conversation, as before.

See point 6 of [Open points](#open-points) for what is still open.

## Files

The column "Sample, step" tells the traffic sample and its step. A sample of G1c that has the place of a sample of G1b keeps its fake IDs, its fake page ID and the fake text of its prompt. Thus each answer stream links to its prompt sample: the IDs of the messages and the counter of the page are the same. The fake times and positions are in order inside each sample, but not between two samples, also of one conversation. Thus a test must not play two samples in one stream and expect an order of their times or positions. The samples of G2c have their own fake IDs: the conversation `…c0003` for steps 1 to 5, and `…c0004` for step 6. Their times and positions are in order from step 1 to step 6, and each answer stream links to its prompt sample. The samples of G2d also have their own fake IDs: the conversation `…c0005` for steps 1 to 5, and `…c0006` for the second conversation of step 2. The ID of the page is `fake_000000000000007` before the load of the page, and `fake_000000000000008` after it. Their times and positions are in order from step 1 to step 5, but the list of the second conversation has an earlier position. Each answer stream links to its prompt sample. One request sample can be the request of two streams, when the page sent the same bytes: `stream-from-list` and `stream-after-list` are the requests of steps 1 and 2, and `stream-after-network-change` is the request of the five streams of step 4.

| File | Sample, step | The fact that it shows |
|---|---|---|
| `app-start.response.json` | G1b, 1 | The account: `account.uuid` and `account.email_address`. It comes from the field names of F7, not from the second sample, because the recorder keeps no body of this request (rule 15). |
| `draft-settings.request.message.json` | G1b, 2 | The action of field 15 before the first prompt: the model in `15.1.7.2`, and the tools in `15.1.8`. It is not a prompt. |
| `stream-open.request.frame.json` | G1b, 2 | The first request of the stream of a conversation: a frame with the conversation ID in `1`, and no position. |
| `prompt-new-conversation.request.message.json` | G1b, 2 | The first prompt of a new conversation, with the model in `2.7.2` and the tools in `2.8`. |
| `perform-action.response.message.json` | G1b, 2 | The response of each action: `6` is a time of the server, in milliseconds. |
| `stream-resume.request.frame.json` | G1b, 3 | The request of the stream for the next prompt in the same page, with the position in `2.1`. |
| `prompt-next.request.message.json` | G1b, 3 | The next prompt in the same conversation. It has no model. |
| `model-selector-state.request.json` | G1b, 4 | The model that the person selected. |
| `model-selector-state.response.json` | G1b, 4 | The response has the same model. The sample leaves out the settings of the thinking for each model. |
| `prompt-other-model.request.message.json` | G1b, 4 | The first prompt of a new conversation, with the other model in `2.7.2`. |
| `prompt-to-stop.request.message.json` | G1b, 5 | The prompt of the answer that the person stopped. The two stopped answers, of G1b and of G1c, are answers to it. |
| `stop.request.message.json` | G1b, 5 | The stop: the action of field 3, with the ID of the answer message in `3.1`. |
| `answer-stopped.response.events.json` | G1b, 5 | The stopped answer with no text: a tool block that runs, the stop in `1.14` and `1.5`, the second `1.5` with `1.5.4` = 1, and a compressed frame that the recorder did not read. G1c does not show a stop while a tool runs, so this sample stays as it was. |
| `answer-page-read.response.events.json` | G1b, 7 | An answer with the thinking on: a web search, and the tool that reads a page (`.40` = `fetch_page`, `.28` = 8), with the address in `.16`, the host in `.36`, a status word in `.34`, and one page as its output in `.13.4.1`. The text of the answer was only in compressed frames that the recorder did not read. G1c does not show this tool, so this sample stays as it was. It was the sample of step 7 of G1b before T30, with another name. |
| `upload.response.json` | G1b, 8 | The response of the upload of a CSV file, with `file_uuid`, `file_name`, `size_bytes` and `media_type`. |
| `attach-file.request.message.json` | G1b, 8 | The action of field 15 that attaches the file to the draft, with the file ID in `15.1.4.1`. |
| `prompt-with-file.request.message.json` | G1b, 8 | A prompt with a CSV file in `2.4`. |
| `prompt-with-image.request.message.json` | G1b, 8 | A prompt with an image in `2.4`. |
| `conversation-opened.response.events.json` | G1b, extra | The stream when the person opens a conversation from the list, after a new start of the app. It has the title and the model of the conversation before a prompt, and then the end of the stream. G1c does not show this step, so this sample stays as it was, with its compressed frame that the recorder did not read. |
| `prompt-reopened-conversation.request.message.json` | G1b, extra | A prompt in the opened conversation. It has no model, and a new ID of the page with the counter 1. |
| `answer-reopened-conversation.response.events.json` | G1b, extra | The answer in the opened conversation. Its conversation event has the model of the conversation in `1.1.2.6.2`, and its text block ends with `1.1.5.4` = 1. G1c does not show this step, so this sample stays as it was, with its compressed frames that the recorder did not read. |
| `logout.response.json` | G1b, 10 | The response of the sign-out: `success`. |
| `bootstrap-signed-out.response.json` | G1b, 10 | The account after the sign-out is `null`. It comes from F7, because the recorder keeps no body of this request. |
| `answer-complete.response.events.json` | G1c, 1 | A complete answer with text only, in a new conversation. It has four compressed messages: the conversation event at the start of the stream, the conversation when the answer starts, the prompt in the stream, and the event that ends the answer, with all the text in `1.1.5.9`. It also has the parts of the text, the complete block, the limits and the end of the stream. It has the place of the sample of G1b, step 2. |
| `answer-thinking-and-tool.response.events.json` | G1c, 2 | An answer with the thinking, three tools and text. One tool has no input and no output (`.28` = 1). The weather tool of a connector has its output in `.13.13`, in a compressed frame. A web search has its output in `.13.4`. One thinking block never gets text or an end. The text block comes first in a compressed frame. It has the place of the sample of G1b, step 6. |
| `model-change.request.message.json` | G1c, 3 | The change of the model inside a conversation: the action of field 27, with the new model in `27.1.2`. |
| `answer-after-model-change.response.events.json` | G1c, 3 | The stream at the change of the model: `1.14`, a compressed conversation event with `1.1.2.3` = 1 and the new model in `1.1.2.6.2`, and `1.5`. Then the next prompt and its complete answer, with the event that ends the answer. |
| `prompt-after-model-change.request.message.json` | G1c, 3 | The prompt after the change of the model. It has no model in `2.7.2`. |
| `answer-stopped-with-text.response.events.json` | G1c, 4 | A stopped answer with text: the thinking, a text block, the stop in `1.14` and `1.5`, the second `1.5` with `1.5.4` = 1, more parts of the text after the stop, and the event that ends the answer. |
| `answer-web-search.response.events.json` | G1c, 5 | An answer with the thinking on: two thinking blocks, a web search with its output in a compressed frame, and text. The complete text block is in a compressed frame, and then the event that ends the answer. Before T30, the sample of G1b, step 7, had this name: it now has a new name. |
| `prompt-thinking-first.request.message.json` | G2c, 1 | The first prompt of a new conversation, with the model in `2.7.2` and the tools in `2.8`. |
| `answer-thinking-first.response.events.json` | G2c, 1 | The first stream of a new conversation, with the first answer: a thinking block with two parts that gets complete in the event that starts the text block, and then the text. The stream ends with a frame with the flag 2. |
| `prompt-thinking-second.request.message.json` | G2c, 1 | The second prompt, with the same text as the first prompt, and the counter 2. |
| `answer-thinking-second.response.events.json` | G2c, 1 | A new stream with a position: a heartbeat with the position, and then the second answer. Its thinking block starts and gets no text, and the next event names it in `1.1.11` and `1.1.12`. |
| `prompt-read-page.request.message.json` | G2c, 2 | The prompt that made Claude read a page. |
| `answer-read-page-done.response.events.json` | G2c, 2 | The tool that reads a page (`.28` = 8) gets done before the text. Its output is one page in `.13.4.1`, in a compressed event after the done event. |
| `upload-pdf.response.json` | G2c, 3 | The response of the upload of a PDF file, with the addresses of a thumbnail and of the `document_pdf` file. |
| `attach-pdf.request.message.json` | G2c, 3 | The action of field 15 that attaches the PDF file, with its file ID in `15.1.4.1`. It does not name the markdown file. |
| `prompt-with-two-files.request.message.json` | G2c, 3 | A prompt with two files: the PDF file in `2.4`, and the markdown file with all its text in `2.15`. |
| `answer-two-files.response.events.json` | G2c, 3 | The prompt message in the stream has the two files in `1.1.3.12`. The answer has a thinking block with six parts, and text. |
| `stream-load.request.frame.json` | G2c, 4 | The request of the first stream after the load of the page: no position, and no field 15. Its response had the type `application/connect+proto`, with no sample. |
| `prompt-after-load.request.message.json` | G2c, 4 | The prompt after the load of the page, with a new ID of the page and the counter 1. |
| `answer-after-load.response.events.json` | G2c, 4 | The event stream after the load of the page, with the answer of step 4. The server ended it with a frame with the flag 2, about ten minutes later. |
| `stream-after-break.request.frame.json` | G2c, 5 | The request of the stream that the page opened after the frame with the flag 2, with no action of the person. It has the last position of the stream before in `2.1`. |
| `prompt-after-break.request.message.json` | G2c, 5 | The prompt after the break, with the same ID of the page and the counter 2. |
| `answer-after-break.response.events.json` | G2c, 5 | The new stream: a heartbeat with the position of the request, more heartbeats, and then the answer of step 5. |
| `prompt-command.request.message.json` | G2c, 6 | The second prompt of the second conversation, which made Claude run a command. |
| `answer-command.response.events.json` | G2c, 6 | The tool that runs a command (`.28` = 2). The event that makes it done has its output in `.9`, with 3 in `.10.1`. The text block has its text in `.9`. |
| `open-from-list.request.message.json` | G2d, 1 | The action of field 15 when the person opens a conversation from the list: an empty `15`, and no `1.1`. |
| `stream-from-list.request.frame.json` | G2d, 1 and 2 | The stream request when the person opens a conversation from the list: no position, and field 15. The open again in step 2 had the same request. |
| `list-first.response.events.json` | G2d, 1 | The first open from the list: a compressed event that lists the six messages, with 1 in `1.1.1`. Then a conversation event, heartbeats, and the frame with the flag 2. |
| `stream-after-list.request.frame.json` | G2d, 1 and 2 | The stream request with the last position of the list stream. The page sent it after the first open, and again with the same bytes after the open again in step 2. |
| `after-list.response.events.json` | G2d, 1 | The small response of a stream with a position: a heartbeat with the position of the request, then empty heartbeats. No message and no end. |
| `stream-from-list-second.request.frame.json` | G2d, 2 | The stream request of the second conversation from the list: no position, and field 15. |
| `list-second.response.events.json` | G2d, 2 | The list of the second conversation: four messages, with a thinking block, text, and three tools: the tool that writes a file, a command, and the tool that edits a file. It also has `1.1.20`. |
| `list-first-again.response.events.json` | G2d, 2 | The first conversation again from the list: the same six messages, with the last position of the first open. |
| `draft-before-prompt.request.message.json` | G2d, 3 | The action of field 15 before each prompt: only the time zone, the locale and 1 in `15.1.18`. It has no model, no tools and no file. |
| `prompt-after-list.request.message.json` | G2d, 3 | The prompt after the open from the list. It has no model, and the counter 1. |
| `answer-after-list.response.events.json` | G2d, 3 | The stream with a position after the list: a heartbeat with the position, the prompt, the answer, and then only heartbeats. It has no end. |
| `stream-reload.request.frame.json` | G2d, extra | The first stream request after the load of the page: no position, and no field 15. |
| `reload-list.response.frames.json` | G2d, extra | The response of the type `application/connect+proto` at the load of the page: a compressed frame that lists the eight messages, two heartbeats, and the frame with the flag 2. |
| `stream-after-reload.request.frame.json` | G2d, extra | The stream request after the list of the load, with the position of the list in `2.1`. |
| `prompt-after-reload.request.message.json` | G2d, extra | The prompt after the load of the page, with a new ID of the page and the counter 1. It has no model. |
| `answer-after-reload.response.events.json` | G2d, extra | The event stream after the load of the page: a heartbeat with the position, the prompt and its answer, then heartbeats. A change of the network ended it, with no frame with the flag 2. |
| `stream-after-network-change.request.frame.json` | G2d, 4 | The stream request in the break of the network and after it, with the last position of the stream before. Four such requests failed, and the fifth got its response. |
| `prompt-after-network-change.request.message.json` | G2d, 4 | The prompt after the break of the network, with the counter 2. |
| `prompt-pasted-text.request.message.json` | G2d, 5 | A prompt with a pasted text in `2.15`: no name in `2.15.1`, the word `txt` in `2.15.3`, and 1 in `2.63`. The text is fake. |
| `answer-after-network-change.response.events.json` | G2d, 4 and 5 | The stream after the break: a heartbeat with the position, then the prompt of step 4 and its answer, with no message again. Then the prompt of step 5, with the pasted text as a file in `1.1.3.12`, and its answer with a thinking block. |

**Steps with no sample.**

The second sample (G1b):

- **Step 1.** The load of the page sent `GetNewConversationDefaults`, `ListRecents` and `GET /edge-api/bootstrap/<org>/app_start`. Only the account has a sample, from F7.
- **The answers of steps 3 and 4, and the image of step 8.** They have the form of `answer-complete.response.events.json`. The samples of G1c replace the answers of steps 2 and 6. The answer of step 7 keeps its sample, with a new name.
- **The answer to the CSV file of step 8.** Claude used a terminal tool. The text of the answer was only in compressed frames. G1c has no prompt with a file.
- **Step 9, the network off.** No body. The prompt request and the stream request failed with `net::ERR_INTERNET_DISCONNECTED`, as failed lines. The page sent the prompt 8 times, with the same `1.1`, `2.1`, `2.2` and text. A test can send the same prompt sample again.
- **Step 10, the request of the chat after the sign-out.** The page sent no request of the chat after the sign-out. It went to `/login`, and the stream of the conversation stayed open until the app quit. There was no status 401.

The third sample (G1c):

- **The sign-in and the button "Continue with Google".** No sample comes from these requests (rule of T30).
- **The `ReadConversation` at the load after the sign-in.** It was for another conversation of the account. See [The paths](#the-paths).
- **The other answer of step 2.** It has the form of `answer-complete.response.events.json`.
- **The tool that reads a page.** G1c did not show it: its tools had the kinds 1, 7 and 10. Only the sample of G1b, step 7, shows it.
- **The settings of the draft before each prompt, and `PATCH /api/account/settings` at the change of the model.** They have the form of `draft-settings.request.message.json`, with no model after the first prompt. The recorder keeps no body of the `PATCH`.
- **The sign-out.** It has the form of the samples of G1b, step 10.

The fourth sample (G2c):

- **The load of the page at the start.** The recording has no sign-in, and no sample comes from the load.
- **The body of the first stream of the load of step 4.** Its response had the type `application/connect+proto`, and the recorder kept only its size. See [The fourth sample](#the-fourth-sample-g2c).
- **The request of the second stream of step 4.** It has the form of `stream-after-break.request.frame.json`.
- **The bodies of the upload request, of the three requests of the thumbnail, and of the requests to `/v1/toolbox/shttp/mcp/<ID>`.** The recorder does not keep them.
- **The first prompt and the first answer of step 6.** The prompt has the form of `prompt-thinking-first.request.message.json`, with the other model. The answer had a thinking block and a text block, and no tool. Then the stream ended with a frame with the flag 2, and the page opened a new stream with a position.

The fifth sample (G2d):

- **The streams before step 1.** 24 stream requests for conversations of the account: 12 with no position, for 8 conversations (4 of them opened two times), and 12 with a position. Each stream with no position had a list of 2 to 24 messages. Each stream with a position had 48 or 68 bytes, with one or two heartbeats, and one of their requests had one field more, `83`. The worker read only their field paths, counts and sizes. They have the forms of the samples of steps 1 and 2.
- **The stream with a position after the list of the second conversation.** It has the form of `after-list.response.events.json`, with four empty heartbeats.
- **Two of the three conversation events after the first list.** They had no message, and they changed only fields of the device. The sample keeps one.
- **The four failed stream requests of step 4.** Their request is `stream-after-network-change.request.frame.json`, and they have no body.
- **The other actions of field 15.** The action of 117 bytes that failed in step 4, and the two with no prompt after them, have the form of `draft-before-prompt.request.message.json`. The actions of the open of the second conversation and of the open again have the form of `open-from-list.request.message.json`.
- **The `ReadConversation` requests.** See [The paths](#the-paths).
- **The other requests of the load of the page.** `GET /chat/<conversation ID>`, `ListRecents`, the account requests, and the requests to `/v1/toolbox/shttp/mcp/<ID>`. No sample comes from them: a request of the account gives no sample (rule of T41), and the reader does not read the others.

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

## Facts F3, F6 and F12 to F14 in the third sample

The plan lists these facts. The third sample is the first that shows the compressed frames.

| # | Does the third sample confirm it? |
|---|---|
| F3 | Yes. The stream request is a frame with the flag 0. The events are frames with the flags 0 and 1, and a stream can end with a frame with the flag 2. Each frame with the flag 1 was gzip, and the recorder read each one. |
| F6 | In part. The next prompt had no model in `2.7.2`, as F6 says. But inside a conversation, the page changed the model with the action of field 27 of `PerformAction`, with the model in `27.1.2` and the conversation ID in `1.2`. It sent no `PATCH` of `model_selector_state`. The stream gave the new model in `1.1.2.6.2` before the answer. |
| F12 | Yes. Also, `1.1.2.3` is 1 when no answer runs and 2 while an answer runs, and the stream gives the prompt back as a message with `1.1.3.3` = 1. |
| F13 | Yes. The rule of [The text of an answer](#how-to-read-an-answer-stream) gives all the text of each answer, when the reader also reads the compressed frames. |
| F14 | Yes, with one difference. The recording has 26 compressed frames, each gzip. A large one came at the start of the first stream, but not at the start of the second stream, which had a position. One came at the end of each of the six answers: the event that ends the answer. The other compressed frames had the prompt in the stream, the start of an answer, the change of the model, the output of a tool, or the text of a block. |

## Sign-in hosts

The sign-in hosts are those of T07: `ClaudeProduct.signInHosts` has `accounts.google.com` and `accounts.youtube.com`. The samples do not show a sign-in. The third sample (G1c) had the requests of a sign-in, but no sample comes from them. The fourth sample (G2c) and the fifth sample (G2d) had no sign-in.

## Differences from the reader of ChatGPT

The reader of Claude follows rules 1 to 14 of the [browser capture plan](../../../docs/tracks/phase1/browser-capture/lucidio-app-browser-capture.md), as the reader of ChatGPT does (rule 11 of the plan of more AI products). In two points, the reader of Claude is different. Ticket T24 also writes them in the log structure.

- **The user (ticket T16).** An account response with an account that has no email gives the user "unknown". The reader of ChatGPT keeps the user that it had when the response of its account request has no email. Thus a line of Claude never names an earlier account.
- **The error lines (tickets T15, T17, T18, T19, T22 and T31).** Rule 11 of the browser capture plan gives an error line for a failed request that the reader reads. The reader of Claude gives an error line only for these failed requests:
  - a request of `PerformAction` that can be a prompt: a prompt request, a request with an `unreadable-request` gap line, or a request whose body the tap could not get;
  - a change of the model inside a conversation, the action of field 27 of `PerformAction` (ticket T31). Its error line has the conversation ID as its thread ID. The reader keeps the model of a change that failed;
  - a stop, the action of field 3 of `PerformAction` (ticket T17). Its error line has the conversation ID in `1.2` of the stop as its thread ID, or no thread ID when the stop has no `1.2`. When each stop request of the answer failed, the answer is not a stopped answer;
  - the upload of a file, `POST /api/<org>/upload` (ticket T22). Its error line has no thread ID and no file ID;
  - the stream request, `POST …/ConversationService/StreamTimeline` (ticket T15). Its error line has the conversation ID of the frame of the request as its thread ID. A failure after the stream gave an event, while no answer of its conversation is open, loses no data: it gives no error line, as in the reader of ChatGPT. Thus an idle stream gives no error line when the laptop loses the network. A stream request whose frame the reader cannot read, or whose body the tap could not get, gives a gap line, and its failure gives an error line with no thread ID.

  No error line comes for a failed account request, sign-out, action of the fields 9 and 15, or unknown action. Such a request has no prompt and no answer. The reader does not read the `PATCH` of `model_selector_state` (ticket T15). The reader of ChatGPT writes an error line for its account request. The reader reads the upload and the stream request, and their failure gives an error line, as rule 11 says. A failed prompt request ends its open answer only when no event of the answer message came, no other try of the prompt is pending, and no try succeeded (ticket ER10): see [The end of an answer](#the-end-of-an-answer). A failed stop gives an error line, as rule 11 says (ticket T17).

## What the samples leave out

- **The conversation event.** It had about 30 more fields: settings, a list of features with long texts in `1.1.2.8`, and the device of the person in `1.1.2.42` and `1.1.2.43`. These two fields had the name of a connected device and its status. The reader must not read them.
- **The tools.** The real lists of tools in `2.8` and `15.1.8` were long. The samples have two fake tools.
- **Flags.** `1.7` of an action and `4` of the stream request had more flags.
- **The limits.** The words in `1.4` are fake.
- **The image of step 8.** Its upload response also had addresses of a thumbnail and of a preview, and the size of the image. The samples have only the response of the CSV file.
- **Events of the third sample.** The samples of G1c have fewer heartbeats (`1.6`) than the recording, and fewer copies of the same group or block.
- **Other fields of the third sample.** Some fields came one or two times: numbers in `1.1.1`, `1.1.27` and `1.1.35`, a text in `1.1.28`, the ID of the page and a counter in `1.1.20`, and a text in `1.1.3.34` of one message. The status of a group of tools in `1.1.4.9.2` was a sentence. The samples leave them out.
- **The titles.** The titles of the groups and of the blocks of G1c and G2c are fake words such as "Group title 2". In G2c, the titles of the groups changed from event to event.
- **Fields of the fourth sample.** Each prompt of steps 1 and 6 had a text of about 400 characters in `2.23`, the same in the four prompts. We do not know what it is, and the samples leave it out. The samples also leave out words of the settings in `2.8.1.16` and `2.8.1.17`, a list in `1.1.2.51`, a number in `1.1.36`, the name of the tool again in `.75` of a tool block, and the fields `.7`, `.9`, `.12`, `.17`, `.18` and `.20` of a group. The upload response of the PDF file also had an image in `thumbnail_webp_base64`. The samples keep an empty message in `1.22`, and a number in `.13` of a tool group, in `.35` of a tool block and in `.15` of a thinking group: we do not know what they are, and the reader does not read them.
- **Fields of the fifth sample.** The conversation in a list had about 20 more fields, such as the list of features in `1.1.2.8`, the tools of the connectors in `1.1.2.10`, and fields of the device. The list event also had `1.1.28`, `1.1.31`, `1.1.35` and `1.1.36`. The groups had more fields (`.9`, `.12`, `.13`, `.17` and `.18`), and the tool blocks too (`.7`, `.23`, `.25`, `.35`, `.36`, `.37` and `.75`). The output of the tool that writes a file had more fields of the file, and the output of the tool that edits a file had the lines of the change, a word for the language, and more fields of the file. The action of 117 bytes had one more flag in `1.7`. The samples have fewer heartbeats, fewer conversation events and fewer blocks than the recording.

## Open points

These points needed a decision of the manager and the owner before T14 to T23 use them. On 12 December 2026, the owner decided points 2 to 4: see "The owner's decisions after T06" in [the Claude web app: what we know](../../../docs/tracks/phase1/multi-product/multi-product-and-claude-web-app.md#the-claude-web-app-what-we-know), in the plan. T30 closed point 1 and found point 5. T35 added point 6, and T41 closed it in part. On 13 December 2026, the owner decided point 5, and the model of a prompt in another conversation (decision 1 of "The decisions after T30" in the plan), which changes points 4 and 5.

1. **The compressed frames.** Closed by T30. Each compressed frame of the third sample was gzip, and the recorder read it. The samples of G1c show the event that ends an answer, and all the text of each answer: see [The end of an answer](#the-end-of-an-answer). One thing stays open: no sample shows zstd or brotli. The recorder and the loader know them, but Claude did not use them.
2. **The status 401 after the sign-out** (F10, T18). The sample has none. Decided (decision 2): no new recording. An error of the prompt request is an HTTP status, and the test site of Claude answers the prompt request with 401.
3. **The account request** (F7, T16). The recorder keeps no body of it, so the sample comes from F7. Decided (decision 3): no new recording. The fixture comes from the field names of F7, and the live run (G2) checks the user of a line.
4. **A change of the model inside a conversation** (F6, T14). The sample does not show it. Decided (decision 4): the model of a prompt is the last model that the page named before the prompt: in `2.7.2` of a prompt, in the `PATCH` of `model_selector_state`, or in `1.1.2.6.2` of a conversation event of a stream. G1c shows a change of the model inside a conversation: see point 5. On 13 December 2026, the owner changed these words (decision 1 after T30, ticket T15): the model of a prompt is the last model that the page named for the conversation of the prompt. The page names it in three places, each with a conversation ID: `2.7.2` of a prompt, `27.1.2` of the action of field 27, and `1.1.2.6.2` of a conversation event. The reader no longer reads the `PATCH`. See [The model of a prompt](#how-to-read-an-answer-stream).
5. **The action of field 27** (F6, T14 and T31). Inside a conversation, the page names the new model in `27.1.2` of this action, and not in a `PATCH` of `model_selector_state`. Decided, after the review of the pull request of T30: the reader reads this action. Thus `27.1.2` of this action is the fourth place of decision 4 where the page names a model. See the owner's decision 4 in [the Claude web app: what we know](../../../docs/tracks/phase1/multi-product/multi-product-and-claude-web-app.md#the-claude-web-app-what-we-know), in the plan, and its ticket T31. After the review of the pull request of T31, the owner also decided that a failed action of field 27 gives an error line, and that the reader keeps the model of the change. On 13 December 2026, the owner decided that the reader keeps the last model for each conversation (decision 1 after T30, ticket T15). Thus the model of the action is the model of the conversation in `1.2`, and an action with no conversation ID that the reader can read gives an `unreadable-request` gap line.
6. **The first frame of an opened conversation** (the risk of the plan with this name, T37). Closed in part by T41 and T37. In the live run, the page opened the stream of a conversation again, and an event listed more than one message in `1.1.3`. The fifth sample shows such an event: when the person opens a conversation from the list, the page opens a stream with no position, and one compressed event of it lists each message of the conversation in `1.1.3`, with 1 in `1.1.1`. At a load of the page, the response of the type `application/connect+proto` has the same list in a compressed frame. See [The fifth sample](#the-fifth-sample-g2d). These things are still open:
   - **What made the page of the live run open its stream again.** In the live run, the gap line came with no action of the person. In G2d, the page opened a stream with no position only when the owner opened a conversation from the list, or loaded the page. After the break of the network, the page used a position, and the stream listed no message. Thus G2d does not show what made the page of the live run open a stream with no position.
   - **A list while an answer runs.** Each list of G2d came when no answer ran, and each message, group and block in it was complete. No sample shows a list while an answer runs, or an answer in a response of the type `application/connect+proto`. T37 has a rule for both: a list while an answer is open gives an `unreadable-response` gap line, and an answer in a response of the type `application/connect+proto` gives the same lines as in an event stream. We do not know if the stream gives the rest of the answer after such a list.
   - **The field `1.1.1`.** It was 1 in each list, and in no other event. We do not know what it is. The reader does not read it: only the count of the messages in `1.1.3` tells a list (ticket T37).
   - **The sample `conversation-opened.response.events.json`.** Its compressed frame that the recorder of T28 did not read (event 1) is at the place of a list in G2d: the first or the second event of a stream that ends with a frame with the flag 2. It is most likely a list, but we do not know its content, so that sample stays as it was. From T37, the test site of Claude answers an open from the list in the form of `list-first`, and uses this sample only for a compressed frame whose bytes no compression knows (ticket T19).
   - **The media type.** Closed by T37. `reload-list.response.frames.json` shows a response of the type `application/connect+proto`, and the reader reads its frames: see [How to read an answer stream](#how-to-read-an-answer-stream).

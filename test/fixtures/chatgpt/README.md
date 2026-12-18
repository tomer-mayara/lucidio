# ChatGPT traffic fixtures

These files come from the two traffic samples of the [browser capture plan](../../../docs/tracks/phase1/browser-capture/lucidio-app-browser-capture.md). The samples were taken on 30 November and 1 December 2026, in ChatGPT's Chat mode.

- The structure of each body is real.
- All IDs, tokens, emails and URLs are fake.
- The prompts and the answers are the test text of the samples.
- Fields that the reader does not use have simple values.
- Never add a real body, a HAR file or a real token here.

This file is the reference for the form of ChatGPT's traffic. The plan keeps only the rules that the app follows.

## How to read an answer stream

An answer comes as the HTTP response of the conversation request, with the content type `text/event-stream`. Each event has a `data:` line with JSON, or the text `[DONE]`.

- **New message.** An event with `v.message` adds a message. Its `c` is a counter of the messages in the stream. The reader does not use `c`.
- **Path and op.** The stream uses delta encoding v1. An event with no `p` or no `o` repeats the `p` or the `o` of the event before it.
- **Patch.** An event changes the message that the stream added last. A patch does not name its message. When the op is `patch`, `v` is a list of patches, and each patch names its own `p` and `o`.
- **Text.** The text of a message is its `content.parts`, joined in order with nothing between them, and then each append to `/message/content/parts/0`. After `{"p": "/message/content/parts/0", "o": "append", "v": "…"}`, each `{"v": "…"}` appends more text, because it repeats that path and op. In the samples of 30 November and 1 December, each append named its path. On 2 December 2026, a longer answer sent most of its text in this short form.
- **Answer.** The answer is the assistant message on the `final` channel. The other assistant messages, for example `model_editable_context`, `thoughts` and `reasoning_recap`, are not the answer.
- **Tool call.** An assistant message whose `recipient` is not `all`. The `recipient` is the name of the tool.
- **Tool response.** A message whose author has `role: "tool"`. The author's `name` is the name of the tool. Some tool messages have no text.
- **End.** A complete answer has `{"type": "message_stream_complete"}`, then `[DONE]`. After `[DONE]`, the page aborts the request.
- **Conversation ID.** Many events have `conversation_id`. A new conversation gets its ID here, because its request has none.
- **Token.** The stream has a `resume_conversation_token`. It is a real token in real traffic. Never keep it.

## Files

| Case | Request | Files |
|---|---|---|
| First prompt of a new conversation | `POST https://chatgpt.com/backend-api/f/conversation`, JSON, with no `conversation_id` | `conversation-new-chat.request.json` |
| Next prompt | The same request, with `conversation_id` | `conversation-follow-up.request.json` |
| Complete answer | Its HTTP response | `conversation-complete.response.sse`. The answer "OK2" comes in two patches, on purpose. |
| New answer to the same prompt | The same request, with `action: "variant"` and no message | `conversation-retry.request.json` |
| Stopped answer | The answer stream stops with no `message_stream_complete`. Then `POST https://chatgpt.com/backend-api/stop_conversation`, JSON. | `conversation-stopped.response.sse`, `stop-conversation.request.json` |
| Web search | The conversation request with `system_hints: ["search"]`. The prompt text starts with `@Web search `. | `conversation-web-search.request.json`, `conversation-web-search.response.sse` |
| Account | `GET https://chatgpt.com/backend-api/me`, which the page sends with its sign-in when a chat opens | `me.response.json` |
| Account, no sign-in | The same request without the page's sign-in. `email` is empty. | `me-signed-out.response.json` |
| Stopped answer after a hand-off | The employee stopped a story with the Stop button. The page sent `POST /backend-api/stop_conversation`, with the same body form as `stop-conversation.request.json`. The last stream item sets the status `finished_successfully` and `finish_details` `{"type": "interrupted", "reason": "client_stopped"}`. There is no `message_stream_complete`, and the page unsubscribes. Most of the text comes in the short form. The answer starts with ChatGPT's markup `:::writing{…}`. | `conversation-handoff-stopped.response.sse`, `conversation-handoff-stopped.frames.json` |
| Web search with its results in metadata | The 2 December form of a web search, in the conversation stream. The call to `web.run` and the two tool responses from `web.run` have no text. The first tool response has `metadata.search_model_queries` (`{"type": "search_model_queries", "queries": ["…"]}`). The second has `metadata.search_result_groups`: groups with a `domain` and `entries`, and each entry has `url`, `title`, `snippet`, `attribution`, `pub_date` and `ref_id` (`turn_index`, `ref_type`, `ref_index`). The query strings of the result addresses were removed. | `conversation-web-search-results.response.sse` |
| Code tool calls after a hand-off | The prompt "Summarize this file in one sentence" with an attached CSV file. The answer has two tool calls to `container.exec`, each an assistant message with `content_type: "code"`, and two tool responses from `container.exec` with `content_type: "execution_output"`. The answer has a `sandbox:` link to the file. | `conversation-handoff-code-tool.response.sse`, `conversation-handoff-code-tool.frames.json` |
| Answer after a hand-off | The response of the conversation request of `conversation-new-chat.request.json`, with a `stream_handoff`. Then the frames that the page received on the WebSocket, from the subscribe reply to the unsubscribe reply. Two frames of other kinds are added: a presence reply and a message of the `conversations` topic. | `conversation-handoff.response.sse`, `conversation-handoff.frames.json` |
| Answer with a subagent | The response of the conversation request of `conversation-follow-up.request.json`. The model starts the subagent `/root/story_review`, and the subagent ends before the answer starts. The stream has the start marker and the end marker of the subagent (see "Samples of 2 December 2026"), then the answer and `message_stream_complete`. | `conversation-subagent.response.sse` |
| Answer after a broken stream | The response of the conversation request breaks before its end. Then the page sends `POST https://chatgpt.com/backend-api/f/conversation/resume`, JSON, and gets the rest of the answer in its response. See "An answer after a broken stream". | `conversation-broken.response.sse`, `conversation-resume.request.json`, `conversation-resume.response.sse` |

In the request, the prompt is in `messages[0].content.parts`, and the model is in `model`. The text of the prompt is the parts that are a text, joined in order with nothing between them, as for the text of a message in the stream. A prompt with text only has `content_type: "text"` and one part. A prompt with an image has `content_type: "multimodal_text"`: first an object for each image (`content_type: "image_asset_pointer"`, with `asset_pointer`, `size_bytes`, `width` and `height`), and then the text. The image is also in `messages[0].metadata.attachments`. See `conversation-with-image.request.json`. That fixture does not come from a sample of the owner's account: it has the form that public descriptions of ChatGPT's web page give. The live run (item 11) checks it.

The unit tests of a new conversation use `conversation-complete.response.sse` as its answer. Its message IDs are of the next prompt, not of the new chat. The reader does not link a stream to its prompt by message ID, so this does not change a test result.

In the real web search sample, the stream had 369,089 characters, because each tool result had about 11,000 characters. The tool result in the fixture is short. ChatGPT sent no input for the search, and no ID that links a tool response to its call.

`GET /api/auth/session` also has the account email, but its body has the session's access token. Never read it.

## An attached file

The upload starts when the employee attaches the file, before the employee sends the prompt. ChatGPT has two upload flows, and it selects one for each file. On 4 December 2026, one prompt had a text file in the reservation flow and a CSV file in the create flow. The fixtures come from that sample, with fake IDs and fake names.

**The reservation flow**

| Order | Request | Files |
|---|---|---|
| 1 | `POST https://chatgpt.com/backend-api/files/upload_reservations`, JSON, with no name and no size. The response has the file ID (`reservation_id`) and the `upload_url`. | `files-upload-reservations.request.json`, `files-upload-reservations.response.json` |
| 2 | `PUT` of the file to the `upload_url` of step 1. The response is HTTP 201. | — |
| 3 | `POST https://chatgpt.com/backend-api/files/upload_reservations/<file ID>/claim_and_finish`, JSON, with the name, the size and the media type. The response is a `text/event-stream`, with one JSON object for each line. | `files-claim-and-finish.request.json`, `files-claim-and-finish.response.jsonl` |

**The create flow**

| Order | Request | Files |
|---|---|---|
| 1 | `POST https://chatgpt.com/backend-api/files`, JSON, with the name, the size and the media type. The response has the `file_id` and the `upload_url`. | `files-create.request.json`, `files-create.response.json` |
| 2 | `PUT` of the file to the `upload_url` of step 1 | `expenses.csv` (2048 bytes) |
| 3 | `POST https://chatgpt.com/backend-api/files/process_upload_stream`, JSON, with the file ID, the name and the media type, but no size. The response is a `text/event-stream`. It is not a prompt. | `process-upload-stream.request.json` |

**Then** the conversation request names the files in `messages[0].metadata.attachments`, in the order of the composer. Each file has `id` (the file ID), `name`, `size`, `mime_type`, `library_file_id` and `source`. The `name` is the name in the employee's file library. It can be different from the name in the upload requests. On 4 December 2026, ChatGPT added `(1)` to two names, for example `expenses(1).csv`, because the library already had files with these names from an earlier sample. See `conversation-with-attachment.request.json` and `conversation-with-two-attachments.request.json`.

- **The upload address.** The `upload_url` is on a storage host such as `sdmntprcentralus.oaiusercontent.com`. Its path is `/files/<the digits of the file ID, as a UUID>/raw`, and it has a signed query. Match the `PUT` to it by origin and path, and never keep the query.
- **The media type.** The create request has the `mime_type`, and also the `client_resolved_mime_type` and its `mime_resolution_source` (`filename_extension` in the sample). A browser can give no type for a file, for example for some `.md` or `.yaml` files. The sample has no request with an empty `mime_type`. The reader uses the `client_resolved_mime_type` when the `mime_type` is empty or absent.
- **The file ID** has the form `file_` and 32 hexadecimal digits. Example: `file_00000000000040008000000000000001` has the path `/files/00000000-0000-4000-8000-000000000001/raw`.
- **Other requests to the upload address.** Before each `PUT`, the browser sends a CORS `OPTIONS` request to the same address.
- **The order is not fixed.** In the sample, a reservation came 3 and 6 seconds before its `PUT`. The `PUT` of one file came between the request and the response of `POST /backend-api/files` for the other file.
- **Step 3 is aborted.** The page aborted the responses of step 3 (`net::ERR_ABORTED`) after they started.
- **A removed file is uploaded.** The employee attached a file and then removed it. Its reservation, its `PUT` and its claim still occurred, and no prompt named it. Its claim had `metadata.library_file_info`, with the thread ID and a message ID.
- **A large file.** The request of `POST /backend-api/files` says `supports_direct_azure_multipart: true`. A large file can thus use more than one `PUT` to the same path. The samples had only small files.
- **After the prompt,** the page gets the file again to show it: `GET /backend-api/files/<file ID>/simple`, `GET /backend-api/files/download/<file ID>` and `GET /backend-api/estuary/content`. The reader does not read these requests.
- **The model reads the file with a tool.** In the sample, the answer had three tool responses from `api_tool`. One had the text of the file (6,636 characters). The event log records it as a tool-response line, as it records each tool response.

## The answer hand-off

On 2 December 2026, a live check with the model `gpt-6-pro` showed a new form. The answer no longer comes in the response of `POST /backend-api/f/conversation`.

1. The conversation stream has the delta encoding, the `resume_conversation_token` event, and then a `stream_handoff` event, and `[DONE]`. The hand-off has the `conversation_id`, a `turn_exchange_id`, and two `options`: `{"type": "subscribe_ws_topic", "topic_id": "conversation-turn-<turn ID>"}` and `{"type": "resume_sse_endpoint", "topic_id": …}`.
2. The page has a WebSocket open to `wss://ws.chatgpt.com/…/ws/user/<user ID>`. It sends `[{"command": {"type": "subscribe", "topic_id": "conversation-turn-<turn ID>", "offset": "0"}, "id": 6}]`.
3. The reply to the subscribe command has `catchups`: the stream items that came before the subscription. Then each frame is a JSON array of messages: `{"type": "message", "topic_id": …, "payload": {"type": "conversation-turn-stream", "payload": {"type": "stream-item", "conversation_id": …, "turn_id": …, "encoded_item": "event: delta\ndata: {…}\n\n", "stream_item_id": …}}, "offset": …}`.
4. Each `encoded_item` is a piece of the answer stream, in the form that this README describes above: the new messages, the appends with their path, `message_stream_complete` and `[DONE]`. A last message has `"type": "done"` in the place of the stream item.
5. The socket also carries other topics, for example `conversations` and presence messages. The frames that the page sends can carry its sign-in. Read only the frames that the page receives for the topic of the hand-off.

The page did not use `resume_sse_endpoint` in the live check. After a stream that broke with no hand-off, the page asks for the rest of the answer at `POST /backend-api/f/conversation/resume` (see "An answer after a broken stream"). The samples do not show if `resume_sse_endpoint` names this address, or if the page uses this address after a hand-off. The hand-off fixtures come from the live check, with fake IDs, and with simple values for `plan_type`, `region` and the request IDs. The frames file keeps each frame as JSON. The page gets each frame as text.

## Samples of 2 December 2026

- **Both forms are in use.** On the same account and day, three prompts got their answer after a hand-off, and a web search got it in the conversation stream. The web search stream had the same form as `conversation-web-search.response.sse`, and also a `url_moderation` event.
- **Subagents.** The model can start a subagent, for example `/root/story_review`. The turn's stream has three hidden messages for it, on the `commentary` channel, with `is_visually_hidden_from_conversation: true`:
  - `SubAgentActivityThreadItem.started` and `SubAgentActivityThreadItem.completed`. Their `metadata.codex_sub_agent_activity` has `agentPath`, `agentThreadId`, the `id` of the call and `kind`.
  - `CollabAgentToolCallThreadItem.wait`. Its `metadata.codex_collab_agent_tool_call` has `tool: "wait"`, `status`, `senderThreadId` and `prompt: null`.
  - When the employee opens the subagent in the page, the page sends `GET /backend-api/flora/subagent/thread/turns?conversationId=<conversation>&threadId=<agentThreadId>&limit=1` (sample of 4 December 2026). The response has one turn with `status`, `startedAt`, `completedAt`, `durationMs` and `itemsView: "summary"`, and one item: the final answer (`type: "agentMessage"`, `phase: "final_answer"`, `text`). See `subagent-thread-turns.response.json`.
  - The `id` of the `completed` marker is `subagent-completed-` and the `id` of the turn in that response.
  - ChatGPT refuses the request with only the cookies (HTTP 401). The page also sends an `authorization` header with a Bearer token, and `oai-*` headers.
  - With `itemsView=full`, the response is the same, with `itemsView: "summary"`. The browser never gets the task of the subagent or its steps. The app requests the final response itself (plan, rule 18).
  - One turn can start more than one subagent at the same time. On 4 December 2026, the start markers of two subagents came first, and then their end markers.
- **Citation markers.** A citation in the text is `\ue200cite\ue202turn…search12\ue201`: private-use characters around the word `cite` and a reference. The page shows a link.
- **The reservation upload flow.** These samples had only the reservation flow. The sample of 4 December 2026 showed that the create flow (`POST /backend-api/files`) is also in use (see "An attached file"). The response of `claim_and_finish` came in full, with one JSON object for each line: `file.processing.started`, `file.processing.file_ready` and `file.processing.completed`.

## An answer after a broken stream

On 18 December 2026, the owner made two traffic recordings (step G2b of the plan of more AI products). In each one, the owner turned Wi-Fi off during a long answer. The stream of the answer broke, and the page asked for the rest of the answer at `POST https://chatgpt.com/backend-api/f/conversation/resume`. In the two recordings, the answer came in the response of the conversation request, with no hand-off. The three samples come from one break of the second recording, with fake IDs and a short invented text.

**The stream that broke** (`conversation-broken.response.sse`). The response of the conversation request has the status 200 and `text/event-stream`. It stops with the browser error `net::ERR_NETWORK_CHANGED`. The sample has the 18 events that the page got: the delta encoding, the `resume_conversation_token` event, the user message, a `model_editable_context` message, two `thoughts` messages, the answer message on the `final` channel, the markers, a `title_generation` event, and the first parts of the text. It has no `message_stream_complete`, no `stream_handoff` and no `[DONE]`. The last event is complete: the break came between two events.

- In the second recording, the stream broke about 7 seconds after the request. The prompt started a new conversation. The user message came as a `delta` event with `"o": "add"`, and not as an `input_message` event.
- In the first recording, the stream broke about 4 seconds after the request. The prompt was the second prompt of a conversation. The user message came as an `input_message` event.

**The request of the resume** (`conversation-resume.request.json`). A JSON body with two fields:

- `conversation_id`: the conversation of the answer. For a new conversation, the page takes it from the stream, because the conversation request has none.
- `offset`: the count of the events that the page got in the stream that broke. The count includes the `delta_encoding` event and each event with no `event:` line. In the two recordings, the offset is the count of the events of the stream that broke.

The request does not name the message, the turn, or the token of the `resume_conversation_token` event. Each try of the page sends the same body.

**The response of the resume** (`conversation-resume.response.sse`). The status is 200, and the content type is `text/event-stream`. It has only the rest of the answer, from the offset. It has no `delta_encoding` event and no `resume_conversation_token` event, and it does not add the messages again.

- **The text.** The first events are appends in the short form `{"v": "…"}`. They repeat the path and the op of the last event before the break (`/message/content/parts/0`, `append`). Thus they add text to the message that the stream that broke added last. To read a resume, the reader needs the state of the stream that broke: the last message, the last path and the last op.
- **The title again.** The response has the `title_generation` event of the stream that broke again, with the same title. In the recording, it came after 23 appends.
- **The end.** A `patch` event with the last append, `/message/status` `finished_successfully` and `/message/end_turn` `true`. Then the marker `last_token` with the ID of the answer message, `server_ste_metadata`, `message_stream_complete`, `conversation_detail_metadata` and `[DONE]`. After `[DONE]`, the page aborts the request (`net::ERR_ABORTED`), as after a complete answer.
- **The IDs.** Each `conversation_id` in the response is the conversation of the stream that broke. The `turn_exchange_id` of `server_ste_metadata` is the turn of the stream that broke, and its `message_id` is the user message.
- **The size.** In the second recording, the response had 504 events, and it was open for about 110 seconds. The sample is short.

**The tries, in the second recording.** The page sent six requests to the resume address. The first five failed at once with `net::ERR_INTERNET_DISCONNECTED` and got no status: at about 0.4, 1.0, 1.7, 3.1 and 4.4 seconds after the break. The sixth request went about 5 seconds after the break, and its status came about 3 seconds later. Its response ended the answer. The WebSocket carried no part of the answer.

**After the resume, in the second recording.** About 1 second before the end of the resume, the page sent `GET /backend-api/conversations/<id>` for the same conversation, with `POST /backend-api/f/conversation/prepare` and `POST /backend-api/codex-app-server/prediction`. After `[DONE]`, the WebSocket had two frames of the `conversations` topic for that conversation: `conversation-created` (`conversation_id`), and `conversation-turn-complete` (`conversation_id` and `current_message_id`). Then the page sent `GET /backend-api/conversations` two times, `GET /backend-api/conversations/<id>`, `GET /backend-api/pins/content` and `POST /backend-api/conversation/init`. Each response had the status 200. The page did not ask for the status of the stream.

**When each try fails, in the first recording.** The network came back only about 61 seconds after the break.

1. The page sent 12 requests to the resume address, from about 0.4 to about 28 seconds after the break. Each wait was longer than the one before. Each request failed at once with `net::ERR_INTERNET_DISCONNECTED`.
2. Then, about every 10 seconds, the page asked for `GET /backend-api/conversation/<id>/stream_status`, `GET /backend-api/conversations/<id>` and `GET /backend-api/conversation/<id>`. These requests failed until the network came back.
3. After the network came back, the page sent no request to the resume address. About every 11 seconds, it asked for `GET /backend-api/conversation/<id>/stream_status` and `GET /backend-api/conversations/<id>`, with the status 200.
4. About 130 seconds after the break, a frame of the `conversations` topic had the type `conversation-turn-complete` for that conversation. The page then loaded the conversation again, asked for the status of the stream one more time, and stopped these requests. The body of that load was about two times as large as before.

Thus, when each try fails, the rest of the answer comes only in a load of the conversation, with no stream. The WebSocket carried no part of the answer. No sample has the body of `stream_status` or of a load of a conversation: the worker of the samples did not read them.

**What the recordings do not show.**

- A resume that breaks again, or that hands the answer off.
- If the page uses the resume address after a hand-off, when the WebSocket breaks.
- A try that gets an error status, for example 404 or 410.
- A break inside an event. In the two recordings, the last event before the break was complete.
- A resume that adds a new message after the break, for example a tool call.
- Why the response of the resume has the `title_generation` event again.
- The bodies of `stream_status` and of a load of a conversation.

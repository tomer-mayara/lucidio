# ChatGPT traffic fixtures

These files come from the two traffic samples of the [browser capture plan](../../../docs/tracks/browser-capture/lucidio-app-browser-capture.md). The samples were taken on 30 November and 1 December 2026, in ChatGPT's Chat mode.

- The structure of each body is real.
- All IDs, tokens, emails and URLs are fake.
- The prompts and the answers are the test text of the samples.
- Fields that the reader does not use have simple values.
- Never add a real body, a HAR file or a real token here.

This file is the reference for the form of ChatGPT's traffic. The plan keeps only the rules that the app follows.

## How to read an answer stream

An answer comes as the HTTP response of the conversation request, with the content type `text/event-stream`. Each event has a `data:` line with JSON, or the text `[DONE]`.

- **New message.** An event with `v.message` adds a message. Its `c` is a counter of the messages in the stream. The reader does not use `c`.
- **Patch.** An event with `p` and `o`, or with a list in `v`, changes the message that the stream added last. A patch does not name its message.
- **Text.** The text of a message is its `content.parts`, joined in order with nothing between them, and then each patch with `"o": "append"` on `/message/content/parts/0`. In the samples, each append named its path, also in an answer of 600 lines. Older ChatGPT streams also had a short form, `{"v": "text"}`, with no path. The reader ignores it. The live run (item 11) checks that each response line has the full text that the page shows.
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
| Answer after a hand-off | The response of the conversation request of `conversation-new-chat.request.json`, with a `stream_handoff`. Then the frames that the page received on the WebSocket, from the subscribe reply to the unsubscribe reply. Two frames of other kinds are added: a presence reply and a message of the `conversations` topic. | `conversation-handoff.response.sse`, `conversation-handoff.frames.json` |

In the request, the prompt is in `messages[0].content.parts[0]`, and the model is in `model`.

The unit tests of a new conversation use `conversation-complete.response.sse` as its answer. Its message IDs are of the next prompt, not of the new chat. The reader does not link a stream to its prompt by message ID, so this does not change a test result.

In the real web search sample, the stream had 369,089 characters, because each tool result had about 11,000 characters. The tool result in the fixture is short. ChatGPT sent no input for the search, and no ID that links a tool response to its call.

`GET /api/auth/session` also has the account email, but its body has the session's access token. Never read it.

## An attached file

The upload starts when the employee attaches the file, before the employee sends the prompt.

| Order | Request | Files |
|---|---|---|
| 1 | `POST https://chatgpt.com/backend-api/files`, JSON, with the name, the size and the media type | `files-create.request.json`, `files-create.response.json` |
| 2 | `PUT` of the file to the `upload_url` of step 1, on a storage host such as `sdmntprcentralus.oaiusercontent.com` | `expenses.csv` (2048 bytes) |
| 3 | `POST https://chatgpt.com/backend-api/files/process_upload_stream`, JSON, with a streamed HTTP response. It is not a prompt. | `process-upload-stream.request.json` |
| 4 | The conversation request names the file in `messages[0].metadata.attachments` | `conversation-with-attachment.request.json` |

- The response of step 1 has the `file_id` and the `upload_url`. The `upload_url` has a signed query. Match the `PUT` to it by origin and path, and never keep the query.
- The request of step 1 says `supports_direct_azure_multipart: true`. A large file can thus use more than one `PUT` to the same path. The sample had only a 2 KB file.

## The answer hand-off

On 2 December 2026, a live check with the model `gpt-6-pro` showed a new form. The answer no longer comes in the response of `POST /backend-api/f/conversation`.

1. The conversation stream has the delta encoding, the `resume_conversation_token` event, and then a `stream_handoff` event, and `[DONE]`. The hand-off has the `conversation_id`, a `turn_exchange_id`, and two `options`: `{"type": "subscribe_ws_topic", "topic_id": "conversation-turn-<turn ID>"}` and `{"type": "resume_sse_endpoint", "topic_id": …}`.
2. The page has a WebSocket open to `wss://ws.chatgpt.com/…/ws/user/<user ID>`. It sends `[{"command": {"type": "subscribe", "topic_id": "conversation-turn-<turn ID>", "offset": "0"}, "id": 6}]`.
3. The reply to the subscribe command has `catchups`: the stream items that came before the subscription. Then each frame is a JSON array of messages: `{"type": "message", "topic_id": …, "payload": {"type": "conversation-turn-stream", "payload": {"type": "stream-item", "conversation_id": …, "turn_id": …, "encoded_item": "event: delta\ndata: {…}\n\n", "stream_item_id": …}}, "offset": …}`.
4. Each `encoded_item` is a piece of the answer stream, in the form that this README describes above: the new messages, the appends with their path, `message_stream_complete` and `[DONE]`. A last message has `"type": "done"` in the place of the stream item.
5. The socket also carries other topics, for example `conversations` and presence messages. The frames that the page sends can carry its sign-in. Read only the frames that the page receives for the topic of the hand-off.

The page did not use `resume_sse_endpoint` in the live check. The hand-off fixtures come from the live check, with fake IDs, and with simple values for `plan_type`, `region` and the request IDs. The frames file keeps each frame as JSON. The page gets each frame as text.


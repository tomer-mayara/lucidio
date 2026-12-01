# ChatGPT traffic fixtures

These files come from the traffic samples of items 0 and 0b in the [browser capture plan](../../../docs/tracks/browser-capture/lucidio-app-browser-capture.md). The samples were taken on 30 November and 1 December 2026, in ChatGPT's Chat mode.

- The structure of each body is real.
- All IDs, tokens and URLs are fake.
- The prompts and the answers are the test text of the sample.
- Fields that the reader does not use have simple values.
- Never add a real body, a HAR file or a real token here.

## A prompt

| Order | Request | Files |
|---|---|---|
| 1 | `POST https://chatgpt.com/backend-api/f/conversation`, JSON | `conversation-new-chat.request.json` (first prompt, no `conversation_id`), `conversation-follow-up.request.json`, `conversation-with-attachment.request.json`, `conversation-retry.request.json` (`action: "variant"`, no new message) |
| 2 | Its response, `text/event-stream` | `conversation-complete.response.sse`, `conversation-stopped.response.sse` |

- The prompt is in `messages[0].content.parts[0]`. The model is in `model`.
- A new chat has no `conversation_id` in the request. The response events give it.
- The answer is the assistant message on the `final` channel. Its text is the text of each operation with `"p": "/message/content/parts/0"` and `"o": "append"`, in order. An operation can be at the top of an event, or in its `v` list. In `conversation-complete.response.sse`, the answer "OK2" comes in two parts on purpose.
- A complete answer has `{"type": "message_stream_complete"}`, then `[DONE]`.
- After `[DONE]`, the page aborts the request. Thus the browser reports a cancelled request for each answer, also a complete one.
- The response also has a `resume_conversation_token`. It is a real token in real traffic. Never keep it.

## A stopped answer

| Order | Request | Files |
|---|---|---|
| 1 | `POST https://chatgpt.com/backend-api/f/conversation` | Any conversation request |
| 2 | Its response, which stops before the end | `conversation-stopped.response.sse`: no `message_stream_complete`, no `[DONE]` |
| 3 | `POST https://chatgpt.com/backend-api/stop_conversation`, JSON | `stop-conversation.request.json` |

## An attached file

The upload starts when the employee attaches the file, before the employee sends the prompt.

| Order | Request | Files |
|---|---|---|
| 1 | `POST https://chatgpt.com/backend-api/files`, JSON | `files-create.request.json`, `files-create.response.json` |
| 2 | `PUT` to the `upload_url` of step 1, on a storage host such as `sdmntprcentralus.oaiusercontent.com`. The body is the file. | `expenses.csv` (2048 bytes) |
| 3 | `POST https://chatgpt.com/backend-api/files/process_upload_stream`, JSON, with a `text/event-stream` response | `process-upload-stream.request.json` |
| 4 | The conversation request names the file in `messages[0].metadata.attachments` | `conversation-with-attachment.request.json` |

- The `upload_url` has a signed query. The real path was not sampled. Match the `PUT` URL to `upload_url` by origin and path, and never keep the query.
- The request in step 1 says `supports_direct_azure_multipart: true`. A large file can thus use more than one `PUT`. The sample had only a 2 KB file.
- `expenses.csv` is test data. Its SHA-256 is `5edd57c75eb0ff25f1dca8b54eca5a0005463dd1fa6ac46e7a04b985c07fab55`.

## The account

| Request | Files |
|---|---|
| `GET https://chatgpt.com/backend-api/me`, JSON. The page sends it with its sign-in when a chat opens. | `me.response.json` |
| The same request without the page's sign-in | `me-signed-out.response.json` |

- The account email is in `email`. Keep only `email`.
- Without the sign-in, `email` is empty. An empty email means that the user is not known.
- `GET /api/auth/session` also has the email, but its body has the session's access token. Never read it.

## A web search

| Order | Request | Files |
|---|---|---|
| 1 | `POST https://chatgpt.com/backend-api/f/conversation`, with `system_hints: ["search"]` | `conversation-web-search.request.json` |
| 2 | Its response, `text/event-stream` | `conversation-web-search.response.sse` |

- When the employee turns on web search, the prompt text starts with `@Web search `.
- A tool call is an assistant message whose `recipient` is not `all`. The `recipient` is the name of the tool, here `web.run`. ChatGPT sends no input for web search: the text of the call is empty.
- A tool response is a message whose author has `role: "tool"`. The author's `name` is the name of the tool. Some tool messages are empty. ChatGPT gives no ID that links a response to its call.
- The answer is the assistant message on the `final` channel.
- The stream also has assistant messages that are not the answer: `model_editable_context`, `thoughts` and `reasoning_recap`. Do not read them as the answer. Their contents in this file are simplified.
- In the real sample, the stream had 369,089 characters, because each tool result had about 11,000 characters. The tool result in this file is short.

import assert from "node:assert/strict";
import { test } from "node:test";
import { EventStreamParser } from "../../src/lucidio-app/capture/event-stream-parser.ts";
import { ChatGptAnswerStream } from "../../src/lucidio-app/capture/chatgpt/chatgpt-answer-stream.ts";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { ChatGptStreamEvents } from "../fixtures/chatgpt/chatgpt-stream-events.ts";
import { ChatGptSubagentMarkers } from "../fixtures/chatgpt/chatgpt-subagent-markers.ts";

const { data, delta } = ChatGptStreamEvents;
/** The topic of the hand-off in conversation-handoff-stopped.response.sse. */
const stoppedTopic = "conversation-turn-33333333-3333-4333-8333-333333333302";

/** Gives the events of a stream to a new answer stream. */
function read(stream: string): ChatGptAnswerStream {
  const answer = new ChatGptAnswerStream();
  for (const event of new EventStreamParser().push(stream)) answer.apply(event);
  return answer;
}

/** The event that adds the answer: an assistant message on the final channel, with no text yet. */
const addAnswer = delta({
  p: "",
  o: "add",
  v: { message: { author: { role: "assistant" }, channel: "final", content: { content_type: "text", parts: [""] } } },
});

/** The encoded items of the stream items of a topic, in the order of the frames, with the catch-ups first. */
function topicItems(frames: readonly string[], topic: string): string {
  const items: string[] = [];
  for (const frame of frames) {
    for (const message of JSON.parse(frame) as { type: string; topic_id?: string; reply?: { catchups?: unknown[] }; payload?: unknown }[]) {
      const messages = message.type === "reply" ? (message.reply?.catchups ?? []) : [message];
      for (const item of messages as { topic_id?: string; payload?: { payload?: { type?: string; encoded_item?: string } } }[]) {
        const streamItem = item.payload?.payload;
        if (item.topic_id === topic && streamItem?.type === "stream-item") items.push(streamItem.encoded_item ?? "");
      }
    }
  }
  return items.join("");
}

test("an event with no path and no op repeats the path and the op of the event before it", () => {
  const answer = read(
    addAnswer + delta({ p: "/message/content/parts/0", o: "append", v: "Zw" }) + delta({ v: "ölf" }) + delta({ v: " €" }),
  );

  assert.equal(answer.answerText, "Zwölf €");
});

test("the short form after an append to another path does not change the answer", () => {
  const answer = read(
    addAnswer +
      delta({ p: "/message/content/parts/0", o: "append", v: "A" }) +
      delta({ p: "/message/content/thoughts", o: "append", v: [{ summary: "Thinking" }] }) +
      delta({ v: "not the answer" }) +
      delta({ o: "patch", v: [{ p: "/message/content/parts/0", o: "append", v: "B" }] }) +
      delta({ v: [{ p: "/message/content/parts/0", o: "append", v: "C" }] }),
  );

  assert.equal(answer.answerText, "ABC");
});

test("reads all of an answer that ChatGPT sent in the short form, after a hand-off", () => {
  const stream =
    ChatGptFixtures.text("conversation-handoff-stopped.response.sse") +
    topicItems(ChatGptFixtures.frames("conversation-handoff-stopped.frames.json"), stoppedTopic);

  const answer = read(stream);

  const text = answer.answerText ?? "";
  assert.ok(text.startsWith(':::writing{variant="standard" id="71382" title="The Last Watch"}\nOn his last evening'), text.slice(0, 80));
  assert.ok(text.includes("Inside, six ducklings shifted beneath a tea towel."), "The answer has no text of the middle short-form events");
  assert.ok(text.endsWith("Arthur identified"), text.slice(-40));
  assert.equal(answer.complete, false);
});

test("marks the answer as interrupted when a patch appends finish_details of the type interrupted to its metadata", () => {
  const stream =
    ChatGptFixtures.text("conversation-handoff-stopped.response.sse") +
    topicItems(ChatGptFixtures.frames("conversation-handoff-stopped.frames.json"), stoppedTopic);
  // The last item of the topic sets the status and appends {"finish_details": {"type": "interrupted", ...}}.
  const lastItem = stream.lastIndexOf("event: delta\n");

  const beforeLastItem = read(stream.slice(0, lastItem));
  const answer = read(stream);

  assert.equal(beforeLastItem.interrupted, false);
  assert.equal(answer.interrupted, true);
  assert.equal(answer.complete, false);
});

test("reads the start and the end markers of a subagent after a hand-off, in their order", () => {
  const stream =
    ChatGptFixtures.text("conversation-handoff-stopped.response.sse") +
    topicItems(ChatGptFixtures.frames("conversation-handoff-stopped.frames.json"), stoppedTopic);

  const answer = read(stream);

  const subagent = { agentPath: "/root/story_review", agentThreadId: "44444444-4444-4444-8444-000000000133" };
  assert.deepEqual(
    answer.subagentMarkers.map(({ kind, subagent: named }) => ({ kind, ...named })),
    [
      { kind: "started", ...subagent },
      { kind: "completed", ...subagent },
    ],
  );
});

/** The event that adds this message to a stream. */
const addMessage = (message: object) => delta({ p: "", o: "add", v: { message } });

test("the other thread items, for example CollabAgentToolCallThreadItem.started, .completed and .wait, and a message that is not from the assistant are not subagent markers, and a marker whose codex_sub_agent_activity the app cannot read names no subagent", () => {
  const { message } = ChatGptSubagentMarkers;
  const started = message("started", "/root/opening", "thread-1");
  const activity = { agentPath: "/root/opening", agentThreadId: "thread-1", kind: "started" };
  const withActivity = (fields: object) => ({ ...started, metadata: { codex_sub_agent_activity: { ...activity, ...fields } } });
  const others = [
    { ...started, recipient: "CollabAgentToolCallThreadItem.wait", metadata: { codex_collab_agent_tool_call: { tool: "wait", status: "completed", prompt: null } } },
    { ...started, recipient: "CollabAgentToolCallThreadItem.wait" },
    // These have the metadata of a marker that the app can read, but another type of thread item.
    { ...started, recipient: "CollabAgentToolCallThreadItem.started" },
    { ...message("completed", "/root/opening", "thread-1"), recipient: "CollabAgentToolCallThreadItem.completed" },
    { ...started, author: { role: "tool", name: "subagent" } },
    { ...started, author: { role: "user" } },
  ];
  // Seven start markers and one end marker that the app cannot read.
  const unreadable = [
    withActivity({ agentPath: undefined }),
    withActivity({ agentThreadId: "" }),
    withActivity({ agentThreadId: 7 }),
    withActivity({ kind: "completed" }),
    withActivity({ kind: "wait" }),
    { ...started, metadata: {} },
    { ...started, metadata: { codex_sub_agent_activity: "started" } },
    { ...message("completed", "/root/opening", "thread-1"), metadata: { codex_sub_agent_activity: activity } },
  ];

  const answer = read([...others, ...unreadable, started].map(addMessage).join(""));

  assert.deepEqual(
    answer.subagentMarkers.map(({ kind, subagent }) => ({ kind, ...subagent })),
    [...Array.from({ length: 7 }, () => ({ kind: "started" })), { kind: "completed" }, { kind: "started", agentPath: "/root/opening", agentThreadId: "thread-1" }],
  );
});

test("the stream reads a subagent marker only in the message that the event adds: a later append to the metadata of the message does not change the marker", () => {
  const { message } = ChatGptSubagentMarkers;
  const appendActivity = (kind: string) => delta({ p: "/message/metadata", o: "append", v: { codex_sub_agent_activity: { agentPath: "/root/other", agentThreadId: "thread-2", kind } } });

  const answer = read(
    addMessage({ ...message("started", "/root/opening", "thread-1"), metadata: {} }) +
      appendActivity("started") +
      addMessage(message("completed", "/root/opening", "thread-1")) +
      appendActivity("completed"),
  );

  assert.deepEqual(
    answer.subagentMarkers.map(({ kind, subagent }) => ({ kind, ...subagent })),
    [{ kind: "started" }, { kind: "completed", agentPath: "/root/opening", agentThreadId: "thread-1" }],
  );
});

test("finish_details of the type stop, or on a message that is not the answer, does not mark the answer as interrupted", () => {
  const interrupted = { finish_details: { type: "interrupted", reason: "client_stopped" }, is_complete: true };
  const thoughts = delta({ o: "add", v: { message: { author: { role: "assistant" }, channel: null, content: { content_type: "thoughts", thoughts: [] } } } });

  const complete = read(ChatGptFixtures.text("conversation-complete.response.sse"));
  const otherMessage = read(addAnswer + thoughts + delta({ p: "", o: "patch", v: [{ p: "/message/metadata", o: "append", v: interrupted }] }));

  assert.equal(complete.interrupted, false);
  assert.equal(complete.complete, true);
  assert.equal(otherMessage.interrupted, false);
});

test("a delta encoding other than v1 makes the stream unreadable: after it, the stream reads only the conversation ID", () => {
  const conversationId = "11111111-1111-4111-8111-111111111111";
  const rest = data({ type: "resume_conversation_token", conversation_id: conversationId }) + addAnswer + data({ type: "message_stream_complete" });

  // The data of the event delta_encoding must be the JSON text "v1".
  for (const encoding of ['"v2"', '""', "v1", '{"v":1}']) {
    const answer = read(`event: delta_encoding\ndata: ${encoding}\n\n${rest}`);
    assert.equal(answer.problem, "The answer stream uses a delta encoding other than v1.", encoding);
    assert.deepEqual([answer.conversationId, answer.answerText, answer.complete, answer.hasContent], [conversationId, undefined, false, false], encoding);
  }
  for (const readable of [`event: delta_encoding\ndata: "v1"\n\n${rest}`, rest]) {
    const other = read(readable);
    assert.deepEqual([other.problem, other.answerText, other.complete, other.hasContent], [undefined, "", true, true]);
  }
});

test("only the event delta_encoding names the delta encoding: another event whose data is a JSON text, for example a keep-alive, does not stop the reading of the answer", () => {
  const appendText = delta({ p: "/message/content/parts/0", o: "append", v: "OK" });

  for (const event of ['event: ping\ndata: "ping"\n\n', 'data: "v2"\n\n', 'event: delta\ndata: "v2"\n\n']) {
    const answer = read(addAnswer + event + appendText + data({ type: "message_stream_complete" }));
    assert.deepEqual([answer.problem, answer.answerText, answer.complete], [undefined, "OK", true], event);
  }
});

test("a first stream_handoff with no subscribe_ws_topic option that has a topic_id makes the stream unreadable", () => {
  const topic = "conversation-turn-33333333-3333-4333-8333-333333333301";
  const handoff = (options: readonly object[] | undefined) => data({ type: "stream_handoff", ...(options === undefined ? {} : { options }) });
  const subscribe = { type: "subscribe_ws_topic", topic_id: topic };
  const unreadable = [handoff(undefined), handoff([{ type: "resume_sse_endpoint", topic_id: topic }]), handoff([{ type: "subscribe_ws_topic" }]), handoff([{ type: "subscribe_ws_topic", topic_id: "" }])];

  for (const event of unreadable) {
    const answer = read(event + handoff([subscribe]) + addAnswer);
    assert.deepEqual([answer.problem, answer.handoffTopic, answer.answerText], ["The stream_handoff has no subscribe_ws_topic option with a topic_id.", undefined, undefined], event);
  }
  const readable = read(handoff([subscribe]) + handoff(undefined) + addAnswer);
  assert.deepEqual([readable.problem, readable.handoffTopic, readable.answerText], [undefined, topic, ""]);
});

test("the stream keeps the first reason why the reader cannot read it", () => {
  const answer = new ChatGptAnswerStream();

  answer.cannotRead("The response is not an event stream.");
  answer.apply({ name: "delta_encoding", data: '"v2"' });
  answer.cannotRead("The request got a redirect.");

  assert.equal(answer.problem, "The response is not an event stream.");
});

test("the stream has content when it has an answer message, a tool message or a subagent marker, also one that the app cannot read, and not when it has only a scratch pad or another thread item", () => {
  const note = addMessage({ author: { role: "assistant" }, recipient: "all", channel: "commentary", content: { content_type: "text", parts: ["I'll check."] } });
  const call = addMessage({ author: { role: "assistant" }, recipient: "web.run", content: { content_type: "text", parts: ["weather Paris"] } });
  const marker = ChatGptSubagentMarkers.event("started", "/root/review", "thread-1");
  const started = ChatGptSubagentMarkers.message("started", "/root/review", "thread-1");
  // A marker that gives a gap line is content. The other thread items give no line.
  const unreadableMarker = addMessage({ ...started, metadata: {} });
  const wait = addMessage({ ...started, recipient: "CollabAgentToolCallThreadItem.wait" });
  const otherItem = addMessage({ ...started, recipient: "CollabAgentToolCallThreadItem.started", metadata: {} });

  assert.deepEqual(
    ["", note, addAnswer, call, marker, unreadableMarker, wait, otherItem].map((stream) => read(stream).hasContent),
    [false, false, true, true, true, true, false, false],
  );
});

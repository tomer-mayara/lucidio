import assert from "node:assert/strict";
import { test } from "node:test";
import { EventStreamParser } from "../../src/lucidio-app/capture/event-stream-parser.ts";
import { ChatGptAnswerStream } from "../../src/lucidio-app/capture/chatgpt/chatgpt-answer-stream.ts";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { ChatGptStreamEvents } from "../fixtures/chatgpt/chatgpt-stream-events.ts";
import { ChatGptSubagentMarkers } from "../fixtures/chatgpt/chatgpt-subagent-markers.ts";

const { delta } = ChatGptStreamEvents;
/** The topic of the hand-off in conversation-handoff-stopped.response.sse. */
const stoppedTopic = "conversation-turn-33333333-3333-4333-8333-333333333302";

/** Gives the events of a stream to a new answer stream. */
function read(stream: string): ChatGptAnswerStream {
  const answer = new ChatGptAnswerStream();
  for (const data of new EventStreamParser().push(stream)) answer.apply(data);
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
    answer.subagentMarkers.map(({ kind, agentPath, agentThreadId }) => ({ kind, agentPath, agentThreadId })),
    [
      { kind: "started", ...subagent },
      { kind: "completed", ...subagent },
    ],
  );
});

test("a wait marker, a marker with no agentPath or agentThreadId, a kind that is not the kind of the recipient, and a marker that is not from the assistant are not subagent markers", () => {
  const { message } = ChatGptSubagentMarkers;
  const started = message("started", "/root/opening", "thread-1");
  const activity = { agentPath: "/root/opening", agentThreadId: "thread-1", kind: "started" };
  const withActivity = (fields: object) => ({ ...started, metadata: { codex_sub_agent_activity: { ...activity, ...fields } } });
  const others = [
    { ...started, recipient: "CollabAgentToolCallThreadItem.wait", metadata: { codex_collab_agent_tool_call: { tool: "wait", status: "completed", prompt: null } } },
    withActivity({ agentPath: undefined }),
    withActivity({ agentThreadId: "" }),
    withActivity({ kind: "completed" }),
    withActivity({ kind: "wait" }),
    { ...started, author: { role: "tool", name: "subagent" } },
    { ...started, metadata: {} },
  ];

  const answer = read([...others, started].map((fields) => delta({ p: "", o: "add", v: { message: fields } })).join(""));

  assert.deepEqual(
    answer.subagentMarkers.map(({ kind, agentPath, agentThreadId }) => [kind, agentPath, agentThreadId]),
    [["started", "/root/opening", "thread-1"]],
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

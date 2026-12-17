import assert from "node:assert/strict";
import type { CaptureStop } from "../../src/lucidio-app/capture/network-event.ts";
import { ChatGptFixtures } from "./chatgpt/chatgpt-fixtures.ts";
import { ChatGptStreamEvents } from "./chatgpt/chatgpt-stream-events.ts";
import { ChatGptReaderHarness } from "./chatgpt-reader-harness.ts";
import { LostBodyMessages } from "./lost-body-messages.ts";
import { ChatBackend } from "./test-site/chat-backend.ts";

const { product, handoffTopic } = ChatGptReaderHarness;
const { conversationPath } = ChatBackend;
const { data, delta } = ChatGptStreamEvents;

/** What links a gap line to other lines. */
export interface GapLinks {
  readonly threadId?: string;
  readonly fileId?: string;
}

/** The times of `ChatGptGapLines.lateHandOff()`. */
interface LateHandOff {
  /** The time of the first text of the answer, before the hand-off. */
  readonly firstText: string;
  readonly handedOff: string;
}

/**
 * The request fixtures, the events and the lines that the tests of the gap
 * lines of the reader use (plan, rules 13 and 14). The tests are in
 * test/unit/chatgpt-gap-lines-*.test.ts, chatgpt-capture-stop.test.ts and
 * chatgpt-lost-body.test.ts. The members do not use `this`, so a test can
 * destructure them.
 */
export class ChatGptGapLines {
  static readonly threadId = "11111111-1111-4111-8111-111111111111";
  static readonly newChat = "conversation-new-chat.request.json";
  static readonly followUp = "conversation-follow-up.request.json";
  /** The thread of conversation-new-chat.request.json when its request ends before the conversation ID comes. */
  static readonly newThread = "new:22222222-2222-4222-8222-222222222201";
  /** The file ID in files-create.response.json. */
  static readonly createdFileId = "file_00000000000040008000000000000001";
  static readonly completeAnswer = ChatGptFixtures.events("conversation-complete.response.sse");
  /** The events of conversation-handoff.response.sse: the delta encoding, the resume token, the hand-off and [DONE]. */
  static readonly handoffEvents = ChatGptFixtures.events("conversation-handoff.response.sse");
  static readonly handoffIndex = ChatGptGapLines.handoffEvents.findIndex((event) => event.includes('"stream_handoff"'));
  static readonly handoffFrames = ChatGptFixtures.frames("conversation-handoff.frames.json");
  /** A heartbeat on the topic of the hand-off. It is not a stream item. */
  static readonly heartbeat = ChatGptReaderHarness.topicFrame(handoffTopic, { type: "heartbeat" });
  /** The frame with the done message of the topic of the hand-off. */
  static readonly topicDone = ChatGptReaderHarness.topicFrame(handoffTopic, { type: "done" });

  static readonly base = { formatVersion: 2, product: "chatgpt-webapp", source: "browser", user: "unknown" } as const;
  /** The prompt line of conversation-follow-up.request.json, with no time and no seq. */
  static readonly followUpPrompt = {
    ...ChatGptGapLines.base,
    type: "prompt",
    threadId: ChatGptGapLines.threadId,
    messageId: "22222222-2222-4222-8222-222222222202",
    model: "gpt-6-2",
    text: "Lucidio capture test 2. Reply with exactly: OK2",
  };
  /** The prompt line of conversation-new-chat.request.json, with no time, no seq and no thread ID. */
  static readonly newChatPrompt = { ...ChatGptGapLines.base, type: "prompt", messageId: "22222222-2222-4222-8222-222222222201", model: "gpt-6-2", text: "Lucidio capture test 1. Reply with exactly: OK" };
  static readonly conversationEndpoint = `POST ${product.origin}${conversationPath}`;
  /** A path on the origin of the AI product that the reader does not know. */
  static readonly unknownPath = "/backend-api/g/conversation";
  static readonly unknownEndpoint = `POST ${product.origin}${ChatGptGapLines.unknownPath}`;

  /** The message of each gap line. Each message is a fixed text. */
  static readonly messages = {
    noBody: "The request has no body.",
    notObject: "The body is not a JSON object.",
    noMessages: "The body has no messages.",
    noParts: "The body has no messages[0].content.parts.",
    noIds: "The body has no conversation_id and no messages[0].id.",
    unknown: "The response is an event stream, but the app does not read this address.",
    notEventStream: "The response is not an event stream.",
    encoding: "The answer stream uses a delta encoding other than v1.",
    noContent: "The answer stream has no answer message, no tool message and no subagent marker.",
    noTopic: "The stream_handoff has no subscribe_ws_topic option with a topic_id.",
    lateTopic: "No stream item that the app can read and no done came on the WebSocket topic of the stream_handoff in 60 seconds.",
    redirect: "The request got a redirect.",
    noReservationId: "The response has no reservation_id.",
    noFileId: "The response has no file_id.",
    noUploadUrl: "The response has no upload_url that is an address.",
    /** The messages of a lost request body and of a lost response body, for each cause of the loss (ticket ER22). */
    lostRequest: LostBodyMessages.request,
    lostResponse: LostBodyMessages.response,
    notClaimed: "The app stopped reading before the claim of the upload, so it does not know the file name.",
  } as const;
  /** The message of the capture-stopped gap line of each cause of a stop of the capture. A quit gives no such line. */
  static readonly stopped = {
    crash: "The page crashed.",
    detach: "The debugger of the page detached.",
    enable: "The command Network.enable failed or did not end in 5 seconds.",
  } as const;
  /** Each cause of a stop of the capture. */
  static readonly causes: readonly CaptureStop[] = ["crash", "detach", "enable", "quit"];

  /** A system message. It is not an answer message, not a tool message and not a subagent marker. */
  static readonly systemMessage = ChatGptGapLines.add({
    author: { role: "system" },
    recipient: "all",
    channel: null,
    status: "finished_successfully",
    content: { content_type: "text", parts: [""] },
  });
  static readonly streamComplete = data({ type: "message_stream_complete", conversation_id: ChatGptGapLines.threadId });

  /** A gap line about the request `endpoint`, with the links that it has. */
  static gap(time: string | undefined, seq: number, reason: string, message: string, endpoint: string, links: GapLinks = {}): object {
    return { ...ChatGptGapLines.base, time, seq, type: "gap", reason, message, ...links, endpoint };
  }

  /**
   * The lines that a stop of the capture for this cause writes after the
   * lines that the reader holds. A quit writes no line. Another cause writes
   * the capture-stopped gap line with the time of the stop, with no thread
   * and no endpoint.
   */
  static stopLines(time: string, seq: number, cause: CaptureStop): object[] {
    return cause === "quit" ? [] : [{ ...ChatGptGapLines.base, time, seq, type: "gap", reason: "capture-stopped", message: ChatGptGapLines.stopped[cause] }];
  }

  /** The time `ms` milliseconds after `time`. */
  static after(time: string, ms: number): string {
    return new Date(Date.parse(time) + ms).toISOString();
  }

  /** The event that names the delta encoding of a stream. */
  static encoding(name: string): string {
    return `event: delta_encoding\ndata: ${JSON.stringify(name)}\n\n`;
  }

  /** The event that adds this message to a stream of the thread `threadId`. */
  static add(message: object): string {
    return delta({ p: "", o: "add", v: { message, conversation_id: ChatGptGapLines.threadId } });
  }

  /** The event that adds an answer message with this text. */
  static answerMessage(text: string): string {
    return ChatGptGapLines.add({ author: { role: "assistant" }, recipient: "all", channel: "final", status: "in_progress", content: { content_type: "text", parts: [text] } });
  }

  /** The event that appends this text to the text of the message that the stream added last. */
  static appendText(text: string): string {
    return delta({ p: "/message/content/parts/0", o: "append", v: text });
  }

  /** A frame with a stream item of the topic of the hand-off, with this item ID and these events of the answer stream. */
  static streamItem(id: string, events: string): string {
    return ChatGptReaderHarness.topicFrame(handoffTopic, { type: "stream-item", encoded_item: events, stream_item_id: id });
  }

  /**
   * The body of a conversation request fixture with these fields changed,
   * these fields of messages[0] changed, and these messages after
   * messages[0]. A field with the value undefined is removed.
   */
  static changedRequest(fixture: string, { fields = {}, message = {}, more = [] }: { fields?: object; message?: object; more?: readonly object[] }): string {
    const body = JSON.parse(ChatGptFixtures.text(fixture)) as { readonly messages: readonly object[] };
    return JSON.stringify({ ...body, messages: [{ ...body.messages[0], ...message }, ...more], ...fields });
  }

  /** Sends the prompt of a request fixture, and a response with these events of an answer stream. The request does not end. Gives the time of each event. */
  static answer(harness: ChatGptReaderHarness, events: readonly string[], fixture = ChatGptGapLines.followUp): string[] {
    harness.sendPrompt("r1", fixture);
    harness.feed.response("r1");
    return harness.stream("r1", events);
  }

  /**
   * Sends the prompt of conversation-new-chat.request.json and a conversation
   * stream with a hand-off, by default the events of
   * conversation-handoff.response.sse. Then the page aborts the request, as it
   * does after [DONE]. Gives the time of the hand-off.
   */
  static handOff(harness: ChatGptReaderHarness, events: readonly string[] = ChatGptGapLines.handoffEvents): string {
    const times = ChatGptGapLines.answer(harness, events, ChatGptGapLines.newChat);
    harness.feed.failed("r1", "net::ERR_ABORTED");
    const handoff = times[ChatGptGapLines.handoffIndex];
    if (handoff === undefined) throw new Error("The stream has no hand-off.");
    return handoff;
  }

  /**
   * Sends the prompt of conversation-follow-up.request.json and an answer
   * stream whose text "O" starts before a hand-off. Then the page aborts the
   * request, and more than 60 seconds pass with no stream item and no done
   * on the topic. Thus the next event finds the topic late. Gives the time
   * of the first text and of the hand-off.
   *
   * With `reload`, the page also replaces its document (ticket ER11):
   * before the hand-off, which then comes on the request of the old
   * document, or 30 seconds after the hand-off. Then the 60 seconds count
   * from the later of the reload and the hand-off.
   */
  static lateHandOff(harness: ChatGptReaderHarness, reload?: "before-hand-off" | "after-hand-off"): LateHandOff {
    const handoff = data({ type: "stream_handoff", conversation_id: ChatGptGapLines.threadId, options: [{ type: "subscribe_ws_topic", topic_id: handoffTopic }] });
    const [, firstText = ""] = ChatGptGapLines.answer(harness, [ChatGptGapLines.encoding("v1"), ChatGptGapLines.answerMessage("O")]);
    if (reload === "before-hand-off") harness.feed.documentReplaced();
    const handedOff = harness.feed.data("r1", handoff);
    harness.feed.failed("r1", "net::ERR_ABORTED");
    let start = handedOff;
    if (reload === "after-hand-off") {
      harness.feed.waitUntil(ChatGptGapLines.after(handedOff, 30_000));
      start = harness.feed.documentReplaced();
    }
    harness.feed.waitUntil(ChatGptGapLines.after(start, 60_001));
    return { firstText, handedOff };
  }

  /**
   * The lines after the prompt line of `lateHandOff()`, when the answer ends
   * with no more text. The gap line of the late topic comes first. Then the
   * response line has the text "O", keeps its seq, and is not complete.
   */
  static lateHandOffLines({ firstText, handedOff }: LateHandOff): object[] {
    const { threadId } = ChatGptGapLines;
    return [
      ChatGptGapLines.gap(handedOff, 3, "unreadable-response", ChatGptGapLines.messages.lateTopic, ChatGptGapLines.conversationEndpoint, { threadId }),
      { ...ChatGptGapLines.base, time: firstText, seq: 2, type: "response", threadId, text: "O", complete: false },
    ];
  }

  /** The unreadable-response gap lines that the reader wrote. */
  static unreadableResponses(harness: ChatGptReaderHarness): unknown[] {
    return harness.sink.records.filter((record) => record.type === "gap" && record.reason === "unreadable-response");
  }
}

/**
 * The reader harnesses of the tests of one test file. The file calls
 * `checkSeqs()` after each test.
 */
export class GapLineHarnesses {
  /** The harnesses of the test that runs. */
  private readonly harnesses: ChatGptReaderHarness[] = [];

  /** A new harness. After the test, `checkSeqs()` checks its lines. */
  create(): ChatGptReaderHarness {
    const harness = new ChatGptReaderHarness();
    this.harnesses.push(harness);
    return harness;
  }

  /**
   * Sends a conversation request with this body, and the answer of
   * conversation-complete.response.sse, which has the thread `threadId`, on a
   * new harness. The request ends. Gives the harness and the time of the
   * request.
   */
  sendBody(body: string | undefined): { readonly harness: ChatGptReaderHarness; readonly sent: string } {
    const harness = this.create();
    const sent = harness.feed.request("r1", "POST", conversationPath, body);
    harness.feed.response("r1");
    harness.stream("r1", ChatGptGapLines.completeAnswer);
    harness.feed.finished("r1");
    return { harness, sent };
  }

  /**
   * Checks that the reader lost no seq: seq goes up by one for each event
   * (docs/spec/log-structure.md). Each harness of the test sends one more
   * prompt, which takes the next seq. Then the lines of each harness must
   * have each seq from 1 to n. Thus the check also finds a seq that the
   * reader took for a line that it did not write.
   */
  checkSeqs(): void {
    for (const harness of this.harnesses.splice(0)) {
      harness.sendPrompt("next", ChatGptGapLines.followUp);
      const seqs = harness.sink.records.map((record) => record.seq).toSorted((a, b) => a - b);
      assert.deepEqual(
        seqs,
        seqs.map((_, index) => index + 1),
        "Each seq from 1 to n has one line.",
      );
    }
  }
}

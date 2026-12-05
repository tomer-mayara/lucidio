import { ChatGptStreamEvents } from "./chatgpt-stream-events.ts";

/** The kind of a marker of a subagent: the marker of its start, or the marker of its end. */
export type SubagentMarkerKind = "started" | "completed";

/**
 * Builds the messages of ChatGPT's answer stream that mark the start and the
 * end of a subagent, in the form of conversation-subagent.response.sse. The
 * section "Samples of 2 December 2026" of the README in this folder describes
 * them.
 */
export class ChatGptSubagentMarkers {
  /** The delta event that adds the marker of `message()`. With `conversationId`, the event has this conversation ID. */
  static event(kind: SubagentMarkerKind, agentPath: string, agentThreadId: string, conversationId?: string): string {
    const message = ChatGptSubagentMarkers.message(kind, agentPath, agentThreadId);
    return ChatGptStreamEvents.delta({ v: { message, ...(conversationId === undefined ? {} : { conversation_id: conversationId }) } });
  }

  /**
   * The marker of the start or the end of the subagent `agentPath`, whose
   * thread is `agentThreadId`. `markerId` is the `id` of the marker. ChatGPT
   * gives the ID of the call to the start marker, and `subagent-completed-`
   * and the ID of the turn of the subagent to the end marker. With no
   * `markerId`, the ID comes from the thread.
   */
  static message(kind: SubagentMarkerKind, agentPath: string, agentThreadId: string, markerId = `call-of-${agentThreadId}`): Readonly<Record<string, unknown>> {
    return {
      author: { role: "assistant", name: null, metadata: {} },
      content: { content_type: "text", parts: [""] },
      status: "finished_successfully",
      metadata: {
        codex_sub_agent_activity: { agentPath, agentThreadId, id: markerId, kind, type: "subAgentActivity" },
        is_visually_hidden_from_conversation: true,
      },
      recipient: `SubAgentActivityThreadItem.${kind}`,
      channel: "commentary",
    };
  }
}

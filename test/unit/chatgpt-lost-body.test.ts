import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { LostCause } from "../../src/lucidio-app/capture/network-event.ts";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { ChatGptGapLines, GapLineHarnesses } from "../fixtures/chatgpt-gap-lines.ts";
import { ChatGptReaderHarness } from "../fixtures/chatgpt-reader-harness.ts";
import { LostBodyMessages } from "../fixtures/lost-body-messages.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";

// The not-available gap lines of the reader for a body that the tap could not get (plan, rule 14). The lost event has
// the cause of the loss, and the message of the gap line tells that cause (ticket ER22). Unless a test gives another
// cause, the cause is a timeout: the CDP command of the tap did not end in 5 seconds.

const {
  answer,
  base,
  completeAnswer,
  conversationEndpoint,
  followUp,
  followUpPrompt,
  gap,
  messages,
  newChat,
  newChatPrompt,
  newThread,
  systemMessage,
  threadId,
} = ChatGptGapLines;
const { product, reservationFlow, createFlow, reservedFileId } = ChatGptReaderHarness;
const { conversationPath, stopPath, accountPath } = ChatBackend;

/** The endpoint of a POST to this path on the origin of the AI product. */
const postTo = (path: string) => `POST ${product.origin}${path}`;

const harnesses = new GapLineHarnesses();

afterEach(() => harnesses.checkSeqs());

test("a lost request body of a conversation request gives only a not-available gap line, at the time of the lost event, with the endpoint and no thread, and the reader reads no more of the request", () => {
  const harness = harnesses.create();
  harness.feed.request("r1", "POST", conversationPath);

  const lost = harness.feed.lost("r1", "request");
  harness.feed.response("r1");
  harness.stream("r1", completeAnswer);
  harness.feed.finished("r1");

  assert.deepEqual(harness.sink.records, [gap(lost, 1, "not-available", messages.lostRequest.timeout, conversationEndpoint)]);
});

test("a failed conversation request whose request body is lost still gives its error line, with no thread", () => {
  const harness = harnesses.create();
  harness.feed.request("r1", "POST", conversationPath);
  harness.feed.lost("r1", "request");

  const refused = harness.feed.response("r1", 503, "application/json");

  assert.deepEqual(harness.sink.records.slice(1), [{ ...base, time: refused, seq: 2, type: "error", category: "server", endpoint: conversationEndpoint, httpStatus: 503 }]);
});

test("a conversation request with no body and no lost event right after it gives the unreadable-request gap line at the time of the request, also when the next event is of another request, or a stop", () => {
  const nextRequest = harnesses.create();
  const sent = nextRequest.feed.request("r1", "POST", conversationPath);
  const next = nextRequest.sendPrompt("r2", followUp);
  assert.deepEqual(nextRequest.sink.records, [gap(sent, 1, "unreadable-request", messages.noBody, conversationEndpoint), { ...followUpPrompt, time: next, seq: 2 }]);

  const stop = harnesses.create();
  const sentBeforeStop = stop.feed.request("r1", "POST", conversationPath);
  stop.feed.captureStopped("quit");
  assert.deepEqual(stop.sink.records, [gap(sentBeforeStop, 1, "unreadable-request", messages.noBody, conversationEndpoint)]);
});

test("a lost response body of an answer gives a not-available gap line in the place of the response line, at the time of the lost event, and the end of the request gives no gap line for no content", () => {
  const harness = harnesses.create();
  harness.sendPrompt("r1", followUp);
  harness.feed.response("r1");

  const lost = harness.feed.lost("r1", "response");
  harness.feed.finished("r1");

  assert.deepEqual(harness.sink.records.slice(1), [gap(lost, 2, "not-available", messages.lostResponse.timeout, conversationEndpoint, { threadId })]);
});

test("the gap line of a lost response body of a new conversation waits with the prompt line for the thread: new: and the message ID when the request ends", () => {
  const harness = harnesses.create();
  const sent = harness.sendPrompt("r1", newChat);
  harness.feed.response("r1");
  const lost = harness.feed.lost("r1", "response");
  assert.deepEqual(harness.sink.records, []);

  const failed = harness.feed.failed("r1", "net::ERR_CONNECTION_RESET");

  assert.deepEqual(harness.sink.records, [
    { ...newChatPrompt, time: sent, seq: 1, threadId: newThread },
    gap(lost, 2, "not-available", messages.lostResponse.timeout, conversationEndpoint, { threadId: newThread }),
    { ...base, time: failed, seq: 3, type: "error", threadId: newThread, category: "network", endpoint: conversationEndpoint, detail: "net::ERR_CONNECTION_RESET" },
  ]);
});

test("an answer keeps one gap line: a lost response body after a response that is not an event stream gives no second gap line", () => {
  const harness = harnesses.create();
  harness.sendPrompt("r1", followUp);
  const answered = harness.feed.response("r1", 200, "application/json");

  harness.feed.lost("r1", "response");
  harness.feed.finished("r1");

  assert.deepEqual(harness.sink.records.slice(1), [gap(answered, 2, "unreadable-response", messages.notEventStream, conversationEndpoint, { threadId })]);
});

test("a lost request body of a stop request gives a not-available gap line with no thread, and no user-stopped error line", () => {
  const harness = harnesses.create();
  answer(harness, [systemMessage]);
  harness.feed.request("s1", "POST", stopPath);

  const lost = harness.feed.lost("s1", "request");
  harness.feed.response("s1", 200, "application/json");
  harness.feed.finished("s1");

  assert.deepEqual(harness.sink.records.slice(1), [gap(lost, 2, "not-available", messages.lostRequest.timeout, postTo(stopPath))]);
});

test("a lost response body of the account request gives a not-available gap line, and the user does not change", () => {
  const harness = harnesses.create();
  harness.feed.request("a1", "GET", accountPath);
  harness.feed.response("a1", 200, "application/json");

  const lost = harness.feed.lost("a1", "response");
  harness.feed.finished("a1");
  const sent = harness.sendPrompt("r1", followUp);

  assert.deepEqual(harness.sink.records, [gap(lost, 1, "not-available", messages.lostResponse.timeout, `GET ${product.origin}${accountPath}`), { ...followUpPrompt, time: sent, seq: 2 }]);
});

test("a lost body of an upload request gives a not-available gap line with the file ID that the reader knows, and no other gap line and no file-upload line of the upload", () => {
  const claimPath = `${reservationFlow.path}/${reservedFileId}/claim_and_finish`;
  const cases: readonly { readonly name: string; readonly send: (harness: ChatGptReaderHarness) => object }[] = [
    {
      name: "the response body of a reservation",
      send: (harness) => {
        harness.feed.request("u1", "POST", reservationFlow.path);
        harness.feed.response("u1", 200, "application/json");
        const lost = harness.feed.lost("u1", "response");
        harness.feed.finished("u1");
        // The page sends its PUT and its claim as usual, but the reader does not know the upload address.
        harness.sendPut("p1", reservationFlow);
        harness.sendClaim("c1");
        return gap(lost, 1, "not-available", messages.lostResponse.timeout, postTo(reservationFlow.path));
      },
    },
    {
      name: "the response body of a create request",
      send: (harness) => {
        harness.feed.request("u2", "POST", createFlow.path, ChatGptFixtures.text("files-create.request.json"));
        harness.feed.response("u2", 200, "application/json");
        const lost = harness.feed.lost("u2", "response");
        harness.feed.finished("u2");
        harness.sendPut("p2", createFlow);
        return gap(lost, 1, "not-available", messages.lostResponse.timeout, postTo(createFlow.path));
      },
    },
    {
      name: "the request body of a create request",
      send: (harness) => {
        harness.feed.request("u3", "POST", createFlow.path);
        const lost = harness.feed.lost("u3", "request");
        harness.feed.response("u3", 200, "application/json");
        harness.feed.data("u3", ChatGptFixtures.text(createFlow.response));
        harness.feed.finished("u3");
        harness.sendPut("p3", createFlow);
        return gap(lost, 1, "not-available", messages.lostRequest.timeout, postTo(createFlow.path));
      },
    },
    {
      name: "the request body of a claim",
      send: (harness) => {
        harness.sendUploadRequest("u4", reservationFlow);
        harness.sendPut("p4", reservationFlow);
        harness.feed.request("c4", "POST", claimPath);
        const lost = harness.feed.lost("c4", "request");
        harness.feed.response("c4");
        harness.feed.failed("c4", "net::ERR_ABORTED");
        // The claim came, so a stop gives no capture-stopped gap line for the reservation.
        harness.feed.captureStopped("quit");
        return gap(lost, 1, "not-available", messages.lostRequest.timeout, postTo(claimPath), { fileId: reservedFileId });
      },
    },
  ];
  for (const { name, send } of cases) {
    const harness = harnesses.create();

    const line = send(harness);

    assert.deepEqual(harness.sink.records, [line], name);
  }
});

test("a lost event of a request that the reader does not have open, or of a request body that the request event had, gives no line", () => {
  const harness = harnesses.create();
  harness.feed.lost("x1", "request");
  harness.feed.lost("x1", "response");
  harness.sendAnswer("r1", followUp, "conversation-complete.response.sse");
  harness.feed.lost("r1", "request");
  harness.feed.finished("r1");

  harness.feed.lost("r1", "response");

  assert.deepEqual(harness.sink.types(), ["prompt", "response"]);
});

test("A gap line of a lost body tells the correct cause (ticket ER22): the gap line of a lost request body of a conversation, and of a lost response body of an answer, of an upload and of the account request, has the fixed message of the cause of the lost event", () => {
  const cases: readonly { readonly name: string; readonly lose: (harness: ChatGptReaderHarness, cause: LostCause) => object }[] = [
    {
      name: "the request body of a conversation request",
      lose: (harness, cause) => {
        harness.feed.request("r1", "POST", conversationPath);
        return gap(harness.feed.lost("r1", "request", cause), 1, "not-available", messages.lostRequest[cause], conversationEndpoint);
      },
    },
    {
      name: "the response body of an answer",
      lose: (harness, cause) => {
        harness.sendPrompt("r1", followUp);
        harness.feed.response("r1");
        return gap(harness.feed.lost("r1", "response", cause), 2, "not-available", messages.lostResponse[cause], conversationEndpoint, { threadId });
      },
    },
    {
      name: "the response body of a reservation",
      lose: (harness, cause) => {
        harness.feed.request("u1", "POST", reservationFlow.path);
        harness.feed.response("u1", 200, "application/json");
        return gap(harness.feed.lost("u1", "response", cause), 1, "not-available", messages.lostResponse[cause], postTo(reservationFlow.path));
      },
    },
    {
      name: "the response body of the account request",
      lose: (harness, cause) => {
        harness.feed.request("a1", "GET", accountPath);
        harness.feed.response("a1", 200, "application/json");
        return gap(harness.feed.lost("a1", "response", cause), 1, "not-available", messages.lostResponse[cause], `GET ${product.origin}${accountPath}`);
      },
    },
  ];
  for (const cause of LostBodyMessages.causes) {
    for (const { name, lose } of cases) {
      const harness = harnesses.create();

      const line = lose(harness, cause);

      assert.deepEqual(
        harness.sink.records.filter((record) => record.type === "gap"),
        [line],
        `${name}, ${cause}`,
      );
    }
  }
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";

// Scenario: The samples of a resume are a broken stream and the resume that follows it (ticket T33 of the plan of more
// AI products).
// The samples come from the second recording of G2b. The README of the fixtures of ChatGPT tells the facts.

/** The stream of an answer that broke before its end. */
const brokenStream = "conversation-broken.response.sse";

/** The request that the page sent to the resume address after the break. */
const resumeRequest = "conversation-resume.request.json";

/** The response of that request: the rest of the answer. */
const resumeResponse = "conversation-resume.response.sse";

/** The data of an event of an answer stream: a JSON value, or the text `[DONE]`. */
function eventData(event: string): unknown {
  const data = /^data: (.*)$/m.exec(event)?.[1];
  assert.ok(data !== undefined, `an event has no data line: ${event}`);
  return data === "[DONE]" ? data : JSON.parse(data);
}

/** The `type` of the data of an event, when the data has one. */
function eventType(event: string): unknown {
  const data = eventData(event);
  return typeof data === "object" && data !== null && "type" in data ? data.type : undefined;
}

/** The forms that a sample must not have: an email address, a cookie, or a known form of a token. */
const secretForms: readonly (readonly [string, RegExp])[] = [
  ["an email address", /[\w.%+-]+(?:@|%40)[\w-]+(?:\.[\w-]+)+/],
  ["a cookie", /"(?:set-)?cookie"\s*:|^(?:set-)?cookie:|__Secure-|__Host-|_puid=|cf_clearance=|__cf_bm=/im],
  ["an authorization field", /"authorization"\s*:/i],
  ["a bearer value", /\bbearer\s+[\w.~+/-]+/i],
  ["a JSON web token", /\beyJ[\w-]*\.[\w-]*\.[\w-]*/],
  ["a key of OpenAI or a session key", /\b(?:sk|sess)-[\w-]{8,}/],
  ["a token, a secret or a password that is not fake", /"[\w-]*(?:token|secret|password)[\w-]*"\s*:\s*"(?!FAKE\.)[^"]+"/i],
  ["a run of 20 letters and digits or more, as in a token or in base64", /(?=[A-Za-z0-9]*[A-Za-z])(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{20,}/],
];

test("The samples of a resume are a broken stream and the resume that follows it", () => {
  // Given the sample of a conversation stream that broke before its end
  // And the samples of the request and of the response of the resume
  // When the loader gives the events of the two streams
  const broken = ChatGptFixtures.events(brokenStream);
  const resume = ChatGptFixtures.events(resumeResponse);
  const request: unknown = JSON.parse(ChatGptFixtures.text(resumeRequest));
  assert.notEqual(broken.length, 0, `${brokenStream} has no event`);
  assert.notEqual(resume.length, 0, `${resumeResponse} has no event`);

  // Then the stream that broke has no event that ends the answer
  for (const event of broken) {
    assert.notEqual(eventType(event), "message_stream_complete", `${brokenStream} has the event that ends the answer`);
    assert.notEqual(eventType(event), "stream_handoff", `${brokenStream} hands the answer off`);
    assert.notEqual(eventData(event), "[DONE]", `${brokenStream} has [DONE]`);
  }

  // The three samples come from one break, so they agree: the request names the conversation of the stream that
  // broke and the count of its events, and the response of the resume ends the answer.
  const conversation = broken.map(eventData).find((data) => typeof data === "object" && data !== null && "conversation_id" in data);
  assert.ok(typeof conversation === "object" && conversation !== null && "conversation_id" in conversation, `${brokenStream} names no conversation`);
  assert.deepEqual(request, { conversation_id: conversation.conversation_id, offset: broken.length });
  assert.ok(resume.some((event) => eventType(event) === "message_stream_complete"), `${resumeResponse} does not end the answer`);
  assert.equal(eventData(resume[resume.length - 1]), "[DONE]", `${resumeResponse} does not end with [DONE]`);

  // And no sample has an email address, a cookie or a known form of a token
  for (const name of [brokenStream, resumeRequest, resumeResponse]) {
    const text = ChatGptFixtures.text(name);
    for (const [what, form] of secretForms) assert.doesNotMatch(text, form, `${name} has ${what}`);
  }
});

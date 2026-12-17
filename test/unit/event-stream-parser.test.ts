import assert from "node:assert/strict";
import { test } from "node:test";
import { EventStreamParser } from "../../src/lucidio-app/capture/event-stream-parser.ts";

test("gives the name and the data of each event: the name is the value of its last event line, or message when it has none", () => {
  const stream = [
    'event: delta_encoding\ndata: "v1"\n\n',
    'event: delta\ndata: {"v":"OK"}\n\n',
    'data: {"type":"message_stream_complete"}\n\n',
    "event: first\nevent:last\ndata: a\ndata:b\n\n",
  ].join("");

  assert.deepEqual(new EventStreamParser().push(stream), [
    { name: "delta_encoding", data: '"v1"' },
    { name: "delta", data: '{"v":"OK"}' },
    { name: "message", data: '{"type":"message_stream_complete"}' },
    { name: "last", data: "a\nb" },
  ]);
});

test("an event with no data gives nothing, and its name does not go to the next event", () => {
  const stream = "event: ping\n\n: a comment\nid: 7\nretry: 1000\ndata: [DONE]\n\n";

  assert.deepEqual(new EventStreamParser().push(stream), [{ name: "message", data: "[DONE]" }]);
});

test("reads the name and the data of each event in pieces of 3 characters, with LF, CRLF or CR line ends", () => {
  for (const lineEnd of ["\n", "\r\n", "\r"]) {
    const stream = 'event: delta_encoding\ndata: "v1"\n\ndata: {"v":1}\n\n'.replaceAll("\n", lineEnd);
    const parser = new EventStreamParser();
    const events = [];

    for (let start = 0; start < stream.length; start += 3) events.push(...parser.push(stream.slice(start, start + 3)));

    assert.deepEqual(
      events,
      [
        { name: "delta_encoding", data: '"v1"' },
        { name: "message", data: '{"v":1}' },
      ],
      JSON.stringify(lineEnd),
    );
  }
});

test("The recorder has a limit of memory: the parser gives the count of the characters that it holds of the event that is not complete, and it gives the same events", () => {
  const parser = new EventStreamParser();
  assert.equal(parser.heldCharacters, 0);

  // The name "delta", the data "abc", and the line "data:" with no line end.
  assert.deepEqual(parser.push("event: delta\ndata: abc\ndata:"), []);
  assert.equal(parser.heldCharacters, 5 + 3 + 5);

  // The line ends with a carriage return: the data "de" has no "data:".
  assert.deepEqual(parser.push("de\r"), []);
  assert.equal(parser.heldCharacters, 5 + 3 + 2);

  // The event ends, a comment goes, and the next event has the line "data: x" with no line end.
  assert.deepEqual(parser.push("\n\n: a comment\ndata: x"), [{ name: "delta", data: "abc\nde" }]);
  assert.equal(parser.heldCharacters, 7);

  assert.deepEqual(parser.push("\n\n"), [{ name: "message", data: "x" }]);
  assert.equal(parser.heldCharacters, 0);
});

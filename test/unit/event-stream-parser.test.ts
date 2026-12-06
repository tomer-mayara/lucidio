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

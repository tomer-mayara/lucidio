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

/** The events that the parser gives for the stream in pieces of `size` characters, and if it stopped. */
function parseInPieces(parser: EventStreamParser, stream: string, size: number) {
  const events = [];
  for (let start = 0; start < stream.length; start += size) events.push(...parser.push(stream.slice(start, start + size)));
  return { events, stopped: parser.stopped };
}

/** The sizes of the pieces of a stream for a test of each cut: 1, 2 and 3 characters, and the stream in one piece. */
function pieceSizes(stream: string): number[] {
  return [1, 2, 3, stream.length];
}

test("The recorder has a limit of memory: with a limit, the parser stops when the lines of an event have more characters than the limit, before it gives the event, for each cut of the pieces and each line end; it gives the events before, and no later event", () => {
  // The lines of the second event, with no line end: "data: abc" (9), "event: x" (8) and ": c" (3), thus 20 characters.
  // An event of 20 characters gives the same events as with no limit, and one more character stops the parser.
  for (const lineEnd of ["\n", "\r\n", "\r"]) {
    for (const [second, expected] of [
      ["data: abc\nevent: x\n: c\n\n", { events: [{ name: "message", data: "1" }, { name: "x", data: "abc" }, { name: "message", data: "2" }], stopped: false }],
      ["data: abc\nevent: x\n: cd\n\n", { events: [{ name: "message", data: "1" }], stopped: true }],
    ] as const) {
      const stream = `data: 1\n\n${second}data: 2\n\n`.replaceAll("\n", lineEnd);
      for (const size of pieceSizes(stream)) {
        assert.deepEqual(parseInPieces(new EventStreamParser({ maxEventCharacters: 20 }), stream, size), expected, `${JSON.stringify(stream)} in pieces of ${size}`);
      }
    }
  }

  const stopped = new EventStreamParser({ maxEventCharacters: 20 });
  stopped.push("data: abc\nevent: x\n: cd\n\n");
  assert.deepEqual(stopped.push("data: 2\n\n"), [], "an event after the stop");
});

test("The recorder has a limit of memory: with a limit, a line with no line end yet counts, and the parser stops before the line ends", () => {
  const parser = new EventStreamParser({ maxEventCharacters: 20 });
  assert.deepEqual(parser.push(`data: 1\n\ndata: ${"z".repeat(14)}`), [{ name: "message", data: "1" }]);
  assert.equal(parser.stopped, false, "20 characters");
  assert.deepEqual(parser.push("z"), []);
  assert.equal(parser.stopped, true, "21 characters");
});

test("The recorder has a limit of memory: with a limit, each empty data line counts with its characters, and many of them stop the parser; a short event with empty data lines keeps its line breaks", () => {
  // Four lines "data:" are 20 characters. The data of the event is three line feeds.
  const atLimit = `data: 1\n\n${"data:\n".repeat(4)}\ndata: 2\n\n`;
  assert.deepEqual(parseInPieces(new EventStreamParser({ maxEventCharacters: 20 }), atLimit, 6), {
    events: [
      { name: "message", data: "1" },
      { name: "message", data: "\n\n\n" },
      { name: "message", data: "2" },
    ],
    stopped: false,
  });

  const many = `data: 1\n\n${"data:\n".repeat(100_000)}\ndata: 2\n\n`;
  assert.deepEqual(parseInPieces(new EventStreamParser({ maxEventCharacters: 20 }), many, 4096), { events: [{ name: "message", data: "1" }], stopped: true });

  // The lines "data: a", "data:", "data" (a field with no colon has an empty value) and "data: b".
  const short = "data: a\ndata:\ndata\ndata: b\n\n";
  assert.deepEqual(parseInPieces(new EventStreamParser({ maxEventCharacters: 64 }), short, 1), { events: [{ name: "message", data: "a\n\n\nb" }], stopped: false });
});

test("The recorder has a limit of memory: with no limit, as the ChatGPT reader and the Claude answer stream use it, the parser gives each event as before, also an event of more than 4 Mi characters and an event of many empty data lines, for each cut of the pieces", () => {
  const long = "x".repeat(4 * 1_048_576 + 1);
  const stream = `data: ${long}\n\n${"data:\n".repeat(100_000)}\nevent: last\ndata: y\n\n`;
  const expected = [
    { name: "message", data: long },
    { name: "message", data: "\n".repeat(99_999) },
    { name: "last", data: "y" },
  ];
  for (const size of [65_536, 4_194_311, stream.length]) {
    assert.deepEqual(parseInPieces(new EventStreamParser(), stream, size), { events: expected, stopped: false }, `pieces of ${size}`);
  }
  // The line end of the long event in its own piece.
  const parser = new EventStreamParser();
  assert.deepEqual([...parser.push(`data: ${long}`), ...parser.push("\n\n")], [{ name: "message", data: long }]);
});

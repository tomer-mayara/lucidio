import assert from "node:assert/strict";
import { test } from "node:test";
import { ChatGptMarkers } from "../../src/lucidio-app/capture/chatgpt/chatgpt-markers.ts";

// ChatGPT's markers use the private-use characters U+E200 (start), U+E202 (before each reference) and U+E201 (end).

test("a marker with one reference becomes the kind and the reference in square brackets", () => {
  assert.equal(ChatGptMarkers.readable("Cloudy.\ue200cite\ue202turn706458search12\ue201"), "Cloudy.[cite: turn706458search12]");
});

test("a marker with more than one reference joins the references with a comma and a space", () => {
  assert.equal(
    ChatGptMarkers.readable("Cloudy \ue200cite\ue202turn0search1\ue202turn0search3\ue201 today."),
    "Cloudy [cite: turn0search1, turn0search3] today.",
  );
});

test("each marker of a text becomes readable, of each kind", () => {
  assert.equal(
    ChatGptMarkers.readable("A \ue200cite\ue202turn0search1\ue201, B \ue200filecite\ue202turn0file0\ue201."),
    "A [cite: turn0search1], B [filecite: turn0file0].",
  );
});

test("text with no marker stays as it is", () => {
  for (const text of ["", "Paris, France, is currently cloudy with a temperature of 45°F (7°C).", "Zwölf € — 12 rows.\n😀"]) {
    assert.equal(ChatGptMarkers.readable(text), text);
  }
});

test("a marker that is not closed, or that has no kind or no reference, stays as it is", () => {
  const texts = ["See \ue200cite\ue202turn0search1", "See \ue200cite\ue201", "See \ue200\ue202turn0search1\ue201", "See \ue200cite\ue202\ue201"];
  for (const text of texts) assert.equal(ChatGptMarkers.readable(text), text, JSON.stringify(text));
});

test("a marker that is not closed does not change the next marker", () => {
  assert.equal(
    ChatGptMarkers.readable("A \ue200cite\ue202turn0search1 B \ue200cite\ue202turn0search2\ue201"),
    "A \ue200cite\ue202turn0search1 B [cite: turn0search2]",
  );
});

test("other markup, for example a :::writing block, stays as ChatGPT sent it", () => {
  const story = ':::writing{variant="standard" id="71382" title="The Last Watch"}\nOn his last evening\n:::';

  assert.equal(ChatGptMarkers.readable(story), story);
  assert.equal(ChatGptMarkers.readable(`${story} \ue200cite\ue202turn0search1\ue201`), `${story} [cite: turn0search1]`);
});

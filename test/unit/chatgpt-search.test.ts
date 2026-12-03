import assert from "node:assert/strict";
import { test } from "node:test";
import { ChatGptSearch } from "../../src/lucidio-app/capture/chatgpt/chatgpt-search.ts";
import { JsonObject } from "../../src/lucidio-app/capture/json-object.ts";

/** The metadata of a tool message, as JSON. */
function metadata(value: object): JsonObject | undefined {
  return JsonObject.from(value);
}

/** A search result, in the form of ChatGPT's `search_result_groups`. */
function result(title: string | undefined, url: string, ref?: { turn_index: number; ref_type: string; ref_index: number }): object {
  return { type: "search_result", url, ...(title === undefined ? {} : { title }), snippet: "", ...(ref === undefined ? {} : { ref_id: ref }) };
}

test("the search queries become one query on each line", () => {
  const text = ChatGptSearch.textOf(metadata({ search_model_queries: { type: "search_model_queries", queries: ["Paris weather today", "Paris forecast"] } }));

  assert.equal(text, "Paris weather today\nParis forecast");
});

test("the search results become one line for each result: the reference, the title and the address, in the order of the groups", () => {
  const groups = [
    { type: "search_result_group", domain: "a.example", entries: [result("Snow in Paris", "https://a.example/snow", { turn_index: 627807, ref_type: "news", ref_index: 0 })] },
    {
      type: "search_result_group",
      domain: "b.example",
      entries: [
        result("Forecast", "https://b.example/forecast", { turn_index: 627807, ref_type: "search", ref_index: 1 }),
        result("Radar", "https://b.example/radar", { turn_index: 627807, ref_type: "search", ref_index: 2 }),
      ],
    },
  ];

  const text = ChatGptSearch.textOf(metadata({ search_result_groups: groups }));

  assert.equal(
    text,
    [
      "[turn627807news0] Snow in Paris — https://a.example/snow",
      "[turn627807search1] Forecast — https://b.example/forecast",
      "[turn627807search2] Radar — https://b.example/radar",
    ].join("\n"),
  );
});

test("a result with no title, or with no reference, leaves that part out", () => {
  const groups = [{ type: "search_result_group", entries: [result(undefined, "https://a.example/1", { turn_index: 1, ref_type: "search", ref_index: 0 }), result("Two", "https://a.example/2")] }];

  const text = ChatGptSearch.textOf(metadata({ search_result_groups: groups }));

  assert.equal(text, "[turn1search0] https://a.example/1\nTwo — https://a.example/2");
});

test("metadata with no search, or with an empty search, gives no text", () => {
  assert.equal(ChatGptSearch.textOf(undefined), undefined);
  assert.equal(ChatGptSearch.textOf(metadata({ model_slug: "gpt-6-2" })), undefined);
  assert.equal(ChatGptSearch.textOf(metadata({ search_model_queries: { queries: [] } })), undefined);
  assert.equal(ChatGptSearch.textOf(metadata({ search_result_groups: [] })), undefined);
});

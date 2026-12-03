import { JsonObject } from "../json-object.ts";

/**
 * ChatGPT's web search in the metadata of a tool message. The tool messages
 * of `web.run` have no text. The first has the queries in
 * `search_model_queries`, and the next has the results in
 * `search_result_groups`. As the owner decided, the log shows them as a
 * readable list: the queries, one on each line, and one line for each result,
 * with its reference, its title and its address. The reference has the same
 * form as a reference of a `[cite: …]` marker, so a reader can find the site
 * of each citation. The section "Samples of 2 December 2026" of
 * test/fixtures/chatgpt/README.md gives the form.
 */
export class ChatGptSearch {
  /** The text of the search in the metadata, or undefined when the metadata has no search, or an empty one. */
  static textOf(metadata: JsonObject | undefined): string | undefined {
    const lines = [...ChatGptSearch.queries(metadata), ...ChatGptSearch.results(metadata)];
    return lines.length === 0 ? undefined : lines.join("\n");
  }

  private static queries(metadata: JsonObject | undefined): string[] {
    const queries = metadata?.object("search_model_queries")?.array("queries") ?? [];
    return queries.filter((query): query is string => typeof query === "string" && query !== "");
  }

  private static results(metadata: JsonObject | undefined): string[] {
    const groups = metadata?.array("search_result_groups") ?? [];
    return groups.flatMap((group) => JsonObject.from(group)?.array("entries") ?? []).flatMap((entry) => {
      const line = ChatGptSearch.resultLine(JsonObject.from(entry));
      return line === undefined ? [] : [line];
    });
  }

  /** One result: `[turn627807news0] Title — https://…`. A part that the result does not have is left out. */
  private static resultLine(result: JsonObject | undefined): string | undefined {
    const url = result?.text("url");
    if (result === undefined || url === undefined) return undefined;
    const reference = ChatGptSearch.reference(result.object("ref_id"));
    const title = result.text("title");
    return `${reference === undefined ? "" : `[${reference}] `}${title === undefined ? "" : `${title} — `}${url}`;
  }

  /** The reference of a result, for example `turn627807news0`, from its `turn_index`, `ref_type` and `ref_index`. */
  private static reference(id: JsonObject | undefined): string | undefined {
    const [turn, type, index] = [id?.number("turn_index"), id?.text("ref_type"), id?.number("ref_index")];
    return turn === undefined || type === undefined || index === undefined ? undefined : `turn${turn}${type}${index}`;
  }
}

import type { LostCause } from "../../src/lucidio-app/capture/network-event.ts";

/**
 * The message of the not-available gap line of a body that the tap could not
 * get (plan, rule 14), for each cause of the loss (ticket ER22). Each message
 * is a fixed text, the same for each AI product, and has no data of the body.
 * Only a timeout names a time. A message about the response body has the form
 * of the message about the request body.
 */
export class LostBodyMessages {
  /** Each cause of a lost body. */
  static readonly causes: readonly LostCause[] = ["timeout", "browser", "encoding", "size"];
  static readonly request: Readonly<Record<LostCause, string>> = {
    timeout: "The browser did not give the request body in 5 seconds.",
    browser: "The browser did not give the request body.",
    encoding: "The request body has a content encoding that the app cannot read.",
    size: "The request body is larger than 16 MiB.",
  };
  static readonly response: Readonly<Record<LostCause, string>> = {
    timeout: "The browser did not give the response body in 5 seconds.",
    browser: "The browser did not give the response body.",
    encoding: "The response body has a content encoding that the app cannot read.",
    size: "The response body is larger than 16 MiB.",
  };
}

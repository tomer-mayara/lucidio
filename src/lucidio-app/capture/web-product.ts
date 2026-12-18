import type { Product, RecordSink, SeqCounter } from "../audit-log/capture-record.ts";
import type { NetworkReader } from "./network-event.ts";
import type { ProductRequests } from "./product-request.ts";
import type { RecordingRules } from "./recording-rules.ts";

/**
 * The requests that the app may send itself to a web app, with the sign-in
 * of its page (browser capture plan, rules 1 and 18). `SignedInRequests` in
 * `shell/` sends them. A header name can have capital letters:
 * `SignedInRequests` compares the names in lower case. It refuses a
 * declaration with an empty token header, or with a path that does not start
 * with `/`.
 */
export interface OwnRequests {
  /** The start of the paths of the API of the product, for example `/backend-api/`. The page sends its sign-in on its requests to these paths. */
  readonly apiPath: string;
  /** The paths that the app may request. Each path starts with `/`. */
  readonly paths: readonly string[];
  /**
   * The path of the account request of the page, for example
   * `/backend-api/me`. It starts with `/`. The reader of the product checks
   * the account at this request (see `ProductRequests.startAccountCheck()`).
   * While such a request with a new sign-in waits in the queue of the tap,
   * the app does not use that sign-in (review of PR 218).
   */
  readonly accountCheckPath: string;
  /** The header whose value is the Bearer token of the sign-in. It is not empty. A request of the page with no Bearer token in it has no sign-in. */
  readonly tokenHeader: string;
  /** The names of the other headers of the sign-in. */
  readonly signInHeaders: readonly string[];
  /** The start of the name of each more header of the sign-in. An empty list adds no header. An empty text names no header. */
  readonly signInHeaderStarts: readonly string[];
}

/**
 * Development builds offer all web products by default. Packaged builds
 * offer only `released` products (plan of more AI products, rule 3).
 */
export type Availability = "released" | "development";

/**
 * What a web app declares to the app (plan of more AI products, "The
 * product catalog"). The folder of each web app in `capture/` has a class
 * that implements it. The class has only values, and one function that
 * makes the reader. It has no Electron code. `shell/` does the work with
 * these values.
 */
export interface WebProduct {
  /** The ID of the product on each line, in the model rules and in the development settings. */
  readonly id: Product;
  /** The name that the person sees. */
  readonly name: string;
  /** The address that the page of the product opens, when no development setting gives another address. */
  readonly startPage: URL;
  /**
   * The storage partition of the page of the product, for example
   * `persist:name` to keep the sign-in on the disk after a restart. It is not
   * the ID of the product.
   */
  readonly partition: string;
  /** The host names, other than the host of the product, that its sign-in uses. */
  readonly signInHosts: readonly string[];
  /** The requests that the app may send itself with the sign-in of the page. Absent when the app sends none. */
  readonly ownRequests?: OwnRequests;
  /** What the traffic recorder reads of the product. */
  readonly recordingRules: RecordingRules;
  /** Which builds of the app offer the product. */
  readonly availability: Availability;

  /**
   * Makes the reader of one page of the product. `address` is the address
   * of the page: the start page, or the address of the development setting.
   * The reader writes each line to `sink`, and takes the seq of each line
   * from `sequence`, the counter of the app. It sends its own requests, if
   * the product has some, through `requests`. An error that occurs after
   * the end of such a request goes to `reportError`.
   */
  reader(address: URL, sink: RecordSink, sequence: SeqCounter, requests: ProductRequests, reportError: (error: unknown) => void): NetworkReader;
}

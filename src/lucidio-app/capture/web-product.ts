import type { Product, RecordSink, SeqCounter } from "../audit-log/capture-record.ts";
import type { NetworkReader } from "./network-event.ts";
import type { ProductRequests } from "./product-request.ts";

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
   * Makes the reader of one page of the product. `address` is the address
   * of the page: the start page, or the address of the development setting.
   * The reader writes each line to `sink`, and takes the seq of each line
   * from `sequence`, the counter of the app. It sends its own requests, if
   * the product has some, through `requests`. An error that occurs after
   * the end of such a request goes to `reportError`.
   */
  reader(address: URL, sink: RecordSink, sequence: SeqCounter, requests: ProductRequests, reportError: (error: unknown) => void): NetworkReader;
}

import type { RecordSink, SeqCounter } from "../../audit-log/capture-record.ts";
import type { NetworkReader } from "../network-event.ts";
import type { ProductRequests } from "../product-request.ts";
import type { WebProduct } from "../web-product.ts";
import { ChatGptReader } from "./chatgpt-reader.ts";

/** The declaration of the ChatGPT web app (plan of more AI products, "The product catalog"). */
export class ChatGptProduct implements WebProduct {
  readonly id = "chatgpt-webapp";
  readonly name = "ChatGPT";
  readonly startPage = new URL("https://chatgpt.com/");

  reader(address: URL, sink: RecordSink, sequence: SeqCounter, requests: ProductRequests, reportError: (error: unknown) => void): NetworkReader {
    return new ChatGptReader(address, sink, sequence, requests, reportError);
  }
}

import { setImmediate as nextTurn } from "node:timers/promises";
import type { ProductRequests, ProductResponse } from "../../src/lucidio-app/capture/product-request.ts";

/**
 * Takes the place of the requests that the app sends itself to the AI
 * product. It sends nothing. It records the address of each request, and a
 * request ends only when the test ends it, with the result that the test
 * gives.
 */
export class FakeProductRequests implements ProductRequests {
  /** The address of each request, in the order of the requests. */
  readonly addresses: string[] = [];
  private readonly results: PromiseWithResolvers<ProductResponse>[] = [];

  get(address: string): Promise<ProductResponse> {
    this.addresses.push(address);
    const result = Promise.withResolvers<ProductResponse>();
    this.results.push(result);
    return result.promise;
  }

  /**
   * Ends the request with this index, from 0, with `response`. Resolves when
   * the code that waits for the result has run.
   */
  async end(index: number, response: ProductResponse): Promise<void> {
    const result = this.results[index];
    if (result === undefined) throw new Error(`The app sent no request with the index ${index}.`);
    result.resolve(response);
    await nextTurn();
  }
}

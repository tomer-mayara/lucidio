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
  /** The count of the calls of `accountChanged()`. The fake cancels no request: the test ends each request. */
  accountChanges = 0;
  /** The count of the account checks that started and did not end. The fake holds no request. */
  openAccountChecks = 0;
  /** For each call of `captureStopped()`, the count of the account checks that were open at the call. The fake cancels no request. */
  readonly checksAtStops: number[] = [];
  private readonly results: PromiseWithResolvers<ProductResponse>[] = [];

  get(address: string): Promise<ProductResponse> {
    this.addresses.push(address);
    const result = Promise.withResolvers<ProductResponse>();
    this.results.push(result);
    return result.promise;
  }

  accountChanged(): void {
    this.accountChanges += 1;
  }

  captureStopped(): void {
    this.checksAtStops.push(this.openAccountChecks);
  }

  startAccountCheck(): () => void {
    this.openAccountChecks += 1;
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      this.openAccountChecks -= 1;
    };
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

import { EventEmitter } from "node:events";
import type { ProductView } from "../../src/lucidio-app/shell/product-view.ts";
import { PrivateAddressError } from "./private-address-error.ts";

/** The debugger of a `FakeFailingPage`. It attaches, and each command fails with an error that has the private address. */
class FailingDebugger extends EventEmitter {
  private attached = false;

  isAttached(): boolean {
    return this.attached;
  }

  attach(): void {
    this.attached = true;
  }

  sendCommand(): Promise<unknown> {
    return Promise.reject(PrivateAddressError.plain());
  }
}

/** The contents of a `FakeFailingPage`: the events of the page, its debugger, its session and its address. */
class FailingContents extends EventEmitter {
  readonly debugger = new FailingDebugger();
  readonly session = { fetch: (): Promise<Response> => Promise.reject(PrivateAddressError.plain()) };

  /** The page shows the private address, as a page of a conversation does. */
  getURL(): string {
    return PrivateAddressError.address;
  }
}

/**
 * A page of an AI product in a unit test of the console errors (ticket
 * ER24), with no Electron. It has only the parts of a `ProductView` that the
 * capture of a page uses. Each part fails with an error that has the private
 * address of `PrivateAddressError`: each command of its debugger, and each
 * load, as a load of Electron fails. A test makes its process crash with
 * `crash()`. With no contents, the page throws when the capture asks for its
 * contents.
 */
export class FakeFailingPage {
  readonly isClosed = false;
  /** The address of each load, in their order. */
  readonly loads: (string | undefined)[] = [];
  private readonly contents: FailingContents | undefined;

  constructor({ contents = true } = {}) {
    this.contents = contents ? new FailingContents() : undefined;
  }

  get webContents(): FailingContents {
    if (this.contents === undefined) throw PrivateAddressError.plain();
    return this.contents;
  }

  /** This page, with the type of a page of the app. The capture uses only the parts that this page has. */
  get asProductView(): ProductView {
    return this as unknown as ProductView;
  }

  /** Fails as the load of an address that does not resolve fails in Electron. */
  load(_beforeProduct?: () => Promise<void>, address?: string): Promise<void> {
    this.loads.push(address);
    return Promise.reject(PrivateAddressError.load(address));
  }

  /** The process of the page crashes, as the event `render-process-gone` of Electron tells it. */
  crash(): void {
    this.webContents.emit("render-process-gone", {}, { reason: "crashed", exitCode: 139 });
  }
}

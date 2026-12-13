import { once } from "node:events";
import type { TestContext } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { BaseWindow, type WebContents } from "electron";
import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { ProductBar } from "../../src/lucidio-app/shell/product-bar.ts";
import type { BarProduct } from "../../src/lucidio-app/shell/product-bar-page.ts";
import { Poll } from "./poll.ts";

/** A link of the bar, as the employee sees it. */
export interface BarLink {
  readonly name: string;
  /** True when the bar marks the product of the link as the selected product. */
  readonly selected: boolean;
}

/**
 * How the employee clicks a link:
 * - `plain`: a click with the left button.
 * - `new-window-key`: a click with Cmd on macOS, and with Ctrl on the other systems. It asks for a new window.
 * - `middle-button`: a click with the middle button. It asks for a new window.
 */
export type BarClick = "plain" | "new-window-key" | "middle-button";

/** A link of the bar, and the place of its middle in the bar. */
interface LinkBox extends BarLink {
  readonly x: number;
  readonly y: number;
}

/** A node of the document, as the debugger gives it. */
interface DomNode {
  readonly nodeId: number;
  readonly nodeName: string;
  readonly nodeValue?: string;
  readonly attributes?: string[];
  readonly children?: DomNode[];
}

/**
 * The product bar in a window, with ChatGPT and Claude. Runs only in
 * Electron. It keeps each selection of the bar, and each request of the
 * session of the bar. The page of the bar has no script. Thus the harness
 * reads the page with the debugger, and clicks with input events of
 * Electron, as the employee does.
 */
export class ProductBarHarness {
  static readonly chatGpt: BarProduct = { id: "chatgpt-webapp", name: "ChatGPT" };
  static readonly claude: BarProduct = { id: "claude-webapp", name: "Claude" };
  /** The size of the bar in the window. */
  private static readonly bounds = { x: 0, y: 0, width: 800, height: 40 };
  /** The longest wait for the bar to load its page again after a click or a selection, in ms. */
  private static readonly loadTimeout = 5_000;

  /** The ID of each selection of the bar, in their order. */
  readonly selections: Product[] = [];
  /** The address of each request of the session of the bar, in their order, from the start of the harness. */
  readonly requests: string[] = [];
  /** The address of each page that the bar showed, in their order. */
  readonly navigations: string[] = [];
  readonly bar: ProductBar;
  private readonly window: BaseWindow;

  private constructor() {
    this.bar = new ProductBar({
      products: [ProductBarHarness.chatGpt, ProductBarHarness.claude],
      selected: ProductBarHarness.chatGpt.id,
      select: (product) => this.selections.push(product),
    });
    this.window = new BaseWindow({ width: 800, height: 600, show: false });
    this.window.contentView.addChildView(this.bar.view);
    this.bar.view.setBounds(ProductBarHarness.bounds);
    this.contents.session.webRequest.onBeforeRequest((details, callback) => {
      this.requests.push(details.url);
      callback({});
    });
    this.contents.on("did-navigate", (_event, url) => this.navigations.push(url));
  }

  /** Opens the bar with ChatGPT selected, and waits until it has loaded. The window closes when the test ends. */
  static async open(t: TestContext): Promise<ProductBarHarness> {
    const harness = new ProductBarHarness();
    t.after(() => harness.close());
    await harness.bar.load();
    return harness;
  }

  /** The page of the bar. */
  get contents(): WebContents {
    return this.bar.view.webContents;
  }

  /** The links of the bar, in their order. */
  links(): Promise<BarLink[]> {
    return ProductBarHarness.linksOf(this.contents);
  }

  /** The links of the bar with the page `contents`, in their order. The bar can be in any window, for example an `AppWindow`. */
  static async linksOf(contents: WebContents): Promise<BarLink[]> {
    return (await ProductBarHarness.linkBoxesOf(contents)).map(({ name, selected }) => ({ name, selected }));
  }

  /** The links of a bar with ChatGPT and Claude, in this order, that marks the product with the name `name`. */
  static marking(name: string): BarLink[] {
    return [ProductBarHarness.chatGpt, ProductBarHarness.claude].map((product) => ({ name: product.name, selected: product.name === name }));
  }

  /**
   * The links of the bar with the page `contents` when they are `expected`,
   * or else the links after 5 seconds. The bar loads its page again after a
   * selection, so the mark comes a short time after the selection. Gives no
   * links when the bar cannot give them, for example while it loads.
   */
  static async linksWhen(contents: WebContents, expected: readonly BarLink[]): Promise<BarLink[]> {
    const links = (): Promise<BarLink[] | undefined> =>
      contents.isLoading() ? Promise.resolve(undefined) : ProductBarHarness.linksOf(contents).catch(() => undefined);
    // A timeout is not the result: the caller compares the links.
    await Poll.until("links of the bar", async () => (isDeepStrictEqual(await links(), expected) ? true : undefined), ProductBarHarness.loadTimeout).catch(
      () => undefined,
    );
    return (await links()) ?? [];
  }

  /**
   * Each address that the bar with the page `contents` starts to load from
   * now, in their order. The bar loads each page with `loadURL()`. Thus the
   * list also has a load that a next load stops before it ends.
   */
  static loadsOf(contents: WebContents): readonly string[] {
    const loads: string[] = [];
    const load = contents.loadURL.bind(contents);
    contents.loadURL = (url, options) => {
      loads.push(url);
      return load(url, options);
    };
    return loads;
  }

  /**
   * Clicks the link with the name `name`, as the employee does, and waits
   * until the bar has loaded its page again.
   */
  async click(name: string, click: BarClick = "plain"): Promise<void> {
    await ProductBarHarness.clickIn(this.contents, name, click);
  }

  /**
   * Clicks the link with the name `name` in the bar with the page
   * `contents`, as the employee does, and waits until the bar has loaded its
   * page again. The bar can be in any window, for example an `AppWindow`.
   * The click goes to the page, and not to the system: the window does not
   * need the focus.
   */
  static async clickIn(contents: WebContents, name: string, click: BarClick = "plain"): Promise<void> {
    const link = (await ProductBarHarness.linkBoxesOf(contents)).find((each) => each.name === name);
    if (link === undefined) throw new Error(`The bar has no link ${name}.`);
    const button = click === "middle-button" ? "middle" : "left";
    const modifiers: ("meta" | "control")[] = click === "new-window-key" ? [process.platform === "darwin" ? "meta" : "control"] : [];
    const loaded = once(contents, "did-finish-load", { signal: AbortSignal.timeout(ProductBarHarness.loadTimeout) });
    for (const type of ["mouseDown", "mouseUp"] as const) contents.sendInputEvent({ type, x: link.x, y: link.y, button, clickCount: 1, modifiers });
    await loaded.catch(() => {
      throw new Error(`The bar did not load its page again in ${ProductBarHarness.loadTimeout} ms after the click on ${name}.`);
    });
  }

  /** Kills the process of the page of the bar, as the system can do when it has no memory. Resolves when the process is gone. */
  async crash(): Promise<void> {
    const pid = this.contents.getOSProcessId();
    // On POSIX, the process ID 0 kills the process group, thus also the test runner. The ID -1 kills all processes of the user.
    if (pid <= 0) throw new Error(`The bar has no process: its process ID is ${pid}.`);
    const gone = once(this.contents, "render-process-gone");
    process.kill(pid, "SIGKILL");
    await gone;
  }

  /** Closes the window and the bar. */
  async close(): Promise<void> {
    this.contents.session.webRequest.onBeforeRequest(null);
    await this.bar.close();
    if (!this.window.isDestroyed()) this.window.destroy();
  }

  /** Reads the links of the bar with the page `contents`, with the place of each, through the debugger. */
  private static async linkBoxesOf(contents: WebContents): Promise<LinkBox[]> {
    const { debugger: debug } = contents;
    debug.attach();
    try {
      const { root } = (await debug.sendCommand("DOM.getDocument", { depth: -1 })) as { root: DomNode };
      const boxes: LinkBox[] = [];
      for (const link of ProductBarHarness.nodesNamed(root, "A")) {
        const { model } = (await debug.sendCommand("DOM.getBoxModel", { nodeId: link.nodeId })) as { model: { content: number[] } };
        const [left = 0, top = 0, right = 0, , , bottom = 0] = model.content;
        const attributes = link.attributes ?? [];
        boxes.push({
          name: (link.children ?? []).map((child) => child.nodeValue ?? "").join(""),
          selected: attributes.some((value, index) => index % 2 === 0 && value === "aria-current" && attributes[index + 1] === "page"),
          x: Math.round((left + right) / 2),
          y: Math.round((top + bottom) / 2),
        });
      }
      return boxes;
    } finally {
      debug.detach();
    }
  }

  /** The nodes in `node` with the name `name`, in the order of the document. */
  private static nodesNamed(node: DomNode, name: string): DomNode[] {
    const found = node.nodeName === name ? [node] : [];
    return [...found, ...(node.children ?? []).flatMap((child) => ProductBarHarness.nodesNamed(child, name))];
  }
}

import { once } from "node:events";
import type { TestContext } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { BaseWindow, WebContentsView, type Rectangle, type WebContents } from "electron";
import { ProductBar } from "../../src/lucidio-app/shell/product-bar.ts";
import type { BarProduct } from "../../src/lucidio-app/shell/product-bar-page.ts";
import type { FakeMacApps } from "./fake-mac-apps.ts";
import { Poll } from "./poll.ts";
import { ProductWindow } from "./product-window.ts";
import { TestSitePage } from "./test-site-page.ts";
import { TestWebProduct } from "./test-web-product.ts";
import { WindowInput } from "./window-input.ts";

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

interface Title {
  readonly name: string;
  readonly expanded: boolean;
}

interface LinkBox extends BarLink {
  readonly text?: string;
  readonly tooltip?: string;
  readonly icon?: { mark: string; bounds: Rectangle; text?: Rectangle };
  readonly expanded: string | undefined;
  readonly bounds: Rectangle;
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
  static readonly eightChoices = [
    ProductBarHarness.chatGpt,
    ProductBarHarness.claude,
    ...Array.from({ length: 6 }, (_, i) => ({ id: `fixture-${i + 3}`, name: `Agent ${i + 3}` })),
  ];
  private static readonly controls = {
    title: "header a.title",
    overflow: "header a.overflow",
    web: 'nav[aria-label="Web"] a',
    mac: 'nav[aria-label="Mac apps"] a',
    shortcuts: 'header [role="group"][aria-label="Pinned Web"] a',
    macShortcuts: 'header [role="group"][aria-label="Pinned Mac apps"] a',
    rowPin: "header a.pin",
    pickerPin: "section a.pin",
    launchActions: 'section[role="alertdialog"] a',
  };
  /** The longest wait for the bar to load its page again after a click or a selection, in ms. */
  private static readonly loadTimeout = 5_000;

  /** The ID of each selection of the bar, in their order. */
  readonly selections: string[] = [];
  /** Requests for the window to return focus to the conversation. */
  pageReturns = 0;
  readonly diagnostics: unknown[][] = [];
  /** Height before each load, including the first recovery frame. */
  readonly loadHeights: number[] = [];
  /** The address of each request of the session of the bar, in their order, from the start of the harness. */
  readonly requests: string[] = [];
  /** The address of each page that the bar showed, in their order. */
  readonly navigations: string[] = [];
  readonly bar: ProductBar<string>;
  private readonly window: BaseWindow;

  private constructor(width: number, products: readonly BarProduct<string>[], macApps?: FakeMacApps) {
    const fit = () => this.bar.view.setBounds({ ...this.bar.view.getBounds(), height: this.bar.isOpen ? 500 : ProductBar.height });
    this.bar = new ProductBar({
      products,
      macApps,
      selected: products[0].id,
      select: (product) => {
        this.selections.push(product);
        this.bar.mark(product);
      },
      onOpenChange: fit,
      returnToPage: () => this.pageReturns++,
      reportError: (...details: unknown[]) => this.diagnostics.push(details),
    });
    this.window = new BaseWindow({ width, height: 600, show: false });
    this.window.contentView.addChildView(this.bar.view);
    this.bar.view.setBounds({ x: 0, y: 0, width, height: ProductBar.height });
    ProductBarHarness.observeLoads(this.contents, () => this.loadHeights.push(this.bar.view.getBounds().height));
    this.contents.session.webRequest.onBeforeRequest((details, callback) => {
      this.requests.push(details.url);
      callback({});
    });
    this.contents.on("did-navigate", (_event, url) => this.navigations.push(url));
  }

  /** Create the bar before its first load. The window closes when the test ends. */
  static create(
    t: TestContext,
    width = 800,
    products: readonly BarProduct<string>[] = [ProductBarHarness.chatGpt, ProductBarHarness.claude],
    macApps?: FakeMacApps,
  ): ProductBarHarness {
    const harness = new ProductBarHarness(width, products, macApps);
    t.after(() => harness.close());
    return harness;
  }

  /** Opens the bar with ChatGPT selected, and waits until it has loaded. */
  static async open(t: TestContext, width = 800): Promise<ProductBarHarness> {
    const harness = ProductBarHarness.create(t, width);
    await harness.bar.load();
    return harness;
  }

  /** Open the selected local chat page under the real title bar without taking system focus. */
  static async openWithPage(
    t: TestContext,
    url: URL,
    product: BarProduct,
    { web = [ProductBarHarness.chatGpt, ProductBarHarness.claude], macApps }: { web?: readonly BarProduct[]; macApps?: FakeMacApps } = {},
  ) {
    const offered = web.map(({ id, name }) => ({
      product: new TestWebProduct(id, name, url.href), address: url,
    }));
    const products = { offered, macApps };
    const app = new ProductWindow(ProductWindow.newStorage(url), { presentation: "background", products });
    t.after(() => app.close());
    const { page } = app;
    await page.load();
    // A background page on macOS can discard clicks until its document has focus.
    await ProductBarHarness.emulateFocus(page.webContents);
    const window = ProductWindow.electronWindowOf(page);
    const bar = window.contentView.children.find((view) => view !== page.view);
    if (!(bar instanceof WebContentsView)) throw new Error("The window has no title bar.");
    await app.window.select(product.id);
    await ProductBarHarness.waitForTitle(bar.webContents, product.name, false);
    const chat = new TestSitePage(page.webContents);
    await ProductBarHarness.waitForLayout(window, page.view, chat);
    return { page, window, bar, chat };
  }

  /**
   * Waits until the window and the page have their last size, so that a point
   * that a test measures in the page stays on its target. On Linux the menu
   * bar takes the top of the window only at the first frame of the window,
   * which can come after the page has loaded. Then the page gets shorter. The
   * document of the page gets each new size a short time after its view.
   */
  private static async waitForLayout(window: BaseWindow, view: WebContentsView, page: TestSitePage): Promise<void> {
    const menuBar = process.platform === "linux" && window.isMenuBarVisible();
    await Poll.until("last size of the window and the page", async () => {
      // Before its first frame, the content of the window has the full height of the window, with no menu bar.
      if (menuBar && window.contentView.getBounds().height >= window.getBounds().height) return undefined;
      const { width, height } = view.getBounds();
      return isDeepStrictEqual(await page.runInPage("[innerWidth, innerHeight]"), [width, height]) ? true : undefined;
    });
  }

  /** The page of the bar. */
  get contents(): WebContents {
    return this.bar.view.webContents;
  }

  /** Wait for the renderer to apply the new size before measuring links. */
  async resize(width: number, height = this.bar.view.getBounds().height): Promise<void> {
    this.bar.view.setBounds({ ...this.bar.view.getBounds(), width, height });
    const debug = this.contents.debugger;
    const attached = debug.isAttached();
    if (!attached) debug.attach();
    try {
      await Poll.until(
        `bar viewport of ${width} by ${height}`,
        async () => {
          const { cssLayoutViewport } = (await debug.sendCommand("Page.getLayoutMetrics")) as {
            cssLayoutViewport: { clientWidth: number; clientHeight: number };
          };
          return cssLayoutViewport.clientWidth === width && cssLayoutViewport.clientHeight === height ? true : undefined;
        },
        ProductBarHarness.loadTimeout,
      );
    } finally {
      if (!attached) debug.detach();
    }
  }

  /** The keyboard fixture keeps the debugger attached while the list scrolls. */
  async pickerBounds(): Promise<Rectangle[]> {
    const debug = this.contents.debugger;
    const { root } = (await debug.sendCommand("DOM.getDocument")) as { root: { nodeId: number } };
    const selector = "section h1, section h2, section nav";
    const { nodeIds } = (await debug.sendCommand("DOM.querySelectorAll", { nodeId: root.nodeId, selector })) as { nodeIds: number[] };
    return Promise.all(nodeIds.map((id) => ProductBarHarness.boundsOf(debug, id)));
  }

  async overflowControl(): Promise<LinkBox | undefined> {
    const [count, ...others] = await ProductBarHarness.linkBoxesOf(this.contents, ProductBarHarness.controls.overflow);
    if (others.length) throw new Error("Expected at most one overflow count.");
    return count;
  }

  async clickOverflow(): Promise<void> {
    const count = await this.overflowControl();
    if (!count) throw new Error("The bar has no overflow count.");
    await ProductBarHarness.activate(this.contents, count, "plain");
  }

  webControls(): Promise<LinkBox[]> {
    return ProductBarHarness.linkBoxesOf(this.contents, ProductBarHarness.controls.web, true);
  }

  macControls(): Promise<LinkBox[]> {
    return ProductBarHarness.linkBoxesOf(this.contents, ProductBarHarness.controls.mac, true);
  }

  static launchActionsOf(contents: WebContents): Promise<LinkBox[]> {
    return ProductBarHarness.linkBoxesOf(contents, ProductBarHarness.controls.launchActions);
  }

  static shortcutsOf(contents: WebContents): Promise<LinkBox[]> {
    return ProductBarHarness.linkBoxesOf(contents, ProductBarHarness.controls.shortcuts, true);
  }

  static macShortcutsOf(contents: WebContents): Promise<LinkBox[]> {
    return ProductBarHarness.linkBoxesOf(contents, ProductBarHarness.controls.macShortcuts, true);
  }

  static async pinControl(contents: WebContents, location: "row" | "picker"): Promise<LinkBox> {
    const selector = location === "row" ? ProductBarHarness.controls.rowPin : ProductBarHarness.controls.pickerPin;
    const [pin, ...others] = await ProductBarHarness.linkBoxesOf(contents, selector);
    if (!pin || others.length) throw new Error(`Expected one pin control in the ${location}.`);
    return pin;
  }

  /** Web choices exclude the title, which names the active product too. */
  links(): Promise<BarLink[]> {
    return ProductBarHarness.linksOf(this.contents);
  }

  static async linksOf(contents: WebContents): Promise<BarLink[]> {
    return (await ProductBarHarness.linkBoxesOf(contents, ProductBarHarness.controls.web)).map(({ name, selected }) => ({ name, selected }));
  }

  /** The links of a bar with ChatGPT and Claude, in this order, that marks the product with the name `name`. */
  static marking(name: string): BarLink[] {
    return [ProductBarHarness.chatGpt, ProductBarHarness.claude].map((product) => ({ name: `${product.name}, Web`, selected: product.name === name }));
  }

  static waitForLaunchAlert(contents: WebContents) {
    return Poll.until("visible Mac launch alert", () => ProductBarHarness.launchAlertOf(contents), ProductBarHarness.loadTimeout);
  }

  static async launchAlertOf(contents: WebContents) {
    if (contents.isLoading()) return undefined;
    const selector = 'section[role="alertdialog"]';
    const { debugger: debug } = contents;
    const attached = debug.isAttached();
    if (!attached) debug.attach();
    try {
      const { root } = (await debug.sendCommand("DOM.getDocument")) as { root: { nodeId: number } };
      const { nodeId } = (await debug.sendCommand("DOM.querySelector", { nodeId: root.nodeId, selector })) as { nodeId: number };
      if (!nodeId) return undefined;
      const { nodes } = (await debug.sendCommand("Accessibility.getPartialAXTree", { nodeId, fetchRelatives: false })) as {
        nodes: { ignored: boolean; role?: { value: string }; name?: { value: string }; description?: { value: string } }[];
      };
      const [alert] = nodes;
      if (alert?.ignored || alert?.role?.value !== "alertdialog") return undefined;
      const bounds = await ProductBarHarness.boundsOf(debug, nodeId);
      if (bounds.width <= 0 || bounds.height <= 0) return undefined;
      const links = await ProductBarHarness.launchActionsOf(contents);
      return { name: alert.name?.value, description: alert.description?.value, actions: links.map(({ name }) => name) };
    } finally {
      if (!attached) debug.detach();
    }
  }

  static async titleOf(contents: WebContents): Promise<Title> {
    const { name, expanded } = await ProductBarHarness.titleBox(contents);
    const suffix = ", Web";
    if (!name.endsWith(suffix) || (expanded !== "true" && expanded !== "false")) throw new Error("Expected a Web title with an expanded state.");
    return { name: name.slice(0, -suffix.length), expanded: expanded === "true" };
  }

  static waitForTitle(contents: WebContents, name: string, expanded: boolean): Promise<Title> {
    return Poll.until(
      `${name} title with expanded=${expanded}`,
      async () => {
        if (contents.isLoading() || contents.isCrashed()) return undefined;
        const title = await ProductBarHarness.titleOf(contents).catch(() => undefined);
        return title?.name === name && title.expanded === expanded ? title : undefined;
      },
      ProductBarHarness.loadTimeout,
    );
  }

  titleControl(inspectIcon = true): Promise<LinkBox> {
    return ProductBarHarness.titleBox(this.contents, inspectIcon);
  }

  /** Emulate document focus and the native focus check without activating the test window. */
  async focusForKeyboard(t: TestContext): Promise<void> {
    await ProductBarHarness.emulateFocus(this.contents);
    t.mock.method(this.contents, "isFocused", () => true);
  }

  private static async emulateFocus(contents: WebContents): Promise<void> {
    contents.debugger.attach();
    await contents.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
  }

  press(key: "Tab" | "Shift+Tab" | "Up" | "Down" | "Enter" | "Escape"): void {
    const keyCode = key === "Shift+Tab" ? "Tab" : key;
    const modifiers: "shift"[] = key === "Shift+Tab" ? ["shift"] : [];
    this.contents.sendInputEvent({ type: "keyDown", keyCode, modifiers });
    if (key === "Enter") this.contents.sendInputEvent({ type: "char", keyCode: "\r" });
    this.contents.sendInputEvent({ type: "keyUp", keyCode, modifiers });
  }

  /** True when the bar consumed the keydown. */
  async pressEscape(): Promise<boolean> {
    const received = once(this.contents, "before-input-event", { signal: AbortSignal.timeout(ProductBarHarness.loadTimeout) });
    this.press("Escape");
    const [event, input] = await received;
    if (input.type !== "keyDown" || input.key !== "Escape") throw new Error("Expected Escape keydown.");
    return event.defaultPrevented;
  }

  async focusedLink(): Promise<string | undefined> {
    const [link] = await ProductBarHarness.linkBoxesOf(this.contents, "a:focus");
    return link?.name;
  }

  async waitForFocus(scope: keyof typeof ProductBarHarness.controls, name: string): Promise<void> {
    const selector = ProductBarHarness.controls[scope];
    await Poll.until(
      `visible focus on ${name}`,
      async () => {
        if (this.contents.isLoading()) return undefined;
        const [link] = await ProductBarHarness.linkBoxesOf(this.contents, `${selector}:focus-visible`);
        return link?.name === name ? true : undefined;
      },
      ProductBarHarness.loadTimeout,
    );
  }

  /**
   * Each address that the bar with the page `contents` starts to load from
   * now, in their order. The bar loads each page with `loadURL()`. Thus the
   * list also has a load that a next load stops before it ends.
   */
  static loadsOf(contents: WebContents): readonly string[] {
    const loads: string[] = [];
    ProductBarHarness.observeLoads(contents, (url) => loads.push(url));
    return loads;
  }

  static observeLoads(contents: WebContents, observe: (url: string) => void): void {
    const load = contents.loadURL.bind(contents);
    contents.loadURL = (url, options) => {
      observe(url);
      return load(url, options);
    };
  }

  /** Hold the next load promise. All later loads go directly to Electron. */
  static holdNextLoad(contents: WebContents): PromiseWithResolvers<void> {
    const held = Promise.withResolvers<void>();
    const load = contents.loadURL;
    contents.loadURL = () => {
      contents.loadURL = load;
      return held.promise;
    };
    return held;
  }

  /** Opens the picker and selects a Web product. */
  async click(name: string, click: BarClick = "plain"): Promise<void> {
    await ProductBarHarness.toggleTitleIn(this.contents);
    await ProductBarHarness.clickIn(this.contents, name, click);
  }

  clickOutside(): void {
    const { width, height } = this.bar.view.getBounds();
    WindowInput.click(this.window, { x: width - 1, y: height - 1 });
  }

  static async toggleTitleIn(contents: WebContents): Promise<void> {
    await ProductBarHarness.activate(contents, await ProductBarHarness.titleBox(contents), "plain");
  }

  /** Pin from the closed title, using the same links as the employee. */
  static async pinIn(contents: WebContents): Promise<void> {
    await ProductBarHarness.toggleTitleIn(contents);
    await ProductBarHarness.clickPinIn(contents, "picker", "Pin menu");
  }

  static async clickPinIn(contents: WebContents, location: "row" | "picker", label: "Pin menu" | "Unpin menu"): Promise<void> {
    const pin = await ProductBarHarness.pinControl(contents, location);
    if (pin.name !== label) throw new Error(`Expected ${label} in the ${location}, found ${pin.name}.`);
    await ProductBarHarness.activate(contents, pin, "plain");
  }

  /** Selects an entry in the open picker, also in a window without focus. */
  static async clickIn(contents: WebContents, name: string, click: BarClick = "plain"): Promise<void> {
    const link = (await ProductBarHarness.linkBoxesOf(contents, ProductBarHarness.controls.web)).find((each) => each.name === `${name}, Web`);
    if (link === undefined) throw new Error(`The bar has no link ${name}.`);
    await ProductBarHarness.activate(contents, link, click);
  }

  static async clickMacIn(contents: WebContents, name: string): Promise<void> {
    const links = await ProductBarHarness.linkBoxesOf(contents, ProductBarHarness.controls.mac);
    const link = links.find((each) => each.name === `Open ${name}, Mac app`);
    if (!link) throw new Error(`The picker has no Mac app named ${name}.`);
    await ProductBarHarness.activate(contents, link, "plain");
  }

  static async clickLaunchActionIn(contents: WebContents, name: "Dismiss" | "Try again"): Promise<void> {
    const links = await ProductBarHarness.launchActionsOf(contents);
    const link = links.find((each) => each.name === name);
    if (!link) throw new Error(`The launch alert has no action named ${name}.`);
    await ProductBarHarness.activate(contents, link, "plain");
  }

  static async clickShortcutIn(contents: WebContents, name: string): Promise<void> {
    await ProductBarHarness.clickShortcut(contents, await ProductBarHarness.shortcutsOf(contents), `${name}, Web`);
  }

  static async clickMacShortcutIn(contents: WebContents, name: string): Promise<void> {
    await ProductBarHarness.clickShortcut(contents, await ProductBarHarness.macShortcutsOf(contents), `Open ${name}, Mac app`);
  }

  /** Opening a Mac app or reselecting the web page needs no redraw of the closed title. */
  private static async clickShortcut(contents: WebContents, links: LinkBox[], name: string): Promise<void> {
    const link = links.find((each) => each.name === name);
    if (!link) throw new Error(`The title has no shortcut for ${name}.`);
    const clicked = once(contents, "will-navigate", { signal: AbortSignal.timeout(ProductBarHarness.loadTimeout) });
    ProductBarHarness.sendClick(contents, link.bounds, "plain");
    await clicked;
  }

  private static async activate(contents: WebContents, { name, bounds }: LinkBox, click: BarClick): Promise<void> {
    const loaded = once(contents, "did-finish-load", { signal: AbortSignal.timeout(ProductBarHarness.loadTimeout) });
    ProductBarHarness.sendClick(contents, bounds, click);
    await loaded.catch(() => {
      throw new Error(`The bar did not load its page again in ${ProductBarHarness.loadTimeout} ms after the click on ${name}.`);
    });
  }

  private static sendClick(contents: WebContents, bounds: Rectangle, click: BarClick): void {
    const x = Math.round(bounds.x + bounds.width / 2);
    const y = Math.round(bounds.y + bounds.height / 2);
    const button = click === "middle-button" ? "middle" : "left";
    const modifiers: ("meta" | "control")[] = click === "new-window-key" ? [process.platform === "darwin" ? "meta" : "control"] : [];
    for (const type of ["mouseDown", "mouseUp"] as const) contents.sendInputEvent({ type, x, y, button, clickCount: 1, modifiers });
  }

  /** Kills the process of the page of the bar, as the system can do when it has no memory. Resolves when the process is gone. */
  crash(): Promise<void> {
    return ProductBarHarness.crashIn(this.contents);
  }

  static async crashIn(contents: WebContents): Promise<void> {
    const pid = contents.getOSProcessId();
    // On POSIX, the process ID 0 kills the process group, thus also the test runner. The ID -1 kills all processes of the user.
    if (pid <= 0) throw new Error(`The bar has no process: its process ID is ${pid}.`);
    const gone = once(contents, "render-process-gone");
    process.kill(pid, "SIGKILL");
    await gone;
  }

  /** Closes the window and the bar. */
  async close(): Promise<void> {
    if (this.contents.debugger.isAttached()) this.contents.debugger.detach();
    this.contents.session.webRequest.onBeforeRequest(null);
    await this.bar.close();
    if (!this.window.isDestroyed()) this.window.destroy();
  }

  private static async titleBox(contents: WebContents, inspectIcon = false): Promise<LinkBox> {
    const [title, ...others] = await ProductBarHarness.linkBoxesOf(contents, ProductBarHarness.controls.title, inspectIcon);
    if (!title || others.length) throw new Error("Expected one title link.");
    return title;
  }

  private static async boundsOf(debug: WebContents["debugger"], nodeId: number): Promise<Rectangle> {
    const { model } = (await debug.sendCommand("DOM.getBoxModel", { nodeId })) as { model: { border: number[] } };
    const [x, y, right, , , bottom] = model.border;
    return { x, y, width: right - x, height: bottom - y };
  }

  private static async iconOf(debug: WebContents["debugger"], nodeId: number): Promise<LinkBox["icon"]> {
    const selector = '.service-icon[aria-hidden="true"]';
    const { nodeId: icon } = (await debug.sendCommand("DOM.querySelector", { nodeId, selector })) as { nodeId: number };
    if (!icon) return undefined;
    const bounds = await ProductBarHarness.boundsOf(debug, icon);
    if (bounds.width <= 0 || bounds.height <= 0) return undefined;
    const { node } = (await debug.sendCommand("DOM.describeNode", { nodeId: icon, depth: 1 })) as {
      node: { localName: string; children: { nodeId: number; localName: string; nodeValue: string }[] };
    };
    if (node.localName === "svg" && node.children.some((child) => child.localName === "path")) return { mark: "logo", bounds };
    const [text] = node.children;
    return { mark: text.nodeValue, bounds, text: await ProductBarHarness.boundsOf(debug, text.nodeId) };
  }

  /** Read the accessible name and rendered bounds without running a script in the bar. */
  private static async linkBoxesOf(contents: WebContents, selector: string, inspectIcon = false): Promise<LinkBox[]> {
    const { debugger: debug } = contents;
    const attached = debug.isAttached();
    if (!attached) debug.attach();
    try {
      const { root } = (await debug.sendCommand("DOM.getDocument", { depth: inspectIcon ? -1 : 1 })) as { root: { nodeId: number } };
      const { nodeIds } = (await debug.sendCommand("DOM.querySelectorAll", { nodeId: root.nodeId, selector })) as { nodeIds: number[] };
      const boxes: LinkBox[] = [];
      const { overflow, shortcuts, macShortcuts } = ProductBarHarness.controls;
      for (const nodeId of nodeIds) {
        // Only responsive links may have no layout box. An ignored visible link is an error.
        if (selector === overflow || selector === shortcuts || selector === macShortcuts) {
          const { quads } = (await debug.sendCommand("DOM.getContentQuads", { nodeId })) as { quads: number[][] };
          if (!quads.length) continue;
        }
        const { nodes } = (await debug.sendCommand("Accessibility.getPartialAXTree", { nodeId, fetchRelatives: false })) as {
          nodes: { ignored: boolean; role?: { value: string }; name?: { value: string } }[];
        };
        const [link] = nodes;
        if (link?.ignored || link?.role?.value !== "link" || !link.name?.value) throw new Error("Expected a named link in the accessibility tree.");
        const { attributes } = (await debug.sendCommand("DOM.getAttributes", { nodeId })) as { attributes: string[] };
        const values = new Map<string, string>();
        for (let i = 0; i < attributes.length; i += 2) values.set(attributes[i], attributes[i + 1]);
        let text: string | undefined;
        if (selector === overflow) {
          const { node } = (await debug.sendCommand("DOM.describeNode", { nodeId, depth: 1 })) as {
            node: { children: { nodeValue: string }[] };
          };
          text = node.children.map((child) => child.nodeValue).join("").trim();
        }
        boxes.push({
          text,
          name: link.name.value,
          selected: values.get("aria-current") === "page",
          expanded: values.get("aria-expanded"),
          bounds: await ProductBarHarness.boundsOf(debug, nodeId),
          tooltip: values.get("title"),
          icon: inspectIcon ? await ProductBarHarness.iconOf(debug, nodeId) : undefined,
        });
      }
      return boxes;
    } finally {
      if (!attached) debug.detach();
    }
  }
}

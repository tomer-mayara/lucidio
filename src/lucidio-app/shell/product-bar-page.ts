import type { Product } from "../audit-log/capture-record.ts";
import type { WebProduct } from "../capture/web-product.ts";
import type { MacLaunchFailure } from "./mac-app-launch.ts";
import { ServiceLogos } from "./service-logos.ts";

/** The icon key defaults to the product ID. Unknown keys use initials. */
export type BarProduct<Key extends string = Product> = Pick<WebProduct, "name"> & { readonly id: Key; readonly icon?: string };

interface Choice<Key extends string> {
  readonly id: Key;
  readonly escapedName: string;
  readonly labels: string;
  readonly href: string;
  readonly mark: string;
  readonly content: string;
}

interface RowLayout {
  readonly min: number;
  readonly visible: number;
  readonly hidden: number;
  readonly countWidth: number;
}

interface BarState {
  readonly open?: boolean;
  readonly failure?: MacLaunchFailure;
  readonly pinned?: boolean;
  readonly focusTitle?: boolean;
  readonly focusOverflow?: boolean;
  readonly width?: number;
}

type BarAction<Key extends string> =
  | { kind: "overflow" }
  | { kind: "toggle" }
  | { kind: "dismiss" }
  | { kind: "pin"; pinned: boolean }
  | { kind: "web"; id: Key }
  | { kind: "mac"; id: string };

// Pixel widths shared by the media queries and the navigation checks.
const row = {
  inset: 8, macInset: 78, title: 48, wideTitle: 103, web: 52, apps: 82, gap: 4,
  slot: 34, pinGap: 5, pin: 28, drag: 28,
};

/** The script-free title, picker and alerts. Electron intercepts each link before navigation. */
export class ProductBarPage<Key extends string = Product> {
  static readonly height = 36;
  // Fragment links do not cause Electron to send will-navigate.
  private static readonly linkStart = "lucidio-product-bar:";
  private static readonly toggle = `${ProductBarPage.linkStart}toggle`;
  private static readonly dismiss = `${ProductBarPage.linkStart}dismiss`;
  private static readonly retry = `${ProductBarPage.linkStart}retry`;
  private static readonly pin = `${ProductBarPage.linkStart}pin`;
  private static readonly unpin = `${ProductBarPage.linkStart}unpin`;
  private static readonly addressStart = "data:text/html;charset=utf-8,";
  private static readonly style = `
    * { box-sizing: border-box; }
    html, body { height: 100%; margin: 0; overflow: hidden; background: transparent; }
    body {
      --row: ${ProductBarPage.height}px;
      --inset: ${row.inset}px;
      --muted: color-mix(in srgb, CanvasText 66%, Canvas);
      --line: color-mix(in srgb, CanvasText 14%, transparent);
      --hover: color-mix(in srgb, CanvasText 8%, transparent);
      --accent: light-dark(#0767cf, #80bbff);
      color-scheme: light dark;
      color: CanvasText;
      font: 13px system-ui, sans-serif;
      user-select: none;
    }
    body.mac { --inset: ${row.macInset}px; }
    header {
      display: flex;
      align-items: center;
      height: var(--row);
      padding: 0 ${row.drag}px 0 var(--inset);
      background: color-mix(in srgb, CanvasText 4%, Canvas);
      border-bottom: 1px solid var(--line);
    }
    .mac header { app-region: drag; }
    a {
      display: flex;
      align-items: center;
      border-radius: 7px;
      color: inherit;
      text-decoration: none;
      white-space: nowrap;
      -webkit-user-drag: none;
      app-region: no-drag;
    }
    a:not(.outside):hover, a[aria-expanded="true"] { background: var(--hover); }
    a:not(.outside):focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
    .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .service-icon { flex: none; width: 16px; height: 16px; }
    span.service-icon {
      display: grid;
      place-items: center;
      border-radius: 5px;
      background: color-mix(in srgb, var(--accent) 16%, Canvas);
      color: CanvasText;
      font: 600 9px/1 system-ui, sans-serif;
    }
    nav .service-icon, .failure .service-icon { width: 20px; height: 20px; font-size: 11px; }
    .service-icon.pair { font-family: ui-monospace, monospace; font-size: 7px; }
    nav .service-icon.pair, .failure .service-icon.pair { font-size: 9px; }
    header a { height: 28px; justify-content: center; }
    .title { width: 188px; min-width: 0; padding: 0 9px; gap: 8px; font-weight: 600; }
    .web svg, .mac-apps svg, .chevron { flex: none; fill: none; stroke: currentColor; stroke-width: 1.6; color: var(--muted); }
    .web, .mac-apps {
      display: flex;
      align-items: center;
      white-space: nowrap;
      gap: 4px;
      padding-left: 9px;
      border-left: 1px solid var(--line);
      color: var(--muted);
      font-size: 12px;
      font-weight: 500;
    }
    [aria-expanded="true"] .chevron { transform: rotate(180deg); }
    .pinned .title { flex: none; width: ${row.title}px; padding: 0 7px; gap: 5px; margin-right: ${row.gap}px; }
    .pinned .title .name, .overflow { display: none; }
    .overflow { color: var(--muted); font-weight: 600; font-size: 12px; font-variant-numeric: tabular-nums; }
    .pinned .web, .mac-apps { margin-right: ${row.gap}px; padding-left: 5px; }
    .pinned .web { width: ${row.web}px; }
    .mac-apps { width: ${row.apps}px; margin-left: ${row.gap}px; }
    .shortcuts { display: flex; }
    .shortcuts a { position: relative; width: ${row.slot}px; }
    .shortcuts .service-icon { width: 18px; height: 18px; }
    .shortcuts a[aria-current] {
      background: light-dark(white, #ffffff25);
      box-shadow: 0 1px 2px #0001, inset 0 0 0 1px var(--line);
    }
    .shortcuts a[aria-current]::after {
      content: "";
      position: absolute;
      bottom: 1px;
      width: 12px;
      height: 2px;
      border-radius: 2px;
      background: var(--accent);
    }
    header .pin { flex: none; width: ${row.pin}px; margin-left: ${row.pinGap}px; color: var(--accent); }
    .pin svg { width: 16px; height: 16px; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.8; }
    a.outside {
      position: fixed;
      inset: var(--row) 0 0;
      background: transparent;
      border-radius: 0;
      cursor: default;
      outline: none;
    }
    section {
      --width: 256px;
      position: relative;
      z-index: 1;
      display: flex;
      flex-direction: column;
      width: min(var(--width), 100vw - 16px);
      max-height: calc(100vh - var(--row) - 14px);
      overflow-y: auto;
      margin: 6px 0 0 clamp(8px, 100vw - var(--width) - 8px, var(--inset));
      padding: 7px;
      border: 1px solid var(--line);
      border-radius: 14px;
      background: light-dark(Canvas, #28282b);
      box-shadow: 0 8px 26px #0002, 0 2px 6px #0001;
    }
    .heading { display: flex; align-items: center; justify-content: space-between; margin: 3px 4px 8px 10px; }
    h1 { margin: 0; font-size: 15px; font-weight: 600; }
    .heading .pin {
      gap: 5px;
      padding: 0 9px;
      height: 27px;
      font-size: 12px;
      font-weight: 500;
      background: color-mix(in srgb, CanvasText 4%, transparent);
      box-shadow: 0 0 0 1px var(--line);
    }
    .heading .pin svg { width: 14px; height: 14px; }
    section:has(.column + .column) { --width: 406px; }
    /* Scroll the panel only when the headings and one choice cannot fit. */
    .groups { display: flex; min-height: 60px; --gutter: 6px; }
    .column { display: flex; flex-direction: column; flex: 1; min-width: 0; }
    .column:first-child:not(:only-child) { padding-right: var(--gutter); }
    .column + .column { padding-left: var(--gutter); border-left: 1px solid var(--line); }
    h2 { margin: 0 10px 4px; color: var(--muted); font-size: 12px; font-weight: 500; }
    /* Keep keyboard focus in view on resize without moving a row under a pointer press. */
    nav { overflow-y: auto; scroll-snap-type: y proximity; }
    nav a:focus-visible { scroll-snap-align: start; }
    nav a { gap: 10px; height: 40px; padding: 0 10px; font-size: 14px; }
    nav a[aria-current] { font-weight: 600; background: color-mix(in srgb, var(--accent) 12%, transparent); }
    nav a[aria-current]:hover { background: color-mix(in srgb, var(--accent) 20%, transparent); }
    .check { color: var(--accent); font-size: 16px; }
    .external { color: var(--muted); font-size: 16px; }
    .failure {
      --width: 356px;
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      gap: 4px 10px;
      padding: 15px;
    }
    .failure h1 {
      line-height: 20px;
      overflow-wrap: anywhere;
      overflow: hidden;
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
    }
    .failure p { grid-column: 2; margin: 0; color: var(--muted); line-height: 17px; text-wrap: pretty; }
    footer { grid-column: 1 / -1; display: flex; justify-content: end; gap: 8px; margin-top: 10px; }
    footer a { height: 28px; padding: 0 14px; background: var(--hover); font-weight: 500; }
    footer a:not(.retry):hover { background: var(--line); }
    footer .retry { background: var(--accent); color: Canvas; }
    footer .retry:hover { background: color-mix(in srgb, var(--accent) 85%, CanvasText); }
    footer a.retry:focus-visible { outline-offset: 2px; }
    @media (width < 390px) {
      .groups { --gutter: 3px; }
      .column:not(:only-child) h2 { margin-inline: 5px; }
      .column:not(:only-child) a { gap: 5px; padding: 0 5px; font-size: 13px; }
    }
    @media (height < 220px) {
      .failure { padding: 6px 10px; row-gap: 2px; }
      .failure p { grid-column: 1 / -1; }
    }
    @media (height < 180px) {
      .failure h1 { -webkit-line-clamp: 1; }
      footer { margin-top: 0; }
    }
    @media (height < 166px) {
      section { margin-top: 4px; max-height: calc(100vh - var(--row) - 8px); padding-block: 4px; }
      .heading { margin-block: 0 3px; }
    }
  `;
  private static readonly globe = `<svg aria-hidden="true" width="14" height="14" viewBox="0 0 20 20">
    <circle cx="10" cy="10" r="8.5"/><ellipse cx="10" cy="10" rx="3.7" ry="8.5"/><path d="M1.5 10h17"/>
  </svg>`;
  private static readonly laptop = `<svg aria-hidden="true" width="14" height="14" viewBox="0 0 20 20">
    <rect x="3" y="3.5" width="14" height="11" rx="1.5"/><path stroke-linecap="round" d="M1 16.5h18"/>
  </svg>`;
  private static readonly chevron = `<svg class="chevron" aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
    <path stroke-linecap="round" stroke-linejoin="round" d="m2.5 4.5 3.5 3.5 3.5-3.5"/>
  </svg>`;

  private readonly rowStyle: string;
  private readonly layouts: readonly RowLayout[];
  private readonly web: readonly Choice<Key>[];
  private readonly apps: readonly Choice<string>[];

  constructor(products: readonly BarProduct<Key>[], private readonly mac = false, macApps: readonly BarProduct<string>[] = []) {
    this.web = products.map((product) => ProductBarPage.choice("web", product));
    this.apps = macApps.map((app) => ProductBarPage.choice("mac", app));
    const total = products.length + macApps.length;
    const inset = mac ? row.macInset : row.inset;
    const base = inset + row.title + row.gap + row.web + row.gap + row.pinGap + row.pin + row.drag;
    const widthFor = (visible: number) => base + visible * row.slot + (visible > products.length ? row.apps + 2 * row.gap : 0);
    const full = widthFor(total);
    const layouts: RowLayout[] = [];
    for (let visible = 1; visible < total; visible++) {
      const hidden = total - visible;
      const countWidth = row.slot + Math.max(0, String(hidden).length - 2) * 8;
      const min = widthFor(visible) + countWidth;
      // Prefer the last icon to +1 unless the icon needs a new group label.
      if (min < full) layouts.push({ min, visible, hidden, countWidth });
    }
    layouts.push({ min: full, visible: total, hidden: 0, countWidth: 0 });
    this.layouts = layouts;
    this.rowStyle = this.shortcutStyle(full);
  }

  private shortcutStyle(full: number): string {
    const layouts = this.layouts;
    const overflow = layouts.slice(0, -1).map(({ min, visible, hidden, countWidth }, index) => {
      const hide = visible <= this.web.length
        ? `.web-links a:nth-child(n+${visible + 1}), .mac-apps, .app-links`
        : `.app-links a:nth-child(n+${visible - this.web.length + 1})`;
      return `
        @media (${min}px <= width < ${layouts[index + 1].min}px) {
          ${hide} { display: none; }
          .overflow[data-count="${hidden}"] { display: flex; width: ${countWidth}px; }
        }`;
    });
    return `
      @media (width < ${layouts[0].min}px) {
        .pinned .web, .mac-apps, .shortcuts { display: none; }
      }
      ${overflow.join("")}
      @media (width > 410px) and (width >= ${full + row.wideTitle - row.title}px) {
        .pinned .title { width: ${row.wideTitle}px; padding: 0 9px; gap: 8px; }
        .pinned .title .service-icon { display: none; }
        .pinned .title .name { display: block; }
      }
    `;
  }

  private static choice<Id extends string>(kind: "web" | "mac", { id, name, icon = id }: BarProduct<Id>): Choice<Id> {
    const label = ProductBarPage.text(name);
    const mark = ServiceLogos.svg(icon) ?? ProductBarPage.initials(name);
    const href = `${ProductBarPage.linkStart}${kind}/${encodeURIComponent(id)}`;
    const title = kind === "web" ? `${label}, Web` : `Open ${label}, Mac app`;
    const labels = `aria-label="${title}" title="${title}"`;
    return { id, escapedName: label, labels, href, mark, content: `${mark}<span class="name">${label}</span>` };
  }

  /** The window and the View menu offer the same picker. */
  static hasPicker(webCount: number, macCount = 0, recordsTraffic = false): boolean {
    return !recordsTraffic && webCount > 0 && webCount + macCount >= 2;
  }

  html(selected: Key, state: BarState = {}): string {
    const { open = false, pinned = false, focusTitle, focusOverflow, width = Infinity } = state;
    const active = this.web.find(({ id }) => id === selected);
    if (!active) throw new Error("The title requires an offered product.");
    const failed = this.failedApp(state);
    const overlay = open || failed !== undefined;
    const focusCount = !overlay && pinned && focusOverflow ? this.layoutAt(width)?.hidden : 0;
    const autofocus = !overlay && (focusTitle || (focusOverflow && !focusCount)) ? " autofocus" : "";
    const web = `<span class="web">${ProductBarPage.globe}Web</span>`;
    return [
      "<!DOCTYPE html>",
      '<html lang="en">',
      "<head>",
      '<meta charset="utf-8">',
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`,
      "<title>Switch agent</title>",
      `<style>\n${ProductBarPage.style}${pinned ? this.rowStyle : ""}\n</style>`,
      "</head>",
      this.mac ? '<body class="mac">' : "<body>",
      pinned ? '<header class="pinned">' : "<header>",
      `<a class="title" href="${ProductBarPage.toggle}" ${active.labels} aria-expanded="${open}"${autofocus}>`,
      `${active.content}${pinned ? "" : web}${ProductBarPage.chevron}</a>`,
      pinned ? web + this.shortcuts(selected, open, focusCount) : "",
      "</header>",
      open ? this.picker(selected, pinned) : "",
      failed ? ProductBarPage.alert(failed.app, failed.reason) : "",
      overlay ? `<a class="outside" href="${ProductBarPage.dismiss}" aria-hidden="true" tabindex="-1"></a>` : "",
      "</body>",
      "</html>",
    ].join("\n");
  }

  address(selected: Key, state: BarState = {}): string {
    return `${ProductBarPage.addressStart}${encodeURIComponent(this.html(selected, state))}`;
  }

  /** Accept only links that are present in the current state. */
  actionOf(address: string, state: BarState): BarAction<Key> | undefined {
    const { open, pinned, width = Infinity } = state;
    const failed = this.failedApp(state);
    if (address === ProductBarPage.toggle) return { kind: "toggle" };
    if ((open || failed) && address === ProductBarPage.dismiss) return { kind: "dismiss" };
    if (failed && address === ProductBarPage.retry) return { kind: "mac", id: failed.app.id };
    if (open && !pinned && address === ProductBarPage.pin) return { kind: "pin", pinned: true };
    if (pinned && address === ProductBarPage.unpin) return { kind: "pin", pinned: false };

    if (!open && !pinned) return undefined;
    const layout = pinned ? this.layoutAt(width) : undefined;
    if (layout?.hidden && address === ProductBarPage.overflowLink(layout.hidden)) return { kind: "overflow" };
    const visible = open ? Infinity : layout?.visible ?? 0;
    const product = this.web.find(({ href }, index) => index < visible && href === address);
    if (product) return { kind: "web", id: product.id };
    const app = this.apps.find(({ href }, index) => this.web.length + index < visible && href === address);
    return app && { kind: "mac", id: app.id };
  }

  private layoutAt(width: number) {
    return this.layouts.findLast(({ min }) => width >= min);
  }

  private static overflowLink(hidden: number): string {
    return `${ProductBarPage.linkStart}overflow/${hidden}`;
  }

  private group(name: "Web" | "Mac apps", selected: Key, location: "row" | "picker"): string {
    const web = name === "Web";
    const choices = web ? this.web : this.apps;
    if (!choices.length) return "";
    const links = choices.map(({ id, labels, href, mark, content }) => {
      const active = web && id === selected;
      const current = active ? ' aria-current="page"' : "";
      const focus = active && location === "picker" ? " autofocus focusgroupstart" : "";
      const check = active ? '<span class="check" aria-hidden="true">✓</span>' : "";
      const indicator = web ? check : '<span class="external" aria-hidden="true">↗</span>';
      const body = location === "row" ? mark : content + indicator;
      return `<a href="${href}" ${labels}${current}${focus}>${body}</a>`;
    }).join("");
    if (location === "row") {
      const label = web ? "" : `<span class="mac-apps">${ProductBarPage.laptop}Mac apps</span>`;
      return `${label}<div class="shortcuts ${web ? "web-links" : "app-links"}" role="group" aria-label="Pinned ${name}">${links}</div>`;
    }
    // Each group is one Tab stop. Up and Down move between choices in that group.
    return `<div class="column"><h2>${name}</h2><nav aria-label="${name}" focusgroup="menu">${links}</nav></div>`;
  }

  private shortcuts(selected: Key, open: boolean, focusCount = 0): string {
    return [
      this.group("Web", selected, "row"),
      this.group("Mac apps", selected, "row"),
      ...this.layouts.slice(0, -1).map(({ hidden }) => {
        const label = `Show ${hidden} more ${hidden === 1 ? "agent" : "agents"}`;
        return `<a class="overflow" data-count="${hidden}" href="${ProductBarPage.overflowLink(hidden)}" aria-label="${label}" title="${label}" aria-expanded="${open}"${focusCount === hidden ? " autofocus" : ""}>+${hidden}</a>`;
      }),
      ProductBarPage.pinLink(true, "row"),
    ].join("\n");
  }

  private picker(selected: Key, pinned: boolean): string {
    return [
      `<section><div class="heading"><h1>Switch agent</h1>${ProductBarPage.pinLink(pinned, "picker")}</div>`,
      `<div class="groups">${this.group("Web", selected, "picker")}${this.group("Mac apps", selected, "picker")}</div></section>`,
    ].join("\n");
  }

  private failedApp({ open, failure }: BarState) {
    if (open || !failure) return undefined;
    const app = this.apps.find(({ id }) => id === failure.id);
    return app && { app, reason: failure.reason };
  }

  private static alert(app: Choice<string>, reason: MacLaunchFailure["reason"]): string {
    const title = `Couldn’t open ${app.escapedName} for Mac`;
    const advice = reason === "unavailable" ? "Check that the app is installed." : "Try again or open the app from Applications.";
    return [
      '<section class="failure" role="alertdialog" aria-labelledby="problem" aria-describedby="advice">',
      app.mark,
      `<h1 id="problem" title="${title}">${title}</h1>`,
      `<p id="advice">${advice}</p>`,
      "<footer>",
      `<a href="${ProductBarPage.dismiss}" autofocus>Dismiss</a>`,
      `<a class="retry" href="${ProductBarPage.retry}">Try again</a>`,
      "</footer></section>",
    ].join("\n");
  }

  private static pinLink(pinned: boolean, location: "row" | "picker"): string {
    const href = pinned ? ProductBarPage.unpin : ProductBarPage.pin;
    const label = pinned ? "Unpin menu" : "Pin menu";
    const icon = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="${pinned ? "currentColor" : "none"}">
      <path d="M12 3l9 9M13.5 4.5 9 9l-4 1-1 1 9 9 1-1 1-4 4.5-4.5Z"/><path d="m8.5 15.5-6 6"/>
    </svg>`;
    return `<a class="pin" href="${href}" aria-label="${label}" title="${label}">${icon}${location === "picker" ? label : ""}</a>`;
  }

  private static initials(name: string): string {
    const words = name.match(/\S+/gu) ?? [];
    // Some letters expand on uppercasing, for example ß becomes SS.
    const letters = words.slice(0, 2).map(([first]) => [...first.toUpperCase()][0]);
    const pair = letters.length === 2 ? " pair" : "";
    return `<span class="service-icon${pair}" aria-hidden="true">${ProductBarPage.text(letters.join("") || "?")}</span>`;
  }

  /** `value` as text of HTML, also in the value of an attribute. */
  private static text(value: string): string {
    return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
  }
}

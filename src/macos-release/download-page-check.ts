import { CheckResult } from "./check-result.ts";
import { DownloadPageAddress } from "./download-page-address.ts";
import { PackageAddress } from "./package-address.ts";
import { type MarkupAttribute, PageMarkup } from "./page-markup.ts";

/** A problem of the page, at an index of the page. */
interface PageProblem {
  readonly index: number;
  readonly text: string;
}

/** The first link to a package: its repository, as `<owner>/<repository>`. */
interface FirstRepository {
  /** The repository, in lower case: GitHub does not compare the names with their case. */
  readonly key: string;
  readonly name: string;
}

/**
 * The page check of the download page (rules 19 and 21 of the macOS plan).
 * `DownloadPage` makes the page, and `bun run download-page` writes it only
 * when this check passes. The check refuses:
 *
 * - `<script`, `<form`, `<iframe`, `<frame`, `<object` and `<embed`, in each
 *   place of the page, also in a comment;
 * - `<svg`, `<math`, `<select` and `<noscript`. In them, a browser reads the
 *   tags with other rules than `PageMarkup`;
 * - each attribute `on…`, for example `onload`;
 * - `http:`, in each place of the page;
 * - the attribute `http-equiv`, which can set a cookie or open another page;
 * - each absolute address: an address with a scheme, for example `https:` or
 *   `javascript:`, or that starts with two slashes or backslashes. The check
 *   reads each part of the value of each attribute (the parts between the
 *   spaces and the commas, as in `srcset`), the text after each quote and
 *   each `url(` of each style (a `<style>` element or a `style` attribute),
 *   and the text of the page. It accepts only one kind of absolute address:
 *   an `<a href>` link to a package in the GitHub Releases of the releases
 *   repository. All these links go to one repository, which has the name of
 *   `DownloadPageAddress`;
 * - a value of an attribute with a character reference or a control
 *   character, and a style with a backslash, a character reference or a
 *   control character that is not a line end. A browser decodes a character
 *   reference, removes a tab from an address, and reads a backslash in CSS as
 *   an escape, so the check cannot read the address as a browser does.
 *
 * A relative address, for example `releases.json` or `#check`, goes to the
 * host of the page, so the check accepts it. The check reads the tags as a
 * browser does, so it finds each address that the page can load. It can also
 * refuse an address that a browser does not load. It is a check of the page
 * that `DownloadPage` makes, not a filter for each HTML page.
 */
export class DownloadPageCheck {
  /** The name of the check, in its result. */
  static readonly checkName = "the download page has no script, no form, no frame, no attribute on…, no http: and no absolute address except the links to the packages (rules 19 and 21)";

  /** The tags that run a script, send a form, or show another page or a plugin. */
  private static readonly forbiddenTags = /<(?:script|form|iframe|frame|object|embed)/giu;
  /** The tags in which a browser reads the tags with other rules than `PageMarkup`. */
  private static readonly otherRuleTags = /<(?:svg|math|select|noscript)/giu;
  /** An address with no encryption, also with one slash or none. */
  private static readonly http = /http:/giu;
  /** An address with a scheme and a slash or a backslash after it, in each place of the page. */
  private static readonly addressInText = /[a-z][a-z0-9+.-]*:[\\/]/giu;
  /** The places in a style where an address can start: after a quote, and after `url(`. */
  private static readonly styleAddressStart = /["']|url\(/giu;
  /** The text at the start of an address in a style: after white space, up to white space, a quote or a bracket. */
  private static readonly styleAddress = /^[\t\n\f\r ]*([^\t\n\f\r "'()]*)/u;
  /** The start of an absolute address: a scheme, or two slashes or backslashes. */
  private static readonly absoluteStart = /^(?:[a-z][a-z0-9+.-]*:|[\\/]{2})/iu;

  private readonly problems: PageProblem[] = [];
  /** The parts of the page that have a problem already, or a link to a package: the index of the first character, and the index after the last. */
  private readonly readParts: [start: number, end: number][] = [];
  /** The repository of the first link to a package. */
  private firstRepository: FirstRepository | undefined;

  private constructor(private readonly html: string) {}

  /** Checks the HTML text of the download page. */
  static check(html: string): CheckResult {
    return new DownloadPageCheck(html).run();
  }

  private run(): CheckResult {
    for (const match of this.html.matchAll(DownloadPageCheck.forbiddenTags)) this.refuse(match.index, `the page has ${match[0]} (rule 21)`);
    for (const match of this.html.matchAll(DownloadPageCheck.otherRuleTags)) {
      this.refuse(match.index, `the page has ${match[0]}. The check cannot read the tags in it as each browser does (rule 21)`);
    }
    for (const match of this.html.matchAll(DownloadPageCheck.http)) this.refuse(match.index, `the page has ${match[0]} (rule 21)`);
    const markup = PageMarkup.read(this.html);
    for (const tag of markup.tags) {
      for (const attribute of tag.attributes) this.attribute(tag.name, attribute);
    }
    for (const style of markup.styles) this.style("the style", style.text, style.index);
    for (const match of this.html.matchAll(DownloadPageCheck.addressInText)) {
      if (!this.readParts.some(([start, end]) => match.index >= start && match.index < end)) {
        this.refuse(match.index, `the page has the absolute address ${this.addressAt(match.index)} outside a link to a package (rule 21)`);
      }
    }
    const problems = this.problems.toSorted((left, right) => left.index - right.index);
    return new CheckResult(
      DownloadPageCheck.checkName,
      problems.map((problem) => `Line ${this.html.slice(0, problem.index).split("\n").length}: ${problem.text}.`),
    );
  }

  private refuse(index: number, text: string): void {
    this.problems.push({ index, text });
  }

  /** Keeps the part of the page from `index`, with `length` characters, so that the check of the text does not refuse it again. */
  private read(index: number, length: number): void {
    this.readParts.push([index, index + length]);
  }

  /** Checks an attribute of the tag `tag`. */
  private attribute(tag: string, attribute: MarkupAttribute): void {
    if (attribute.name.startsWith("on")) {
      this.refuse(attribute.index, `<${tag}> has the attribute ${attribute.name} (rule 21)`);
    } else if (attribute.name === "http-equiv") {
      this.refuse(attribute.index, `<${tag}> has the attribute http-equiv, which can set a cookie or open another page (rule 19)`);
    } else if (attribute.name === "style") {
      this.style(`<${tag} style>`, attribute.value, attribute.valueIndex);
    } else {
      this.addresses(tag, attribute);
    }
  }

  /** Checks the addresses in the value of an attribute: each part between the spaces and the commas, as in `srcset`. */
  private addresses(tag: string, { name, value, valueIndex }: MarkupAttribute): void {
    const link = tag === "a" && name === "href";
    const packageAddress = link ? PackageAddress.parse(value) : undefined;
    if (packageAddress !== undefined) {
      this.read(valueIndex, value.length);
      this.packageLink(packageAddress, valueIndex);
      return;
    }
    const where = `<${tag} ${name}>`;
    if (value.includes("&") || [...value].some((character) => character < " ")) {
      this.read(valueIndex, value.length);
      this.refuse(valueIndex, `${where} has the character & or a control character, so the check cannot read its value (rule 21)`);
      return;
    }
    for (const part of value.matchAll(/[^ ,]+/gu)) {
      const [address] = part;
      if (!DownloadPageCheck.absoluteStart.test(address)) continue;
      this.read(valueIndex + part.index, address.length);
      this.refuse(
        valueIndex + part.index,
        link
          ? `${where} links to ${address}, which is not a package in the GitHub Releases of the releases repository (rule 21)`
          : `${where} has the absolute address ${address}. Only a link to a package has an absolute address (rule 21)`,
      );
    }
  }

  /** Checks a link to a package: it goes to the releases repository, and to the repository of the other links. */
  private packageLink(address: PackageAddress, index: number): void {
    const name = `${address.owner}/${address.repository}`;
    if (address.repository.toLowerCase() !== DownloadPageAddress.repository) {
      this.refuse(index, `<a href> links to a package in ${name}, which is not the releases repository ${DownloadPageAddress.repository} (rule 21)`);
      return;
    }
    const key = name.toLowerCase();
    if (this.firstRepository === undefined) {
      this.firstRepository = { key, name };
    } else if (this.firstRepository.key !== key) {
      this.refuse(
        index,
        `<a href> links to a package in ${name}, but the page also links to a package in ${this.firstRepository.name}. All the packages are in one releases repository (rule 21)`,
      );
    }
  }

  /**
   * Checks the CSS `css` of a style at `index` in the page. `where` names the
   * style in a problem. A text in quotes and the value of `url(…)` start
   * after a quote or after `url(`. A quote can be in a comment, so the check
   * reads the text after each quote.
   */
  private style(where: string, css: string, index: number): void {
    if (css.includes("\\") || css.includes("&") || [...css].some((character) => character < " " && character !== "\n")) {
      this.refuse(index, `${where} has a backslash, the character & or a control character that is not a line end, so the check cannot read its addresses (rule 21)`);
    }
    for (const match of css.matchAll(DownloadPageCheck.styleAddressStart)) {
      const start = match.index + match[0].length;
      const [text = "", address = ""] = DownloadPageCheck.styleAddress.exec(css.slice(start)) ?? [];
      if (!DownloadPageCheck.absoluteStart.test(address)) continue;
      const addressIndex = index + start + text.length - address.length;
      this.read(addressIndex, address.length);
      this.refuse(addressIndex, `${where} has the absolute address ${address} (rule 21)`);
    }
  }

  /** The address at `index` of the page, up to white space, a quote, a bracket or the punctuation at its end. */
  private addressAt(index: number): string {
    const end = this.html.slice(index).search(/[\s"'<>()]/u);
    return this.html.slice(index, end < 0 ? undefined : index + end).replace(/[.,;:!?]+$/u, "");
  }
}

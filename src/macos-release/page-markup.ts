/** An attribute of a start tag, as it is in the page. */
export interface MarkupAttribute {
  /** The name, with the letters A to Z in lower case, as a browser reads it. */
  readonly name: string;
  /** The index of the name in the page. */
  readonly index: number;
  /** The value, as it is in the page: no character reference is decoded. "" when the attribute has no value. */
  readonly value: string;
  /** The index of the value in the page. */
  readonly valueIndex: number;
}

/** A start tag of the page. */
interface MarkupTag {
  /** The name, with the letters A to Z in lower case. */
  readonly name: string;
  readonly attributes: readonly MarkupAttribute[];
}

/** The text of a `<style>` element. */
interface MarkupStyle {
  readonly text: string;
  /** The index of the text in the page. */
  readonly index: number;
}

/**
 * The start tags and the `<style>` elements of an HTML page, for the page
 * check of the download page (rule 21 of the macOS plan). It reads the page
 * with the rules of the HTML tokenizer, as a browser with scripts on does:
 *
 * - A start tag or an end tag ends at the first ">" that is not in a value in
 *   quotes. A value can be in double quotes, in single quotes or in no quotes.
 * - A comment ends at the first "-->" or "--!>". "<!-->" and "<!--->" are
 *   comments that end at once.
 * - A declaration, for example `<!DOCTYPE html>`, ends at the first ">".
 * - The text of `<title>`, `<textarea>`, `<style>`, `<xmp>`, `<iframe>`,
 *   `<noembed>`, `<noframes>`, `<noscript>` and `<script>` has no tag. It
 *   ends at the end tag of its element, with the letters in each case. After
 *   `<plaintext>`, the page has no tag.
 *
 * A browser reads the page with other rules in an SVG image, in a MathML
 * formula, in a `<select>`, in a `<noscript>` when scripts are off, and in a
 * `<script>` with "<!--". The page check refuses each of these tags. The
 * markup decodes no character reference.
 */
export class PageMarkup {
  /** The white space of HTML. */
  private static readonly whitespace = /[\t\n\f\r ]/u;
  /** The elements whose text has no tag, up to the end tag of the element. */
  private static readonly textElements: ReadonlySet<string> = new Set([
    "title",
    "textarea",
    "style",
    "xmp",
    "iframe",
    "noembed",
    "noframes",
    "noscript",
    "script",
  ]);

  /** Each start tag, in the order of the page. */
  readonly tags: MarkupTag[] = [];
  /** The text of each `<style>` element, in the order of the page. */
  readonly styles: MarkupStyle[] = [];
  /** The index of the next character to read. */
  private index = 0;

  private constructor(private readonly html: string) {}

  /** Reads the tags and the styles of the HTML text `html`. */
  static read(html: string): PageMarkup {
    const markup = new PageMarkup(html);
    markup.readPage();
    return markup;
  }

  /** The text with the letters A to Z in lower case. A browser changes no other letter in a name. */
  private static asciiLowerCase(text: string): string {
    return text.replace(/[A-Z]/gu, (letter) => letter.toLowerCase());
  }

  private readPage(): void {
    for (let start = this.html.indexOf("<"); start >= 0; start = this.html.indexOf("<", this.index)) {
      this.index = start + 1;
      const next = this.html.charAt(this.index);
      if (/[A-Za-z]/u.test(next)) {
        this.startTag();
      } else if (next === "/") {
        this.endTag();
      } else if (next === "!") {
        this.declaration();
      } else if (next === "?") {
        this.skipPast(">");
      }
    }
  }

  /** Reads a start tag, from the first character of its name. */
  private startTag(): void {
    const name = this.tagName();
    this.tags.push({ name, attributes: this.attributes() });
    if (name === "plaintext") {
      this.index = this.html.length;
    } else if (PageMarkup.textElements.has(name)) {
      this.elementText(name);
    }
  }

  /** Reads an end tag, from its "/". A browser reads the attributes of an end tag, and then ignores them. */
  private endTag(): void {
    const next = this.html.charAt(this.index + 1);
    if (/[A-Za-z]/u.test(next)) {
      this.index += 1;
      this.tagName();
      this.attributes();
    } else if (next === ">") {
      this.index += 2;
    } else {
      this.skipPast(">");
    }
  }

  /** Reads a comment or a declaration, from its "!". */
  private declaration(): void {
    if (!this.html.startsWith("!--", this.index)) {
      this.skipPast(">");
      return;
    }
    this.index += 3;
    const abrupt = /^-?>/u.exec(this.html.slice(this.index));
    if (abrupt !== null) {
      this.index += abrupt[0].length;
      return;
    }
    const end = /--!?>/gu;
    end.lastIndex = this.index;
    const match = end.exec(this.html);
    this.index = match === null ? this.html.length : match.index + match[0].length;
  }

  /** Reads the name of a tag, from its first character. */
  private tagName(): string {
    const start = this.index;
    this.skipUntil(/[\t\n\f\r />]/u);
    return PageMarkup.asciiLowerCase(this.html.slice(start, this.index));
  }

  /** Reads the attributes of a tag, and its ">". */
  private attributes(): MarkupAttribute[] {
    const attributes: MarkupAttribute[] = [];
    for (;;) {
      this.skip(/[\t\n\f\r /]/u);
      if (this.index >= this.html.length) return attributes;
      if (this.html.charAt(this.index) === ">") {
        this.index += 1;
        return attributes;
      }
      const index = this.index;
      this.index += 1;
      this.skipUntil(/[\t\n\f\r />=]/u);
      const name = PageMarkup.asciiLowerCase(this.html.slice(index, this.index));
      this.skip(PageMarkup.whitespace);
      if (this.html.charAt(this.index) === "=") {
        this.index += 1;
        this.skip(PageMarkup.whitespace);
        attributes.push({ name, index, ...this.value() });
      } else {
        attributes.push({ name, index, value: "", valueIndex: this.index });
      }
    }
  }

  /** Reads the value of an attribute, from its first character or its quote. */
  private value(): { value: string; valueIndex: number } {
    const quote = this.html.charAt(this.index);
    if (quote === '"' || quote === "'") {
      const valueIndex = this.index + 1;
      const end = this.html.indexOf(quote, valueIndex);
      this.index = end < 0 ? this.html.length : end + 1;
      return { value: this.html.slice(valueIndex, end < 0 ? undefined : end), valueIndex };
    }
    const valueIndex = this.index;
    this.skipUntil(/[\t\n\f\r >]/u);
    return { value: this.html.slice(valueIndex, this.index), valueIndex };
  }

  /**
   * Moves to the end tag of the element `name`, whose text has no tag. The
   * end tag has the name with the letters in each case, and then white space,
   * "/" or ">". Keeps the text of a `<style>` element.
   */
  private elementText(name: string): void {
    const letters = [...name].map((letter) => `[${letter}${letter.toUpperCase()}]`).join("");
    const end = new RegExp(String.raw`</${letters}[\t\n\f\r />]`, "gu");
    end.lastIndex = this.index;
    const match = end.exec(this.html);
    const endIndex = match === null ? this.html.length : match.index;
    if (name === "style") this.styles.push({ text: this.html.slice(this.index, endIndex), index: this.index });
    this.index = endIndex;
  }

  /** Moves past the next `text`, or to the end of the page. */
  private skipPast(text: string): void {
    const end = this.html.indexOf(text, this.index);
    this.index = end < 0 ? this.html.length : end + text.length;
  }

  /** Moves past each character that `characters` matches. */
  private skip(characters: RegExp): void {
    while (this.index < this.html.length && characters.test(this.html.charAt(this.index))) this.index += 1;
  }

  /** Moves to the next character that `characters` matches, or to the end of the page. */
  private skipUntil(characters: RegExp): void {
    while (this.index < this.html.length && !characters.test(this.html.charAt(this.index))) this.index += 1;
  }
}

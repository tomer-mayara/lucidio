import assert from "node:assert/strict";
import { test } from "node:test";
import { DownloadPageCheck } from "../../src/macos-release/download-page-check.ts";

// The page check of the download page (rules 19 and 21 of the macOS plan).
// Each test gives a page, and the check must refuse each thing of rule 21
// in it. A good page has links to the packages of the releases repository,
// links in the page, and a style and an image from the same host. Some bad
// pages hide a tag or an address from a check that does not read the page as
// a browser does.

/** The name of the check, in the report. */
const checkName = "the download page has no script, no form, no frame, no attribute on…, no http: and no absolute address except the links to the packages (rules 19 and 21)";

/** The download address of the package of `version` in the GitHub Releases of `owner/repository`. */
function packageAddress(version: string, owner = "example-owner", repository = "lucidio-releases"): string {
  return `https://github.com/${owner}/${repository}/releases/download/v${version}/Lucidio-${version}.pkg`;
}

/** A small page with these lines in its body. The first line of the body is line 9. */
function page(...body: string[]): string {
  return [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    "<title>Lucidio for macOS</title>",
    "<style>body { font-family: system-ui, sans-serif; }</style>",
    "</head>",
    "<body>",
    ...body,
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

/** The problems of the page check for a page with these lines in its body. */
function problemsOf(...body: string[]): readonly string[] {
  return DownloadPageCheck.check(page(...body)).problems;
}

test("accepts a page with links to the packages of the releases repository, links in the page, and a style and an image from the same host", () => {
  const result = DownloadPageCheck.check(
    page(
      `<p><a href="${packageAddress("0.3.0")}">Lucidio-0.3.0.pkg</a> and <a href="${packageAddress("0.2.0").replace("v0.2.0", "v0.2.0-resigned-20270210")}" download>Lucidio-0.2.0.pkg</a></p>`,
      `<p>Also <a href="${packageAddress("0.1.0", "Example-Owner", "Lucidio-Releases")}">Lucidio-0.1.0.pkg</a>, in the same repository.</p>`,
      '<p>A script can read <a href="releases.json">releases.json</a>. See <a href="#check">Check a version</a>.</p>',
      '<p style="margin: 0"><img src="lucidio.png" alt="Lucidio"> <code>shasum -a 256 Lucidio-&lt;version&gt;.pkg</code></p>',
    ),
  );

  assert.deepEqual(result.report(), [`Passed: ${checkName}`]);
});

test("refuses a script, a form, a frame, an object and an embed, also in capital letters and in a comment", () => {
  const result = DownloadPageCheck.check(
    page(
      '<script>document.cookie = "visitor=1";</script>',
      '<SCRIPT src="analytics.js"></SCRIPT>',
      '<form action="subscribe"><input name="mail"></form>',
      '<iframe src="other.html"></iframe>',
      '<frameset><frame src="other.html"></frameset>',
      '<object data="movie.swf"></object> <embed src="movie.swf">',
      "<!-- <script>track()</script> -->",
    ),
  );

  assert.deepEqual(result.report(), [
    `FAILED: ${checkName}`,
    "  Line 9: the page has <script (rule 21).",
    "  Line 10: the page has <SCRIPT (rule 21).",
    "  Line 11: the page has <form (rule 21).",
    "  Line 12: the page has <iframe (rule 21).",
    "  Line 13: the page has <frame (rule 21).",
    "  Line 13: the page has <frame (rule 21).",
    "  Line 14: the page has <object (rule 21).",
    "  Line 14: the page has <embed (rule 21).",
    "  Line 15: the page has <script (rule 21).",
  ]);
});

test("refuses an SVG image, a MathML formula, a select and a noscript, in which a browser reads the tags with other rules", () => {
  // In an SVG image, a comment in a style is not part of the CSS, and an
  // attribute such as fill can load an address.
  assert.deepEqual(
    problemsOf(
      '<svg><style>@import "/<!---->/fonts.example.com/inter.css";</style><rect fill="url(//cdn.example.com/a.svg#p)"></rect></svg>',
      "<math><mtext>Lucidio</mtext></math>",
      "<select><option>Lucidio</option></select>",
      "<noscript><p>Lucidio</p></noscript>",
    ),
    [
      "Line 9: the page has <svg. The check cannot read the tags in it as each browser does (rule 21).",
      "Line 10: the page has <math. The check cannot read the tags in it as each browser does (rule 21).",
      "Line 11: the page has <select. The check cannot read the tags in it as each browser does (rule 21).",
      "Line 12: the page has <noscript. The check cannot read the tags in it as each browser does (rule 21).",
    ],
  );
});

test("refuses each attribute on…, also in capital letters and after a slash", () => {
  assert.deepEqual(
    problemsOf(
      '<body onload="track()">',
      '<a href="#check" OnClick="track()">Check a version</a>',
      "<p/onclick=track()>Lucidio</p>",
      '<img src="lucidio.png" alt="" onerror="track()">',
    ),
    [
      "Line 9: <body> has the attribute onload (rule 21).",
      "Line 10: <a> has the attribute onclick (rule 21).",
      "Line 11: <p> has the attribute onclick (rule 21).",
      "Line 12: <img> has the attribute onerror (rule 21).",
    ],
  );
});

test("refuses http:, also in a text, in capital letters and with one slash", () => {
  assert.deepEqual(
    problemsOf(
      `<a href="${packageAddress("0.3.0").replace("https:", "http:")}">Lucidio-0.3.0.pkg</a>`,
      "<p>The old page was HTTP://example.com/download.</p>",
      '<img src="http:/example.com/logo.png" alt="">',
    ),
    [
      "Line 9: the page has http: (rule 21).",
      `Line 9: <a href> links to ${packageAddress("0.3.0").replace("https:", "http:")}, which is not a package in the GitHub Releases of the releases repository (rule 21).`,
      "Line 10: the page has HTTP: (rule 21).",
      "Line 10: the page has the absolute address HTTP://example.com/download outside a link to a package (rule 21).",
      "Line 11: the page has http: (rule 21).",
      "Line 11: <img src> has the absolute address http:/example.com/logo.png. Only a link to a package has an absolute address (rule 21).",
    ],
  );
});

test("refuses a resource from another host in src, in srcset, in <link>, in <style> and in url(…)", () => {
  assert.deepEqual(
    problemsOf(
      '<img src="https://cdn.example.com/logo.png" alt="">',
      '<img src="//cdn.example.com/logo.png" alt="">',
      '<img src="logo.png" srcset="logo-2x.png 2x, https://cdn.example.com/logo-3x.png 3x" alt="">',
      '<link rel="stylesheet" href="https://fonts.example.com/inter.css">',
      '<style>@import url("https://fonts.example.com/inter.css");</style>',
      "<style>@font-face { font-family: Inter; src: url(//fonts.example.com/inter.woff2); }</style>",
      "<style>@import '//fonts.example.com/inter.css';</style>",
      '<p style="background-image: url(https://cdn.example.com/a.png)">Lucidio</p>',
    ),
    [
      "Line 9: <img src> has the absolute address https://cdn.example.com/logo.png. Only a link to a package has an absolute address (rule 21).",
      "Line 10: <img src> has the absolute address //cdn.example.com/logo.png. Only a link to a package has an absolute address (rule 21).",
      "Line 11: <img srcset> has the absolute address https://cdn.example.com/logo-3x.png. Only a link to a package has an absolute address (rule 21).",
      "Line 12: <link href> has the absolute address https://fonts.example.com/inter.css. Only a link to a package has an absolute address (rule 21).",
      "Line 13: the style has the absolute address https://fonts.example.com/inter.css (rule 21).",
      "Line 14: the style has the absolute address //fonts.example.com/inter.woff2 (rule 21).",
      "Line 15: the style has the absolute address //fonts.example.com/inter.css (rule 21).",
      "Line 16: <p style> has the absolute address https://cdn.example.com/a.png (rule 21).",
    ],
  );
});

test("refuses each other absolute address: a link that is not to a package, an address in a text or in a comment, and an address in each other attribute", () => {
  assert.deepEqual(
    problemsOf(
      '<a href="https://example.com/">Lucidio</a>',
      '<a href="https://github.com/example-owner/lucidio-releases/releases/tag/v0.3.0">The release notes</a>',
      '<a href="javascript:track()">Lucidio</a> <a href="mailto:it@example.com">Mail</a>',
      '<a href=" //example.com/">Lucidio</a> <a href="/\\example.com/">Lucidio</a>',
      "<p>Read the notes at https://example.com/notes.</p>",
      "<!-- Made from https://example.com/releases.json -->",
      '<div data-source="https://example.com/releases.json"></div>',
      '<a href="#check" attributionsrc="//tracker.example.com/">Check a version</a>',
      '<meta http-equiv="refresh" content="0; url=https://example.com/">',
    ),
    [
      "Line 9: <a href> links to https://example.com/, which is not a package in the GitHub Releases of the releases repository (rule 21).",
      "Line 10: <a href> links to https://github.com/example-owner/lucidio-releases/releases/tag/v0.3.0, which is not a package in the GitHub Releases of the releases repository (rule 21).",
      "Line 11: <a href> links to javascript:track(), which is not a package in the GitHub Releases of the releases repository (rule 21).",
      "Line 11: <a href> links to mailto:it@example.com, which is not a package in the GitHub Releases of the releases repository (rule 21).",
      "Line 12: <a href> links to //example.com/, which is not a package in the GitHub Releases of the releases repository (rule 21).",
      "Line 12: <a href> links to /\\example.com/, which is not a package in the GitHub Releases of the releases repository (rule 21).",
      "Line 13: the page has the absolute address https://example.com/notes outside a link to a package (rule 21).",
      "Line 14: the page has the absolute address https://example.com/releases.json outside a link to a package (rule 21).",
      "Line 15: <div data-source> has the absolute address https://example.com/releases.json. Only a link to a package has an absolute address (rule 21).",
      "Line 16: <a attributionsrc> has the absolute address //tracker.example.com/. Only a link to a package has an absolute address (rule 21).",
      "Line 17: <meta> has the attribute http-equiv, which can set a cookie or open another page (rule 19).",
      "Line 17: the page has the absolute address https://example.com/ outside a link to a package (rule 21).",
    ],
  );
});

test("refuses a meta http-equiv, which can set a cookie", () => {
  assert.deepEqual(problemsOf('<meta http-equiv="Set-Cookie" content="visitor=1">'), [
    "Line 9: <meta> has the attribute http-equiv, which can set a cookie or open another page (rule 19).",
  ]);
});

test("refuses a link to a package in another repository, and links to packages in more than one repository", () => {
  assert.deepEqual(
    problemsOf(
      `<a href="${packageAddress("0.3.0")}">Lucidio-0.3.0.pkg</a>`,
      `<a href="${packageAddress("0.2.0", "example-owner", "other-repository")}">Lucidio-0.2.0.pkg</a>`,
      `<a href="${packageAddress("0.1.0", "other-owner")}">Lucidio-0.1.0.pkg</a>`,
    ),
    [
      "Line 10: <a href> links to a package in example-owner/other-repository, which is not the releases repository lucidio-releases (rule 21).",
      "Line 11: <a href> links to a package in other-owner/lucidio-releases, but the page also links to a package in example-owner/lucidio-releases. All the packages are in one releases repository (rule 21).",
    ],
  );
});

test("refuses an attribute or a style that the check cannot read: a character reference, a backslash or a control character", () => {
  // A browser decodes a character reference in an attribute. In an address,
  // it removes each tab and line end. In CSS, a backslash starts an escape.
  assert.deepEqual(
    problemsOf(
      '<a href="https&#58;//example.com/">Lucidio</a>',
      '<img src="&#47;&#47;cdn.example.com/logo.png" alt="">',
      "<style>body { background: url(\\2f\\2f cdn.example.com/a.png); }</style>",
      '<p style="background: url(&#47;&#47;cdn.example.com/a.png)">Lucidio</p>',
      '<img src="/\t/cdn.example.com/logo.png" alt="">',
      '<style>@import "/\t/fonts.example.com/inter.css";</style>',
    ),
    [
      "Line 9: <a href> has the character & or a control character, so the check cannot read its value (rule 21).",
      "Line 10: <img src> has the character & or a control character, so the check cannot read its value (rule 21).",
      "Line 11: the style has a backslash, the character & or a control character that is not a line end, so the check cannot read its addresses (rule 21).",
      "Line 12: <p style> has a backslash, the character & or a control character that is not a line end, so the check cannot read its addresses (rule 21).",
      "Line 13: <img src> has the character & or a control character, so the check cannot read its value (rule 21).",
      "Line 14: the style has a backslash, the character & or a control character that is not a line end, so the check cannot read its addresses (rule 21).",
    ],
  );
});

test("refuses an address in a style after a quote in a comment, and in a data: address", () => {
  // A quote in a CSS comment does not start a text. A data: address can be a
  // style that loads another address.
  assert.deepEqual(
    problemsOf(
      '<style>/* " */ @import "//fonts.example.com/a.css";</style>',
      "<style>@import \"data:text/css,@import '//fonts.example.com/b.css'\";</style>",
    ),
    [
      "Line 9: the style has the absolute address //fonts.example.com/a.css (rule 21).",
      "Line 10: the style has the absolute address data:text/css,@import (rule 21).",
      "Line 10: the style has the absolute address //fonts.example.com/b.css (rule 21).",
    ],
  );
});

test("reads the page as a browser does: the end of a comment, of an end tag, of a title and of a style, and an unquoted value", () => {
  // In each line, a value in quotes hides the image from a check that reads
  // the page in another way: for example, a check that ends a comment at the
  // first ">", or that reads tags in a style.
  assert.deepEqual(
    problemsOf(
      '<!--> <img src="//cdn.example.com/a.png" alt="">',
      '<!-- a --!> <img src="//cdn.example.com/b.png" alt="">',
      "<!-- > <b x=' --><img src=//cdn.example.com/c.png alt=\"\">'",
      "</p title=\"> <b x='\"><img src=//cdn.example.com/d.png alt=\"\">'",
      "<title><b x='</title><img src=//cdn.example.com/e.png alt=\"\">'",
      "<style>a[title=\"<b x='\"] {}</style><img src=//cdn.example.com/f.png alt=\"\">",
      "<style></\u017Ftyle><b x='</style><img src=//cdn.example.com/g.png alt=\"\">'",
      "<style>a {} </styles> @import '//fonts.example.com/inter.css'; </style>",
      "<img alt=Lucidio src=//cdn.example.com/h.png>",
    ),
    [
      "Line 9: <img src> has the absolute address //cdn.example.com/a.png. Only a link to a package has an absolute address (rule 21).",
      "Line 10: <img src> has the absolute address //cdn.example.com/b.png. Only a link to a package has an absolute address (rule 21).",
      "Line 11: <img src> has the absolute address //cdn.example.com/c.png. Only a link to a package has an absolute address (rule 21).",
      "Line 12: <img src> has the absolute address //cdn.example.com/d.png. Only a link to a package has an absolute address (rule 21).",
      "Line 13: <img src> has the absolute address //cdn.example.com/e.png. Only a link to a package has an absolute address (rule 21).",
      "Line 14: <img src> has the absolute address //cdn.example.com/f.png. Only a link to a package has an absolute address (rule 21).",
      "Line 15: <img src> has the absolute address //cdn.example.com/g.png. Only a link to a package has an absolute address (rule 21).",
      "Line 16: the style has the absolute address //fonts.example.com/inter.css (rule 21).",
      "Line 17: <img src> has the absolute address //cdn.example.com/h.png. Only a link to a package has an absolute address (rule 21).",
    ],
  );
});

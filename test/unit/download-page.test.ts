import assert from "node:assert/strict";
import { test } from "node:test";
import { DownloadPage } from "../../src/macos-release/download-page.ts";
import { DownloadPageCheck } from "../../src/macos-release/download-page-check.ts";
import { ExampleReleases } from "../fixtures/macos-release/example-releases.ts";

// DownloadPage makes the HTML page of the download page from the release list
// (rules 18 to 20 of the macOS plan). The page has a part for each version,
// tells how to check a version and how to go back, and passes the page check
// (rule 21). The example list has 0.3.0 and 0.2.0. The package of 0.2.0 has a
// new signature, so it is in another release.

/** The text of an HTML fragment: no tags, the five character references of `DownloadPage` decoded, and one space for each white space. */
function textOf(html: string): string {
  const references = new Map([
    ["&lt;", "<"],
    ["&gt;", ">"],
    ["&quot;", '"'],
    ["&#39;", "'"],
    ["&amp;", "&"],
  ]);
  return html
    .replace(/<[^>]*>/gu, "")
    .replace(/&(?:lt|gt|quot|#39|amp);/gu, (reference) => references.get(reference) ?? reference)
    .replace(/\s+/gu, " ")
    .trim();
}

/** The HTML of the element with the tag `tag` and the id `id` in `html`. */
function elementOf(html: string, tag: string, id: string): string {
  const start = html.indexOf(`<${tag} id="${id}">`);
  assert.ok(start >= 0, `the page has no <${tag} id="${id}">`);
  return html.slice(start, html.indexOf(`</${tag}>`, start));
}

/** The part of the page for the version `version`. */
function versionPart(html: string, version: string): string {
  return elementOf(html, "article", `version-${version}`);
}

/** The rows of the table of a version: the text of each <th> and of its <td>. */
function rowsOf(part: string): Map<string, string> {
  return new Map([...part.matchAll(/<th scope="row">(.*?)<\/th>\s*<td>(.*?)<\/td>/gsu)].map((match) => [textOf(match[1]), textOf(match[2])]));
}

/** The text of each change of a version. */
function changesOf(part: string): string[] {
  const list = part.slice(part.indexOf('<ul class="changes">'));
  return [...list.slice(0, list.indexOf("</ul>")).matchAll(/<li>(.*?)<\/li>/gsu)].map((match) => textOf(match[1]));
}

test("makes a part for each version, from the newest to the oldest, with each field of rule 18", () => {
  const html = DownloadPage.html(ExampleReleases.list());

  assert.deepEqual(
    [...html.matchAll(/<article id="version-([^"]*)">/gu)].map((match) => match[1]),
    ["0.3.0", "0.2.0"],
  );
  assert.deepEqual(
    rowsOf(versionPart(html, "0.3.0")),
    new Map([
      ["Date", "2027-03-15"],
      ["File", "Lucidio-0.3.0.pkg"],
      ["Size", "121634816 bytes (116.0 MiB)"],
      ["SHA-256", "25fe146cabaa7e6232c21b547a58b2d8df33a7700305053dff4d43f1eb289646"],
      ["Minimum macOS", "13.0"],
      ["Architectures", "arm64 (Apple silicon)"],
      ["Team ID", "EXAMPLE123"],
      ["Package identifiers", "ai.lucidio.app.pkg.app, ai.lucidio.app.pkg.policy-folder"],
      ["New policy fields", "records.text"],
      ["New major version of Electron", "Yes"],
    ]),
  );
  assert.deepEqual(changesOf(versionPart(html, "0.3.0")), ["The policy file can turn off the text of the records.", "The app uses a new major version of Electron."]);
  assert.deepEqual(
    rowsOf(versionPart(html, "0.2.0")),
    new Map([
      ["Date", "2027-01-20"],
      ["File", "Lucidio-0.2.0.pkg"],
      ["Size", "120586240 bytes (115.0 MiB)"],
      ["SHA-256", "d09512eaee98b3e4dc2b2adf8b12e9464bb17f5a131b404833b474fc6d161781"],
      ["Minimum macOS", "13.0"],
      ["Architectures", "arm64 (Apple silicon)"],
      ["Team ID", "EXAMPLE123"],
      ["Package identifiers", "ai.lucidio.app.pkg.app, ai.lucidio.app.pkg.policy-folder"],
      ["New policy fields", "None"],
      ["New major version of Electron", "No"],
    ]),
  );
  assert.deepEqual(changesOf(versionPart(html, "0.2.0")), ["The first signed version."]);
});

test("links each package to its download address in releases.json, also a package with a new signature in another release", () => {
  const html = DownloadPage.html(ExampleReleases.list());

  for (const version of ExampleReleases.value().versions) {
    const links = [...versionPart(html, version.version).matchAll(/<a href="([^"]*)"/gu)].map((match) => match[1]);
    assert.deepEqual(links, [version.package.url]);
  }
  assert.match(versionPart(html, "0.2.0"), /\/releases\/download\/v0\.2\.0-resigned-20270210\/Lucidio-0\.2\.0\.pkg"/u);
});

test("tells how to check a version (rule 20) and how to go back (rule 11), and links to releases.json", () => {
  const html = DownloadPage.html(ExampleReleases.list());
  const check = textOf(elementOf(html, "section", "check"));
  const goBack = textOf(elementOf(html, "section", "go-back"));

  for (const step of [
    "shasum -a 256 Lucidio-<version>.pkg",
    "pkgutil --check-signature Lucidio-<version>.pkg",
    "Compare the Team ID of step 2 with the Team ID that Lucidio gave you outside this page",
    "spctl --assess --type install -vv Lucidio-<version>.pkg",
    "codesign --verify --deep --strict --verbose=2 /Applications/Lucidio.app",
    "spctl --assess -vv /Applications/Lucidio.app",
    "codesign -dv /Applications/Lucidio.app",
  ]) {
    assert.ok(check.includes(step), `"Check a version" has no step with: ${step}`);
  }
  for (const condition of ["The policy file.", "The sign-in.", "An MDM that refuses a lower version.", "A package with a new signature."]) {
    assert.ok(goBack.includes(condition), `"Go back to an earlier version" has no item: ${condition}`);
  }
  assert.match(html, /<a href="releases\.json">releases\.json<\/a>/u);
});

test("passes the page check", () => {
  assert.deepEqual(DownloadPageCheck.check(DownloadPage.html(ExampleReleases.list())).report(), [`Passed: ${DownloadPageCheck.checkName}`]);
});

test("puts each text of the list in the page as text, so that a text cannot add a tag", () => {
  const value = ExampleReleases.value();
  const change = `<script>alert("x")</script> & 'y'`;
  const html = DownloadPage.html(ExampleReleases.list({ ...value, versions: [{ ...value.versions[0], changes: [change] }] }));

  assert.deepEqual(changesOf(versionPart(html, "0.3.0")), [change]);
  assert.ok(!html.includes("<script"));
  assert.ok(DownloadPageCheck.check(html).passed);
});

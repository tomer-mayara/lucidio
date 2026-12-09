import type { Architecture, Release } from "./release-list-check.ts";
import type { ReleaseList } from "./release-list.ts";

/**
 * The HTML page of the download page (rules 18 to 20 of the macOS plan): one
 * static page with a part for each version of the release list, from the
 * newest to the oldest. The page also tells how to check a version (rule 20)
 * and how to go back to an earlier version (rule 11). The steps are the steps
 * of "Check a version" and "Go back to an earlier version" in
 * docs/spec/macos-install.md.
 *
 * The page has no script, no form, no cookie and no resource from another
 * host (rule 19). Its only links to another host are the links to the
 * packages, with the download address of `releases.json`. The page check
 * refuses each other absolute address (rule 21), so the page shows no
 * address as text. Each text of the list goes in the page as text.
 */
export class DownloadPage {
  /** The name of each architecture, for a person. */
  private static readonly architectureNames: Readonly<Record<Architecture, string>> = { arm64: "arm64 (Apple silicon)" };

  /** The character references for the characters that can start a tag or a character reference, or end a value in quotes. */
  private static readonly references: ReadonlyMap<string, string> = new Map([
    ["&", "&amp;"],
    ["<", "&lt;"],
    [">", "&gt;"],
    ['"', "&quot;"],
    ["'", "&#39;"],
  ]);

  /**
   * The style of the page. It uses the fonts of the Mac and loads nothing
   * (rule 19). It has no quote, no backslash and no `url(`, which the page
   * check reads for an address (rule 21).
   */
  private static readonly style = [
    "body { margin: 0; font-family: system-ui, -apple-system, sans-serif; line-height: 1.5; color: #1d1d1f; background: #ffffff; }",
    "main { max-width: 52rem; margin: 0 auto; padding: 1.5rem; }",
    "h2 { margin-top: 2.5rem; padding-bottom: 0.25rem; border-bottom: 1px solid #d2d2d7; }",
    "article { margin: 1.5rem 0; padding: 0.25rem 1.25rem 1rem; border: 1px solid #d2d2d7; border-radius: 8px; }",
    "table { border-collapse: collapse; }",
    "th { padding: 0.25rem 1.5rem 0.25rem 0; text-align: left; vertical-align: top; white-space: nowrap; }",
    "td { padding: 0.25rem 0; overflow-wrap: anywhere; }",
    "code { font-family: ui-monospace, Menlo, monospace; font-size: 0.9em; }",
    "a { color: #0066cc; }",
    "@media (prefers-color-scheme: dark) {",
    "  body { color: #f5f5f7; background: #1d1d1f; }",
    "  h2, article { border-color: #424245; }",
    "  a { color: #2997ff; }",
    "}",
  ];

  /** How a person or IT checks a version (rule 20). */
  private static readonly checkSteps = [
    '<section id="check">',
    "<h2>Check a version</h2>",
    "<p>Do these steps before you install a version. Put the version in the name of the file.</p>",
    "<ol>",
    "<li>Run <code>shasum -a 256 Lucidio-&lt;version&gt;.pkg</code>. The SHA-256 must be the same as on this page. This step finds a broken download. It does not find a false version, because a person who can change this page can change the page and the file together.</li>",
    "<li>Run <code>pkgutil --check-signature Lucidio-&lt;version&gt;.pkg</code>. The signature must be valid and trusted. The chain of certificates must go from &quot;Developer ID Installer&quot;, with the name and the Team ID of Lucidio, to the root certificate of Apple.</li>",
    "<li>Compare the Team ID of step 2 with the Team ID that Lucidio gave you outside this page: in the security design, in the contract or in the onboarding mail. They must be the same. This is the main check. This page also shows the Team ID, but a person who can change this page can also change that Team ID.</li>",
    "<li>Run <code>spctl --assess --type install -vv Lucidio-&lt;version&gt;.pkg</code>. The output must say <code>accepted</code> and <code>Notarized Developer ID</code>.</li>",
    "</ol>",
    "<p>You can also run <code>gh release verify-asset &lt;tag&gt; Lucidio-&lt;version&gt;.pkg -R &lt;owner&gt;/&lt;repository&gt;</code> with the GitHub CLI. The download address of the package has the owner, the repository and the tag. This command checks that the file is the file of that release on GitHub. It is not a signature of Lucidio.</p>",
    "<p>After the install, check the app on the laptop, in this order:</p>",
    "<ol>",
    "<li><code>codesign --verify --deep --strict --verbose=2 /Applications/Lucidio.app</code> must say <code>valid on disk</code> and <code>satisfies its Designated Requirement</code>.</li>",
    "<li><code>spctl --assess -vv /Applications/Lucidio.app</code> must say <code>accepted</code> and <code>source=Notarized Developer ID</code>.</li>",
    "<li><code>codesign -dv /Applications/Lucidio.app</code> writes <code>TeamIdentifier=</code> and the Team ID. It must be the same Team ID. This command only shows the data in the signature. It does not check the signature, so the Team ID counts only when steps 1 and 2 passed.</li>",
    "</ol>",
    "</section>",
  ];

  /** How IT goes back to an earlier version (rule 11). */
  private static readonly goBackSteps = [
    '<section id="go-back">',
    "<h2>Go back to an earlier version</h2>",
    "<p>Send the package of the earlier version with your MDM. The package replaces the app. The data folder of each person and the policy folder stay. Going back works only when the earlier version can read what the later version left:</p>",
    "<ul>",
    "<li><strong>The policy file.</strong> The app refuses a policy file with a field that it does not know. Before you go back, remove from the policy file each field in &quot;New policy fields&quot; of each later version. Else the earlier version refuses the file. Then it sends no record, and keeps the lines on the laptop until it gets a policy file that it can use.</li>",
    "<li><strong>The sign-in.</strong> When you go back over a version with &quot;New major version of Electron: Yes&quot;, the person can be signed out. Then the person signs in again.</li>",
    "<li><strong>An MDM that refuses a lower version.</strong> Some MDM tools install only a higher version. For such an MDM, ask Lucidio for a revert release: the code of the earlier version, with a new, higher version.</li>",
    "<li><strong>A package with a new signature.</strong> A Developer ID certificate is valid for one year. When Lucidio renews its certificate, it signs the packages of the last two versions again. Each package with a new signature goes in a new release, with a new download address, a new size and a new SHA-256. This page then gives the new package. Use that package.</li>",
    "</ul>",
    "</section>",
  ];

  /** The HTML text of the page for the release list `list`, in UTF-8, with a line end at the end. */
  static html(list: ReleaseList): string {
    return [
      "<!DOCTYPE html>",
      '<html lang="en">',
      "<head>",
      '<meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      '<meta name="color-scheme" content="light dark">',
      "<title>Lucidio for macOS</title>",
      "<style>",
      ...DownloadPage.style,
      "</style>",
      "</head>",
      "<body>",
      "<main>",
      "<h1>Lucidio for macOS</h1>",
      "<p>This page gives each signed version of the Lucidio app for macOS, from the newest to the oldest. The app runs only on a Mac with Apple silicon. Send the package to the laptops with your MDM.</p>",
      '<p>Before you install a version, do the steps of <a href="#check">Check a version</a>. A script can read the same list in <a href="releases.json">releases.json</a>. This page has no script, no form and no cookie, and it loads nothing from another host.</p>',
      '<section id="versions">',
      "<h2>Versions</h2>",
      ...list.versions.flatMap((release) => DownloadPage.release(release)),
      "</section>",
      ...DownloadPage.checkSteps,
      ...DownloadPage.goBackSteps,
      "</main>",
      "</body>",
      "</html>",
      "",
    ].join("\n");
  }

  /** The part of the page for one version: each field of rule 18, and the link to its package. */
  private static release(release: Release): string[] {
    const { version, package: releasePackage } = release;
    const codes = (texts: readonly string[]): string => texts.map((text) => `<code>${DownloadPage.escape(text)}</code>`).join(", ");
    return [
      `<article id="version-${DownloadPage.escape(version)}">`,
      `<h3>Version ${DownloadPage.escape(version)}</h3>`,
      "<table>",
      DownloadPage.row("Date", DownloadPage.escape(release.date)),
      DownloadPage.row("File", `<a href="${DownloadPage.escape(releasePackage.url)}">${DownloadPage.escape(releasePackage.fileName)}</a>`),
      DownloadPage.row("Size", `${releasePackage.size} bytes (${(releasePackage.size / 2 ** 20).toFixed(1)} MiB)`),
      DownloadPage.row("SHA-256", codes([releasePackage.sha256])),
      DownloadPage.row("Minimum macOS", DownloadPage.escape(release.minimumMacOS)),
      DownloadPage.row("Architectures", release.architectures.map((architecture) => DownloadPage.escape(DownloadPage.architectureNames[architecture])).join(", ")),
      DownloadPage.row("Team ID", codes([release.teamId])),
      DownloadPage.row("Package identifiers", codes(release.packageIdentifiers)),
      DownloadPage.row("New policy fields", release.newPolicyFields.length === 0 ? "None" : codes(release.newPolicyFields)),
      DownloadPage.row("New major version of Electron", release.electronMajorVersionChanged ? "Yes" : "No"),
      "</table>",
      "<h4>Changes</h4>",
      '<ul class="changes">',
      ...release.changes.map((change) => `<li>${DownloadPage.escape(change)}</li>`),
      "</ul>",
      "</article>",
    ];
  }

  /** A row of the table of a version. `value` is HTML. */
  private static row(name: string, value: string): string {
    return `<tr><th scope="row">${name}</th><td>${value}</td></tr>`;
  }

  /** The text with a character reference for each character that can start a tag or a character reference, or end a value in quotes. */
  private static escape(text: string): string {
    return text.replace(/[&<>"']/gu, (character) => DownloadPage.references.get(character) ?? character);
  }
}

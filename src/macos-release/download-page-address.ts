/**
 * The addresses of the download page of Lucidio (answer 5 and decision I11
 * of the macOS plan). A public GitHub repository, `lucidio-releases`, keeps
 * the releases, and GitHub Pages serves the page from it, at
 * `<owner>.github.io`. This class is the one place in the code that knows
 * these addresses.
 *
 * The app never connects to the download page (rule 5). Thus a release check
 * uses `find()` to search each file of `app.asar` for these addresses.
 */
export class DownloadPageAddress {
  /** The name of the releases repository (answer 5). The page check of the download page accepts only links to the packages of this repository (rule 21). */
  static readonly repository = "lucidio-releases";

  /**
   * The patterns of the addresses. Capital letters do not change a match.
   * The first pattern finds an address of the releases repository on a host
   * of GitHub, or only the name of the repository. Two examples are
   * `github.com/<owner>/lucidio-releases` and
   * `api.github.com/repos/<owner>/lucidio-releases`. The second pattern finds
   * a host of GitHub Pages, for example `<owner>.github.io`.
   */
  private static readonly patterns: readonly RegExp[] = [
    new RegExp(String.raw`(?:[\w-]+\.)*github(?:usercontent)?\.com(?:/[\w.-]+)*?/${DownloadPageAddress.repository}\b|${DownloadPageAddress.repository}\b`, "gi"),
    /[\w-]*\.github\.io\b/gi,
  ];

  /** Each address of the download page in `text`, in the order of the text. Each address is in the list one time. */
  static find(text: string): string[] {
    const matches = DownloadPageAddress.patterns.flatMap((pattern) => [...text.matchAll(pattern)]);
    matches.sort((a, b) => a.index - b.index);
    return [...new Set(matches.map((match) => match[0]))];
  }
}

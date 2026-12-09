import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DownloadPageBuild } from "./download-page-build.ts";

// `bun run download-page <path of releases.json>` (work item 6 of the macOS
// plan) makes the download page from the list of versions. The command first
// runs `bun run build`. Then Node runs this file from dist/src/macos-release/.
// DownloadPageBuild checks the list against its contract, makes the page and
// runs the page check (rule 21). When each check passes, it writes index.html
// and releases.json to the folder download-page/ of the repository, which git
// ignores. When a check finds a problem, it writes no file, and the exit code
// is 1. A relative path starts at the root folder of the repository, because
// `bun run` runs the command there.
//
// The command uses no network and publishes nothing. Before stage B, the page
// does not go to the releases repository (decision I16).

/** The root folder of the repository: three folders above dist/src/macos-release/. */
const repository = fileURLToPath(new URL("../../..", import.meta.url));
/** The folder of the page. Git ignores it. */
const output = join(repository, "download-page");

const [input, ...others] = process.argv.slice(2);
if (input === undefined || others.length > 0) {
  console.error("Usage: bun run download-page <path of releases.json>");
  process.exit(1);
}
try {
  const results = DownloadPageBuild.make(resolve(input), output);
  for (const line of results.flatMap((result) => result.report())) console.log(line);
  if (results.every((result) => result.passed)) {
    console.log(`The page is in ${output}: index.html and releases.json. Before stage B, do not put them in the releases repository.`);
  } else {
    console.error("A check found a problem, so the command wrote no file.");
    process.exitCode = 1;
  }
} catch (error) {
  console.error(`bun run download-page stopped. ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}

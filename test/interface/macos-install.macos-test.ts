import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { MacosTestBuild } from "../fixtures/macos-release/macos-test-build.ts";
import { PackageTool } from "../fixtures/macos-release/package-tool.ts";
import { SpecDocument } from "../fixtures/spec-document.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// The package is the interface of Lucidio to IT and MDM, and
// docs/spec/macos-install.md describes it (rule 9 of the macOS plan). These
// tests read the tables of that document, and compare them with the real
// package that `bun run test:macos` made. They read the package with the
// tools of macOS, not with the release checks.

/** Only `bun run test:macos` gives the package. */
const skip = MacosTestBuild.packagePath() === undefined ? `Only bun run test:macos gives the package, in ${MacosTestBuild.packageVariable}.` : false;
/** The user ID or the group ID of each name in the table. */
const ids: Readonly<Record<string, string>> = { root: "0", wheel: "0" };

/** A component package of the real package, with its payload as absolute paths. */
interface InstalledComponent {
  readonly identifier: string;
  /** Each entry of the payload: the path where the installer puts it, the mode in octal, the user ID and the group ID. */
  readonly entries: ReadonlyArray<{ readonly path: string; readonly mode: number; readonly owner: string; readonly group: string; readonly appleDouble: boolean }>;
}

/** The text in the first pair of backticks of a cell, for example the path of a row. */
function code(cell: string): string {
  const text = /`([^`]+)`/.exec(cell)?.[1];
  assert.ok(text !== undefined, `The cell "${cell}" has no text in backticks.`);
  return text;
}

/** The value of the attribute `name` of the first `tag` in `xml`. */
function attribute(xml: string, tag: string, name: string): string | undefined {
  return new RegExp(`<${tag}\\b[^>]*\\s${name}="([^"]*)"`).exec(xml)?.[1];
}

/** The component packages of the real package. */
function components(t: TestContext): { tool: PackageTool; components: InstalledComponent[] } {
  const tool = new PackageTool(MacosTestBuild.packagePath() ?? "", TemporaryFolder.create(t));
  const files = tool.members().filter((member) => /^[^/]+\.pkg$/.test(member));
  return {
    tool,
    components: files.map((file) => {
      const packageInfo = tool.text(`${file}/PackageInfo`);
      const identifier = attribute(packageInfo, "pkg-info", "identifier") ?? "";
      const location = attribute(packageInfo, "pkg-info", "install-location") ?? "";
      const entries = tool.payload(file).map((line) => {
        const [entry, mode, owners] = line.split("\t");
        const [owner, group] = owners.split("/");
        const path = entry === "." ? location : `${location}${entry.slice(1)}`;
        return { path, mode: Number.parseInt(mode, 8), owner, group, appleDouble: /(^|\/)\._[^/]*$/.test(entry) };
      });
      return { identifier, entries };
    }),
  };
}

test("the package installs each path of the table, with its owner, group and mode, and nothing else", { skip }, (t) => {
  const rows = SpecDocument.table("macos-install.md", "## What the package installs");
  const { components: installed } = components(t);
  const problems: string[] = [];

  assert.deepEqual(installed.map((component) => component.identifier).sort(), rows.map((row) => code(row[1])).sort());
  for (const [pathCell, identifierCell, owner, group, modeCell] of rows) {
    const path = code(pathCell);
    const withContent = pathCell.includes("each folder and file in it");
    const component = installed.find((candidate) => candidate.identifier === code(identifierCell));
    if (component === undefined) continue;
    if (!component.entries.some((entry) => entry.path === path)) problems.push(`${component.identifier} does not install ${path}.`);
    for (const entry of component.entries) {
      // The entry of the install location with the mode 0 does not change the folder, for example /Applications.
      if (entry.mode === 0 || entry.appleDouble) continue;
      if (entry.path !== path && !(withContent && entry.path.startsWith(`${path}/`))) problems.push(`${component.identifier} installs ${entry.path}, which the table does not have.`);
      if (entry.owner !== ids[code(owner)] || entry.group !== ids[code(group)]) problems.push(`${entry.path} has the owner ${entry.owner} and the group ${entry.group}.`);
      const modeProblem = modeCell === "No write for the group or the others" ? (entry.mode & 0o022) !== 0 : (entry.mode & 0o7777) !== Number.parseInt(code(modeCell), 8);
      if (modeProblem) problems.push(`${entry.path} has the mode ${entry.mode.toString(8)}. The table says: ${modeCell}.`);
    }
  }
  const appleDouble = installed.flatMap((component) => component.entries.filter((entry) => entry.appleDouble));
  // A known finding of work item 4: pkgbuild keeps the extended attributes of each file in an entry ._<name>. The installer puts them back as extended attributes (fact M15).
  t.diagnostic(`The payload has ${appleDouble.length} entries ._<name>, for example ${appleDouble[0]?.path ?? "none"}.`);

  assert.deepEqual(problems, []);
});

test("the package has the bundle ID, the package identifiers, the minimum macOS and the architecture of the table", { skip }, (t) => {
  const values = new Map(SpecDocument.table("macos-install.md", "## The package").map(([item, value]) => [item, value]));
  const { tool, components: installed } = components(t);
  const distribution = tool.text("Distribution");
  const appInfo = tool.text("app.pkg/PackageInfo");

  assert.equal(attribute(appInfo, "bundle", "id"), code(values.get("Bundle ID") ?? ""));
  assert.deepEqual(
    installed.map((component) => component.identifier).sort(),
    [code(values.get("Package identifier of the app") ?? ""), code(values.get("Package identifier of the policy folder") ?? "")].sort(),
  );
  assert.equal(attribute(distribution, "os-version", "min"), values.get("Minimum macOS"));
  assert.equal(attribute(distribution, "options", "hostArchitectures"), code(values.get("Architectures") ?? ""));
});

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative } from "node:path";
import { test } from "node:test";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";

// Each path that a component file names exists (ticket ER21). A component file, `component.yaml`, is the map of a part
// of the repository: its plan, its entry points, its tests, its scenarios, its contracts and its dependency rules. The
// root file names the other component files in `components`: each `src/*/component.yaml`, and no other file. Each path
// is relative to the folder of its file. Before this test, no check read these files, so an entry point that a plan names
// before it exists stayed in the map.

const scenario = "Each path that a component file names exists (ticket ER21)";

/** The fields of a component file that name one file or a list of files. */
const fileFields: readonly string[] = ["plan", "entry", "entries", "scenarios", "contracts", "boundaries", "components"];
/** The fields of a component file that name a folder today, for example `tests: test`. They can also name a file. */
const folderFields: readonly string[] = ["tests", "deploy"];
/** The fields of a component file that name one path or a list of paths. */
const pathFields: readonly string[] = [...fileFields, ...folderFields];
/** The fields of a component file that name no path. */
const otherFields: readonly string[] = ["name"];

/** The value of each field of a component file. A field with one value gives a list of one item. */
type ComponentFields = ReadonlyMap<string, readonly string[]>;

/**
 * Reads the small part of YAML that the component files use: a `key: value` line, or a `key:` line and then its
 * `  - item` lines. Throws at each other line, so that a new form of line cannot hide a path from the test. `file`
 * names the file in the error.
 */
function readFields(text: string, file: string): ComponentFields {
  const fields = new Map<string, string[]>();
  let list: string[] | undefined;
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (line.trim() === "") continue;
    const item = /^ {2}- (\S.*)$/.exec(line);
    const field = /^([a-z]+):(?: (\S.*))?$/.exec(line);
    if (item !== null && list !== undefined) {
      list.push(item[1] ?? "");
    } else if (field !== null && !fields.has(field[1] ?? "")) {
      list = field[2] === undefined ? [] : undefined;
      fields.set(field[1] ?? "", list ?? [field[2] ?? ""]);
    } else {
      throw new Error(`Line ${index + 1} of ${file} is not a new "key: value", a new "key:" or an "  - item" of a list.`);
    }
  }
  return fields;
}

/** The fields of the component file at this path. */
function readFile(path: string): ComponentFields {
  return readFields(readFileSync(path, "utf8"), path);
}

/**
 * The problems of the fields of a component file in this folder: a field that the test does not know, a path field
 * with no path, and each path that cannot be used. Each path is relative to the folder.
 */
function problems(fields: ComponentFields, folder: string): string[] {
  const unknown = [...fields.keys()].filter((key) => !pathFields.includes(key) && !otherFields.includes(key)).map((key) => `${key}: a field that this test does not know`);
  const paths = pathFields.flatMap((key) => {
    const values = fields.get(key);
    if (values === undefined) return [];
    if (values.length === 0) return [`${key}: names no path`];
    return values.flatMap((path) => pathProblems(key, path, folder));
  });
  return [...unknown, ...paths];
}

/**
 * The problem of one path of a field, or none. The path is relative to the folder of its file, so an absolute path is a
 * problem: the test checks it before it joins the path to the folder. A path of a field of `fileFields` must be a file.
 */
function pathProblems(key: string, path: string, folder: string): string[] {
  if (isAbsolute(path)) return [`${key}: ${path} is an absolute path`];
  const target = join(folder, path);
  if (!existsSync(target)) return [`${key}: ${path} does not exist`];
  if (fileFields.includes(key) && !statSync(target).isFile()) return [`${key}: ${path} is not a file`];
  return [];
}

/** The root component file, and each component file that it names, as paths from the repository folder. */
function componentFiles(repository: string): string[] {
  const root = join(repository, "component.yaml");
  const components = readFile(root).get("components") ?? [];
  return [root, ...components.map((path) => join(repository, path))].map((path) => relative(repository, path));
}

/** The text of the root component file, with LF line ends. */
function rootText(): string {
  return readFileSync(RepositoryFolder.path("component.yaml"), "utf8").replaceAll("\r\n", "\n");
}

/**
 * Fails when the `components` of the root file and the `component.yaml` of each folder in `src/` on disk are not the
 * same paths. The order of the list in the root file does not matter.
 */
function assertRootListsEachComponentFile(repository: string): void {
  const listed = (readFile(join(repository, "component.yaml")).get("components") ?? []).map((path) => relative(repository, join(repository, path)));
  const onDisk = readdirSync(join(repository, "src"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(repository, "src", entry.name, "component.yaml")))
    .map((entry) => join("src", entry.name, "component.yaml"));
  assert.deepEqual(listed.toSorted(), onDisk.toSorted(), "The root component.yaml must list each src/*/component.yaml, and no other file.");
}

test(`${scenario}: a component file with Windows line ends gives the same fields`, () => {
  const text = rootText();
  assert.deepEqual(readFields(text.replaceAll("\n", "\r\n"), "component.yaml with CRLF"), readFields(text, "component.yaml"));
});

test(`${scenario}: an entry point that is empty, a folder or an absolute path is a problem`, () => {
  const text = rootText();
  assert.ok(text.includes("entry: src/index.ts\n"));
  const cases = [
    ["entry:", "entry: names no path"],
    ["entry: src/", "entry: src/ is not a file"],
    ["entry: /src/index.ts", "entry: /src/index.ts is an absolute path"],
    ["entries:\n  - src/index.ts\n  - src", "entries: src is not a file"],
    ["entries:\n  - /src/index.ts", "entries: /src/index.ts is an absolute path"],
  ] as const;
  const found = cases.map(([entry]) => {
    const fields = readFields(text.replace("entry: src/index.ts\n", `${entry}\n`), `component.yaml with "${entry}"`);
    return [entry, ...problems(fields, RepositoryFolder.path())];
  });
  assert.deepEqual(found, cases);
});

test(`${scenario}: a component file in src/ that the root file does not list is a problem`, () => {
  const repository = mkdtempSync(join(tmpdir(), "lucidio-component-files-test-"));
  try {
    for (const name of ["a", "b"]) {
      mkdirSync(join(repository, "src", name), { recursive: true });
      writeFileSync(join(repository, "src", name, "component.yaml"), `name: ${name}\n`);
    }
    writeFileSync(join(repository, "component.yaml"), "name: root\ncomponents:\n  - src/a/component.yaml\n");
    const listed = join("src", "a", "component.yaml");
    assert.throws(() => assertRootListsEachComponentFile(repository), { actual: [listed], expected: [listed, join("src", "b", "component.yaml")] });
  } finally {
    rmSync(repository, { recursive: true, force: true });
  }
});

test(`${scenario}: the root file lists each component file in src/`, () => {
  assertRootListsEachComponentFile(RepositoryFolder.path());
});

for (const file of componentFiles(RepositoryFolder.path())) {
  test(`${scenario}: ${file}`, () => {
    const path = RepositoryFolder.path(file);
    assert.deepEqual(problems(readFile(path), dirname(path)), [], `${file} has a problem. Add a new field to fileFields, folderFields or otherFields.`);
  });
}

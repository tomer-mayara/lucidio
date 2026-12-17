import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";

// Each path that a component file names exists (ticket ER21). A component file, `component.yaml`, is the map of a part
// of the repository: its plan, its entry points, its tests, its scenarios, its contracts and its dependency rules. The
// root file names the other component files in `components`. Each path is relative to the folder of its file. Before
// this test, no check read these files, so an entry point that a plan names before it exists stayed in the map.

const scenario = "Each path that a component file names exists (ticket ER21)";

/** The fields of a component file that name one path or a list of paths. */
const pathFields: readonly string[] = ["plan", "entry", "entries", "tests", "scenarios", "contracts", "boundaries", "deploy", "components"];
/** The fields of a component file that name no path. */
const otherFields: readonly string[] = ["name"];

/** The value of each field of a component file. A field with one value gives a list of one item. */
type ComponentFields = ReadonlyMap<string, readonly string[]>;

/**
 * Reads the small part of YAML that the component files use: a `key: value` line, or a `key:` line and then its
 * `  - item` lines. Throws at each other line, so that a new form of line cannot hide a path from the test.
 */
function readFields(file: string): ComponentFields {
  const fields = new Map<string, string[]>();
  let list: string[] | undefined;
  for (const [index, line] of readFileSync(file, "utf8").split("\n").entries()) {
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

/** The root component file, and each component file that it names, as paths from the root of the repository. */
function componentFiles(): string[] {
  const root = RepositoryFolder.path("component.yaml");
  const components = readFields(root).get("components") ?? [];
  return [root, ...components.map((path) => join(dirname(root), path))].map((path) => relative(RepositoryFolder.path(), path));
}

test(`${scenario}: the root file names the component file of each part`, () => {
  assert.deepEqual(componentFiles(), [
    "component.yaml",
    join("src", "lucidio-app", "component.yaml"),
    join("src", "test-relay", "component.yaml"),
    join("src", "macos-release", "component.yaml"),
  ]);
});

for (const file of componentFiles()) {
  test(`${scenario}: ${file}`, () => {
    const fields = readFields(RepositoryFolder.path(file));
    const unknown = [...fields.keys()].filter((key) => !pathFields.includes(key) && !otherFields.includes(key));
    assert.deepEqual(unknown, [], `${file} has a field that this test does not know. Add it to pathFields or to otherFields.`);
    const folder = dirname(RepositoryFolder.path(file));
    const missing = pathFields.flatMap((key) =>
      (fields.get(key) ?? []).filter((path) => !existsSync(join(folder, path))).map((path) => `${key}: ${path}`),
    );
    assert.deepEqual(missing, [], `${file} names a path that does not exist.`);
  });
}

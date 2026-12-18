import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ProductCatalog } from "../../src/lucidio-app/shell/product-catalog.ts";
import { DevelopmentSettingsStart } from "../fixtures/macos-install-check/development-settings-start.ts";
import { FakeInstallCheckFiles } from "../fixtures/macos-install-check/fake-install-check-files.ts";
import { InstallCheckPaths } from "../fixtures/macos-install-check/install-check-paths.ts";
import { RecordingLines } from "../fixtures/macos-install-check/recording-lines.ts";
import { FakeCommands } from "../fixtures/macos-release/fake-commands.ts";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";
import { TestPlaceholderKey } from "../fixtures/test-placeholder-key.ts";

// The command dev-settings of the install check (work item 5 of the macOS
// plan, scenario "The installed app does not use the development settings").
// The helper opens the installed app with a development value in each
// LUCIDIO variable. A packaged app ignores each one (README, "Run the Lucidio app").

const app = "/Applications/Lucidio.app";
const folder = "/private/tmp/lucidio-development-settings-1";
const key = TestPlaceholderKey.make();

function start(files: FakeInstallCheckFiles, commands: FakeCommands): { start: DevelopmentSettingsStart; output: RecordingLines } {
  const output = new RecordingLines();
  return { start: new DevelopmentSettingsStart({ files, commands, paths: new InstallCheckPaths("/Users/employee"), console: output, placeholderKey: key }), output };
}

function mac(): FakeInstallCheckFiles {
  return new FakeInstallCheckFiles().folder("/private/tmp").folder(app);
}

function tools(onOpen: () => void = () => undefined, ps = "  1 10:00 /sbin/launchd\n"): FakeCommands {
  return new FakeCommands().answer((program) => {
    if (program === "ps") return { stdout: ps };
    if (program !== "open") return undefined;
    onOpen();
    return {};
  });
}

test("opens the app with a development value in each LUCIDIO variable, waits until it stops, and removes its folder when the app made nothing in it", async () => {
  const files = mac();
  const commands = tools(() => assert.match(files.textOf(`${folder}/policy.json`) ?? "", /"id": "install-check-development-setting"/));
  const { start: command, output } = start(files, commands);

  assert.equal(await command.run(), 0);

  assert.deepEqual(commands.calls.filter((call) => call.startsWith("open")), [
    [
      "open -W",
      "--env LUCIDIO_PRODUCTS=claude-webapp",
      "--env LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP=http://127.0.0.1:9/",
      "--env LUCIDIO_PRODUCT_URL_CLAUDE_WEBAPP=http://127.0.0.1:9/",
      `--env LUCIDIO_DATA_DIR=${folder}/data`,
      `--env LUCIDIO_EVENT_LOG=${folder}/event-log`,
      "--env LUCIDIO_CAPTURE=on",
      `--env LUCIDIO_TRAFFIC_RECORD=${folder}/traffic`,
      `--env LUCIDIO_PLACEHOLDER_KEY=${key}`,
      "--env LUCIDIO_WINDOW=background",
      `--env LUCIDIO_POLICY_FILE=${folder}/policy.json`,
      "--env LUCIDIO_POLICY_CHECK_MS=1000",
      "--env LUCIDIO_OTEL_RETRY_MS=1000",
      app,
    ].join(" "),
  ]);
  assert.match(output.text, /^ {2}LUCIDIO_PLACEHOLDER_KEY=<64 random hex digits>$/m);
  assert.doesNotMatch(output.text, new RegExp(key));
  assert.match(output.text, /^PASS: the app made nothing in the folder of the development settings\.$/m);
  assert.equal(files.facts(folder), undefined);
});

test("before it opens the app, tells the person to send a prompt in ChatGPT, to open Claude, and to select ChatGPT again before the quit, in this order", async () => {
  let printedAtOpen: readonly string[] = [];
  const { start: command, output } = start(mac(), tools(() => (printedAtOpen = [...output.lines])));

  await command.run();

  // The prompt gives the record in the Collector that shows the policy of the system. The window loads
  // only the selected product: with only the address setting of Claude, the app would send Claude to
  // port 9, and ChatGPT would still load. The person reads the lines before the app opens.
  assert.deepEqual(printedAtOpen.slice(-4), [
    'In the app, send the prompt "Hello" in ChatGPT, and wait for the answer.',
    "Then open the title menu. Under Web, it must have ChatGPT with a check, and then Claude.",
    "Select Claude. Its page must load from https://claude.ai, and not from http://127.0.0.1:9/. You do not need to sign in to Claude.",
    "Select ChatGPT again. Then quit the app with Cmd+Q. The helper waits until the app stops.",
  ]);
});

test("the development settings have each LUCIDIO variable of LaunchSettings, with the address setting of each product of the catalog", async () => {
  const source = readFileSync(RepositoryFolder.path("src", "lucidio-app", "shell", "launch-settings.ts"), "utf8");
  const commands = tools();
  const { start: command } = start(mac(), commands);

  await command.run();

  const given = new Set([...(commands.calls.find((call) => call.startsWith("open")) ?? "").matchAll(/LUCIDIO_[A-Z_]+(?==)/g)].map((match) => match[0]));
  // The source also names the earlier setting LUCIDIO_PRODUCT_URL, which stops a development build,
  // and the start LUCIDIO_PRODUCT_URL_ of the address setting of each product.
  const read = new Set(source.match(/LUCIDIO_[A-Z_]+/g));
  read.delete("LUCIDIO_PRODUCT_URL");
  read.delete("LUCIDIO_PRODUCT_URL_");
  for (const { id } of ProductCatalog.ofTheApp().products) read.add(`LUCIDIO_PRODUCT_URL_${id.toUpperCase().replaceAll("-", "_")}`);
  assert.deepEqual([...given].sort(), [...read].sort());
});

test("fails, and keeps the folder, when the app made an entry in the folder of the development settings", async () => {
  const files = mac();
  const { start: command, output } = start(files, tools(() => files.folder(`${folder}/data`, { owner: 501 })));

  assert.equal(await command.run(), 1);

  assert.match(output.text, /^FAIL: the app made data in \/private\/tmp\/lucidio-development-settings-1\. The helper keeps the folder\. Tell the manager\.$/m);
  assert.notEqual(files.facts(`${folder}/data`), undefined);
});

test("refuses, and opens nothing, while Lucidio runs or when there is no app", async () => {
  const cases: [FakeInstallCheckFiles, string, RegExp][] = [
    [mac(), " 4321 02:15 /Applications/Lucidio.app/Contents/MacOS/Lucidio\n", /^Lucidio runs \(PID 4321\)\./m],
    [new FakeInstallCheckFiles(), "  1 10:00 /sbin/launchd\n", /^There is no app at \/Applications\/Lucidio\.app\.$/m],
  ];
  for (const [files, ps, message] of cases) {
    const commands = tools(undefined, ps);
    const { start: command, output } = start(files, commands);

    assert.equal(await command.run(), 1);

    assert.match(output.text, message);
    assert.deepEqual(commands.calls.filter((call) => call.startsWith("open")), []);
  }
});

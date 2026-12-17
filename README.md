<p align="left">
  <img src="assets/icons/lucidio-icon-512.png" alt="Lucidio" width="72" height="72" />
</p>

# Lucidio

The TypeScript 6.0.2 entry point in `src/index.ts` prints `hello world`.

```sh
bun install --frozen-lockfile
bun run start
```

Use Bun 1.4.4 and Node.js 26.13.1. With nvm, run `nvm use` from the repository root. To run the compiled program with Node, use `bun run build` followed by `node dist/src/index.js`.

## Run the Lucidio app

```sh
bun run app
```

The development app offers **ChatGPT Web** and **Claude Web** by default. It opens ChatGPT on first launch and remembers the last product you selected. Use the [title menu](docs/tracks/phase1/multi-product/title-bar-agent-switcher.md) to switch, or choose **Pin menu** to keep both shortcuts visible. Lucidio loads the other product only when you select it.

The packaged app currently offers only ChatGPT Web. With one web product, the window keeps its native title. Mac apps are disabled in all builds.

`bun install` downloads Electron through the `postinstall` script. The [browser capture plan](docs/tracks/phase1/browser-capture/lucidio-app-browser-capture.md) describes the app. App icons live in [assets/icons](assets/icons/README.md).

On a Mac, `bun run app` starts the app from a copy of Electron with the name "Lucidio". Thus the menu bar shows "Lucidio", not "Electron". The copy is in `node_modules/.cache/lucidio-development/<Electron version>/Electron.app`. When the copy for the Electron version is not there, `bun run app` makes it before it starts the app, and writes one line to the console. On APFS, the copy uses almost no space. Only the name changes in the copy. Thus the app is still not packaged, and it reads the environment variables below. The `Electron.app` of `node_modules` does not change. When `bun run app` cannot make the copy, it writes the reason to the console and stops with exit code 1. It does not start the app. If a copy is damaged, stop the app and delete the folder of that Electron version. The next `bun run app` makes the copy again. On Linux and Windows, `bun run app` starts the Electron of `node_modules`. See rule 25 of the [macOS plan](docs/tracks/phase1/macos-installer/macos-installer-and-signed-versions.md).

The app writes its event log to the folder `event-log/` in its data folder. On macOS, the data folder is `~/Library/Application Support/Lucidio/`. An app that is not packaged, for example with `bun run app`, uses `~/Library/Application Support/Lucidio Development/` by default. Thus it does not share the sign-in, the send buffer or the single-instance lock with the installed app (rule 7 of the [macOS plan](docs/tracks/phase1/macos-installer/macos-installer-and-signed-versions.md)). The event log folder is the send buffer: it has small line files, and a run file for each start of the app. The app sends the lines to the OTEL address of the [policy file](docs/spec/policy-file.md), and deletes the lines that OTEL accepted. The [log structure](docs/spec/log-structure.md#the-files) tells you how to read them.

Only one app at a time can use a data folder. When a second app starts with the same data folder, it writes an error to the console and stops with exit code 1.

When the app is not packaged, for example with `bun run app`, these environment variables change how it starts:

- `LUCIDIO_PRODUCTS=<product IDs>` replaces the default list. For example, `LUCIDIO_PRODUCTS=claude-webapp` enables only Claude. A comma-separated list sets the display order. An unset or empty variable uses all web products in catalog order. An empty ID within a list, an unknown ID or a duplicate ID stops startup with exit code 1.
- `LUCIDIO_PRODUCT_URL_<ID>=<address>` sets another address for one AI product. The name has the product ID in capital letters, with `_` for `-`: for ChatGPT, `LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP`. An address that is not http or https stops the start of the app with exit code 1, also for a product that the app does not offer. A name of this form with an ID that the app does not have, for example `LUCIDIO_PRODUCT_URL_CHATGPT`, also stops the start. Thus a wrong name does not open the real AI product in the place of a test site.
- `LUCIDIO_DATA_DIR` sets another data folder.
- `LUCIDIO_EVENT_LOG` sets another folder for the event log. The single-instance lock is on the data folder, so do not give one event log folder to two apps with different data folders.
- `LUCIDIO_CAPTURE=off` turns the capture off. The app then writes no event log. The value `on` keeps the capture on. The capture is on by default, also when the value is empty. Another value, for example `true` or `false`, stops the start of the app with exit code 1.
- `LUCIDIO_WINDOW=background` opens the window in the background without taking focus or showing a macOS Dock icon. The acceptance tests use this by default. The value `normal` opens the window as usual. It is the default for `bun run app`, and you can set `LUCIDIO_WINDOW=normal` to debug a scenario visually. Another value stops the start of the app with exit code 1.
- `LUCIDIO_TRAFFIC_RECORD=<folder>` records the browser traffic in a new file in that folder, in the place of the event log. The app replaces the tokens and the IDs before it writes a line. Use test accounts and test data only, and delete the file after you write the test samples. With `LUCIDIO_CAPTURE=off`, the start of the app stops with exit code 1. The recorder records the page of one AI product, so the app must offer exactly one product: give one product ID in `LUCIDIO_PRODUCTS`. Otherwise the start of the app stops with exit code 1. See item 12 of the [browser capture plan](docs/tracks/phase1/browser-capture/lucidio-app-browser-capture.md). A product can list its paths with a body. Then the recorder keeps a body only of a request to a listed path, on the host of the product, and the lines of each other request have no body. Claude lists its paths, so a recording of Claude has a body only for these paths. ChatGPT lists no path, so the recorder reads ChatGPT as before. The recorder writes a protobuf body as a tree in the field `protobuf`. It replaces the tokens and the IDs in each text of the tree, with the same rules as in a text body. Some frames of an answer stream of Claude have a compressed message. The recorder removes the compression (gzip, zstd or brotli), and reads the message. The tree of such a message names the compression, for example `{ "compressed": "gzip", "message": { "1": "Hello" } }`. A response of the type `application/connect+proto` has frames, one after the other. For such a response, `protobuf` is a list of trees, one for each frame, in their order. An event stream has the same form, with one tree for each event. A frame or an event that the recorder cannot read stays in its place in the list, with the cause in `unread` and its size in `bytes`. When it cannot read a protobuf body, the line has the size in `bytes` and the cause in `unread`. For a product that lists its paths, the line of a WebSocket frame has only the size of the frame, in `bytes`. See rule 15 of the [multi-product plan](docs/tracks/phase1/multi-product/multi-product-and-claude-web-app.md).
- `LUCIDIO_PLACEHOLDER_KEY=<64 hex digits>` gives the placeholders of the traffic file keyed names, so that one ID gets the same placeholder in the traffic file and in the call record of the test relay. Make the key with `openssl rand -hex 32` in the terminal, and never write it to a file. It needs `LUCIDIO_TRAFFIC_RECORD`. Without it, or with a value that is not 64 hex digits, the start of the app stops with exit code 1. See rule 10 of the [test relay plan](docs/tracks/phase0/test-relay/phase0-task-6-test-relay.md).
- `LUCIDIO_POLICY_FILE=<path>` reads the [policy file](docs/spec/policy-file.md) from that path, in the place of `/Library/Application Support/Lucidio/policy.json`. Then the app checks only the file, not its folders. The owner of the file must be your account or `root`, and no group and no other account can write to it. See rule 13 of the [policy and OTEL plan](docs/tracks/phase1/policy-and-otel/policy-file-and-otel-records.md).
- `LUCIDIO_POLICY_CHECK_MS=<milliseconds>` sets the time between two checks of the policy file. The default is 60000. A value that is not a whole number from 1 to 2147483647 stops the start of the app with exit code 1.
- `LUCIDIO_OTEL_RETRY_MS=<milliseconds>` sets the longest wait before the app sends the records to OTEL again, after OTEL did not accept them. The default is 300000 (5 minutes). A value that is not a whole number from 1 to 2147483647 stops the start of the app with exit code 1.

A packaged app ignores these variables. It also refuses each command-line argument. It writes the reason to the console and stops with exit code 1, before it opens its data folder or a window. It ignores only one argument of the form `-psn_<digits>_<digits>`, which macOS can give when Finder starts an app. Thus no program can start it with a debug switch. An app that is not packaged accepts arguments (rule 4 of the macOS plan).

## Run the checks

- `bun run test` builds with SWC, compiles the contracts, and runs the tests in `test/` with Node, Bun, Electron and Cucumber. `bun run test:electron` runs only the tests that need Electron. Cucumber does not run the scenarios with the tag `@wip` or `@macos`. The `@macos` scenarios run on a Mac: `bun run test:macos` (work item 4 of the macOS plan) runs the scenarios with `@macos-app`, and the owner does the `@manual` scenarios by hand.
- `bun run check` first runs `bun run whitespace`, which checks each tracked file with the default rules of `git diff --check`. A local Git setting does not change the result. Then it runs the tests, tsrs, Oxlint, ESLint, dependency-cruiser, Knip and jscpd. GitHub Actions runs this command on pull requests.
- `bun run habits` runs Habit Hooks locally. With `uv` and `jq` on your path, install it with `uv tool install 'habit-hooks[typescript]==1.3.1'`.

The tests use Ajv 8 and `ajv-formats` to check event log lines against the JSON Schema. `better-sqlite3` is for future database work. To generate OpenAPI 3.1 and JSON Schema from a TypeSpec file, pass its path to `bun run generate`.

## Package the app for macOS

The [macOS plan](docs/tracks/phase1/macos-installer/macos-installer-and-signed-versions.md) adds these commands. Each comes in its work item. `bun run package:mac`, `bun run test:macos` and `bun run download-page` exist now:

- `bun run package:mac` makes the app and the package on a Mac, with no key, no Apple account and no `sudo` (work items 2 and 4). The command builds the code, and copies only the files of the app to a temporary folder. Then it makes `Lucidio.app` with `@electron/packager`, sets the fuses, signs the app ad hoc, and makes `Lucidio-<version>.pkg`. Then it runs the release checks of rule 16 that need no Apple service. When a check finds a problem, the exit code is 1. The app and the package go to the folder `macos-package/`, which git ignores. This is stage A: the app has an ad hoc signature with no hardened runtime (decision I18), and the package has no signature. Do not give them to a customer.
- `bun run test:macos` builds a temporary app and package and runs the same release checks on a Mac. The Mac tests (`test/**/*.macos-test.ts`) include a [switching scenario](test/acceptance/mac-app-launch.macos-test.ts) that briefly brings two test windows to the front. Keep the Mac unlocked during this check. The scenario uses local sites, a temporary profile and a signed test app. The `@macos-app` scenarios start the temporary packaged app with one argument, so it stops before it opens a data folder. The command removes its temporary files. It uses no `sudo` and installs no package. Run it separately from `bun run check`.
- `bun run download-page <path of releases.json>` makes the download page from the list of versions (work item 6). The [macOS install document](docs/spec/macos-install.md#the-list-of-versions) gives the form of `releases.json`. The command builds the code and checks the list against its contract. Then it makes the page and runs the page check of rule 21. When each check passes, it writes `index.html` and `releases.json` to the folder `download-page/`, which git ignores. When a check finds a problem, it writes no file, and the exit code is 1. A relative path starts at the root folder of the repository. The command uses no network and publishes nothing. Before stage B, the page does not go to the releases repository (decision I16).
- `bun run release:mac` signs the app and the package with the Developer ID identities of Lucidio's team, and sends them to Apple for notarization (work item 7, stage B). Only the owner runs it, in the owner's own terminal on the owner's Mac. Agents never run it.

The [macOS install document](docs/spec/macos-install.md) tells IT how to install, check, go back and remove the app.

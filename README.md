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

`bun run app` builds the Lucidio app and starts it with ChatGPT. `bun install` downloads Electron through the `postinstall` script. The [browser capture plan](docs/tracks/phase1/browser-capture/lucidio-app-browser-capture.md) describes the app. App icons live in [assets/icons](assets/icons/README.md).

The app writes its event log to the folder `event-log/` in its data folder. On macOS, this is `~/Library/Application Support/Lucidio/event-log/`. The folder is the send buffer: it has small line files, and a run file for each start of the app. The app sends the lines to the OTEL address of the [policy file](docs/spec/policy-file.md), and deletes the lines that OTEL accepted. The [log structure](docs/spec/log-structure.md#the-files) tells you how to read them.

Only one app at a time can use a data folder. When a second app starts with the same data folder, it writes an error to the console and stops with exit code 1.

When the app is not packaged, for example with `bun run app`, ten environment variables change how it starts:

- `LUCIDIO_PRODUCT_URL` sets another address for the AI product.
- `LUCIDIO_DATA_DIR` sets another data folder.
- `LUCIDIO_EVENT_LOG` sets another folder for the event log. The single-instance lock is on the data folder, so do not give one event log folder to two apps with different data folders.
- `LUCIDIO_CAPTURE=off` turns the capture off. The app then writes no event log. The value `on` keeps the capture on. The capture is on by default, also when the value is empty. Another value, for example `true` or `false`, stops the start of the app with exit code 1.
- `LUCIDIO_WINDOW=background` opens the window in the background without taking focus or showing a macOS Dock icon. The acceptance tests use this by default. The value `normal` opens the window as usual. It is the default for `bun run app`, and you can set `LUCIDIO_WINDOW=normal` to debug a scenario visually. Another value stops the start of the app with exit code 1.
- `LUCIDIO_TRAFFIC_RECORD=<folder>` records the browser traffic in a new file in that folder, in the place of the event log. The app replaces the tokens and the IDs before it writes a line. Use test accounts and test data only, and delete the file after you write the test samples. With `LUCIDIO_CAPTURE=off`, the start of the app stops with exit code 1. See item 12 of the [browser capture plan](docs/tracks/phase1/browser-capture/lucidio-app-browser-capture.md).
- `LUCIDIO_PLACEHOLDER_KEY=<64 hex digits>` gives the placeholders of the traffic file keyed names, so that one ID gets the same placeholder in the traffic file and in the call record of the test relay. Make the key with `openssl rand -hex 32` in the terminal, and never write it to a file. It needs `LUCIDIO_TRAFFIC_RECORD`. Without it, or with a value that is not 64 hex digits, the start of the app stops with exit code 1. See rule 10 of the [test relay plan](docs/tracks/phase0/test-relay/phase0-task-6-test-relay.md).
- `LUCIDIO_POLICY_FILE=<path>` reads the [policy file](docs/spec/policy-file.md) from that path, in the place of `/Library/Application Support/Lucidio/policy.json`. Then the app checks only the file, not its folders. The owner of the file must be your account or `root`, and no group and no other account can write to it. See rule 13 of the [policy and OTEL plan](docs/tracks/phase1/policy-and-otel/policy-file-and-otel-records.md).
- `LUCIDIO_POLICY_CHECK_MS=<milliseconds>` sets the time between two checks of the policy file. The default is 60000. A value that is not a whole number from 1 to 2147483647 stops the start of the app with exit code 1.
- `LUCIDIO_OTEL_RETRY_MS=<milliseconds>` sets the longest wait before the app sends the records to OTEL again, after OTEL did not accept them. The default is 300000 (5 minutes). A value that is not a whole number from 1 to 2147483647 stops the start of the app with exit code 1.

## Run the checks

- `bun run test` builds with SWC, compiles the contracts, and runs the tests in `test/` with Node, Bun, Electron and Cucumber. `bun run test:electron` runs only the tests that need Electron.
- `bun run check` runs the tests, tsrs, Oxlint, ESLint, dependency-cruiser, Knip and jscpd. GitHub Actions runs this command on pull requests.
- `bun run habits` runs Habit Hooks locally. With `uv` and `jq` on your path, install it with `uv tool install 'habit-hooks[typescript]==1.3.1'`.

The tests use Ajv 8 and `ajv-formats` to check event log lines against the JSON Schema. `better-sqlite3` is for future database work. To generate OpenAPI 3.1 and JSON Schema from a TypeSpec file, pass its path to `bun run generate`.

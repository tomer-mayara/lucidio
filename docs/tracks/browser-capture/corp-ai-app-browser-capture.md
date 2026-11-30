# Browser capture spike for the Corp AI app

Plan · 29 November 2026 · Version 1 · No code yet

## Outcome

The Corp AI app opens ChatGPT in its own browser, on macOS. Below the page, the app reads what the employee sends, the files that the employee attaches, and the answers. For each prompt, the app writes one record to a local event log. ChatGPT operates as it does in Chrome.

This spike is the first part of build items 1 and 3 in the [product brief](../../brief/product-brief.md): the browser, and the browser checks in observe mode. It also gives the test app for Phase 0 tasks 5 and 11.

**Not in this spike:** sign-in to the app with the work account (check 1), the policy, the five checks, records to OTEL, WRITER, the MCP proxy, the relay, the lock, an installer, signing for release, updates, and Windows.

## Components

All parts are in `src/corp-ai-app/`. The [component map](../../../src/corp-ai-app/component.yaml) lists the paths.

| Part | Path | What it does |
|---|---|---|
| Shell | `shell/` | The Electron main process. It connects the other parts. `VendorWindow` shows the AI product in a `WebContentsView`, with its own session and a list of permitted hosts. `NetworkTap` wraps `webContents.debugger`, and changes CDP events into `NetworkEvent` objects. Only the shell imports `electron` and `devtools-protocol`. |
| Capture | `capture/` | The project-owned `NetworkEvent` types and the `NetworkEventSource` port. |
| Vendors | `vendors/` | The `VendorReader` port. `ChatGptReader` changes network events into capture records. It does no input or output. |
| Records | `records/` | The `CaptureRecord` types, which match the contract. `EventLog` adds one JSON line to a file for each record. |

The data goes in one direction: Chromium network stack → `NetworkTap` → `NetworkEvent` → `ChatGptReader` → `CaptureRecord` → `EventLog`.

## Stack

| Need | Choice | Version | Why |
|---|---|---|---|
| App and browser | `electron` | 45.5.0, exact | It includes Chromium. It gives CDP inside the app's own process, with no debug port. It uses TypeScript. For this spike, it settles open decision 1: Lucidio ships the browser. |
| Window | `BaseWindow` with `WebContentsView` | Built in | `BrowserView` is deprecated. |
| Sign-in state | Session partition `persist:chatgpt` | Built in | It is separate from the default session and from the employee's usual browser. It stays on disk after a restart. |
| Read below the page | `webContents.debugger`, CDP domains `Network` and `Target` | Built in | The page cannot see it or undo it. No proxy, no CA certificate, no debug port. |
| CDP types | `devtools-protocol` | The version that matches the Chromium in Electron 45.5.0 (`process.versions.chrome`) | Types only. |
| File content, if CDP does not give it | `session.webRequest.onBeforeRequest` with `uploadData` and `ses.getBlobData` | Built in | Backup only. The live recording decides. |
| Contract checks | TypeSpec and JSON Schema, with Ajv | Already in the repository | The schemas are closed with `unevaluatedProperties`. Thus use the Ajv 2020 class (`ajv/dist/2020`). |
| Test driver | `playwright`, its `_electron` API | 1.65.1, exact, development only | It starts the app and acts as the employee: it types, attaches files and clicks. Playwright marks this API as experimental. Only test fixtures import it. |
| Test site | `node:http` server in `test/fixtures/` | Built in | It serves a page that sends requests in the recorded ChatGPT form. |

**Not used:**

| Option | Reason |
|---|---|
| A proxy that decrypts traffic (MITM) | It needs a CA certificate on the laptop. The app already owns the browser, so it can read the traffic inside it. |
| `protocol.handle("https")` | The app would send each request itself. This changes how the page's requests travel. |
| Scripts in the page's own JavaScript world | The page can see them and undo them. |
| Puppeteer or Playwright with a separate Chrome | It needs a debug port that any program on the laptop can use. Google sign-in refuses browsers that automation controls. |
| Tauri | On macOS, WKWebView cannot read request and response bodies. |

## Rules for the capture

1. Enable only the CDP domains `Network` and `Target`. Do not enable `Runtime`, `Debugger` or `Page`, and do not add scripts to the page.
2. Use only events that observe. Do not use the `Fetch` domain in this spike. `Fetch` is where blocking starts, in build item 7.
3. Attach to workers and service workers with `Target.setAutoAttach` (`flatten: true`). Send their commands with the `sessionId` argument of `debugger.sendCommand`.
4. Set `maxResourceBufferSize` to 16 MiB and `maxTotalBufferSize` to 64 MiB in `Network.enable`. The live recording can change these values.
5. Read the answer with `Network.getResponseBody` after `Network.loadingFinished`. Live reading of the stream (`Network.streamResourceContent`) is not in this spike.
6. Never write the content of a file to the log. Write its name, size, media type and SHA-256.
7. Never write cookies, authorization headers or URL queries to the log or to test fixtures.
8. The tap never delays a request. It does its work after the event.
9. If the tap cannot attach, or if it stops, the page continues. The log gets a `capture.status` record with the state "stopped" and the reason.
10. Only tests can change the vendor origin and the path of the event log. The app accepts these environment variables only when `app.isPackaged` is false.

## The four constraints

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | Six scenarios run in CI against a local test site. One `@live` scenario runs by hand against chatgpt.com, with a test account. | [browser-capture.feature](../../../test/acceptance/browser-capture.feature) | `bun run test:acceptance`. CI skips `@wip` and `@live`. Remove `@wip` from a scenario when you start to implement it. |
| Observability | The event log is the signal. A `capture.status` record shows when the capture starts and stops. A `capture.gap` record shows each request that the reader expected to read and could not. The spike has no service objective, because it is a local app with no service and no users. The first indicator comes with build item 3: the share of conversation requests that make a turn record. | The status and gap records in the [contract](../../../contracts/corp-ai-app/capture-record.tsp) | Scenarios 1 and 6 check these records. |
| Architecture | The shell connects the parts. Vendors use capture and records. Capture and records depend on no other part. Only the shell imports Electron and `devtools-protocol`. Vendor readers do no input or output. | [.dependency-cruiser.json](../../../.dependency-cruiser.json), five new rules. [Component map](../../../src/corp-ai-app/component.yaml) | `bun run boundaries`. Each new rule was tested with temporary files that break it. |
| Interface | The event log line is the project-owned boundary. `NetworkEvent` is an internal port: TypeScript types, with interface tests of `NetworkTap`. The vendor's requests are external. The recorded fixtures are their contract. | [capture-record.tsp](../../../contracts/corp-ai-app/capture-record.tsp) | `bun run contracts` compiles it, with warnings as errors. `bun run test` runs it after the build. An interface test validates each line that `EventLog` writes against the generated JSON Schema. |

## Tests at each level

| Level | Test | What it uses |
|---|---|---|
| Acceptance | The steps of `browser-capture.feature` | The real app through Playwright `_electron`, and the local test site |
| Interface | `NetworkTap` | Real Electron and the local test site. It checks each kind of `NetworkEvent`: request body, response body after a stream, WebSocket frame and upload body. |
| Interface | `EventLog` | A temporary file. Each line must match the JSON Schema. |
| Integration | `NetworkTap` → `ChatGptReader` → `EventLog` | The real parts and the local test site |
| Unit | `ChatGptReader` | Recorded network events from `test/fixtures/chatgpt/`. No Electron. |

Tests that need Electron's main-process APIs cannot run in Node or Bun. Name them `*.electron-test.ts`, so that `node --test` and `bun test` do not find them. A new script, `bun run test:electron`, starts Electron with a small runner that runs these files with `node:test` and exits with the result. Add the script to `bun run test`, and add the files to the `entry` list in `knip.json`.

CI runs on Linux. Electron needs a display there, so the workflow runs `xvfb-run -a bun run check`.

## Order of work

Do one scenario at a time. The manager reviews the change after each item.

| # | Work | Scenario | Result |
|---|---|---|---|
| 1 | Add `electron` (also to `trustedDependencies`) and `playwright`. Make the shell with `VendorWindow`, and `NetworkTap` with its status records. Make `EventLog`, the Playwright driver, the first version of the test site, and the Electron test runner. Run CI under `xvfb-run`. | The app opens the AI product | The app shows a site in its own browser. |
| 2 | Use the persistent session partition. | The app keeps the sign-in state after a restart | The sign-in state stays. |
| 3 | **Live recording, by hand.** A person signs in to chatgpt.com in the app with a test account. Claude does not handle the password. A recording switch, for development only, writes `NetworkEvent` objects to a file, without cookies, authorization headers and queries. Send prompts with and without a file. Stop one answer. Review the file, and then commit it to `test/fixtures/chatgpt/`. Update this plan with the answers to the questions below. | None | The real forms of the requests, which become the fixtures. |
| 4 | `ChatGptReader` for the prompt, the model and the answer. The test site sends the recorded forms. | A prompt is recorded with the model and the answer | |
| 5 | Attachments. | An attached file is recorded by its name, size and fingerprint | |
| 6 | Compare the page with and without the capture. | The capture does not change what the AI product receives | |
| 7 | Gap records. | A request that the app cannot read is recorded as a gap | |
| 8 | Live run, by hand. Write the result in this plan. | The capture operates on the real ChatGPT site | |

**Questions for the live recording:**

1. Which requests carry the prompt, the model and the conversation ID?
2. Does the answer come as a streamed `fetch` response, or over a WebSocket?
3. Does a worker or a service worker send any of these requests?
4. How does an upload travel: which requests, and to which hosts? Does CDP give the file content? If not, try `webRequest` `uploadData`. If that fails too, read the page's file input from a preload script in an isolated world.
5. What does the stream look like when the employee stops an answer?
6. Does sign-in work with Electron's default user agent? Do not hide that the app is Electron. If sign-in fails, record it. The launcher in the brief stays the fallback.

## Instructions for workers

- Follow the [coding principles](../../engineering-guidelines/coding-principles.md): classes, a project-owned wrapper for each library, and red–green–refactor at each test level.
- Pin exact versions. Add no package that is not in the stack table. Ask the manager first.
- Keep the hello world starter working. `bun run check` must pass after each scenario.
- If a step of this plan does not work, stop and report. Do not change a constraint without the manager.
- Report what changed, which checks passed or failed, and the blockers.

## Risks

| Risk | Effect | Action |
|---|---|---|
| Sign-in fails in Electron. Google blocks its sign-in in embedded browsers. | The live scenario fails. | Record it. Phase 0 task 11. The launcher is the fallback. |
| Passkeys | Electron supports Touch ID passkeys only with `app.configureWebAuthn()` and a signed build with the `keychain-access-groups` entitlement. These passkeys stay on the device. The app cannot use passkeys in iCloud Keychain. | For this spike, use a test account that has no passkey. Test passkeys in Phase 0 task 11. |
| CDP does not give the file content. | No SHA-256. | Try the backups in question 4. Otherwise, the record lists the attachment with no SHA-256, and a gap record gives the reason. |
| The browser does not keep the body of a long or stopped answer. | The answer status is "unavailable". | Larger buffers. The live recording measures it. Live reading of the stream comes later. |
| ChatGPT changes the form of its requests. | The reader stops. | Gap records show it. Later, the reading rules become signed data, as "Updates of the app" in the brief says. |
| ChatGPT's bot checks refuse the app. | The page does not operate. | Only `Network` and `Target`, and no page scripts. The no-change scenario checks this. If the page still fails, stop and report. |
| Vendor terms | | Phase 0 task 10. Use only a test account. |

In this spike, records contain the prompt and the answer. They are in a local file, with test data only. Open decision 10 decides what records contain later.

## Status of the checks

On 29 November 2026, before any code:

- `bun run contracts` compiles the contract.
- `bun run boundaries` passes. Each new rule found its violation in temporary files, which were then removed.
- `bun run check` passes, and CI skips the `@wip` scenarios.

## Sources

- [Electron Debugger](https://www.electronjs.org/docs/latest/api/debugger): `sendCommand` takes a `sessionId` for attached targets.
- [Electron UploadData](https://www.electronjs.org/docs/latest/api/structures/upload-data): `blobUUID` and `ses.getBlobData`.
- [CDP Network domain](https://chromedevtools.github.io/devtools-protocol/tot/Network): `getResponseBody`, buffer sizes, `streamResourceContent`.
- [Electron v41.5.0 release notes](https://releases.electronjs.org/release/v41.5.0) and [Clerk: passkeys for Electron](https://clerk.com/docs/reference/electron/passkeys): Touch ID passkeys.
- [Electron PR 55085](https://github.com/electron/electron/pull/55085): a recent crash fix for blob uploads.

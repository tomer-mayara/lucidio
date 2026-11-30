# Browser capture spike for the Corp AI app

Plan · 29 November 2026 · Version 2 · No code yet

## Goal

The Corp AI app opens ChatGPT in its own browser. From the network traffic, outside the page's code, the app reads:

- the prompts that the employee sends,
- the files that the employee attaches,
- the answers.

For each prompt, the app writes one record to a local event log. ChatGPT operates as it does in Chrome.

## How the spike fits the brief

| Topic in the [product brief](../../brief/product-brief.md) | The spike |
|---|---|
| Build order | The spike is the first part of build item 1 (the browser) and build item 3 (the browser checks). |
| Phase 0 | The brief puts Phase 0 before the build. The spike starts during Phase 0. It is the test app for task 11 (sign-in) and for the model part of task 5. If Phase 0 does not change the plan, the spike's code becomes the start of build item 1. |
| Open decision 1 | The spike tests the first option: Lucidio ships the browser, with Electron. It does not decide the question. |
| Observe mode | The brief puts each check in the path of the request from step 1. The spike only observes, so it cannot delay or break the page. Build item 3 moves the capture into the path with the CDP `Fetch` domain, and measures the delay. |

**Assumptions.** The product owner must accept these before item 1 starts:

1. The spike observes only. It is not in the path of the request.
2. The spike uses a personal ChatGPT test account. ChatGPT Enterprise can send different requests. Phase 0 shows this.
3. A person does the manual steps on macOS. This does not decide open decision 5.

**Not in the spike:** sign-in to the app, the policy, the five checks, approval questions and records to OTEL. Also not in the spike: WRITER, the MCP proxy, the relay, the lock, an installer, signing, updates and Windows.

## Parts

The app has two parts in `src/corp-ai-app/`. The [component map](../../../src/corp-ai-app/component.yaml) lists the paths.

| Part | What it does |
|---|---|
| `shell/` | All input and output. `main.ts` starts the app and connects the parts. `VendorWindow` shows the AI product. `NetworkTap` reads the network traffic through `webContents.debugger`. `EventLog` writes the records to a file. |
| `capture/` | Logic only, with no input or output. It has the `NetworkEvent` and `CaptureRecord` types, and `ChatGptReader`, which changes network events into capture records. |

The data goes in one direction:

Chromium → `NetworkTap` → `NetworkEvent` → `ChatGptReader` → `CaptureRecord` → `EventLog`

## Stack

| Need | Choice | Why |
|---|---|---|
| App and browser | `electron` 45.5.0 (Chromium 156, Node 24) | It includes Chromium, and it uses TypeScript. |
| Window | `BaseWindow` with one `WebContentsView` | `BrowserView` is deprecated. |
| Sign-in state | The storage partition `persist:chatgpt` | It is separate from the employee's usual browser, and it stays after a restart. |
| Network traffic | `webContents.debugger`, with the CDP domain `Network` | It runs inside the app. The page cannot see it or undo it. It needs no proxy, no certificate and no debug port. |
| File content | `session.webRequest.onBeforeRequest`, with `uploadData` | CDP does not give the content of uploaded files. See rule 6. |
| Contract checks | TypeSpec, JSON Schema, Ajv and `ajv-formats`, which the repository already has | Use the Ajv 2020 class (`ajv/dist/2020`), because the schemas use `unevaluatedProperties`. Add `ajv-formats` for `date-time`. |
| Test driver | `playwright` 1.65.1, its `_electron` API, for development only | It starts the app and acts as the employee. Playwright calls this API experimental. |
| Test site | A `node:http` server in `test/fixtures/` | It acts as ChatGPT, and sends requests in the same form as ChatGPT. |

Pin exact versions. Add no other package.

**Not used:**

| Option | Reason |
|---|---|
| A proxy that decrypts traffic | It needs a certificate on the laptop. The app owns the browser, so it can read the traffic inside it. |
| `protocol.handle("https")` | The app would send each request itself. This changes how the page's requests travel. |
| Scripts in the page | The page can see them and undo them. |
| Puppeteer, or Playwright with Chrome | They run Chrome under automation. Google sign-in refuses browsers that automation controls. |
| Tauri | On macOS, its browser cannot read request and response bodies. |
| The `devtools-protocol` package | Electron gives CDP messages as `any`, so the package gives only casts. Its version must also match Chromium 156. `NetworkTap` defines its own types for the few events that it uses, and checks each message before use. |

## How the capture works

1. **Observe only.** Enable only the CDP domain `Network`. Do not enable `Runtime` or `Fetch`, and add no script to the page. Rule 2 gives the only other commands.
2. **Workers, only if necessary.** Do this only if question 3 of the traffic sample says that a worker sends the requests. Call `Target.setAutoAttach` with `waitForDebuggerOnStart: true` and `flatten: true`. For each new worker, send `Network.enable` and `Runtime.runIfWaitingForDebugger`, and do not wait for the first to finish before you send the second. Then call `Target.setAutoAttach` in that worker too, because it is not recursive.
3. **Bodies only for the AI product.** The reader names the hosts that it reads. The tap gets bodies only for these hosts. Thus the tap does not read sign-in pages.
4. **Only what the reader needs.** A `NetworkEvent` has five fields: the request ID, the method, the URL without its query, the content type and the body. The request ID links a request to its response. The tap drops all headers. Thus cookies and tokens never get to a record or a test fixture.
5. **The answer at the end.** Get the answer with `Network.getResponseBody` after `Network.loadingFinished`. If the request fails or stops, the turn has no answer. Its `answerGap` gives the browser's reason.
6. **File content.** Chromium does not give file bodies through CDP. Use `session.webRequest.onBeforeRequest`, with a filter for the upload hosts only. Call the callback at once, so that the upload does not wait. Then read `uploadData`: bytes, a file path, or a blob ID for `ses.getBlobData`. Write the name, the size, the media type and the SHA-256. Never write the content. If the app cannot read the content, the attachment has no SHA-256, and its `contentGap` gives the reason.
7. **Never break the page.** The tap does its work after each event, so it never delays a request. If the tap stops, the page continues. If the page crashes, the app writes a `capture-stopped` gap, loads the page again, and starts the capture again.
8. **Find what the reader misses.** Some POST requests to the AI product get an event-stream response. If the reader cannot read such a request, the app writes an `unreadable-request` gap. This also finds a conversation request that moved to a new address.
9. **Window defaults.** Turn off DevTools in the vendor view, because DevTools ends the debugger session. Refuse all permission requests. Refuse new windows, and open their links in the default browser. Navigations stay in the app only for the AI product and its sign-in hosts. Item 1 writes the list of hosts.
10. **Development settings.** Only when `app.isPackaged` is false, environment variables can set the AI product's address, the data folder, the event log path, and capture off. Tests use a new data folder for each scenario. Without these settings, the event log is in the app's data folder (`app.getPath("userData")`).

## The four constraints

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | Seven scenarios run in CI against the test site. One of them has two examples. A person runs a checklist against chatgpt.com at the end (item 8). | [browser-capture.feature](../../../test/acceptance/browser-capture.feature) | `bun run test:acceptance`. CI skips the `@wip` tag. Remove the tag from a scenario when its work starts. |
| Observability | The event log is the signal. A turn shows each prompt that the app read. A gap shows each thing that the app missed, and why. There is no service objective, because the spike is a local app with no service. Build item 3 adds the first one: the share of prompts that the app records with no gap. | The [contract](../../../contracts/corp-ai-app/capture-record.tsp) | Scenarios 3, 4, 6 and 7 check the records. Unit tests check the gaps that no scenario covers. |
| Architecture | `capture/` has no input or output. It imports only its own files and `node:crypto`. Production code uses no development package except `electron`. | Two rules in [.dependency-cruiser.json](../../../.dependency-cruiser.json). The [component map](../../../src/corp-ai-app/component.yaml) | `bun run boundaries`. Both rules were tested with Electron and Playwright installed. |
| Interface | The event log line is the boundary that the project owns. `NetworkEvent` stays inside the app, and the interface tests of `NetworkTap` check it. The fixtures from the traffic sample are the contract for ChatGPT's requests. | The [contract](../../../contracts/corp-ai-app/capture-record.tsp) | `bun run contracts` compiles it, with warnings as errors. An interface test checks each line that `EventLog` writes against the JSON Schema. |

## Tests

| Level | Subject | How it runs |
|---|---|---|
| Acceptance | The scenarios | Playwright starts the app. The app uses the test site. |
| Interface | `NetworkTap` and the upload listener | In Electron, with the test site |
| Interface | `EventLog` | In Node and Bun, with a temporary file |
| Unit | `ChatGptReader` | In Node and Bun, with the fixtures in `test/fixtures/chatgpt/` |

Node and Bun cannot run tests that use Electron. Name these tests `*.electron-test.ts`. A new script, `bun run test:electron`, runs them with `node:test` in Electron's main process. Add the script to `bun run test`, and add the files to the `entry` list in `knip.json`.

CI runs the check job on `macos-latest`. It has a display, and it is the system of the manual steps. For a private repository, a macOS minute counts as ten Linux minutes. The job is short.

## Order of work

Do one item at a time. The manager reviews the change after each item.

| # | Work | Scenario |
|---|---|---|
| 0 | Take the traffic sample, by hand, with no code. See below. | None |
| 1 | Add `electron` (also to `trustedDependencies`) and `playwright`. Make `VendorWindow` with the window defaults, the test site, the Playwright driver, and `bun run app`, which starts the app with plain Electron. Move CI to `macos-latest`. Then a person signs in to chatgpt.com in the app with the test account, and writes in this plan: does sign-in work with Electron's default user agent, and which hosts does it use? Do not hide that the app is Electron. | The app opens the AI product |
| 2 | Use the persistent storage partition. | The app keeps the sign-in state after a restart |
| 3 | Make `NetworkTap`, `ChatGptReader` and `EventLog` for the prompt, the model and the answer. | A prompt is recorded with the model and the answer |
| 4 | Read attachments with the upload listener. | An attached file is recorded by its name, size and SHA-256 |
| 5 | Add the capture-off setting. | The capture does not change what the AI product receives |
| 6 | Write `unreadable-request` gaps. | A request that the app cannot read is recorded as a gap |
| 7 | Start the capture again after a crash. | The capture starts again after the page crashes |
| 8 | Do the live run, by hand. See below. | None |

### Item 0: the traffic sample

A person does these steps in Chrome, with the ChatGPT test account. Agents never handle the password.

1. Sign in to chatgpt.com. Then open DevTools, and turn on "Preserve log" in the Network panel.
2. Send a prompt. Send a prompt with a file. Stop one answer. Ask for a new answer to one prompt.
3. Write the answers to these questions in this plan:
   1. Which requests carry the prompt, the model and the conversation ID?
   2. Does the answer come as a streamed `fetch` response, or over a WebSocket?
   3. Does a worker send any of these requests? The Initiator column shows this.
   4. When does the upload start: when the employee attaches the file, or when the employee sends the prompt? Which requests and hosts carry it?
   5. What do the requests show when the employee stops an answer, or asks for a new answer?
4. Write the fixtures by hand in `test/fixtures/chatgpt/`. Include only the requests that the reader needs, in the `NetworkEvent` form, with fake IDs and test text. If you export a HAR file, keep it out of the repository (`.gitignore` excludes `*.har`), and delete it when you are done.
5. If the answers change the contract or the rules, change them and this plan before item 1. For example: if the upload starts when the employee attaches the file, an upload becomes its own record.

### Item 8: the live run

A person does these steps on macOS. Start the app with `bun run app` and a new data folder. Do not use Playwright, because it changes what the page sees.

1. Sign in to chatgpt.com with the test account.
2. Send a prompt. Send a prompt with a file. Stop one answer.
3. Check the event log. It has one turn for each prompt, with the model, the prompt and the answer. The attachment has its name, size and SHA-256. The stopped answer has an `answerGap`.
4. Check that sign-in, prompts, uploads and answers operate as they do in Chrome, with no extra checks for bots.
5. Write the result in this plan.

## Instructions for workers

- Follow the [coding principles](../../engineering-guidelines/coding-principles.md): classes, a project-owned wrapper for each library, and red–green–refactor at each test level.
- Code in `shell/` runs on Electron's Node 24, not on the repository's Node 26. Use only Node 24 features there.
- After you add `electron` in item 1, break each boundary rule once with a temporary file, and make sure that `bun run boundaries` finds it.
- Keep the hello world starter working. `bun run check` must pass after each item.
- If a step of this plan does not work, stop and report. Do not change a constraint without the manager.
- Report what changed, which checks passed or failed, and the blockers.

## Risks

| Risk | Action |
|---|---|
| Sign-in fails in Electron. Google blocks its sign-in in embedded browsers. | Write it in this plan. This is Phase 0 task 11. The launcher in the brief is the fallback. |
| Passkeys. Synced passkeys in the app need the relying party (OpenAI or the identity provider) to name the app in its `apple-app-site-association` file. They are not likely to do this for Lucidio. | Use a test account with no passkey. Phase 0 task 11 tests the sign-in method that the employees use. |
| The upload listener cannot read the content. Electron had a crash with blob uploads and `webRequest` listeners, fixed in October 2026. | The attachment has no SHA-256, and its `contentGap` says why. |
| The browser does not keep the body of a long answer. | The turn has an `answerGap`. If the live run shows this, set buffers larger than the defaults (20 MB for each response, 200 MB in total) in `Network.enable`. |
| ChatGPT changes its requests. | `unreadable-request` gaps show it (rule 8). Later, the reading rules become signed data, as "Updates of the app" in the brief says. |
| ChatGPT's bot checks refuse the app. | Only the `Network` domain, and no page scripts. The live run checks this, because Playwright changes what the page sees in CI. |
| Vendor terms | Phase 0 task 10. Use only a test account. |

In the spike, records contain the prompt and the answer. They are in a local file, with test data only. Open decision 10 decides what records contain later.

## Status of the checks

On 29 November 2026, before any code:

- `bun run contracts` compiles the contract.
- `bun run check` passes, and CI skips the `@wip` scenarios.
- Both boundary rules found their violations in a copy of the repository with Electron and Playwright installed, as Bun installs them.

## Changes from version 1

| Change | Reason |
|---|---|
| The traffic sample comes first, in Chrome, with no code. The recording setting is gone. | It answers the same questions without code. A recording setting in the app could write the password. |
| Two parts, not four. One rule keeps `capture/` free of input and output. | The old rule for Electron stopped working when Electron is installed with Bun. Four parts were more than the spike needs. |
| No `devtools-protocol` package. | It gives only casts, and its version must match Chromium. |
| File content comes from the upload listener, not from CDP. | Chromium does not give file bodies through CDP. |
| No change to the buffer sizes. | The old values were smaller than the defaults. |
| Workers only if the traffic sample shows them, with the full attach steps. | The old rule did not say how to attach without losing requests. |
| Gap reasons are on the turn and the attachment. Gap records are only for requests with no turn, and for a stopped capture. The status record is gone. | A separate gap record had no link to its turn. |
| New `unreadable-request` gap for unknown POST requests, and a new crash scenario. | Version 1 did not see a request that moved to a new address, or a capture that stopped. |
| The live scenario is a checklist, run with plain Electron. | Playwright changes what the page sees. |
| Window defaults, a new data folder for each test, CI on macOS. | Version 1 did not say these. On Linux, Electron needs `xvfb`, and possibly a sandbox flag. |
| The passkey risk is corrected. Assumptions are now written. | Version 1 said that the spike settles open decision 1, and it was wrong about passkeys. |

## Sources

- [Electron Debugger](https://www.electronjs.org/docs/latest/api/debugger): `sendCommand` with `sessionId`, and the end of the session when DevTools opens.
- [Electron UploadData](https://www.electronjs.org/docs/latest/api/structures/upload-data): `blobUUID` and `ses.getBlobData`.
- [Electron security](https://www.electronjs.org/docs/latest/tutorial/security): permission requests, navigation and new windows.
- [Electron app API](https://www.electronjs.org/docs/latest/api/app): `app.isPackaged` and `app.configureWebAuthn`.
- [CDP Network domain](https://chromedevtools.github.io/devtools-protocol/tot/Network): `getResponseBody`, `getRequestPostData` and the buffer sizes.
- [CDP Target domain](https://chromedevtools.github.io/devtools-protocol/tot/Target): `setAutoAttach`.
- [Electron PR 55085](https://github.com/electron/electron/pull/55085): the crash fix for blob uploads.

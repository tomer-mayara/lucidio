# Phase 1 checklist: Local Only, for ChatGPT

This list has all the work of phase 1. Phase 1 shows what employees and AI agents do in ChatGPT, with the Lucidio app only. It has no relay, no MCP proxy and no control service. The [product brief](../../brief/product-brief.md#phase-1-local-only) is the source of each item. When the brief changes, change this list.

- `[x]`: done. The line tells the proof: a scenario, a file or a live run.
- `[ ]`: not done. "Partly" tells what is done.

We compared this list with the code and the plans on 7 December 2026. The sections follow the order of "Work for phase 1" in the brief.

## Status

| Part | Status |
|---|---|
| 1. The browser capture spike | Done |
| 2. The Enterprise test workspace | Not started. We ask Charles |
| 3. Phase 0 tasks for phase 1 | 0 of 11 done. Task 11 is partly done |
| 4. Open decisions for phase 1 | 0 of 9 closed |
| 5. Build item 1: the installer and signed versions | Not started. The app runs in development only |
| 6. Build item 3: the checks in observe mode | Partly. The local log gives the person, the model and the tool calls that the page receives |
| 7. Build item 5: the detections in the browser | Not started |
| 8. The phase 1 tests | 0 of 11 passed |

## 1. The browser capture spike

Plan: [browser capture spike](browser-capture/lucidio-app-browser-capture.md). Scenarios: [browser-capture.feature](../../../test/acceptance/browser-capture.feature). Lines: [log structure](../../spec/log-structure.md) and [contract](../../../contracts/lucidio-app/capture-record.tsp).

- [x] ChatGPT opens in the app's own browser (Electron). Scenario "The app opens the AI product".
- [x] The app keeps the sign-in after a restart. Scenario "The app keeps the sign-in state after a restart".
- [x] The app writes a local event log, with one JSON line for each event. Each line has the account email in `user`, the time and `seq`. The app reads the email from `GET /backend-api/me`.
- [x] Prompts and answers: a prompt line and a response line, with the same thread ID. The prompt line has the model that the request names. Scenario "A prompt and its answer are recorded as two linked lines".
- [x] Stopped answers: a response line that is not complete, and a `user-stopped` error line. The app also records an answer that streams when the employee quits.
- [x] The tool calls that the page receives: tool-call and tool-response lines, for example `web.run` and `container.exec`. Scenario "A tool call and the tool response are recorded as separate lines".
- [x] Subagents: a tool-call line, a tool-response line and the final response, linked to the turn that started the subagent.
- [x] The notes that the page shows while the model works: `thinking` lines. Scenario "The scratch pad of an answer is recorded".
- [x] Uploads: a file-upload line with the name, the size and the type, and an attachment line for the prompt. The log has no content of the file.
- [x] Error lines for failed requests. Gap lines for requests and answers that the app cannot read.
- [x] The capture does not change what ChatGPT receives. It starts again after a crash or a detach.
- [x] The test build records the browser traffic, with no token and no ID (item 12 of the spike). Phase 0 tasks 14 and 15 use it.
- [x] The live run on macOS, with a personal account, on 6 December 2026 (item 11 of the spike). Each line matched the JSON Schema. The log had no token and no signed address.

## 2. The Enterprise test workspace

- [ ] Ask Charles for a ChatGPT Enterprise test workspace, in which we are an admin. It must have a built-in connector and skills. Phase 0 tasks 5, 11, 14 and 15 wait for it. We decided this on 7 December 2026.

## 3. Phase 0 tasks for phase 1

Source: [Phase 0](../../brief/product-brief.md#phase-0-tasks-before-the-build). We do these tasks with Charles.

Tasks that need no workspace:

- [ ] Task 1: plans, laptops and log tools. It tells which operating system is first, and if the log tools accept OTEL from each laptop.
- [ ] Task 2: priorities. The rank of the requirements, the actions that must have approval, and the connectors that the agents use.
- [ ] Task 3: control by hand, in the vendor settings. The restricted group is for phase 4.
- [ ] Task 4: logs by hand. What the vendor's logs add to an investigation.
- [ ] Task 8: the web gateway. What the gateway records and blocks today. The WebSocket to the relay is for phase 2.
- [ ] Task 9: investigation by hand. The time that the product must improve.
- [ ] Task 10: vendor questions. For example, if OpenAI permits its web app in the Lucidio app.

Tasks in the Enterprise workspace:

- [ ] Task 5: the model and the approval in the site. If the app can read the model and the approval question.
- [ ] Task 11: sign-in in a test app. Partly: on 1 December 2026, Google sign-in worked in the app, and the live run of 6 December 2026 used a personal account. Not done: the customer's sign-in method, passkeys, and how the page names the workspace of the account.
- [ ] Task 14: connectors in the browser, with a built-in connector. The part with a custom MCP server is for phase 2.
- [ ] Task 15: skills in the browser.

## 4. Open decisions for phase 1

Source: [Open decisions](../../brief/product-brief.md#open-decisions).

- [ ] 5: which operating system is first. On macOS, this also closes open decision 1.
- [ ] 1: which browser is in the app. On macOS, only a full browser (Electron) can read the request and response bodies.
- [ ] 4: does the lock come in phase 1? If it does, the customer gives the exit address.
- [ ] 9: the final list of detections, and the list of actions that need approval.
- [ ] 10: what a record contains by default: the facts only, or also the conversation text.
- [ ] 14: the numbers in the pass conditions of the tests.
- [ ] 16: the contract of the new records, before build item 3. The values of `source`, the IDs of a skill, how often the app records the list of skills, the workspace field, and the "matched" mark. The field that links a browser record and a proxy record is for phase 2.
- [ ] 17: when WRITER comes.
- [ ] 18: how the policy files reach the laptops.

## 5. Build item 1: the app for one operating system

Source: [Build order](../../brief/product-brief.md#build-order) and [Updates of the app](../../brief/product-brief.md#updates-of-the-app). It needs open decisions 1 and 5, and Phase 0 tasks 1 and 11.

- [x] The app with its own browser, in development: `bun run app` (the spike).
- [ ] An installer for the first operating system. IT installs it with MDM. In pilot mode, the employee installs it.
- [ ] Signed versions. Lucidio signs each version with a key that is not on the download address.
- [ ] The download address for the signed versions. It gets no customer data.
- [ ] A quick way back. The app keeps the last version, and goes back to it without a new installation.

## 6. Build item 3: the browser checks in observe mode

Source: [Build order](../../brief/product-brief.md#build-order), [How each check works](../../brief/product-brief.md#how-each-check-works) and [Observe mode](../../brief/product-brief.md#observe-mode). It needs build item 1, Phase 0 tasks 5, 11, 14 and 15, and open decisions 16 and 18.

In observe mode, the checks read the traffic and do not hold it. The decision is always "permit". The record says what the policy would decide.

The policy:

- [ ] The app reads the policy file of the laptop's group. The file gives the rules of the group and the address of the company's OTEL (open decision 18).

Check 1, the person:

- [x] Each line has the account email (section 1).
- [ ] Each record names the workspace of the account. It says when the account is not in the company workspace. This needs Phase 0 task 11 and open decision 16.

Check 2, the model:

- [x] The prompt line has the model that the request names (section 1).
- [ ] The app compares the model with the policy, and records what the policy would decide.

Check 3, the action, after the event:

- [ ] Each tool record has the source `browser`, and the app checks each call against the policy. Partly: the app writes tool-call and tool-response lines for the tool calls that the page receives. Not done: the `source` field, the connector calls (Phase 0 task 14) and the check.

Check 4, the approval:

- [ ] The app records each approval question, the action that it names and the person's answer. The record says what the policy would decide. This needs Phase 0 task 5.

Skills:

- [ ] Skill records: the list of installed skills when the page loads it, and each install, upload, edit, removal and use. Also the agent's choice of a skill, if Phase 0 task 15 shows it.

Records:

- [ ] Each check makes a record with the person, the model, the action, the approval and the time. Open decision 10 decides if the record also has the conversation text.
- [ ] When a check cannot read the model or the approval question, the app permits the request and records it (open decision 2). Partly: the app writes gap lines for requests and answers that it cannot read.
- [ ] The app sends the records to the company's OTEL. Today, the app writes only a local file.

## 7. Build item 5, in the browser: the detections in observe mode

Source: [Detections](../../brief/product-brief.md#detections). It needs build item 3 and open decision 9. Each detection makes a record and does not block.

- [ ] A credential or a secret in a prompt. The record shows a masked form.
- [ ] A bulk upload, or an unusual volume.
- [ ] A model or an action that the policy does not permit.
- [ ] Suspicious tool calls by the agent, after the event, for the tool calls that the page receives.
- [ ] The admin finds the incorrect detections in the records. The mark in the admin screen is for phase 2.

## 8. The phase 1 tests

Source: [Tests](../../brief/product-brief.md#tests). The brief gives the pass condition of each test. Open decision 14 sets the numbers.

- [ ] Person: each record names the correct person. Partly: each line of the spike has the account email.
- [ ] Personal account: each record says when the account is not in the company workspace. This test applies if Phase 0 task 11 shows that the page names the workspace.
- [ ] Input: a test credential has a masked form in the record, and the record says that the policy would block it.
- [ ] Model: a model that the policy does not permit gets a record that says that the policy would block it.
- [ ] Approval: the app records the approval question and the answer.
- [ ] Connector in the browser: tool records with the source `browser`, and no token. This test applies if Phase 0 task 14 shows that the page receives connector calls.
- [ ] Skills: a record of each skill event.
- [ ] Lucidio's services stop: the app continues with its version and its policy file.
- [ ] Bad update: the app goes back to the last version.
- [ ] Incorrect detections: we count them in one week of normal use.
- [ ] Investigation: an admin finds each action of one person on one date in 10 minutes or less.

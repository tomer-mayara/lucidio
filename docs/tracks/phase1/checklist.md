# Phase 1 checklist: Local Only

This list has all the work of phase 1, and of phases 1.25 and 1.5 after it. Phase 1 shows what employees and AI agents do in ChatGPT, with the Lucidio app only. It has no relay, no MCP proxy and no control service. Phase 1.25 adds the detections. Phase 1.5 adds WRITER. The [product brief](../../brief/product-brief.md#phase-1-local-only) is the source of each item. When the brief changes, change this list.

- `[x]`: done. The line tells the proof: a scenario, a file, a live run or a decision.
- `[ ]`: not done. "Partly" tells what is done.

We compared this list with the code and the plans on 7 December 2026. Sections 1 to 8 follow the order of "Work for phase 1" in the brief.

## Status

| Part | Status |
|---|---|
| 1. The browser capture spike | Done |
| 2. The Enterprise test workspace | Not started. We ask Charles |
| 3. Phase 0 tasks for phase 1 | 0 of 11 done. Task 11 is partly done |
| 4. Open decisions for phases 1 to 1.5 | 6 of 9 closed. 9 and 16 are partly closed |
| 5. Build item 1: the macOS installer and signed versions | Partly. Stage A: work items 1 to 6 and 9 are done. Nothing is public. The signed versions wait for the Apple account |
| 6. Build item 3: the policy file, the checks and the records | Partly. The local log gives the person, the model and the tool calls that the page receives. The owner accepted the plan for the parts that need no workspace. Items 1 to 8 of 8 are done |
| 7. The phase 1 tests | 1 of 10 passed: "Policy file" |
| 8. The first pilot | Not started |
| 9. Phase 1.25: the detections | Partly. The desk research of the DLP library spike is done. Its test on the laptop is for later |
| 10. Phase 1.5: WRITER | Not started |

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

Source: [Phase 0](../../brief/product-brief.md#phase-0-tasks-before-the-build). We do these tasks with Charles. Their WRITER parts are for phase 1.5 (section 10).

Tasks that need no workspace:

- [ ] Task 1: plans, laptops and log tools. It tells if the log tools accept OTEL from each laptop. If most laptops use Windows, we examine open decision 5 again.
- [ ] Task 2: priorities. The rank of the requirements, the actions that must have approval, and the connectors that the agents use. Charles also confirms the numbers of the tests (open decision 14).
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

## 4. Open decisions for phases 1 to 1.5

Source: [Open decisions](../../brief/product-brief.md#open-decisions). The decisions that phase 1 does not need are in the "Later" list of the brief.

- [x] 1: the browser is Electron, on each operating system. Closed on 7 December 2026.
- [x] 5: macOS is the first operating system. Closed on 7 December 2026.
- [x] 10: by default, a record has the facts and the text. The customer can turn off the text in the policy. Closed on 7 December 2026.
- [x] 13: the security team of a pilot customer can read the source code of the app under a non-disclosure agreement. Closed on 7 December 2026.
- [x] 17: WRITER comes in phase 1.5, with the app only. Closed on 7 December 2026.
- [x] 18: one policy file for each group, in a system folder that only an admin can change. MDM puts it on the laptops. Closed on 7 December 2026.
- [ ] 9: the detections. Partly: the methods are decided (a library from a spike, a baseline for each person, two rules for suspicious tool calls). Not done: the numbers, from the data of the first pilot, and the actions that need approval, from Phase 0 task 2.
- [ ] 14: the numbers of the tests. We keep the proposals, and Charles confirms them in Phase 0 task 2.
- [ ] 16: the contract of the new records. Partly decided: the `source`, `policy` and `workspace` fields, and the `skill` and `approval` line types. Also the list of skills one time in each session, and the OTEL format. Not done: the IDs of a skill (after task 15) and the fields of an approval line (after task 5). Also WRITER as an AI product (before phase 1.5).

## 5. Build item 1: the app for macOS

Source: [Build order](../../brief/product-brief.md#build-order) and [Updates of the app](../../brief/product-brief.md#updates-of-the-app). It needs Phase 0 tasks 1 and 11.

Plan: [The Lucidio app for macOS: installer, signed versions and download page](macos-installer/macos-installer-and-signed-versions.md). On 8 December 2026, the owner decided I8 (no Apple account for now: the app and the package with no Apple signature), I11 (the source stays private, and a public GitHub repository gives the downloads) and I12 (no macOS workflow for now: the tests run on the owner's Mac). The owner accepted the recommendations of the other decisions on the same day. The owner also accepted decision I17, from the review of PR 43. On the same day, work item 4 showed that an app with an ad hoc signature and the hardened runtime does not start (fact M11). The owner decided I18: stage A has no hardened runtime, and stage B turns it on. Work items 1 to 4 and 6 are done (PR 44): `bun run package:mac` makes the app with an ad hoc signature and the package with no signature, `bun run test:macos` runs the release checks and the two `@macos-app` scenarios on the owner's Mac, and `bun run download-page` makes the download page on the owner's Mac. Nothing is public yet (decision I16). Work item 5, the install check on the owner's Mac, is done (9 December 2026, [results](macos-installer/install-check-results.md)). It found that an install does not repair the owner and the mode of the policy folder (on 9 December 2026, the owner decided I19: a `postinstall` script repairs the folder at each install), and that in stage A a program that runs as an admin employee can rename the app. Items 1 to 6 and 9 of the plan need no customer and no Apple account. Item 9 added the script, and did the install check again on 9 December 2026: the install repairs the folder now. The signed versions wait for the Apple account. The MDM test with the customer's MDM and the first pilot wait for Phase 0 tasks 1 and 11.

- [x] The app with its own browser, in development: `bun run app` (the spike).
- [ ] A macOS installer that MDM can send. In pilot mode, the person installs it.
- [ ] Signed versions. Lucidio signs each version with a key that is not on the download page.
- [ ] A download page for the signed versions. It gets no customer data.
- [ ] No update code. IT sends each new version with MDM, and sends the previous version again to go back.

An extra step that is not in the brief: the [internal pre-MVP release](internal-pre-mvp/internal-pre-mvp-release.md) of the app of stage A to the owner's team, with personal ChatGPT accounts and a policy file with only the log sink. Planned on 9 December 2026. The owner decided R1 to R9 on the same day. It closes no item of this list.

**Internal use of Claude Web and multiple windows, 18 December 2026.** The
[multi-product plan](multi-product/multi-product-and-claude-web-app.md#current-status)
covers the owner's team with personal Claude accounts. The owner approved
M1 to M11 on 10 December and added sign-in windows (M12) on 11 December.
Development now offers ChatGPT Web and Claude Web by default, with a
[title menu and pinned shortcuts](multi-product/title-bar-agent-switcher.md#which-destinations-appear).
The [title-bar plan](multi-product/title-bar-agent-switcher.md) has this work.
Since T25, the packaged app also offers ChatGPT Web and Claude Web, in this
order. Both builds skip Mac apps. The pasted text (T42), the reopened
streams (T37), the command output (T39), the documents (T24) and the
packaged app with Claude (T25) are on `main`. The owner's live checks
passed on 18 December 2026 (UTC). The remaining
[release step](multi-product/multi-product-and-claude-web-app.md#g3)
is the owner's release (G3). The ChatGPT resume issue (T34) can follow
the release. Its samples (T33) are on `main`, and it has its rules. The
[Lucidio board](https://github.com/users/tomer-mayara/projects/1/views/1)
has the status of each ticket. This internal work closes no item in the
customer checklist.

A stopped plan that is not in the brief: [Touch ID passkeys in the Lucidio app](touch-id-passkeys/touch-id-passkeys.md), for an employee who uses a passkey with Touch ID in the Google sign-in. The owner asked for it on 13 December 2026. On the same day, the owner gave a rule: the employee must use a passkey that exists. No way meets the rule today, so the owner stopped the plan. It closes no item of this list.

## 6. Build item 3: the policy file, the checks and the records

Source: [Build order](../../brief/product-brief.md#build-order), [How each check works](../../brief/product-brief.md#how-each-check-works) and [Observe mode](../../brief/product-brief.md#observe-mode). It needs build item 1, Phase 0 tasks 5, 11, 14 and 15, and open decision 16.

In observe mode, the checks read the traffic and do not hold it. The decision is always "permit". The record says what the policy would decide.

Plan for the parts that need no workspace: [Policy file and records to OTEL](policy-and-otel/policy-file-and-otel-records.md). It also puts check 2 in that part. The owner accepted its decisions P1 to P11 on 7 December 2026. Items 1 to 6 are done: the contracts, the documents, `source`, the folder of the send buffer, the policy file, check 2, the records to OTEL, the text setting, the size limit and the refused lines. Item 7, the manual check with the OpenTelemetry Collector, passed. Item 8, the live check on the owner's Mac, passed on 8 December 2026: the real app read the real policy file and sent its records to a local Collector. The owner skipped its step 9, the laptop offline for 5 minutes. On 8 December 2026, the owner accepted decision P12: the sender removes the text from the lines from before a policy that turns off the text. See [The text of the lines from before the policy](policy-and-otel/text-of-earlier-lines.md).

The policy file (open decision 18). This part needs no workspace:

- [ ] The app reads the policy file of the laptop's group from a system folder that only an admin can change. The file gives the rules of the group and the company's workspaces. It also gives the address and the key of the company's OTEL, and if the records have the text. From phase 1.25, it also gives the limits of the detections. Partly: the app reads the file with the owner check, and uses its model rules, its OTEL address and headers, its text setting and its size limit (items 3 to 6 of the plan). Not done: the workspaces (Phase 0 task 11).

The records. This part needs no workspace:

- [x] Each record has the field `source`, with the value `browser`. Closed on 7 December 2026 (item 1 of the plan).
- [ ] The line of each event has a `policy` field: the decision (`permit` or `would-block`) and the rule. Partly: each prompt line has it (item 3 of the plan). Tool-call and approval lines get it with checks 3 and 4.
- [ ] The app sends the records to the company's OTEL over OTLP/HTTP. Each line is one log record, with the line as its body, and the line type, the person and the AI product as attributes. The local log file is the send buffer. The app tries again when the laptop is offline, and deletes a line when OTEL accepts it. The file has a size limit. Partly: the event log is a folder of small files, the send buffer. The app sends each file to the OTEL of the policy, and tries again when OTEL cannot be reached. It deletes the lines that OTEL accepted. It keeps the folder in its size limit, and writes a gap line for the lines that it did not keep or that OTEL refused (items 2, 4 and 6 of the plan). The manual check with the OpenTelemetry Collector passed (item 7). The live check of the real app with a local Collector passed (item 8). Not done: a check with the customer's log tool (Phase 0 task 1).
- [x] By default, a record has the facts and the text. The policy can turn off the text. Until phase 1.25, the text goes as it is, also a secret in a prompt. Closed on 8 December 2026 (item 5 of the plan).

Check 1, the person:

- [x] Each line has the account email (section 1).
- [ ] Each line has a `workspace` field, with the ID that the page sends. A line from a workspace that is not in the policy file says so. This needs Phase 0 task 11.

Check 2, the model:

- [x] The prompt line has the model that the request names (section 1).
- [x] The app compares the model with the policy, and records what the policy would decide. Closed on 8 December 2026 (item 3 of the plan). Phase 0 task 5 confirms the model IDs in Enterprise.

Check 3, the action, after the event:

- [ ] The app checks each tool call that the page receives against the policy. Partly: the app writes tool-call and tool-response lines for these calls. Not done: the connector calls (Phase 0 task 14) and the check.

Check 4, the approval:

- [ ] An `approval` line for each approval question: the question, the action that it names and the answer (approved, refused or none). This needs Phase 0 task 5. The policy decision on this line waits for the approval list from Charles (Phase 0 task 2).

Skills:

- [ ] A `skill` line for each skill event, with the action `list`, `install`, `upload`, `edit`, `remove`, `use` or `agent-select`. The full list one time in each session, and after that only the changes. The agent's choice needs Phase 0 task 15 to show it.

Each check:

- [ ] Each check makes a record with the person, the model, the action, the approval and the time.
- [ ] When a check cannot read the model or the approval question, the app permits the request and records it (open decision 2). Partly: the app writes gap lines for requests and answers that it cannot read.

## 7. The phase 1 tests

Source: [Tests](../../brief/product-brief.md#tests). The brief gives the pass condition of each test.

- [ ] Person: each record names the correct person. Partly: each line of the spike has the account email.
- [ ] Personal account: each record says when the account is not in the company workspace. This test applies if Phase 0 task 11 shows that the page names the workspace.
- [ ] Model: a model that the policy does not permit gets a record that says that the policy would block it.
- [ ] Approval: the app records the approval question and the answer.
- [ ] Connector in the browser: tool records with the source `browser`, and no token. This test applies if Phase 0 task 14 shows that the page receives connector calls.
- [ ] Skills: a record of each skill event.
- [ ] Bad update: IT sends the previous version again with MDM, and the app continues with its sign-in, its policy and the records that it did not send.
- [ ] Investigation: an admin finds each action of one person on one date in 10 minutes or less.
- [ ] Records offline: when the laptop can reach the OTEL address again, the log tool gets each record.
- [x] Policy file: a program that runs as the employee cannot change the policy file. Passed two times on the owner's Mac on 9 December 2026, with the installed package of stage A. This was step 8 of the install check, in work items 5 and 9 of build item 1. A program that ran as the owner's account (an admin, with no `sudo`) tried 8 changes to the policy file and its folder. macOS refused each try, and the file and its folder did not change. In item 9, the app then sent a `would-block` record with the same policy. See [the results](macos-installer/install-check-results.md).

## 8. The first pilot

Source: [Pilot mode](../../brief/product-brief.md#pilot-mode).

- [ ] The first pilot starts after the phase 1 tests pass. The person installs each version and the policy file, with admin rights.
- [ ] Tell the pilot customer that a secret in a prompt reaches the log tools until phase 1.25. The customer can turn off the text in the policy until then.
- [ ] The security team can read the source code of the app under a non-disclosure agreement. Lucidio publishes the security design.

## 9. Phase 1.25: the detections

Source: [Phase 1.25](../../brief/product-brief.md#phase-125-detections) and [Detections](../../brief/product-brief.md#detections). It is build item 5 in the browser. It needs build item 3 and open decision 9. Each detection makes a record in the `detections` field of the event's line, and does not block.

- [ ] The spike: select a well-known library for secret detection and DLP. It runs in the app, sends no text out, and does not check if a key is live. Plan: [DLP library spike](dlp-library/dlp-library-spike.md).
  - [x] The desk research and a proposal: secretlint and our own rules for secrets, and our own rules with libphonenumber-js, validator and stdnum for personal data.
  - [ ] The test on the laptop. The owner said "not now" on 7 December 2026. It needs a new yes, because it installs packages.
  - [ ] The decision on the rules and the libraries.
  - [ ] A second test, after that decision: a local model for names, addresses and health data. It needs its own yes to install.
- [ ] Secrets and personal data in all text of a record: prompts, pasted text, answers, and the tool inputs and results that the page receives. The record has a masked form of each.
- [ ] A bulk upload, or an unusual volume. The app keeps counts for each day for 30 days, with no text. The fixed limits of the policy apply for the first 2 weeks, and then the person's baseline.
- [ ] A model or an action that the policy does not permit: a would-block result of checks 2 to 4.
- [ ] Suspicious tool calls, after the event. Rule 1: in one turn, the agent reads content that other people can write, and then calls a write or send tool. Rule 2: a tool input has a secret or a long encoded string.
- [ ] Open decision 9: the numbers, from the data of the first pilot.
- [ ] The admin finds the incorrect detections in the records. The mark in the admin screen is for phase 2.
- [ ] Test "Input": a test credential and a test card number have a masked form in the record. The record says that the policy would block the request.
- [ ] Test "Suspicious tool call": the agent reads a test page with hidden instructions and then calls a write tool. The record has the detection.
- [ ] Test "Incorrect detections": we count them in one week of normal use.

## 10. Phase 1.5: WRITER

Source: [Phase 1.5](../../brief/product-brief.md#phase-15-writer). It comes before phase 2.

- [ ] After phase 1.25, ask Charles for a WRITER test workspace, in which we are an admin.
- [ ] The WRITER parts of Phase 0 tasks 3, 4, 5, 11, 14 and 15.
- [ ] Open decision 16: WRITER as an AI product in the contract.
- [ ] The app reads WRITER's site, and makes the same records and detections as for ChatGPT (build items 3 and 5).
- [ ] The tests of phases 1 and 1.25 for WRITER, with its own parts, for example the import of a skill from GitHub.

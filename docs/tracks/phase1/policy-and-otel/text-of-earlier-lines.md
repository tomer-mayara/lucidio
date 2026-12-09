# The text of the lines from before the policy

Plan · 8 December 2026 · Version 2 · The owner accepted option A (decision P12) on 8 December 2026.

This plan closes a privacy gap of the [policy file and the records to OTEL](policy-file-and-otel-records.md) (build item 3). It changes rules 4, 5, 7 and 10, and decision P8, of that plan.

## Contents

- [The gap](#the-gap)
- [The failing scenario](#the-failing-scenario)
- [Options](#options)
- [Recommendation](#recommendation)
- [Changes to the contracts and the docs](#changes-to-the-contracts-and-the-docs)
- [The four constraints](#the-four-constraints)
- [Work](#work)
- [Result](#result)
- [Decision for the owner](#decision-for-the-owner)

## The gap

- With no policy, the app writes each line to the send buffer with its text (rule 5, P8).
- A new policy applies only from the next line. The lines that the buffer has do not change (rules 4 and 7).
- When a usable policy file comes, the sender sends the lines that the buffer kept, as they are. Thus it sends their text, also when the policy has `records.text: false`.

Thus the company's OTEL gets text that its policy turns off. This occurs in three cases:

1. **No usable file at the start.** The policy file is missing, or has an error, when the app starts. The correct file comes later.
2. **Going back to an earlier version.** IT goes back to an earlier version of the app. That version refuses the policy file, because the file has a field that the version does not know ([macOS installer plan](../macos-installer/macos-installer-and-signed-versions.md), rule 11). Thus the earlier version has no policy. When IT fixes the file, or installs the later version again, the app sends the lines with their text.
3. **A new policy turns off the text.** The policy keeps the text. Lines wait in the buffer, for example while the laptop is offline. Then a new policy turns off the text. The lines that wait go to OTEL with their text (rule 4: "A new text setting changes only the lines that come after it").

Cases 1 and 2 are the result of P8. The owner accepted P8 on 7 December 2026, and P8 says: "If that file turns off the text, the lines from before it still have their text." The worker of build item 1 found case 2 on 8 December 2026. Case 3 is in rule 4.

The text never goes to OTEL when the app had the policy with `records.text: false` before it wrote the line. Then the text does not go to the disk either (rule 7).

## The failing scenario

The new scenario in [`policy-and-otel.feature`](../../../../test/acceptance/policy-and-otel.feature) shows case 1:

```gherkin
Scenario: The lines from before the policy file go to OTEL with no text when the policy turns off the text
  Given the laptop has no policy file
  When the employee sends the prompt "My salary is 5000", and the AI product answers
  Then the send buffer has the two lines, with no policy decision
  When the admin puts a policy file of the group that turns off the text on the laptop
  Then the test receiver gets the two lines with no text, and each line says that the policy removed the text
```

On 8 December 2026 it fails at the last step: the test receiver gets the prompt line and the response line with their `text`, and with no `textRemoved`. Each option below makes it pass. Case 2 uses the same code as case 1: the app has no policy at the start. Case 3 needs a unit test of the sender (see "Work").

## Options

| | Option | Cases that it closes | Text on the laptop's disk | Cost |
|---|---|---|---|---|
| **A** (recommended) | **The sender removes the text when it sends.** Before each request, the sender removes the text from each line when the current policy turns off the text. | 1, 2 and 3. Also the lines of an earlier run, and of an earlier version of the app, also a version that does not have this fix. | Lines from before the policy keep their text in the buffer until OTEL accepts them, as now. | Small. The OTEL record is no longer always the line as it is in the buffer. |
| B | **No text while the app has no policy.** `ObserveModePolicy` removes the text from each line while it has no policy. | 1 and 2, only in a version that has the fix. Not 3. | No text goes to the disk while the app has no policy. | Small. The app loses the text of each line before the first policy, also when that policy keeps the text. For example, when MDM puts the file on the laptop some minutes after the install, or when the file has an error for a day. |
| C | **Hold the lines with no policy apart.** The buffer marks the line files that it wrote with no policy. The sender does not send them. When a policy comes, the app writes these files again with the text setting of the policy, and then sends them. | 1 and 2, only in a version that has the fix. Not 3. | The text goes from the disk when a policy that turns it off comes. | Large. A new kind of line file, a rewrite that must survive a crash, and the size limit must count both kinds. |
| D | **A and B together.** | 1, 2 and 3. | As B. | The cost of A and B. B loses text that the policy keeps. |
| E | **Keep P8.** No change to the code. | None. | As now. | The admin who turns off the text can still get text in the log tool. The docs already say this. |

## Recommendation

Option A. The sender is the only part that sends data from the laptop. Thus a check there closes each case, also case 3, and also the lines that an earlier version of the app wrote. The app loses no text that the policy keeps. The lines keep their form, so the line contract does not change.

The limit of A: with no policy, the text stays on the laptop's disk, as now. Only the employee's account can read the folder (rule 8). If the owner also wants no text on the disk while the app has no policy, add B later (option D).

How A works:

- `main.ts` gives the sender the text setting of each new policy, with its OTEL settings, as values. Thus `audit-log/` still does not use `policy/`.
- Before each request, the sender reads the text setting of the current policy. When the policy turns off the text, the sender removes the text from each line of the request: `text` of prompt, response and thinking lines, `input` of tool-call lines, and `output` of tool-response lines. A line that lost such a field gets `textRemoved: true`. This is the same rule as rule 7, so the line is the same as a line that the app writes with that policy. Only the `policy` field of a prompt line stays absent, because the line came before the policy.
- A line with no such field goes as it is, for example a line that already has `textRemoved`, or a gap line. A line that is not a JSON object is not a line of the app: it goes as now (rule 10).
- The lines in the buffer do not change. The sender deletes them when OTEL accepts them (rule 11). Rule 11 counts the lines of the request as now. Thus the cuts after 400 and 413 do not change, and the gap lines `refused-by-otel` do not change.
- One function removes the text in two places. `ObserveModePolicy` uses it before the app writes a line. The sender uses it before it sends a line. The function moves from `policy/` to `audit-log/`.
- A request that started before a new policy came has the text setting of the policy before it. The sender does not stop it.
- The sender always uses the text setting of the current policy. Thus when a new policy keeps the text again, a line that still has its text in the buffer goes with its text.

## Changes to the contracts and the docs

| Artifact | A | B | C |
|---|---|---|---|
| `contracts/lucidio-app/capture-record.tsp` | No change. `textRemoved: true` still means "the policy removed the text". | `textRemoved` of the five line types: "the app removed the text: the policy turned off the text, or the app had no policy". The generated schema changes. | No change. |
| `contracts/lucidio-app/policy-file.tsp` | No change. | No change. | No change. |
| [`docs/spec/policy-file.md`](../../../spec/policy-file.md), "Text in the records" | The app also removes the text from each line that it sends while the policy turns off the text. This includes lines from before the file, and lines from a policy that kept the text. These lines keep their text on the laptop until the log tool accepts them. | With no policy file, the lines have no text, and have `textRemoved: true`. | With no policy file, the app keeps the lines apart. When the file comes, the app removes their text if the file turns it off, and then sends them. |
| [`docs/spec/log-structure.md`](../../../spec/log-structure.md) | "Records in OTEL": the `body` is the line with no text when the policy turns off the text. "What the log contains": as in `policy-file.md`. | The `textRemoved` rows of the five line types. "What the log contains": as in `policy-file.md`. | "The files": the new kind of line file. "What the log contains": as in `policy-file.md`. |
| [Plan of build item 3](policy-file-and-otel-records.md) | Rules 4, 7 and 10, P8, and a new P12. | Rule 5, P8, and a new P12. | Rules 5 and 8, P8, and a new P12. |
| [`policy-and-otel.feature`](../../../../test/acceptance/policy-and-otel.feature) | The new scenario. | The new scenario. The scenario "Without a policy file …" then checks for no text. | The new scenario. |

For each option, the note on the branch `claude/macos-installer-stage-a` changes when the fix is on `main`. That branch adds it to `docs/spec/policy-file.md` ("New fields and earlier versions of the app") and to `docs/spec/macos-install.md`. With A, the new text is: "These lines keep their text on the laptop. When the file that the app can use turns off the text, the app removes the text from these lines before it sends them."

## The four constraints

For option A. All changes are in the component `lucidio-app`.

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | The new scenario shows case 1, end to end. Unit tests of the sender show cases 1 and 3, and that rule 11 does not change. Case 2 uses the code of case 1. | The new scenario in `test/acceptance/policy-and-otel.feature`. `test/unit/otel-sender.test.ts`. | `bun run test:acceptance`, `bun run test:node`, `bun run test:bun` |
| Observability | No new signal. In the log tool, a policy with `records.text: false` gives records with no `text`, `input` or `output`. A record has `textRemoved: true` when the app removed one of them. | Rule 10. "Records in OTEL" in the log structure. | The new scenario checks the records in the test receiver. |
| Architecture | `audit-log/` still does not import `policy/`: `main.ts` gives the text setting as a value. The function that removes the text moves to a new file `audit-log/record-text.ts`. The rule `lucidio-app-policy-is-pure` lets `policy/` import that file. No new package. | [`.dependency-cruiser.json`](../../../../.dependency-cruiser.json) | `bun run boundaries`. Break the changed rule once with a temporary import, and see it fail. `bun run unused`. |
| Interface | The line contract and the policy file contract do not change. The OTLP body of a line changes when the policy turns off the text. | `docs/spec/log-structure.md`, `docs/spec/policy-file.md` | `bun run contracts`. The interface tests of the examples of both documents. |

## Work

1. **Red.** The new scenario (written, fails). Unit tests of the sender:
   - With a policy that turns off the text, each line of a request has no text, and has `textRemoved` where the sender removed a field. The lines of the buffer do not change.
   - With a policy that keeps the text, each line goes as it is.
   - A new policy that turns off the text applies to the lines that wait in the buffer (case 3).
   - After 400, the halves and the gap line `refused-by-otel` count the lines as before.
   - Unit tests of the moved function, also for a line that is not a JSON object.
2. **Green.** Move the function to `audit-log/record-text.ts`, and change the dependency rule. The sender takes the text setting with each policy, and uses it for each request. `main.ts` gives it.
3. **Refactor.** Remove the old copy of the function. Update the comments of `ObserveModePolicy`, `OtelSender` and `main.ts`.
4. **Docs.** `policy-file.md`, `log-structure.md`, and the plan of build item 3 (rules 4, 5, 7 and 10, P8, and P12 with the result).
5. **Checks.** `bun run check` with Node 26.13.1 (`.nvmrc`) and Bun 1.4.4.

## Result

Built on 8 December 2026, on the branch `claude/happy-spence-fcd9a6`.

- `RecordText` in [`audit-log/record-text.ts`](../../../../src/lucidio-app/audit-log/record-text.ts) removes the text. It has one entry for a line of the reader, which `ObserveModePolicy` uses, and one for a line of the buffer, which `OtelSender` uses. Both give the same line, byte for byte. A line that is not a JSON object, or that has no text field for its type, goes as it is.
- `OtelSender.use(destination, text)` takes the text setting of each policy. The second value is required, so that `main.ts` cannot forget it. `main.ts` gives `records.text` of the policy.
- `lucidio-app-policy-is-pure` in [`.dependency-cruiser.json`](../../../../.dependency-cruiser.json) also lets `policy/` import `audit-log/record-text.ts`. A temporary import of `audit-log/record-sequence.ts` from `policy/` made `bun run boundaries` fail, as it must.
- Red first: the new scenario failed at its last step. The 7 tests of `test/unit/record-text.test.ts` failed with no module. The 4 new tests of the sender with the text off failed, because the lines went with their text. Then all passed.
- The new tests of the sender cover cases 1 and 3, and the cut after 400 with the text off: the halves and the gap line `refused-by-otel` do not change.
- The review of PR 45 added two checks. First, the compiler checks the table of text fields of `RecordText` against `CaptureRecord`. A missing line type, a wrong text field, a renamed field in the contract, and a text field with no `textRemoved` each give a type error. We tried each of these four errors one time. Second, the new scenario and an interface test check each line with no text against `CaptureRecord.json`. The scenario also checks that the prompt line has no `policy` field.
- `bun run check` passed with Node 26.13.1 and Bun 1.4.4: 778 Node tests, 778 Bun tests, 98 Electron tests, 46 scenarios with 495 steps, the type check, the lint, the dependency rules, `knip` and `jscpd`.

## Decision for the owner

The owner accepted the recommendation on 8 December 2026. The other choices stay here as a record.

| # | Question | Recommendation | Other choices |
|---|---|---|---|
| P12 | What does the app do with the text of the lines that it wrote before a policy that turns off the text? | Option A: the sender removes the text when it sends, also from the lines from before the policy. These lines keep their text on the laptop until OTEL accepts them. | B: no text while the app has no policy. C: hold the lines with no policy apart. D: A and B. E: keep P8. See "Options". |

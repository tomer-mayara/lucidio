# The internal pre-MVP release of the Lucidio app to the owner's team

Plan · 9 December 2026 · Version 4 · The owner decided R1 to R9 on 9 December 2026. After the merge of [pull request 50](https://github.com/tomer-mayara/lucidio/pull/50), the owner changed R1 on the same day: the releases go in this repository. On the same day, the owner did work item 2, and work items 3 and 5 passed on the owner's Mac (see [The result of work item 3](#the-result-of-work-item-3) and [The result of work item 5](#the-result-of-work-item-5)). Then work item 4 put the address of the sink and the dialogs of work item 5 in `release/`. Nobody has built or published the package of this release (`0.2.0`) yet.

This release is an extra step before phase 1. The owner's own team installs the app of stage A on their Macs, and uses it with their personal ChatGPT accounts. The phase 1 work of the [product brief](../../../brief/product-brief.md#phase-1-local-only) still waits for the ChatGPT Enterprise workspace and the Phase 0 tasks with Charles. See the [phase 1 checklist](../checklist.md).

## Contents

- [Goal](#goal)
- [Scope](#scope)
- [What this release changes](#what-this-release-changes)
- [Answers to the seven questions](#answers-to-the-seven-questions)
- [Facts](#facts)
- [Rules](#rules)
- [The team guide: outline](#the-team-guide-outline)
- [The four constraints](#the-four-constraints)
- [The changed constraints and their checks](#the-changed-constraints-and-their-checks)
- [Scenarios](#scenarios)
- [Work](#work)
- [Decisions for the owner](#decisions-for-the-owner)
- [Risks](#risks)
- [Sources](#sources)

## Goal

Each member of the owner's team can do these steps with a written guide, with no MDM and with no help from an agent:

- The person gets a link from the owner. The link goes to a place that only the team can open.
- The person downloads the package, checks it, gets past Gatekeeper and installs the app.
- The person writes the policy file with `sudo`. The file has only the log sink and the text setting.
- The person opens the app and signs in to a personal ChatGPT account.
- The records of the person arrive in the team's log sink. The person can see that the laptop sent them.
- The person installs a new version, goes back to an earlier version, and removes the app.

Before the install, each person knows what the app records, where the records go, who sees them, and how to stop.

The owner can see, for each person, that the records arrive, and with which version of the app.

## Scope

| Topic | In this release | Not in this release |
|---|---|---|
| AI product | The ChatGPT web app, in the Lucidio app, with personal accounts. This is what the app captures today. | ChatGPT Enterprise and work accounts (phase 1). WRITER. Other AI products. |
| People | The owner's team: named people who get the notice of answer 6 (R7). | Customers. A pilot. |
| Laptops | Macs with Apple silicon and macOS 13 or later (I2, I15). | Intel Macs. Other operating systems. |
| The app | The app of stage A, from `main`: an ad hoc signature, no hardened runtime (I18), and a package with no signature (I8). | The signed and notarized versions of stage B. |
| The policy | A policy file with only the log sink and the text setting (answer 3). | Model rules, workspaces and detections. |
| Distribution | The releases of this private repository, with the team as collaborators (R1). The folder [`release/`](../../../../release/README.md) has the guide and the other files for the team. The person installs each version by hand. | MDM. A public download page (I16). |
| Code | None. The release uses `bun run package:mac` and `bun run test:macos` as they are. Two small later helpers are optional (work items 8 and 9). | New app behavior. |

### Personal accounts are outside phase 1

The brief says that phase 1 is for ChatGPT Enterprise with work accounts only, and that personal accounts are not in phase 1. This release uses personal accounts. Thus:

- This release is not phase 1 and not a pilot. It does not close an item of the checklist, and it does not count as a phase 1 test.
- It shows that the install, the capture, the policy file, the records to OTEL, the update and the removal work on Macs that are not the owner's Mac.
- The brief does not change. Section 5 of the checklist has one line that links this plan, with the date of the decisions. No work item changes that line.

## What this release changes

**Decision I16 changes.** Decision I16 of the [macOS plan](../macos-installer/macos-installer-and-signed-versions.md#decisions-for-the-owner) said: "The builds of stage A stay on the owner's Mac." This release sends builds of stage A to the named people of the team. Thus I16 changed to: "Nothing goes to a public place before stage B. The builds of stage A go only to the named people of the owner's team, in the private place of R1." The owner decided this on 9 December 2026 (R9). Work item 1 wrote the change into version 9 of the macOS plan.

These parts of the macOS plan stay true:

- No customer gets a version of stage A.
- Nothing goes to the public releases repository before stage B.
- The rules of the public download page (rules 18 to 21) apply to stage B. This release does not use `bun run download-page` (answer 7).

**The risks of stage A now apply to the Macs of the team.** The macOS plan accepts some risks because "no customer gets stage A". With this release, they apply to the team's Macs. See [Risks](#risks).

## Answers to the seven questions

### 1. Where do the page and the package live?

**Decision (R1): the releases of this repository (`tomer-mayara/lucidio`), with the team as collaborators.** The owner first chose a new private repository of the personal account. After the merge of pull request 50, the owner changed to this repository. The plan recommended a private repository in a free GitHub organization, with the role "Read" for the team.

- The packages are the files of the GitHub releases of this repository. A person who is not signed in gets "not found" (G6).
- The folder `release/` is the page. GitHub shows its `README.md`, the team guide, at the address of the folder. See [The files in `release/`](#the-files-in-release).
- A personal repository has no role "Read". Each collaborator gets write access (G6). Thus each person can:
  - read the source, the plans and the history of this repository,
  - push to each branch, also to `main`, because GitHub Free has no branch protection for a private repository (G4),
  - make, change and delete releases, and change the files in `release/`.

  A program on a person's Mac with that person's GitHub token can do the same.
- The workflows of this repository use no secret. The Blueprint of the test relay does not deploy after a push (M23). Thus a push of a collaborator gets no secret and starts no deploy.
- The owner turns on immutable releases in this repository. Today they are off (M23). Then nobody can change the files of a published release (G7). The owner makes each release as a draft, attaches the package, and then publishes it. Immutable releases do not stop a new release (G7).
- The SHA-256 comes only in the owner's own message, with the version (rule 6).
- Before each build, the owner reads the commits of `main` since the last release (rule 7). The owner watches the releases (G8), and reads the list of the releases after each release. A commit or a release that the owner did not make is a stop.
- Each person needs a GitHub account. The Free plan has no limit on collaborators (G6).

The other options:

- **A new private repository of the owner's personal account** (the first decision). The same write access, but no source code, no plans and no history.
- **A private repository in a free GitHub organization, with the role "Read" for the team** (the recommendation of the plan). A person with "Read" can download the files of the published releases, and cannot make or change a release (G6). It needs a free organization.
- **GitHub Pages.** On GitHub Free, Pages works only in a public repository (G4). On Pro or Team, a Pages site of a private repository is "publicly available on the internet". Only an organization on GitHub Enterprise Cloud can publish a Pages site privately (G5). Thus no GitHub plan that the owner has or can buy cheaply gives a private HTML page.
- **A shared folder on a drive (for example Google Drive), shared with named people.** It works with no GitHub account. But a drive has no versions with the SHA-256 next to them, and no page with the guide. Google Drive does not scan a file over 100 MB for viruses, and shows a warning (G9).
- **A pre-release in the public `lucidio-releases` repository.** Not with this release: it makes the app public, and I16 forbids it.

Rules 18 to 21 of the macOS plan are for the public HTML page of stage B. The folder `release/` is not that page, and the release uses no page generator. But two of their aims stay: the folder and the release notes have no key, and the app never connects to them (rule 5).

### 2. How does a person get past Gatekeeper?

A browser gives each download the attribute `com.apple.quarantine`. Gatekeeper then checks a package or an app when a person opens it with a double-click (A22). Our package has no signature, and our app has an ad hoc signature with no notarization. Thus Gatekeeper refuses both (M20, M22). The old way around it, Control-click and "Open", is gone since macOS 15 (A20). macOS 26 and 27 did not change the steps (A21, A25).

There are two ways to install, and both need an admin account:

| | A. `sudo installer` in the Terminal | **B. Double-click, then "Open Anyway"** (the owner's decision, R2) |
|---|---|---|
| The steps | One command: `sudo installer -pkg ~/Downloads/Lucidio-<version>.pkg -target /`, then the person's password. | Double-click the package. macOS shows "Apple could not verify … is free of malware", with "Move to Trash" and "Done" (A22). Click "Done". Open System Settings > Privacy & Security. Click "Open Anyway" near the bottom. Type the password. Then the Installer opens, and asks for an admin password again. |
| Gatekeeper | Two sources that are not Apple say that `installer` does no Gatekeeper check, also on a package with the quarantine (A23). Apple says nothing about it. | Apple documents this flow for apps and for installer packages (A21). "Open Anyway" stays for about one hour after the refused open (A21). One report that is not Apple says "a few minutes". |
| The installed app | Apple DTS: the files that the installer puts on the disk do not get the quarantine (A24). An app with an ad hoc signature and no quarantine starts with no dialog on Apple silicon (A24). Items 5 and 9 started such an app after `sudo installer`, but from a package with no quarantine (M15). | The same as A, when the Installer runs (A24). |
| A running app | `installer` does not ask the person to quit the app. The app starts the new version by itself (M16, rule 8 of the macOS plan). | The Installer asks the person to quit the app (`must-close`). |
| Tested | With packages that had no quarantine (items 5 and 9). Not with a browser download. | Work item 5, with a download in Brave on macOS 27.2.1 (9 December 2026). |
| Settings | Nothing changes. | "Open Anyway" adds an exception for this one package (A21). No global setting changes. |

**Decision (R2): way B.** Apple documents it for apps and for installer packages (A21). It has more dialogs and two passwords, and the person must click "Open Anyway" within about one hour. macOS blocks each package that the person downloads, also a version that the person installed before. Thus each install needs these steps again. The plan recommended way A, because it is one command and the person needs the Terminal anyway for the policy file (answer 3). Way A is not in the guide. Work item 5 tested way B on the owner's Mac with a real browser download on 9 December 2026. Way B works, so R2 stays (see [The result of work item 5](#the-result-of-work-item-5)).

What the guide never tells a person to do (rule 5):

- Allow apps from "Anywhere". macOS 27 hides this option, and `spctl --global-disable` shows it (A25). It is a global setting for each app.
- Remove the quarantine with `xattr -d com.apple.quarantine`. It works, but Apple says that the attribute "is not considered API" (A26), and it teaches a habit that is not safe.
- Turn off System Integrity Protection, or give the Terminal "App Management" or "Full Disk Access".
- Install the app alone, for example from a ZIP file. Such an app keeps the quarantine of the download, and Gatekeeper sends a quarantined app with an ad hoc signature to the Trash (A24). Thus the owner gives only the package.

**Apple silicon only (I2).** The distribution file has `hostArchitectures="arm64"`. On macOS 27, a package with no host architecture also defaults to `arm64` (A25). The Installer and `installer` refuse the package on an Intel Mac. Part 2 of the guide tells the person how to check the chip first: Apple menu > About This Mac > "Chip".

**The macOS minimum (I15).** The distribution file has `allowed-os-versions` with a minimum of 13.0. The team has macOS 27, so this has no effect. The guide names the minimum.

**The keychain prompt at each version.** With cookie encryption (rule 3 of the macOS plan), the app keeps its key in the keychain item "Lucidio Safe Storage". An ad hoc signature is tied to one build of the code (A27). Thus each new version is a new app for the keychain, and macOS asks again (A27). In item 9, macOS asked for the password after the start of the new version. The owner typed it and clicked "Always Allow", and stayed signed in. The prompt has the form "Lucidio wants to use your confidential information stored in "Lucidio Safe Storage" in your keychain" (A27, from sources that are not Apple). The buttons are "Always Allow", "Allow Once" on macOS 27, and "Deny" (A27). The guide tells the person to type the password of the Mac account and to click "Always Allow". After "Deny", we expect that the app cannot read its sign-in, and the person must sign in again. Nobody tested this. In work item 5, the prompt showed at the first start of `0.1.1`, and not at the go back to `0.1.0`. Nobody wrote down its text. In stage B, the Developer ID signature stays the same across versions. Thus we expect no prompt after an update then.

### 3. What is the smallest local config?

**A policy with only the OTEL address and the headers is not valid today.** The app refuses it (M21). The contract [`policy-file.tsp`](../../../../contracts/lucidio-app/policy-file.tsp) requires four fields:

| Field | Required | For this release |
|---|---|---|
| `formatVersion` | Yes. Always the number `1`. | `1` |
| `id` | Yes. 1 to 64 letters, digits, `.`, `_` or `-`. Each prompt line gets it as `policyId`. | For example `team-2026-12-10`. Change it each time that the owner changes the template. |
| `otel.logsEndpoint` | Yes. `https`, with no user name or password in it. | The OTLP/HTTP logs address of the team sink (R4). |
| `otel.headers` | No. | The key of the person, and the other headers that the sink needs (R4, R5). |
| `rules` | Yes. It can be empty. | `[]` |
| `records.text` | No. The default is `true`: the app sends the text. | `true` (R3). It is in the file, so that each person sees it. |
| `records.localLimitMiB` | No. The default is 100. | Not in the file. |

Thus the smallest valid file has the log sink and three fixed fields. The app accepts the file below (M21). With an empty `rules`, each prompt line gets the decision `permit` with no rule. The fixture [`only-the-fields-that-are-always-present.json`](../../../../test/fixtures/policy/usable/only-the-fields-that-are-always-present.json) and the second example of [`policy-file.md`](../../../spec/policy-file.md#examples) already show such a file, and the interface test of the policy file checks them. **No change of the contract is necessary.**

The file of this release, with example values:

```json
{
  "formatVersion": 1,
  "id": "team-2026-12-10",
  "records": { "text": true },
  "otel": {
    "logsEndpoint": "https://logs.example.com/v1/logs",
    "headers": { "Authorization": "Bearer <the key of the person>" }
  },
  "rules": []
}
```

The smallest change, if the owner wants a file with only `otel`: make `id` and `rules` optional in the contract, with a default `id`. We do not recommend it. The `policyId` on each line tells which file decided. An earlier version of the app refuses such a file. The three fixed fields cost one line each in a template. This change is not a work item.

**The owner check (rule 3 of the policy plan).** The app uses the file only when the file and each folder in its path have the owner `root`. Also, no group and no other account can write to them. The package makes `/Library/Application Support/Lucidio` with `root`, `wheel` and `755`. Its `postinstall` script sets them again at each install (I19, M19). The person puts the file there with `sudo install -o root -g wheel -m 644`. This command sets the owner and the mode in one step. `sudo cp` keeps the mode of the copy, and a mode `600` makes a file that the app cannot read.

**The text setting.** The default sends the text of prompts, answers, the scratch pad, and the inputs and outputs of tools to the sink. **Decision (R3): the text goes to the sink for each person.** The template has `records.text` `true`. Thus the owner reads the personal conversations that each person has in the Lucidio window. The notice must say this first (answer 6). The plan recommended `false`. Then the sink gets only the facts: the account email, the times, the models, the line types, the tool names, and the names, sizes and types of files (P12). The owner can change to `false` at any time with a new template, and each person does part 5 of the guide again.

**The key in the headers.** The file has the mode `644`, because the app runs as the person and must read it. Thus each local account and each program on the Mac can read the key (see "The key" in [`policy-file.md`](../../../spec/policy-file.md#the-key)). A mode that keeps the key from other programs of the person does not exist: the app is one of these programs. Thus:

- The key must only add records. It must not read, change or delete them (R5).
- A program that reads the key can send false records to the sink, also with another `user.email`. The records are not proof of who did what.
- One key for each person lets the owner stop one key when a laptop leaves the team, or when a key leaks (R5).

### 4. Which log sink does the team send to?

The app sends OTLP/HTTP with JSON and gzip (P9), to an `https` address. Item 8 of the policy plan tested only a Collector on the laptop. In work item 3, the app sent records to Axiom, the sink that the owner chose. Axiom accepted them (Y4).

The options (R4):

| Option | Who sees whose records | Work for the owner | Notes |
|---|---|---|---|
| **A. A hosted log service of the owner, with an OTLP/HTTP logs address** (recommended) | Only the owner, unless the owner gives more access. | Make the account, a dataset and the keys. No server. | Axiom and Honeycomb accept OTLP/HTTP JSON for logs (Y1, Y3). Grafana Cloud accepts JSON only "for low-traffic testing" (Y2). Only the Grafana Cloud docs confirm gzip. Axiom and Grafana Cloud have a free plan with no payment card (Y1, Y2). Honeycomb has a free plan (Y3). |
| B. A shared OpenTelemetry Collector of the owner | The owner, and each person who can read its store. | A server with an `https` certificate, the Collector, a store behind it, and its updates. | The most control, the most work. The policy accepts `http` only for an address on the laptop itself. |
| C. Each person's own sink, for example a Collector on the laptop at `http://127.0.0.1:4318/v1/logs` | Each person sees only their own records. The owner sees nothing. | None. | Each person needs Docker and the Collector image (P11). The owner cannot see that the records arrive. |
| D. Each person's own hosted account | Each person sees only their own records. | None. | Each person makes an account. The owner cannot see the records. |

Who sees whose records is a decision about people, not about code. With option A, the owner sees the records of each person, with the personal account email. With the text on (R3), the records also have the text of each prompt and answer. Each person must know that before the install (R7). **Decision (R4): option A.**

### 5. The team guide

See [The team guide: outline](#the-team-guide-outline). Work item 4 writes the guide. A helper that writes the policy file is a later work item (item 9), only with the owner's yes.

### 6. Scope and notice

See [Personal accounts are outside phase 1](#personal-accounts-are-outside-phase-1), and part 1 of the [guide outline](#the-team-guide-outline). Each person must know, before the install:

- **What the app records.** In the Lucidio window, the app records:
  - each prompt and each answer,
  - the notes that the page shows while the model works,
  - the tool calls and the tool results that the page gets,
  - the name, the size and the type of each uploaded file, but not its content,
  - the model, the times, and the email of the ChatGPT account.

  All of this goes to the sink, with the text of prompts, answers, notes and tools (R3). The owner can read each conversation that the person has in the Lucidio window. The notice says this first. See [What the log contains](../../../spec/log-structure.md#what-the-log-contains).
- **What the app does not record.** ChatGPT in another browser or in the ChatGPT desktop app. The content of files. Cookies, tokens and the headers of requests.
- **What the app does in ChatGPT.** It does not change what ChatGPT gets. For a subagent, it sends one request of its own to ChatGPT, with the sign-in of the page, to get the final answer ([limits of format version 1](../../../spec/log-structure.md#limits-of-format-version-1)).
- **Where the records go.** The sink of R4, and who can read them there. How long the sink keeps them.
- **Where the records wait.** The folder `~/Library/Application Support/Lucidio/event-log/` keeps each line until the sink accepts it.
- **How to keep a conversation private.** Use ChatGPT in another browser. The app does not record it.
- **How to stop.** Quit the app with Command-Q: it records nothing when it does not run. Remove the app with the steps of the guide. Ask the owner to stop the key and to delete the records.
- **The limits of stage A.** No Apple signature, so the person cannot check that a version is genuine. Only the SHA-256 from the owner's message shows that the download is complete. See [Risks](#risks).

The brief lists "a legal check in each country" as a need of the product. **Decision (R7): the notice only.** Each person gets the notice in a private message from the owner before the link (rule 1). The notice is also part 1 of the guide. The owner does not ask for a written yes. The plan recommended a written yes. With the text on (R3) and with no written yes, the owner reads the personal conversations of the team with no record that each person agreed. Thus a legal check is more important before work item 6 (see [Risks](#risks)). This plan is not legal advice.

### 7. The release steps for the owner

1. **The version.** Rule 1 of the macOS plan: three numbers, and each release has a version that no earlier release had. The packages of the install checks used `0.1.0` and `0.1.1`. Thus the first internal release is `0.2.0` (R8). Each later internal release adds 1 to the last number: `0.2.1`, `0.2.2`. A pull request changes `version` in `package.json`. After the merge, the owner puts the tag `v0.2.0` on that commit of `main`.
2. **The build.** First, the owner reads the commits of `main` since the last release (rule 7). Then, on the owner's Mac, in a clean checkout of the tag, with the Node version of `.nvmrc`: `bun run check`, then `bun run test:macos`, then `bun run package:mac`. Each release check must pass. Then `shasum -a 256 macos-package/Lucidio-0.2.0.pkg`. The owner keeps the package and its SHA-256.
3. **The owner's own install.** The owner installs the package with the steps of the guide, as a team member does, and checks that the records arrive in the sink.
4. **The page and the release.** The owner makes the release `v0.2.0` in this repository as a draft, attaches `Lucidio-0.2.0.pkg`, and then publishes it (G7). With immutable releases, nobody can add or change a file of the release after the publish. When somebody deletes a release, nobody can use its tag again (G3 of the macOS plan). The notes of the release have the version, the date, the changes, the new fields of the policy file, and if the Electron major version changed. They have no SHA-256: a collaborator can change the notes, and the SHA-256 comes only in the owner's message (rule 6). `release/README.md` keeps the guide, and links to the releases.
5. **The team.** Before the first release only, in this order:
   1. The owner does the legal check of [Risks](#risks).
   2. The owner sends the notice (part 1 of the guide) to each named person in a private message (rule 1, R7).
   3. The owner adds the GitHub account of each person as a collaborator of the repository (R1).
   4. The owner makes one key for each person in the sink, able only to add records. The owner sends each key only to its person, in a private message (R5, rule 3).

   For each release: the owner sends the link of the release, the version and the SHA-256 in a team message. Each person can also watch the releases of the repository, and then gets a notification of each new release (G8).
6. **`releases.json`.** The internal release has no `releases.json`. Its contract (`release-list.tsp`) is the list of the signed versions, and it requires a Team ID of 10 capital letters or digits. A version of stage A has no Team ID. A false Team ID in the list would tell IT something that is not true. The list of the releases in the private repository takes its place. Work item 7 of the macOS plan still decides where the main copy of `releases.json` stays in stage B.
7. **A new version.** Each person installs it with the same steps (part 9 of the guide). The policy file stays. macOS asks one time for the keychain password, because the code hash of an ad hoc version changes (finding 6 of item 9 in the [install check results](../macos-installer/install-check-results.md#findings-of-item-9)). To go back, the person installs the earlier package.

[`release/owner-steps.md`](../../../../release/owner-steps.md) has these steps as a list, with the templates of the notes and of the team message. Agents can do steps 1 and 2 and write the notes. Only the owner turns on immutable releases, uploads the package, invites the team and sends the messages. Agents never handle the keys of the sink.

## Facts

The numbers go on from the facts of the [macOS plan](../macos-installer/macos-installer-and-signed-versions.md#facts): A for Apple, G for GitHub and M for the owner's Mac. Y is for the log services. Research agents read the pages on 9 December 2026. The Apple facts say if Apple wrote the source. Where Apple says nothing, the facts give sources that are not Apple, and work item 5 tests them. The GitHub pages show no date, so the date is the last change of the page's source in the public `github/docs` repository. M20 to M22 come from the owner's Mac on 9 December 2026, with no `sudo`. M23 comes from this repository on GitHub on the same day. Y4 comes from work item 3, on the owner's Mac and in the owner's Axiom organization, on the same day.

| # | Fact | Source |
|---|---|---|
| A20 | From macOS 15, users "will no longer be able to Control-click to override Gatekeeper". They go to System Settings > Privacy & Security. | [Apple developer news](https://developer.apple.com/news/?id=saqachfa) (6 August 2024). Apple |
| A21 | "Safely open apps on your Mac": open the app, then System Settings > Privacy & Security > "Open Anyway", then "Open". The app is then "saved as an exception to your security settings". It covers "installer packages from outside the App Store". The Mac User Guide for macOS 27: "Click Open Anyway", "Enter your login password", and the button is "available for about an hour after you try to open the app". The guides for macOS 15 and 26 have the same steps. Not Apple: a report on macOS 27.0 says that it asks for an admin password, and Scripting OS X says that the button goes "after a few minutes". | [Safely open apps](https://support.apple.com/en-us/102445) (27 May 2026). [Mac User Guide 27](https://support.apple.com/guide/mac-help/mh40616/27/mac/27) (no date). Apple. [BlitzLLVM issue 1002](https://github.com/Xaymar/BlitzLLVM/issues/1002) (5 December 2026). [Scripting OS X](https://scriptingosx.com/2025/08/installing-packages/) (1 August 2025). Not Apple |
| A22 | Gatekeeper checks a package when a person installs it: "When the user goes to install the package, Gatekeeper checks it" (Apple DTS). Not Apple: on macOS 26.1 and 27.0, an unsigned package gives "Apple could not verify … is free of malware", with "Move to Trash" and "Done". Scripting OS X: "the same dialog when the package is not signed at all". | [Gatekeeper](https://support.apple.com/guide/security/gatekeeper-and-runtime-protection-sec5599b66df/web) (19 December 2024). [Forum 706379](https://developer.apple.com/forums/thread/706379) (11 November 2024). Apple. [CERN forum](https://root-forum.cern.ch/t/installing-root-v6-36-06-macos-26-1-arm64-clang170-pkg/64501) (2 December 2025). BlitzLLVM issue 1002. Not Apple |
| A23 | `man installer` on macOS 27.2.1: `-allowUntrusted` is for "a package signed by an untrusted (or expired) certificate". The page does not name Gatekeeper or the quarantine. Not Apple: "Installing with `installer` will also not trigger GateKeeper checks", with or without the quarantine. An example installed a downloaded package with no signature, with no `-allowUntrusted`. Apple DTS: not found. | `man installer`. [Scripting OS X](https://scriptingosx.com/2025/08/installing-packages/) (1 August 2025). [Notarization for Mac admins](https://scriptingosx.com/2019/10/notarization-for-macadmins/) (9 October 2019). Not Apple |
| A24 | Apple DTS: a file that the installer puts on the disk "won't be quarantined", and "Gatekeeper does no further checks on the content it installed". "macOS can run ad hoc signed … code". "If the code is quarantined then you need to bypass Gatekeeper". Not Apple, a test on macOS 26.6.1: an ad hoc app with no quarantine "launched normally, without any warning dialog". With the quarantine, it was "directed to the Trash". | [Forum 756027](https://developer.apple.com/forums/thread/756027) (May 2024). [Forum 767774](https://developer.apple.com/forums/thread/767774) (November 2024). Apple. [Eclectic Light](https://eclecticlight.co/2026/08/11/how-can-you-run-code-that-hasnt-been-notarised/) (11 August 2026). Not Apple |
| A25 | The macOS 27 release notes do not change the Gatekeeper steps. They say: "Installer packages which specify no hostArchitecture will now default to arm64". `man spctl` on macOS 27.2: `--global-disable`: "Reveal the option to allow applications downloaded from anywhere". Not Apple: "Anywhere" does not turn off Gatekeeper. It only lets signed apps that are not notarized run. | [macOS 27 release notes](https://developer.apple.com/documentation/macos-release-notes/macos-27-release-notes) (no date). `man spctl`. Apple. [Eclectic Light](https://eclecticlight.co/2026/08/06/can-you-disable-gatekeeper-and-xprotect/) (6 August 2026). Not Apple |
| A26 | Apple DTS: "To unquarantine a file, use the xattr command-line tool". "The com.apple.quarantine extended attribute is not considered API." | [Forum 666452](https://developer.apple.com/forums/thread/666452) (November 2020). Apple |
| A27 | The buttons of a keychain prompt on macOS 27: "Always Allow", "Allow Once" and "Deny". "You must sometimes reauthorize updated apps." Ad hoc signed code "has a DR but it's tied to that specific version of the code". Electron: with no "consistent signature", macOS can "re-prompt the user for permission on every update". Not Apple: the prompt has the form "<app> wants to use your confidential information stored in "<item>" in your keychain". No source says if "Always Allow" stays for the next ad hoc version. | [Keychain prompt](https://support.apple.com/guide/mac-help/kychn002/27/mac/27). [Updated apps](https://support.apple.com/guide/keychain-access/kyca1331/mac). [TN3127](https://developer.apple.com/documentation/technotes/tn3127-inside-code-signing-requirements). No date. Apple. [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage). [Opera forum](https://forums.opera.com/post/147232). Not Apple |
| G4 | GitHub Pages is "available in public repositories with GitHub Free and GitHub Free for organizations", and in public and private repositories with Pro, Team and Enterprise. A read of the source repository: owner type `User`, private, no Pages site, no release. A read of its branch protection gave "Upgrade to GitHub Pro", so the plan is Free. | [About Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages) (2025-04-09). [Plans](https://docs.github.com/en/get-started/learning-about-github/githubs-plans) (2026-11-02). `gh api`, read only |
| G5 | A Pages site is "publicly available on the internet, even if the repository for the site is private". "To publish a GitHub Pages site privately, your organization must use GitHub Enterprise Cloud." | [Creating a Pages site](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site) (2026-08-21). [Visibility of a Pages site](https://docs.github.com/en/pages/getting-started-with-github-pages/changing-the-visibility-of-your-github-pages-site) (2026-11-12) |
| G6 | A personal repository has two levels, the owner and collaborators. "In a private repository, repository owners can only grant write access to collaborators." Collaborators can "create, edit, and delete a release". The Free plan has no limit on collaborators, only on invitations in 24 hours. An organization has the role "Read" on each plan. With "Read", a person can view published releases, and cannot make or change releases or see drafts. The file of a release needs only read access to "Contents". A free organization can have private repositories, and an outside collaborator on a free plan uses no paid license. A request with no sign-in to the releases of the private source repository gave HTTP 404. | [Personal repository permissions](https://docs.github.com/en/account-and-profile/reference/permission-levels-for-a-personal-account-repository) (2025-10-17). [Managing releases](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository) (2026-09-03). [Organization repository roles](https://docs.github.com/en/organizations/managing-user-access-to-your-organizations-repositories/managing-repository-roles/repository-roles-for-an-organization) (2026-11-12). [Outside collaborators](https://docs.github.com/en/organizations/managing-user-access-to-your-organizations-repositories/managing-outside-collaborators/adding-outside-collaborators-to-repositories-in-your-organization) (2026-09-04). [Release assets API](https://docs.github.com/en/rest/releases/assets) |
| G7 | Immutable releases: "You can enable immutable releases at the repository or organization level". The setting applies only to later releases. GitHub says to make a draft, attach the files, and then publish. The docs name no plan limit. The API of the private source repository gave `enabled: false`, not an "upgrade" error. Thus the setting is probably available on Free, but nobody turned it on yet. | [Changelog, 28 October 2025](https://github.blog/changelog/2025-10-28-immutable-releases-are-now-generally-available/). [Prevent release changes](https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/establish-provenance-and-integrity/prevent-release-changes) (2026-07-20) |
| G8 | A person can watch only the releases of a repository: "Custom", then "Releases". The page says nothing about private repositories. | [Configuring notifications](https://docs.github.com/en/subscriptions-and-notifications/get-started/configuring-notifications) (2026-12-01) |
| G9 | Google Drive: a file can be up to 5 TB. "There's a 100MB scanning limit": Drive does not scan a larger file for viruses. Sharing with a person who has no Google account needs Google Workspace, and does not list `.pkg` files. | [Drive storage](https://support.google.com/drive/answer/37603). [Virus scan](https://support.google.com/drive/answer/141702). [Visitor sharing](https://support.google.com/drive/answer/9195194). No date |
| Y1 | Axiom: the OTLP/HTTP logs address `https://<Axiom domain>/v1/logs`, with `Authorization: Bearer <token>` and `X-Axiom-Dataset: <dataset>`. "Logs and traces also accept JSON (`application/json`)." The page does not name gzip. A basic API token can only ingest, into the datasets that the owner selects. The Personal plan is free with "No credit card required": 500 GB each month of data loading, 25 GB of storage and 30 days of retention. Access control for each user is a paid add-on. | [Axiom OpenTelemetry](https://axiom.co/docs/send-data/opentelemetry). [Tokens](https://axiom.co/docs/reference/tokens). [Pricing](https://axiom.co/pricing). No date |
| Y2 | Grafana Cloud: the address `https://otlp-gateway-<region>.grafana.net/otlp/v1/logs`, with Basic authentication (the stack ID and a token with `logs:write`). It accepts gzip. JSON is "ideally only for low-traffic testing cases". The free plan: 50 GB of logs each month, 14 days of retention, 3 active users, no payment card. | [Send data with OTLP](https://grafana.com/docs/grafana-cloud/send-data/otlp/send-data-otlp/). [OTLP format considerations](https://grafana.com/docs/grafana-cloud/send-data/otlp/otlp-format-considerations/). [Pricing](https://grafana.com/pricing/). No date |
| Y3 | Honeycomb: OTLP "over gRPC, HTTP/protobuf, and HTTP/JSON", at `https://api.honeycomb.io/v1/logs` (EU: `api.eu1.honeycomb.io`), with the header `x-honeycomb-team`. An ingest key "can only be used to write telemetry data". The page does not name gzip. A log with `service.name` goes to the dataset with that name, here `lucidio-app`. The free plan has up to 20 million events each month. | [Honeycomb OpenTelemetry](https://docs.honeycomb.io/send-data/opentelemetry). [API keys](https://docs.honeycomb.io/get-started/best-practices/api-keys). [Pricing](https://www.honeycomb.io/pricing). No date |
| Y4 | Work item 3. The owner's Axiom organization has the edge deployment US East 1. The dataset `end-user-logs` has the kind `otel:logs:v1`. The organization has one API token, and it can only ingest. Axiom accepted the requests of the app, JSON with gzip, at `https://us-east-1.aws.edge.axiom.co/v1/ingest/end-user-logs/logs`, with only the header `Authorization: Bearer <key>`. Axiom shows the fields `body`, `attributes.lucidio.type`, `attributes.lucidio.product`, `attributes.user.email`, `service.name`, `service.version`, `service.instance.id`, `scope.name`, `scope.version`, `severity_number` and `severity_text`. Its field `observed_time` is 1970-01-01, because the app sends no observed time. Nobody tested the other form of the address, `/v1/logs` with the header `X-Axiom-Dataset`. | The Axiom connector, read only, and the owner's Mac, macOS 27.2.1 (26B131), 9 December 2026 |
| M20 | `spctl --status`: "assessments enabled". `spctl --assess --type install -vv` on a package of `bun run package:mac` (8 December 2026): "rejected", "source=no usable signature", exit 3. `pkgutil --check-signature`: "no signature". `spctl --assess --type execute` on its app: "rejected". The package built on the Mac has no quarantine attribute, only `com.apple.provenance`. | The owner's Mac, macOS 27.2.1 (26B131) |
| M21 | The app's own reader of the policy file (`Policy.read`, from `main` at `f459078`) accepts the file of answer 3. It refuses a file with only `otel`, with "formatVersion is missing", "id is missing" and "rules is missing". | A script in the scratch folder, with `dist/` of the worktree |
| M23 | This repository is private. Its immutable releases had `enabled: false`. In work item 2, the owner turned them on: `enabled: true` on the same day. The workflows `check.yml` and `electron-linux.yml` run for pull requests, and `electron-linux.yml` also on a manual start. They use no secret. The Blueprint `deploy/test-relay/render.yaml` has `autoDeployTrigger: "off"`. | `gh api` and the files of `main` at `7aa071b`, read only |
| M22 | `syspolicy_check distribution` on the same app: "App has failed one or more pre-distribution checks". "Adhoc Signed App" (a warning): "While it may run locally, adhoc signed apps are not suitable for distribution." "Notary Ticket Missing" (fatal). | The owner's Mac, macOS 27.2.1 |

## Rules

1. **Only named people.** Only the people that the owner names get the link and a key. Each person gets the notice in a private message from the owner before the link (R7). The notice is also part 1 of the guide.
2. **Nothing public.** The package, the folder `release/` and the release notes stay in this private repository (R1). The owner does not publish a build of stage A (I16 as R9 changes it).
3. **No key in a shared place.** A key goes only to its person, by a private message. The folder `release/`, the release notes, the template of the policy file and this repository have no key. Agents never see a key.
4. **The policy file before the first start.** The guide puts the policy file in place before the person opens the app the first time. Thus the records go to the sink from the first prompt. With no policy file, the app keeps each line, with its text, in `event-log/`, and sends nothing (P8).
5. **Never turn off Gatekeeper.** The guide gets past Gatekeeper for this one package only. It never tells a person to allow apps from "Anywhere", to turn off System Integrity Protection, or to give the Terminal "App Management" or "Full Disk Access".
6. **Check the download.** The person compares the SHA-256 of the package with the value in the owner's message before the install. Never with a value from the release page or from `release/`: each collaborator can change them (R1).
7. **Same app, same checks.** The owner builds each internal release from a tag on `main`. Before the build, the owner reads the commits of `main` since the last release, because each collaborator can push to `main` (R1). Before the owner uploads it, it must pass `bun run check`, `bun run test:macos` and each release check.

## The team guide: outline

Work item 4 writes the guide in plain ASD-STE100 English, with one command for each step, and the expected result of each command. It is [`release/README.md`](../../../../release/README.md). GitHub shows it at the address of the folder `release/`.

1. **Before you install.** The notice of answer 6 is [`release/notice.md`](../../../../release/notice.md). The owner sends its text before the link (rule 1). It starts with this: "The owner can read each prompt and each answer that you send in the Lucidio window." Then: what the app records and what it does not record, where the records go, who sees them, how long the sink keeps them, how to keep a conversation private, how to stop. The limits of stage A. "If you do not agree, do not install the app."
2. **What you need.** A Mac with Apple silicon (Apple menu > About This Mac: "Chip: Apple M…") and macOS 13 or later. An admin account on the Mac, because the Installer and `sudo` need it. A GitHub account. The owner adds it to the private repository. Your personal ChatGPT account. Your key, from the owner, in a private message.
3. **Download.** Open the link. Sign in to GitHub. Download `Lucidio-<version>.pkg` from the latest release. Run `shasum -a 256 ~/Downloads/Lucidio-<version>.pkg`. The result must be the SHA-256 in the owner's message. If it is not the same, stop and tell the owner.
4. **Get past Gatekeeper, and install.** Way B of answer 2, with the dialogs of work item 5.
   1. Quit Lucidio if it runs (Command-Q).
   2. In Finder, double-click `Lucidio-<version>.pkg` in Downloads. macOS shows "“Lucidio-<version>.pkg” Not Opened". Click "Done". Do not click "Move to Trash", and do not push Return: "Move to Trash" is the default button.
   3. Open System Settings > Privacy & Security. Scroll down to "Security". Click "Open Anyway" next to the message about `Lucidio-<version>.pkg`. Do this within one hour of step 2.
   4. macOS asks if you want to open the package. Click "Open". Then use Touch ID, or type the password of your Mac account.
   5. The Installer opens. Click "Continue", then "Install". Use Touch ID, or type the name and the password of an admin account. Expected: "The installation was successful." Click "Close". The Installer asks if you want to move the package to the Trash. To install this version again later, download it again.
   - The guide tells why: the package has no Apple signature, so Gatekeeper blocks it. "Open Anyway" allows only this one package. Do not change other settings. The SHA-256 of part 3 is the only check of the file.
5. **Write the policy file.** Do this before you open the app.
   1. Make the file `~/Downloads/lucidio-policy.json` from the template of the guide, with your key. Use a plain text editor, for example `nano` in the Terminal. TextEdit can change the quotes, and then the JSON is not valid.
   2. Run `sudo install -o root -g wheel -m 644 ~/Downloads/lucidio-policy.json "/Library/Application Support/Lucidio/policy.json"`.
   3. Run `ls -l "/Library/Application Support/Lucidio/policy.json"`. Expected: `-rw-r--r--` and `root  wheel`.
   4. Run `rm ~/Downloads/lucidio-policy.json`. The key then stays only in the policy file.
6. **Open the app and sign in.** Open Lucidio from the Applications folder in Finder, or with Spotlight. macOS 26 and later have no Launchpad. Do not start it from the Terminal with an argument: the app stops (rule 4 of the macOS plan). Sign in to your personal ChatGPT account in the Lucidio window. Use ChatGPT in this window when you want the app to record it.
7. **Check that the records arrive.** Send the prompt "Hello". Wait 2 minutes. Run `ls ~/Library/Application\ Support/Lucidio/event-log/`. Expected: only files that end with `.run.json`, and no file that ends with `.jsonl`. The app deletes a `.jsonl` file when the sink accepts its lines. Then tell the owner. The owner checks that the sink has the records of your account email, with the version of the app.
   - If `.jsonl` files stay for more than 5 minutes: check the owner and the mode of the policy file (part 5), the JSON, and the key. After a refused key, the app sends again only when the policy file changes or the app starts again. Tell the owner.
8. **Daily use.** The app records only what you do in its window, and only while it runs. Quit it with Command-Q to stop the records. For a conversation that the owner must not read, use ChatGPT in another browser.
9. **Install a new version.** The owner sends the link and the SHA-256 of the new version. Do parts 3 and 4 with the new package. macOS blocks each package that you download, so you click "Open Anyway" each time. Open the app. macOS asks for the password of your Mac account, to let Lucidio use "Lucidio Safe Storage" in your keychain. This occurs one time for each new version, because a version of stage A has a new code signature. Type the password, and click "Always Allow". If you click "Deny", we expect that the app cannot read its sign-in. Then sign in again. Work item 5 did not test "Deny". The policy file stays.
   - **Go back to an earlier version.** Install the earlier package of the release list in the same way. macOS blocks it again. If you used this version before, macOS does not show the keychain prompt.
   - **A new key.** Do part 5 again with the new key. The app reads the new file within 60 seconds.
10. **Stop and remove the app.** Quit the app. Run the four commands of "Remove the app" in [`macos-install.md`](../../../spec/macos-install.md#remove-the-app). Then delete `~/Library/Application Support/Lucidio/` and `~/Library/Preferences/ai.lucidio.app.plist`. The data folder has the lines that the app did not send yet. Keep it if you need them. Delete the keychain item with `security delete-generic-password -s "Lucidio Safe Storage"`. In work items 3 and 5, a delete in Keychain Access did not remove it. Tell the owner, who stops your key and deletes your records in the sink.
11. **If a step fails.** "Open Anyway" is not there: more than one hour went by. Double-click the package again, and do part 4 again. You clicked "Move to Trash": download the package again. The installer refuses the package: the Mac has an Intel processor, or a macOS before 13. The app does not open: write down the message, and tell the owner. You clicked "Deny" in the keychain prompt: sign in again. The records do not arrive: part 7.
12. **The template of the policy file.** The JSON of answer 3, with the address and the headers of the team sink and the `id` of the release. Only the key changes for each person. The template is [`release/policy-template.json`](../../../../release/policy-template.json), and part 5 of the guide shows the same JSON.

### The files in `release/`

| File | For whom | What it has |
|---|---|---|
| [`README.md`](../../../../release/README.md) | Each person of the team | The team guide of the outline above. GitHub shows it as the page of the folder. |
| [`notice.md`](../../../../release/notice.md) | Each person of the team | The notice of answer 6. The owner sends its text in a private message before the link (rule 1). The owner fills in the name of the sink and its retention. |
| [`policy-template.json`](../../../../release/policy-template.json) | Each person of the team | The policy file of answer 3, with `<your key>` in place of the key. It has the address and the header of Axiom (Y4). |
| [`owner-steps.md`](../../../../release/owner-steps.md) | The owner | The steps of answer 7, the steps before the first release, and the templates of the release notes and of the team message. |

Work item 3 tested the address and the header of Axiom (Y4). Work item 4 put them in the template and in part 5 of the guide. It also put the results of work item 5 in parts 4, 9 and 10 of the guide.

## The four constraints

The release changes no code and no contract. It adds a document for people, manual scenarios, and a process. The owner's goal is in the guide, so each constraint is about the guide, the package and the sink.

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | The outcomes of a team member are manual scenarios, with the tags `@macos`, `@manual` and `@wip`. The Linux check and `bun run test:macos` do not run them. The owner and the team run them by hand with the guide (work items 5 and 6). The app behavior that they use is already in `policy-and-otel.feature` and `macos-app.feature`. | New `test/acceptance/internal-release.feature` (work item 1), with the scenarios of [Scenarios](#scenarios) | Work item 5: the owner runs the scenarios on the owner's Mac and writes the result in this plan. Passed on 9 December 2026: scenarios 1, 2, 4, 5 and 6. Work item 6: the owner checks the sink for each person. `bun run check` still passes, because the tags exclude the file. |
| Observability | The signal is the records in the sink of R4. For each account email: the time of the last record, and `service.version`. After each release, each person who installed it sends records with the new version within one day. A `refused-by-otel` or `log-full` gap line shows a problem. On the laptop, line files that stay in `event-log/` show that the sink does not accept them. No service objective: no Lucidio service runs. | One saved query in the sink: the account emails, their last record, and their versions. Work item 3 wrote it in [The result of work item 3](#the-result-of-work-item-3). | Work item 3: the query finds the records of the owner's Mac. Passed on 9 December 2026. Work item 6: the query shows each person. |
| Architecture | No change. No new component and no new dependency. The releases are in this repository. The folder `release/` has only documents and one JSON file. No code reads it, except the interface test of the policy file. The app never connects to the releases (rule 5 of the macOS plan), and `app.asar` has only the staged files (rule 2). | The existing [dependency rules](../../../../.dependency-cruiser.json) and component maps | `bun run boundaries` still passes. This release changes no app code. The release check of rule 5 searches `app.asar` only for `lucidio-releases` and a `*.github.io` host (`DownloadPageAddress`). It does not search for the releases of this repository. The ESLint rule that blocks `autoUpdater` stays. |
| Interface | No change of a project-owned boundary. The policy file keeps [`policy-file.tsp`](../../../../contracts/lucidio-app/policy-file.tsp). The package keeps [`macos-install.md`](../../../spec/macos-install.md). The release has no `releases.json` (answer 7). The team guide is a document for people. Its policy template must match the contract. | `release/policy-template.json` and `release/README.md` (work item 4) | The interface test of the policy file checks the template against `PolicyFile.json` and `Policy.read`, and checks that the JSON block of the guide is the same file. The STE100 check of the guide. The owner's run of the guide (work item 5). |

## The changed constraints and their checks

| Artifact | Change | Check | Work item |
|---|---|---|---|
| `test/acceptance/internal-release.feature` (new) | The manual scenarios of this release, with `@macos`, `@manual` and `@wip`. | `bun run check`: the Linux check does not run `@macos`. The owner runs them by hand (items 5 and 6). | 1 |
| [macOS plan](../macos-installer/macos-installer-and-signed-versions.md), decision I16, "Two stages", and the risks that say "no customer gets stage A" | The change of R9. The risks of stage A apply to the Macs of the team. | Relative links. STE100 check. | 1 |
| [Phase 1 checklist](../checklist.md), section 5 | One line: the internal release, with a link to this plan and the date of the decisions. It closes no item. | Relative links. | This plan |
| `release/README.md`, `release/notice.md`, `release/policy-template.json` and `release/owner-steps.md` (new) | The files of [The files in `release/`](#the-files-in-release). | STE100 check. Relative links. The interface test of the policy file. | 4 |
| `test/interface/policy-file.test.ts` and `test/fixtures/spec-document.ts` | Also check `release/policy-template.json`, and that `release/README.md` has one JSON block, the same file. | `bun run check` | 4 |
| `package.json` | `version` `0.2.0` | `bun run check`, `bun run test:macos`, and the release checks of `bun run package:mac` | 6 |

## Scenarios

Work item 1 wrote these into [`test/acceptance/internal-release.feature`](../../../../test/acceptance/internal-release.feature). Each scenario has the tags `@manual` and `@wip`. The tag `@macos` of the feature keeps the file out of `bun run test:acceptance`.

```gherkin
@macos
Feature: The internal release to the owner's team

  A person of the owner's team installs the Lucidio app from the private
  release, with the team guide and with no MDM. The person writes the policy
  file of the team, with only the log sink, and uses a personal ChatGPT
  account. The records go to the team sink.

  The manual tag marks a scenario that a person does by hand with the guide,
  on a Mac with Apple silicon. The owner ran each scenario on the owner's Mac
  in work items 3 and 5 of the plan of this release.

  The wip tag marks a scenario that has no step code. CI does not run it.
  Remove the tag when you start to implement the scenario.

  @manual @wip
  Scenario: A person installs the app from a download in a browser
    Given a Mac with Apple silicon and no Lucidio app
    And the person downloaded the package of the release with a web browser
    And its SHA-256 is the same as in the owner's message
    When the person does the install steps of the team guide
    Then the app is in "/Applications/Lucidio.app"
    And the folder "/Library/Application Support/Lucidio" has the owner root and the mode 755
    And the person did not change a Gatekeeper setting of the Mac

  @manual @wip
  Scenario: A policy with only the log sink sends the records to the team sink
    Given the person installed the app
    And the policy file has only the log sink of the team and records.text true
    When the person opens the app the first time
    And signs in to a personal ChatGPT account
    And sends the prompt "Hello"
    Then the team sink gets the prompt line and the response line of the person's account email
    And the body of the prompt record has the text "Hello"
    And the folder event-log of the person has no line file 2 minutes later

  @manual @wip
  Scenario: A wrong key keeps the lines on the laptop
    Given the person installed the app
    And the policy file has a key that the team sink refuses
    When the person sends the prompt "Hello"
    Then the team sink gets no record of the person
    And the line files stay in the folder event-log
    When the person puts a policy file with the correct key
    Then the team sink gets the lines that the laptop kept

  @manual @wip
  Scenario: A new version keeps the sign-in and the policy
    Given version 1 of the app runs with the policy of the team
    And the person is signed in
    When the person installs version 2 with the steps of the team guide
    And allows Lucidio to use its keychain item
    Then the person is still signed in
    And the team sink gets records with the version 2

  @manual @wip
  Scenario: A person goes back to the earlier version
    Given version 2 of the app runs with the policy of the team
    And the person is signed in
    When the person installs version 1 with the steps of the team guide
    And allows Lucidio to use its keychain item if macOS asks
    Then the app in "/Applications/Lucidio.app" has the version 1
    And the person is still signed in
    And the team sink gets records with the version 1

  @manual @wip
  Scenario: The remove steps leave nothing of the app
    Given the person installed the app and the policy file
    When the person does the remove steps of the team guide
    Then the Mac has no Lucidio app, no package receipt of Lucidio and no policy folder
    And the Mac has no data folder of Lucidio and no keychain item of Lucidio
```

The scenario of the Intel Mac is not here, because nobody can run it. The distribution file refuses an Intel Mac and a macOS before 13.0 (I2, I15). The guide tells this.

## Work

The owner decided on 9 December 2026 (work item 0). Do one item at a time. Items 1 and 4 need no `sudo`, no upload and no key. The manager reviews each item.

| # | Work | Who | Check |
|---|---|---|---|
| 0 | The owner decides R1 to R9. Done on 9 December 2026. | Owner | The decisions table. |
| 1 | Write the feature file. Change decision I16, "Two stages" and the risks of the macOS plan (R9). Done on 9 December 2026: the feature file, and version 9 of the macOS plan. | Agent | `bun run check`. STE100 check. Relative links. |
| 2 | The owner turns on immutable releases in this repository (R1), and makes the sink of R4 (the account, the dataset or the target, and a key for the owner's Mac). Agents give the steps, and do not do them. Done on 9 December 2026: immutable releases have `enabled: true`, and the sink is Axiom (Y4). | Owner | The immutable releases of this repository have `enabled: true`. The sink has a key that can only add records. |
| 3 | **A live check with the team sink, on the owner's Mac.** Done on 9 December 2026: scenarios 2 and 3 passed. See [The result of work item 3](#the-result-of-work-item-3). Build packages from `main` with `test/manual/macos-install-packages.ts`. Do steps 2 and 3 of `install-check.md` first. The owner installs one package with `sudo installer`, as in the install checks: a package that the Mac built has no quarantine. Then the owner puts the policy file of the team template with the owner's key, signs in, and sends "Hello". Check that the sink accepts JSON with gzip, and that the records have the attributes of the [log structure](../../../spec/log-structure.md#records-in-otel) and the text. Then a wrong key: the lines stay, and they go after the correct key (scenario 3). Write the saved query of the observability constraint. Write the result, with the exact headers that the sink needs, in this plan. If the sink refuses JSON or gzip, stop: the owner chooses another sink (R4), or Lucidio adds protobuf (P9). At the end, do step 12 of `install-check.md` (clean up). Then work item 5 can start from a clean Mac. | Owner (`sudo`, key), agent (build, checks) | The records in the sink. Scenarios 2 and 3. After step 12, `state` gives the same output as in step 2 of `install-check.md`. |
| 4 | Write the files of `release/`. The interface test of the policy file checks the template and the JSON block of the guide. The first version: 9 December 2026. After work items 3 and 5, put in the address and the headers of the sink and the exact text of each dialog. Version 2, 9 December 2026: the address of Axiom in the template and in part 5, the dialogs of work item 5 in part 4, and the `security` command in part 10. | Agent | `bun run check`. STE100 check. The owner reads it. |
| 5 | **The Gatekeeper check and the run of the guide, on the owner's Mac.** Done on 9 December 2026: way B works, and scenarios 1, 2, 4, 5 and 6 passed. See [The result of work item 5](#the-result-of-work-item-5). The steps are in [The owner's check of work item 5](#the-owners-check-of-work-item-5). It needs a real browser download. The plan used a web server on `127.0.0.1`. The check used a draft release of this repository. | Owner (`sudo`, browser, ChatGPT sign-in), agent (build, web server, checks with no `sudo`) | Scenarios 1, 2, 4, 5 and 6. The result, with the exact text of each dialog, in this plan and in part 4 of the guide. If way B does not work, the owner decides R2 again. |
| 6 | The first internal release `0.2.0`: answer 7, with the legal check, the notice, the collaborators and the keys of step 5. Then each person installs with the guide. The owner checks the sink for each person. | Owner, agent for the build and the notes | Each person has records with `0.2.0`. |
| 7 | Later internal releases: answer 7, steps 1 to 7. | Owner, agent | As item 6. |
| 8 | Later, optional: `bun run policy-check <file>`. It reads a policy file with the same code as the app, and says if the app can use it, or which field fails. The owner runs it on a file before the owner sends it. Only with the owner's yes. | Agent | Unit and interface tests. `bun run check`. |
| 9 | Later, optional: a helper that writes the policy file for the person. For example the owner makes one policy file for each person with `policy-check`, and the person runs one `sudo install` command. Or a small package that installs only `policy.json`: then it needs a decision, because rule 9 of the macOS plan says that the installer never puts the policy file. Only with the owner's yes. | Agent | Its own plan. |

### The result of work item 3

The owner and the manager did work item 3 on 9 December 2026, on the owner's Mac, macOS 27.2.1 (26B131). The times are in UTC.

**Before the check.** The manager built the packages from `main` at `0dc8594`, with `test/manual/macos-install-packages.ts`. Each release check passed. `Lucidio-0.1.0.pkg` has the SHA-256 `a99b1c04e5c583fe34038e58d7128698f6cf5cab65894a054a699c4c2152ed1e`. Step 2 of `install-check.md`: the Mac had no app, no package receipt, no policy folder, no keychain item and no Lucidio process. Step 3: the helper moved the data folder of the owner aside. The Mac had no policy folder, so the owner did not rename one. The owner installed `0.1.0` with `sudo installer`: "The install was successful".

**The sink.** Axiom (Y4). The policy file of the check had the form of the team template, with the owner's key in place of `<your key>`:

```json
{
  "formatVersion": 1,
  "id": "work-item-3-2026-12-09",
  "records": { "text": true },
  "otel": {
    "logsEndpoint": "https://us-east-1.aws.edge.axiom.co/v1/ingest/end-user-logs/logs",
    "headers": { "Authorization": "Bearer <your key>" }
  },
  "rules": []
}
```

The address has the dataset in its path. Thus the policy file needs only the header `Authorization`. The agents did not read the key. The owner kept the copy with the key in a folder that only the owner can open, and deleted the copy at the end.

| Scenario | Result | What the check showed |
|---|---|---|
| 2. A policy with only the log sink | Passed | The owner opened Lucidio, signed in to a personal ChatGPT account, and sent "Hello" at 20:25:40. Axiom got 3 records of the run `e05602ae-13e5-43c3-8e4d-d835ca514989`. They are the `prompt`, `thinking` and `response` lines, with `seq` 1 to 3. The body of the prompt record has the text "Hello". Each record has `lucidio.type`, `lucidio.product` `chatgpt`, and a `user.email` that is the `user` of the line. Each record also has `service.name` `lucidio-app`, `service.version` `0.1.0`, the run ID in `service.instance.id`, and the `time` of the line. More than 2 minutes after the last line, `event-log/` had only the run file. |
| 3. A wrong key keeps the lines on the laptop | Passed | The owner installed a policy file with a wrong key at 20:30, and sent "Hello" again. The app reads the policy file each 60 seconds (`LUCIDIO_POLICY_CHECK_MS`). Thus the prompt line (`seq` 4, 20:31:03) went to Axiom with the earlier policy. After the app read the wrong key, Axiom refused the `thinking` and `response` lines. Their two line files stayed in `event-log/`. At 20:32, the owner installed the policy file with the correct key again. At 20:33:11, the two line files were gone, and Axiom had `seq` 5 and 6, with their times of 20:31:36. Axiom had each line one time, `seq` 1 to 6, and no gap line. |

Findings:

1. A new policy file has an effect within about 1 minute. Work item 4 adds this to part 5 of the guide: after a new policy file, wait 1 minute, and then look at the sink.
2. Axiom shows `observed_time` 1970-01-01, because the app sends no observed time. The saved query uses `_time`. No change is necessary.
3. Nobody tested the other form of the address, `/v1/logs` with the header `X-Axiom-Dataset`. The guide uses the form that the check tested.
4. The delete in Finder and in Keychain Access did not remove the three items of the clean-up. Part 10 of the guide uses `rm` for the files and Keychain Access for the keychain item. Work item 5 checks part 10 (scenario 6). If Keychain Access fails again, part 10 uses `security delete-generic-password -s "Lucidio Safe Storage"`. Keychain Access failed again in work item 5, so part 10 now uses the command.

**The saved query of the observability constraint.** The owner saves the query in the Axiom Console:

```text
['end-user-logs']
| where ['service.name'] == "lucidio-app"
| extend lineKey = strcat(['service.instance.id'], "/", tostring(parse_json(body).seq))
| summarize lastRecord = max(_time), lines = dcount(lineKey), records = count(), gapLines = countif(['attributes.lucidio.type'] == "gap") by email = ['attributes.user.email'], version = ['service.version']
| order by email asc, lastRecord desc
```

`lines` counts each line one time, by `service.instance.id` and `seq`. When `records` is more than `lines`, the sink got a line more than one time. On 9 December 2026, the query gave one row for the owner's account. The row had version `0.1.0`, 6 lines, 6 records and 0 gap lines. The check of the query hid the email.

**Clean-up.** Step 12 of `install-check.md`. The owner removed the app, the two package receipts, the policy folder and the copy of the policy file with the key. Lucidio still ran after the owner removed the app. With the owner's yes, the manager stopped Lucidio with `pkill -x Lucidio`. Then the helper moved the data folder of the check aside, and put the data folder of the owner back (`back`). The owner deleted the data folder of the check and `~/Library/Preferences/ai.lucidio.app.plist` in Finder, and the keychain item "Lucidio Safe Storage" in Keychain Access. But `state` still showed the three items. With the owner's yes, the manager moved the data folder and the plist to the Trash, with `defaults delete ai.lucidio.app` before the plist. The manager also deleted the keychain item of the check, made at 20:23:09, with `security delete-generic-password`. At 21:11, `state` gave the same output as in step 2.

**Before the team installs.** The check found these open points in the Axiom organization. Steps 5 and 8 of `release/owner-steps.md` come before the first release:

- The token of the check can also ingest into the datasets `end-user-metrics` and `end-user-traces`. Make one token for each person of the team, which can only ingest into `end-user-logs`.
- The dataset `end-user-logs` has no retention period, so the limit of the plan applies. Set the number of days, and put the same number in `notice.md`.
- Nobody checked the members of the organization. Only the owner must be a member.
- The owner's AI assistant can read the dataset through its Axiom connector. Before the team sends records, remove this access, or tell the team about this access in the notice (R7).

### The result of work item 5

The owner and the manager did work item 5 on the owner's Mac, macOS 27.2.1 (26B131). The times are in UTC. The check started at 22:01 on 9 December 2026 and stopped at 03:57 on 10 December 2026.

**Changes to the steps.** On 9 December 2026, the owner chose the private release asset and the `.pkg` (R1, R2). Thus step 2 used a draft release of this repository, and not a web server on `127.0.0.1`. The draft had the two packages of work item 3, `0.1.0` and `0.1.1`, built from `0dc8594`. A draft has no tag, and only people with write access can see it. The digests that GitHub showed for the two assets were the same as the local SHA-256. The owner downloaded with Brave, not with Safari. Nobody tested Safari or Chrome.

**Before the check.** Step 2 of `install-check.md`: the Mac had no app, no package receipt, no policy folder, no keychain item and no Lucidio process. Step 3: the helper moved the data folder of the owner aside.

| Step | Result | What the check showed |
|---|---|---|
| 3 and 4. The download | Passed | Brave put `com.apple.quarantine` on each package, with the agent name `Brave`. The SHA-256 of each package was the same as in `SHA256SUMS`. `spctl --assess --type install` gave "rejected" and "source=no usable signature". |
| 5. Way B (scenario 1) | Passed | The dialogs are below. The Installer installed `0.1.0` at 01:10:45. |
| 6. The app after way B (scenario 1) | Passed | `/Applications/Lucidio.app` has the owner root, the group wheel and the mode 755. It has no ACL and no `com.apple.quarantine`. `codesign --verify --deep --strict` passed. The two receipts have the version `0.1.0`. The policy folder has the owner root, the group wheel and the mode 755. |
| 7. Parts 5 to 7 of the guide (scenario 2) | Passed | The owner installed the policy file with the address of Axiom at 02:46. It has the owner root, the group wheel and the mode 644. The owner sent "Hello" at 02:55:16. Axiom got the `prompt`, `thinking` and `response` records, with `seq` 1 to 3. They have the version `0.1.0` and the policy `team-2026-12-09`. Their `user.email` is the `user` of the line. At 02:57, `event-log/` had only the run file. |
| 8. A new version (scenario 4) | Passed | The owner downloaded `0.1.1`, and installed it with way B at 03:09:50. macOS blocked it, as it blocked `0.1.0`. At the first start, macOS asked if Lucidio can use "Lucidio Safe Storage". The owner typed the password and clicked "Always Allow". The owner was still signed in. Axiom got the `prompt`, `thinking` and `response` records of "Hello" (03:11:52), with the version `0.1.1`. |
| 9. Go back (scenario 5) | Passed | The package of step 3 was not in Downloads. The owner downloaded `0.1.0` again. macOS blocked this download too: the "Open Anyway" of step 5 did not apply to it. The owner did way B again. The Installer installed the lower version at 03:47:44: the receipts have `0.1.0`, and the app has the code hash of step 5. macOS did not show the keychain prompt. The owner was still signed in. Axiom got the `prompt` record of "Hello" (03:48:24), with the version `0.1.0`. |
| 10. Remove (scenario 6) | Passed after a change of part 10 | At 03:56, `state` showed no app, no receipt, no policy folder, no data folder and no plist. But the keychain item "Lucidio Safe Storage" stayed after the delete in Keychain Access, as in work item 3. Then the owner ran `security delete-generic-password -s "Lucidio Safe Storage"`. It gave "password has been deleted." At 03:57, `state` showed no keychain item. |
| 11. After | Passed | `back` put the data folder of the owner back. `state` gave the same output as in step 1. The manager deleted the draft release. No tag stayed. The two packages of the check stay in the Downloads folder of the owner. |

**The dialogs of way B.** The owner gave a screenshot of dialog 1. For the other dialogs, the owner gave the buttons and the passwords, but not the full text.

1. The double-click in Finder. The title is "“Lucidio-0.1.0.pkg” Not Opened". The text is "Apple could not verify “Lucidio-0.1.0.pkg” is free of malware that may harm your Mac or compromise your privacy." The buttons are "Move to Trash", "Done" and "?". "Move to Trash" is the default button. The owner clicked "Done".
2. System Settings > Privacy & Security had "Open Anyway". Nobody wrote down the text next to it.
3. After "Open Anyway", macOS asked if the owner wants to open the package, with the button "Open". Then it asked for Touch ID or the login password. It did not ask for an admin name.
4. The Installer: "Continue", then "Install", then Touch ID or the name and the password of an admin account.
5. At the end, the Installer asked if the owner wants to move the package to the Trash. In step 8 the owner clicked "Keep". After step 5, the package was not in Downloads, and not in the Trash.
6. At the first start of a new version, macOS asked if Lucidio can use "Lucidio Safe Storage" in the keychain. The owner typed the password and clicked "Always Allow".

The owner opened Lucidio from the Applications folder, and reported no Gatekeeper dialog. The installed app has no quarantine. The owner also opened Lucidio one time before part 5, at 02:39, with no policy file. That run had no line.

Findings:

1. Way B works on macOS 27.2.1 with a download in a browser. R2 stays.
2. macOS blocks each package that a person downloads, also a version that the person installed before. Thus each install needs "Open Anyway" again.
3. "Move to Trash" is the default button of dialog 1. Part 4 of the guide now tells the person not to push Return.
4. The Installer can move the package to the Trash. To go back to that version later, the person downloads it again. Part 4 now tells this.
5. The keychain prompt shows only for a version that did not use the item before. `0.1.0` made the item, so the go back to `0.1.0` had no prompt. Part 9 now tells this.
6. The delete in Keychain Access did not remove the keychain item again (finding 4 of work item 3). Part 10 now uses `security delete-generic-password`. On macOS 27, Keychain Access is in `/System/Library/CoreServices/Applications/`, and not in the Utilities folder.
7. Not tested: Safari and Chrome, "Deny" in the keychain prompt, and the text of the dialogs of items 2, 3 and 6.

### The owner's check of work item 5

Only the owner types a password, signs in to ChatGPT, or clicks in a macOS dialog. The agent runs the commands with no `sudo`. Use the three terminals of [`install-check.md`](../macos-installer/install-check.md#before-you-start). For each dialog, write down the time, the title, the text, the buttons, and the button that you clicked.

1. **Before.** Do steps 2 and 3 of `install-check.md`: no Lucidio app, no receipt, no policy folder, no keychain item "Lucidio Safe Storage", and the owner's data folder moved aside.
2. **The agent** builds two packages from `main`, with no `sudo`: `bun run build`, then `node dist/test/manual/macos-install-packages.js --out <a new folder>`. Then it starts a web server that only this Mac can reach, and that gives only that folder: `python3 -m http.server 8765 --bind 127.0.0.1 --directory <the folder>`.
3. **The owner** opens `http://127.0.0.1:8765/` in Safari, and clicks the package of version 1. If Safari asks to allow downloads from this site, click "Allow".
4. **The agent** checks the download: `xattr -p com.apple.quarantine ~/Downloads/Lucidio-<version 1>.pkg` shows a value, and `shasum -a 256` gives the value of `SHA256SUMS`.
5. **Way B. The owner** double-clicks the package in Finder, and writes down the dialog. Click "Done". Open System Settings > Privacy & Security. Write down if "Open Anyway" is there, and the text next to it. Click it, and write down which password macOS asks for: the login password, or an admin name and password. Install with the Installer, and write down each dialog. If way B does not work, stop, and do step 11. The owner then decides R2 again.
6. **The agent**: `xattr -l /Applications/Lucidio.app` has no `com.apple.quarantine`, and `node dist/test/manual/macos-install-check.js state` gives the state of step 4 of `install-check.md`.
7. **The guide, parts 5 to 7.** This step needs the sink and the owner's key of work item 3. The owner writes the policy file with part 5. Then the owner opens Lucidio from the Applications folder in Finder. Expected: no Gatekeeper dialog. The owner signs in, sends "Hello", and checks `event-log/`. The owner checks the sink: the records of the owner's account email, with the text.
8. **A new version, part 9.** The owner downloads the package of version 2 in Safari, and does parts 3 and 4 of the guide. Write down if macOS blocks it again. Open the app. Write down the text of the keychain prompt, and click "Always Allow". Check that you are still signed in, and that the sink gets version 2.
9. **Go back, part 9.** The owner installs version 1 again with way B, from the package of step 3 in Downloads. Write down if macOS blocks it again, or if it keeps the "Open Anyway" of step 5. Check that the Installer puts the lower version (rule 9 of the macOS plan: `BundleIsVersionChecked` false). Open the app. Write down if macOS shows the keychain prompt again. Check that you are still signed in, and that the sink gets version 1.
10. **Remove, part 10.** The owner does part 10 of the guide. The agent checks with the `state` command that nothing of the app stays.
11. **After.** The agent stops the web server. The owner puts the data folder back with step 12 of `install-check.md`. The agent compares the Mac with step 1.

If the owner has Chrome, do step 3 with Chrome too, and check its quarantine with step 4.

## Decisions for the owner

The owner decided on 9 December 2026. The column "The owner's decision" is the decision. The other columns show the options of the plan.

| # | Decision | The owner's decision | Recommendation of the plan | Other options |
|---|---|---|---|---|
| R1 | Where do the page and the package live? (Question 1) | Changed after the merge of pull request 50: the releases of this repository, with the team as collaborators and immutable releases on. The first decision was a new private repository of the personal account. Not the recommendation: each collaborator has write access, reads the source, and can push to `main` (answer 1). | A new private repository in a free GitHub organization, with immutable releases on. The team gets the role "Read": they can download, and cannot change a release (G6, G7). The packages are files of GitHub releases. The README is the page and the guide. | A new private repository of the personal account: write access, but no source. A shared drive folder: no page and no SHA-256 next to the file (G9). GitHub Pages: public on each plan that the owner can use (G4, G5). |
| R2 | How does a person get past Gatekeeper? (Question 2) | Way B: double-click, then "Open Anyway" in Privacy & Security. Not the recommendation. Way A is not in the guide. Work item 5 tested way B on 9 December 2026: it works. | Way A: `sudo installer` in the Terminal, after the SHA-256 check. One command, no setting changes, and it is the way of the install checks. Only sources that are not Apple say that it does no Gatekeeper check (A23). | Never: "Anywhere", `xattr -d`, or the app alone in a ZIP file (answer 2). |
| R3 | Does the sink get the text? (Question 3) | Yes, for each person: `records.text` `true` in the template. Not the recommendation. The owner reads the personal conversations of each person. | No: `records.text` `false` in the team template. The sink gets the facts and no text. | The text on, only for each person who says yes to it, with two templates. |
| R4 | Which sink? Who sees whose records? (Question 4) | Option A, as recommended. The owner chose Axiom in work item 2 (Y4). | Option A: a hosted log service of the owner with an OTLP/HTTP logs address, for example Axiom or Honeycomb (JSON for logs confirmed, Y1, Y3). One dataset. Only the owner reads it. The shortest retention of the plan. Work item 3 tests it first. | B: a shared Collector of the owner. C: a Collector on each laptop. D: each person's own hosted account. See answer 4. |
| R5 | One key, or one key for each person? (Question 4) | One key for each person, as recommended. | One key for each person, each one able only to add records. The owner can stop one key, and see which keys are in use. | One shared key for the team: the owner cannot stop the key of one person, and each person has a key that adds records as another person. |
| R6 | The team guide: which helper? (Question 5) | Not asked. The task of this plan says: a helper only as a later work item. Thus no helper now. | No helper now. The guide uses one `sudo install` command. Later, work item 8 (`policy-check`) if the owner wants it. | Work item 9 now: the owner makes one file for each person. Or a small package for `policy.json`. |
| R7 | Notice and yes (Question 6) | The notice with no written yes. Not the recommendation. The owner sends the notice before the link, and it is also part 1 of the guide. | The notice of answer 6 is part 1 of the guide. Each person replies yes in writing before the owner sends the link and the key. A person can stop at any time. The owner deletes the records of a person on request, or the retention of the sink deletes them. | — |
| R8 | The version and the release steps (Question 7) | As recommended. | `0.2.0` for the first internal release, then `0.2.1` and up. A tag on `main`. The build on the owner's Mac. No `releases.json`. The steps of answer 7. | `0.1.2`, after the versions of the install checks. Or a build from a branch, not from `main`. |
| R9 | Does decision I16 change? | Yes, as recommended. Work item 1 wrote it into version 9 of the macOS plan. | Yes: "Nothing goes to a public place before stage B. The builds of stage A go only to the named people of the owner's team, in the private place of R1." | No: then there is no internal release before stage B. |

## Risks

| Risk | Action |
|---|---|
| A person allows apps from "Anywhere", or learns to go around Gatekeeper for each app. With way B (R2), each person clicks "Open Anyway" for each version. | Rule 5. The guide gets past Gatekeeper only for this package, after the SHA-256 check, and tells why. It tells the person to click "Open Anyway" only for a package from the owner's link. |
| Way B: a person misses the limit of about one hour for "Open Anyway", or clicks "Move to Trash". | Part 11 of the guide: double-click again, or download again. Work item 5 writes down each dialog. |
| A false package, a false guide or false code: each collaborator has write access (R1). A person, or a program with a person's GitHub token, can make a new release, change `release/`, or push code to `main`. | Immutable releases: nobody can change a published file (G7). The SHA-256 and the version come only in the owner's message (rule 6). The owner reads the commits of `main` before each build (rule 7), watches the releases, and reads the list after each release. GitHub Pro gives branch protection for a private repository (G4): the owner can then stop pushes to `main`. Stage B gives the Apple signature and the Team ID. |
| Each person of the team reads the source, the plans, the history and the notes of this repository (R1). | The owner's choice. The repository has no key (rule 3), and no workflow uses a secret (M23). |
| The key in `policy.json` is readable by each program on the Mac (mode `644`). A program can send false records with it. | A key that can only add records (R5). One key for each person, so the owner can stop one. The records are not proof. |
| The records have personal data: the personal account email, and the text of each personal conversation in the Lucidio window (R3). A conversation can have data of other people, and secrets. A hosted service of another company keeps the records (R4). No person gives a written yes (R7). | Before work item 6, the owner checks the law of each country of the team: may the owner read the personal conversations of the team, with a notice and no written yes? Only the owner reads the sink. The shortest retention. The notice says first that the owner reads the conversations, and tells how to keep a conversation private. The owner can turn the text off with a new template (R3). |
| Stage A has no hardened runtime (I18). On a team Mac, a program that runs as the person can put its code into the app with `DYLD_INSERT_LIBRARIES`, and see the conversations (M14). | The notice tells it (part 1 of the guide). Stage B turns on the hardened runtime. |
| In stage A, a program that runs as an admin person can rename the app and put another app at its path (M18). | The notice tells it. The owner sees in the sink when a laptop sends no records, or another version. |
| The sink refuses JSON or gzip from the app, or needs another header form. | Work item 3: Axiom accepts JSON with gzip, with only the header `Authorization` (Y4). Protobuf is a later option (P9). |
| The free plan of the sink changes, or has a short retention. | A few people. The text makes the records larger. The owner reads the plan limits in item 2. |
| OpenAI's terms for its web app in another browser, or for automated requests, with personal accounts. Phase 0 task 10 asks this, and has no answer yet. | The notice tells it. The app sends only one request of its own, for a subagent. A person can stop at any time. |
| A person clicks "Deny" in the keychain prompt after an update. | The guide: sign in again. |
| A person opens the app before the policy file. Then the app sends nothing, and the lines wait with their text in `event-log/` (P8). | Rule 4: the guide puts the policy file first. The lines go to the sink when the file comes. |
| The sink gets the same line more than one time after a pause (finding 4 of the install check). | The saved query counts each line by `service.instance.id` and `seq`. |
| A person's Mac has an Intel processor or a macOS before 13. | The installer refuses it. Part 2 of the guide tells how to check before the download. |
| The internal release grows into a pilot with no plan. | This plan is for the owner's team only. A pilot needs phase 1 and stage B. |

## Sources

- [Product brief](../../../brief/product-brief.md): "Phase 1: Local Only", "Pilot mode", "Updates of the app" and "What the product needs".
- [Phase 1 checklist](../checklist.md).
- [macOS plan](../macos-installer/macos-installer-and-signed-versions.md), version 8: decisions I2, I8, I11, I15, I16, I18 and I19, rules 1, 4, 5, 9 and 18 to 21, facts M11 to M19.
- [Install check](../macos-installer/install-check.md) and [its results](../macos-installer/install-check-results.md).
- [Policy plan](../policy-and-otel/policy-file-and-otel-records.md), version 4: P8, P9, P10, P11 and P12, and rules 3 to 5.
- [`macos-install.md`](../../../spec/macos-install.md), [`policy-file.md`](../../../spec/policy-file.md), [`policy-file.tsp`](../../../../contracts/lucidio-app/policy-file.tsp), [`release-list.tsp`](../../../../contracts/macos-release/release-list.tsp) and [`log-structure.md`](../../../spec/log-structure.md).
- [New feature planning](../../../engineering-guidelines/new-feature-planning.md) and [coding principles](../../../engineering-guidelines/coding-principles.md).
- The pages in "Facts".

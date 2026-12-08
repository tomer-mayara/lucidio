# DLP library spike for the Lucidio app

Plan · 7 December 2026 · Version 2 · The desk research is done. The owner moved the test on the laptop to a later date.

## Goal

Select a well-known library, or a small mix of libraries, that finds secrets and personal data in the text that the Lucidio app records. Phase 1.25 uses it for the detection "a secret or personal data in the text". It also uses it for the rule "a secret or encoded data in a tool input". The record then has a masked form of each item that the library finds.

## Scope

| Topic in the [product brief](../../../brief/product-brief.md) | The spike |
|---|---|
| Open decision 9 | The owner decided on 7 December 2026 that a spike selects a well-known library for secrets and personal data. The spike does not set the numbers of open decision 9. The data of the first pilot sets them. |
| Phase 1.25 | Build item 5 uses the result. The spike is not product code. |
| Detections | The library checks all text of a record: prompts, pasted text, answers, and the tool inputs and results that the page receives. |
| Where the data is | A record never contains a secret or personal data that a detection finds. It contains a masked form. The spike proposes the masked form. |

**Not in the spike:** the volume baseline, the policy file and the code of build item 5. Of the rules for suspicious tool calls, only the encoded data is in the spike.

## Rules

A candidate that breaks one of rules 1 to 4 is out.

1. **It runs in the app, offline.** In this order of preference:
   1. a JavaScript or TypeScript library that runs in Node in the app;
   2. a well-known rule set that our own code runs;
   3. a native binary or a WASM module that the app includes;
   4. a separate runtime that the app includes, for example Python.
2. **It sends no text out.** No telemetry, no cloud service, and no check if a key is live. That check sends the key to its provider.
3. **Its license permits a closed-source app,** which customers can read under a non-disclosure agreement. No GPL, AGPL or SSPL code in the app. The license of the rules and of any model counts too.
4. **It gives the type and the position of each item,** so that the app can make the masked form.
5. **It is well known and maintained:** wide use, and a release in the last 12 months.
6. **It is fast.** Our proposal: 100 KB of text in 50 ms or less on the owner's Mac. The checks do not hold the traffic until phase 3, thus speed is less important than quality.

## How we judge

| Criterion | What we measure |
|---|---|
| Coverage | The types that it finds. Secrets: keys and tokens of known providers, private keys, signed tokens (JWT), and passwords in connection strings and addresses. Personal data: payment card numbers, bank account numbers (IBAN), national ID numbers (also Israeli), passport numbers, email addresses, phone numbers, and names and addresses. |
| Quality | On our test text: each item found, each item missed, and each incorrect detection. Incorrect detections count more, because each one is noise for the security admin. |
| Fit | The form of rule 1, the size that it adds to the app, and the work to put it in the app. |
| Health | The license, the last release, the activity, and the use by others. |
| Speed | The time and the memory for 1 KB, 100 KB and 1 MB of text. |

## The test on the laptop

This step needs the owner's yes, because it installs packages. Before the install, we name each package, its source and its size.

- **Where.** In a scratch folder outside the repository, with the packages of the shortlist only. The install runs no package scripts.
- **No network.** Each candidate runs with network access blocked by the macOS sandbox. We record each attempt to connect.
- **The packages.** Sizes are unpacked sizes from npm, or the download size for a release file.

  | Package | Version | Source | Size |
  |---|---|---|---|
  | `@secretlint/core`, with its 5 small dependencies | 14.1.0 | npm | 1.2 MB |
  | Betterleaks program for macOS on Apple silicon | 1.10.1 | GitHub release, with a check of `checksums.txt` | 9.8 MB |
  | `kingfisher-secret-scanner`, with its macOS module | 1.1.1 | npm | 32.2 MB |
  | `@openredaction/core` | 2.0.2 | npm | 3.9 MB |
  | `libphonenumber-js` | 1.13.18 | npm | 10.2 MB |
  | `validator` | 13.15.35 | npm | 0.8 MB |
  | `stdnum` | 1.17.5 | npm | 5.1 MB |
  | `ibantools` | 4.5.4 | npm | 0.2 MB |

- **Our rules.** A small first set of our own rules, in the scratch folder: JWT, passwords in connection strings, long encoded strings, and personal data with the checkers above.
- **The test text.** We make all of it. It has no real data and no real secret.
  - Items to find:
    - keys in the forms of known providers, from the providers' published example keys or with random characters;
    - a test private key, and a JWT signed with a test key;
    - connection strings with a test password;
    - published test card numbers, and published example IBANs;
    - fake national ID numbers with a correct check digit;
    - email addresses at `example.com`, and phone numbers in the ranges for fiction.
  - Text with nothing to find: the ChatGPT samples in `test/fixtures/chatgpt/`, with their IDs, file IDs and hashes. Also code, logs, Git hashes, UUIDs, base64 images, and placeholders such as `YOUR_API_KEY`.
- **The result.** For each candidate and each type: found, missed and incorrect, and the time and the memory.
- **After the spike.** The test text can become a fixture of build item 5. GitHub can stop a push that contains a key in a known form. Thus the fixture uses the providers' published example keys.

## The four constraints

The spike code is not product code, thus it has no four constraints. Build item 5 writes them:

- **Behavior:** the "Input" and "Suspicious tool call" tests of the brief, as scenarios.
- **Observability:** the number of detections, and the time of each check.
- **Architecture:** the detection part has no network access. A dependency-cruiser rule can enforce this.
- **Interface:** the `detections` field and the masked form in `capture-record.tsp`.

## Results

### Desk research

Two research agents read the project pages, the code and the registry data on 7 December 2026. We checked the key facts again: the licenses, the last releases and how each candidate runs. We installed and ran nothing.

#### Secrets

| Candidate | How it runs | License | Last release | Rules | Check if a key is live | Position | Result |
|---|---|---|---|---|---|---|---|
| secretlint | JavaScript in the app, `lintSource()` of `@secretlint/core` | MIT | 14.1.0, 22 November 2026 | 38 provider rules and a `pattern` rule for our own rules. No rule for JWT, passwords or random strings | None | Position in the JavaScript string | Shortlist |
| Betterleaks, from the author of gitleaks | Go program in a separate process. The npm module is experimental and has no Windows version | MIT, rules too | 1.10.1, 12 November 2026. Version 2 is a release candidate | 504 | Off. A flag or an environment variable turns it on | Line and byte column | Shortlist |
| Kingfisher, from MongoDB | Native module in the app on macOS, Windows and Linux | Apache-2.0. Most rules come from Betterleaks (MIT) | 1.1.1, 7 December 2026. First published 5 November 2026 | 607 | The module checks only on an explicit call. The program checks by default | Byte position | Shortlist, third |
| gitleaks | Go program, or its rule file | MIT | 8.30.1, 21 March 2026. It gets only security fixes now | 222 | None | Line and byte column | A source of rules only |
| TruffleHog | Go program | AGPL-3.0 | 3.100.1, 23 November 2026 | More than 800 | On by default | Line | Out: rules 2 and 3 |
| detect-secrets, CredSweeper, LLM Guard | Python | Apache-2.0 or MIT | LLM Guard is archived | 27 to 158 | detect-secrets checks by default | Line, or none | Out: a separate runtime |
| OpenAI Guardrails for JavaScript | JavaScript | MIT | 0.3.0 | 16 prefixes and a random-string test | None | None. It gives masked text only | Out: rule 4 |
| secrets-patterns-db | Rule file | Unclear. Some rules come from TruffleHog (AGPL) | No release | More than 1,600 | — | — | Out: rule 3 |
| Nosey Parker | Rust program | Apache-2.0 | Retired | — | — | — | Out: not maintained |
| ggshield | Cloud service | — | — | — | — | — | Out: rule 2 |

Notes on the rules of other tools:

- No maintained JavaScript copy of the gitleaks rules is on npm.
- The gitleaks and Betterleaks rules use the RE2 regular-expression engine. JavaScript needs small changes to them. For example, `(?i)` becomes `(?i:…)` and `(?P<name>` becomes `(?<name>`.
- RE2 runs in linear time, but JavaScript does not. Some rules can be very slow on bad text. Thus the check runs in a worker with a time limit.
- Betterleaks version 2 uses small programs (Expr) to filter 458 of its rules. A copy of those rules in JavaScript needs an evaluator for them.

Published accuracy: no test uses chat text.

- The author of Betterleaks gives an F1 of 0.892 on the Samsung CredData set. The author says that some labels in the set are wrong.
- Samsung gives gitleaks an F1 of 0.334 on the same set, with older versions (2022).
- A 2023 study (SecretBench) gives gitleaks a precision of 46% and a recall of 88%.

#### Personal data

No single well-known JavaScript library finds all the types. The well-known library, Presidio, is Python.

| Candidate | How it runs | License | Last release | Types | Position | Result |
|---|---|---|---|---|---|---|
| Presidio, now in the `data-privacy-stack` organization | Python with spaCy. The English spaCy model is 382 MB | MIT | 2.2.366, 27 October 2026 | About 100 types, with check digits for cards and IBAN. No Israeli types. Names and places need a model | Yes, with a score | Out as a runtime. Its rules and context words are the model for our rules |
| libphonenumber-js | JavaScript | MIT | 1.13.18, 3 December 2026 | Phone numbers in text, Israel included | Yes | Shortlist |
| validator | JavaScript | MIT | 13.15.35, 2 April 2026 | Card numbers (Luhn), IBAN, Israeli ID number with its check digit, email | No. It checks a value | Shortlist, as a checker |
| stdnum | JavaScript | MIT | 1.17.5, 26 November 2026 | ID numbers of about half the countries: Israeli ID, company and passport numbers, UK, US and EU numbers | No. It checks a value | Shortlist, as a checker |
| ibantools | JavaScript | MIT or MPL-2.0 | 4.5.4, 10 April 2026 | IBAN and BIC | No. It checks a value | Shortlist, if validator is not sufficient |
| openredaction | JavaScript | MIT | 2.0.2, 26 November 2026 | More than 570 rules for more than 50 countries. Israel is not named | Yes | Shortlist, to compare. It is one year old and has one maintainer |
| presidio-web | TypeScript copy of Presidio | MIT | 0.1.0, 14 August 2026 | Presidio's rules, with no email yet | Yes | A reference only: little use |
| redact-pii, pii-filter, @redactpii/node, @arcjet/redact | JavaScript | MIT or Apache-2.0 | 2021 to 2026. @arcjet/redact is deprecated | US and English rules only | No. They give masked text only | Out: rule 4 |
| piiranha, the Isotonic ai4privacy model | Model | Non-commercial (CC BY-NC) | — | — | — | Out: rule 3 |
| LLM Guard | Python | MIT | Archived 9 July 2026 | — | — | Out: not maintained |
| @desert-ant-labs/redact | JavaScript and a model | Source-available, paid at scale | — | — | — | Out: rule 3 |
| Cloud services: Google DLP, AWS Comprehend, Azure AI Language, Nightfall | Cloud | — | — | — | — | Out: rule 2 |

Names, addresses and health data need a model. These local models can run in the app with transformers.js (Apache-2.0) and onnxruntime-node (MIT):

| Model | License | Language | Size | Note |
|---|---|---|---|---|
| GolemPII-v2-small | MIT | Hebrew | 125M parameters | F1 0.917 from its maintainer. One maintainer. First published 13 November 2026 |
| openai/privacy-filter | Apache-2.0 | English first | About 917 MB | 8 types, secrets too |
| knowledgator gliner-pii-base | Apache-2.0 | Several, no Hebrew claim | 197 MB | Needs a GLiNER decoder in JavaScript |
| newmean pii | Apache-2.0 | 54 languages, Hebrew not confirmed | 6 to 14 MB | Very new |

One independent test (SPY, in a 2026 paper) gives the best open models an F1 of 0.37 to 0.47 on exact spans. The other numbers come from the maintainers.

#### What the desk research does not show

- How accurate each candidate is on chat text and tool text, in English and in Hebrew. Only our test can show this.
- That the candidates send no text out. This comes from their documents and a code search. The test on the laptop checks it.
- That the Betterleaks and Kingfisher modules run in Electron.
- The speed and the memory of each candidate.

#### Sources

All were read on 7 December 2026.

- Secrets: the GitHub pages, rule files and releases of each candidate in the table. Also the npm registry, the SecretBench paper (arXiv 2307.00714) and the Betterleaks author's blog post on CredData.
- Personal data: the Presidio repository and documents, and the npm pages of each JavaScript candidate. Also the transformers.js and onnxruntime documents, each model card, and the SPY benchmark (arXiv 2605.09973).
- Our own checks: the licenses, versions and sizes on npm, and the GitHub data of each shortlisted project. Also the Israeli ID code of validator and stdnum, and the secretlint 14.0.0 release notes.

### The test on the laptop

Not started. On 7 December 2026, the owner said "not now" to the install. The test needs a new yes before it starts.

## Decision

Not made yet. The desk research gives this proposal. The test on the laptop confirms it or changes it.

1. **Secrets: secretlint in the app, plus a pack of our own rules.**
   - secretlint is the only mature JavaScript candidate. It is MIT, has no network code, and gives positions in the JavaScript string.
   - Our pack adds JWT, passwords in connection strings and assignments, and long random strings. It also adds provider rules from the MIT rules of gitleaks and Betterleaks.
   - The check runs in a worker with a size limit and a time limit.
   - If Betterleaks finds much more in the test, with no more incorrect detections, we use it as a separate process. Validation stays off, and the process gets a clean environment.
2. **Personal data: our own rules in TypeScript, on the model of Presidio, with well-known checkers.**
   - A rule finds a candidate. libphonenumber-js, validator or stdnum checks it. Context words in English and Hebrew raise the score.
   - Passport, bank account and date of birth count only with a context word near them.
   - Python's `\d` and `\b` match more characters than JavaScript's. Next to Hebrew letters, this changes the result. Tests must compare the results.
3. **Names, addresses and health data: a local model, in a second test.** The owner decided on 7 December 2026: first the rules and the libraries, then a second test of the models above. That test also needs its own yes to install.
4. **Long encoded strings in a tool input: our own rule.** No library has this rule. The length limit is a number of open decision 9.
5. **The masked form.**
   - Each item becomes `[type]`, for example `[secret:github-token]` or `[card-number]`.
   - The record keeps no part of the value: no last digits and no hash. A hash of a short value, such as a phone number, is easy to reverse.
   - The `detections` field gives the type, the rule, the position of the mask in the text, and the score.

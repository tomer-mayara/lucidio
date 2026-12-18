# Lucidio app policy file

Draft · Format version 1 · Updated 16 December 2026

**Before you upgrade or roll back, check the [product IDs for the target build](#product-ids-and-earlier-versions-of-the-app).** An unknown product invalidates the entire policy. If the app starts without a valid policy, it keeps text on the laptop and sends no records.

This guide is for the security admin. The Lucidio app runs on the employee's laptop. The policy file sets the model rules, the text and size settings for the local event log, and the OpenTelemetry (OTEL) destination. The app records what the rules would decide and permits each request.

## Contents

- [The file](#the-file)
- [Where the file is](#where-the-file-is)
- [Fields](#fields)
  - [Text in the records](#text-in-the-records)
  - [Model rules](#model-rules)
- [New fields and earlier versions of the app](#new-fields-and-earlier-versions-of-the-app)
  - [Product IDs and earlier versions of the app](#product-ids-and-earlier-versions-of-the-app)
- [Examples](#examples)
- [The key](#the-key)
- [What the lines show](#what-the-lines-show)
- [The exact definition](#the-exact-definition)

## The file

- Write one policy file for each group of employees.
- MDM puts the file of the group on each laptop of the group. In pilot mode, the person puts the file on the laptop with admin rights, as [Pilot mode](macos-install.md#pilot-mode) tells. Each laptop has one policy file.
- The format is JSON, in UTF-8. The file is one JSON object.
- The size of the file must be 1 MiB or less. The app cannot use a larger file.
- The app never writes to the file.
- The app reads the file at startup and every 60 seconds. Each valid change takes effect when the app reads it. A missing or invalid file causes a console error.
- **At startup**, the app has no previous policy. If it cannot use the file, it saves records with their text in the local send buffer, up to the default limit of 100 MiB. Prompt lines have no policy decision. The app sends nothing until it reads a valid file. This applies even if the rejected file says `records.text: false`.
- **While running**, the app keeps the last valid policy from this run if a later read fails. This includes its text setting, rules and OTEL destination. Restarting clears that policy from memory.

## Where the file is

The file is `/Library/Application Support/Lucidio/policy.json` on the employee's Mac.

The app checks the owner and the mode of the file, and of each folder in its path, up to `/`. The app uses the file only when these conditions are true for the file and for each of these folders:

- The owner is `root`.
- No group and no other account can write to it.

The app refuses a symbolic link in the path. The app opens the file one time, and checks the owner and the mode of the open file. Thus the file cannot change between the check and the read.

The package of the app makes the folder `/Library/Application Support/Lucidio`, with the owner `root`, the group `wheel` and the mode `755`. The package never puts, changes or deletes the policy file. See [What the package installs](macos-install.md#what-the-package-installs). Put the file in the folder, with the owner `root` and the mode `644`. On macOS, the folders `/`, `/Library` and `/Library/Application Support` have the owner `root`, and no group or other account can write to them. Thus a program that runs as the employee cannot change the file, for example an AI agent on the laptop. This is also true when the employee's account is an administrator of the Mac, because such a program cannot use `sudo` without the password.

## Fields

| Field | Type | Present | Meaning |
|---|---|---|---|
| `formatVersion` | number | Always | The version of the file format. Now `1`. The app refuses a file with another version. |
| `id` | string | Always | The name of this policy, with 1 to 64 letters, digits, `.`, `_` or `-`. Each policy decision includes it as `policyId`. Use a distinct ID for each revision so that a prompt identifies the policy in effect. |
| `records.text` | boolean | Optional | `false` removes the text from the records. The default is `true`. See [Text in the records](#text-in-the-records). |
| `records.localLimitMiB` | number | Optional | The size limit, in MiB, of the lines that the laptop keeps until your log tool accepts them. A whole number from 1 to 1024. The default is 100. When the lines reach the limit, the app keeps the earlier lines, and does not keep the new lines. Then it writes a gap line with the reason `log-full`, which tells how many lines it did not keep. |
| `otel.logsEndpoint` | string | Always | The full address of the OTLP/HTTP logs endpoint of your OpenTelemetry (OTEL) collector or log tool, for example `https://otel.example.com/v1/logs`. The app uses the address as it is, and adds no path. It must be `https`. Only an address on the laptop itself (`localhost`, `127.0.0.1` or `[::1]`) can be `http`, for a collector that runs on the laptop. The app refuses an address with a user name or a password (`user:password@`), because then the secret is in the address. Put the key in `otel.headers`. |
| `otel.headers` | object | Optional | The headers of each request to the logs endpoint, as names and values, for example the key. The app refuses the names that it sets itself: `Content-Type`, `Content-Encoding`, `Content-Length`, `Host` and `User-Agent`, in each case of the letters. It also refuses two names that differ only in case, and a name that is not a valid HTTP header name. A value can have only tabs, spaces and visible ASCII characters (U+0009, and U+0020 to U+007E). See [The key](#the-key). |
| `rules` | array | Always | The group's [model rules](#model-rules). An empty list disables model checks. A rule with an unknown product invalidates the entire file. |

The app refuses a file with a field that this document does not name.

### Text in the records

When `records.text` is `false`, the app removes this text from each line before the app writes the line:

- the `text` of prompt, response and thinking lines,
- the `input` of tool-call lines,
- the `output` of tool-response lines.

The app sets `textRemoved: true` when it removes a field, even if the field was empty. It leaves lines without these fields unchanged. Other fields remain, including the model of a prompt, file names, sizes, media types and account email. These settings apply to the event log. The separate development traffic recorder does not use this policy.

The sender uses the text setting in effect when it starts each OTEL request. With `records.text: false`, it also removes these fields from outgoing copies of earlier lines, including lines written without a policy. It adds `textRemoved: true` when it removes a field. **The original lines keep their text on disk until they leave the buffer.** A policy change cannot remove text from a request already in progress or add a missing policy decision to an earlier prompt.

If a later policy turns text back on, records written without text stay that way. A line that still contains text in the buffer can go out with that text under the later policy.

### Model rules

A model rule tells which models the group can use in one AI product. The policy can have one model rule for each AI product. Each rule `id` must be unique in the file.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `id` | string | Always | The name of the rule: 1 to 64 letters, digits, `.`, `_` or `-`. A policy decision on a line names the rule that gave it. |
| `product` | string | Always | The product ID for the target build. The current source accepts `"chatgpt-webapp"` and `"claude-webapp"`. See [Product IDs and earlier versions of the app](#product-ids-and-earlier-versions-of-the-app). |
| `models` | array | Always | One or more permitted model IDs, as they appear on prompt lines, for example `"gpt-6-2"`. |

For each prompt, the app compares the model of the prompt with the model rule of its AI product:

- If the rule lists the model, the decision is `permit`.
- If the rule does not list the model, the decision is `would-block`.
- If the policy has no model rule for the AI product, or the prompt has no model, the decision is `permit`, with no rule.

The comparison is exact and case-sensitive. For Claude, a prompt that omits the model can use the last model the page named for that conversation. If the app has no model for the conversation, the prompt has no model to check.

## New fields and earlier versions of the app

Check both field names and permitted values before you change versions. An unknown field or an unsupported product ID invalidates the whole file. The [list of signed versions](macos-install.md#the-list-of-versions) uses `newPolicyFields` for new field names. A change to the values of `product` can leave that list empty. Check the release notes and the policy schema for the target build.

Use a new field in a shared file only when every laptop in the group accepts it. Before a [rollback](macos-install.md#go-back-to-an-earlier-version), prepare a file without fields that the earlier build rejects.

### Product IDs and earlier versions of the app

The policy file keeps `formatVersion: 1` in both builds. The [event log format](log-structure.md#changes-from-format-version-1) changes separately.

| Build | Accepted `rules[].product` values | Event log format |
|---|---|---|
| Published internal release `v0.2.0` | `chatgpt` | 1 |
| Current source after the product ID change | `chatgpt-webapp`, `claude-webapp` | 2 |

A local build can still report version `0.2.0`. Check which source or release produced the package. A rule for Claude does not add Claude to a build. The packaged app of the current source offers ChatGPT and Claude. The published release `v0.2.0` offers only ChatGPT.

**For an upgrade**, change the ChatGPT rule to `chatgpt-webapp`. **For a rollback to the published release**, change it back to `chatgpt` and remove any Claude rule. Including both spellings in one file makes both builds reject it.

Use one of these approaches on each laptop.

1. **Keep model checks active.** Quit the app. Install the target build and its matching policy before anyone starts it again. This avoids an automatic restart with an incompatible policy.
2. **Allow a temporary pause in model checks.** Before changing the app, install a policy that both builds accept. Set `"rules": []` and keep the existing `records` and `otel` settings, including the headers. You can keep the policy ID, but then `policyId` alone cannot identify this transition. Verify that a test prompt reaches the log tool with `permit` and no `rule`. Change the app, then apply the target rules once each affected laptop runs the matching build.

After either change, start the app from a full quit with the final policy. Check a test prompt for the intended decision, rule and `policyId`. Verify the text setting in the local buffer and in OTEL separately. A successful reload alone cannot confirm that the next start will load the file.

## Examples

The first example uses the current source's ChatGPT product ID. The policy `finance-2026-12-07` keeps text, buffers up to 100 MiB on the laptop and sends records to `https://otel.example.com/v1/logs` with a key. It records `would-block` when a ChatGPT prompt names a model other than `gpt-6-2`.

```json
{
  "formatVersion": 1,
  "id": "finance-2026-12-07",
  "records": {
    "text": true,
    "localLimitMiB": 100
  },
  "otel": {
    "logsEndpoint": "https://otel.example.com/v1/logs",
    "headers": {
      "Authorization": "Bearer <a key that can only add records>"
    }
  },
  "rules": [
    { "id": "finance-chatgpt-models", "product": "chatgpt-webapp", "models": ["gpt-6-2"] }
  ]
}
```

A policy with only the fields that are always present. It sends the records to a collector on the laptop itself, and has no rules:

```json
{
  "formatVersion": 1,
  "id": "pilot-2026-12-07",
  "otel": {
    "logsEndpoint": "http://127.0.0.1:4318/v1/logs"
  },
  "rules": []
}
```

## The key

Each program on the laptop can read the policy file. Thus each program can read the key in `otel.headers`. Give the app a key that can only add records. The key must not let a program read, change or delete the records in your log tool.

## What the lines show

The [log structure](log-structure.md) shows the result of the policy on the lines of the event log:

- Each prompt written with an active policy has a `policy` field with the decision and the policy ID. It includes `rule` only when a rule applied.
- When the policy removes the text, a line has `textRemoved: true`.
- A gap line with the reason `log-full` tells how many lines the app did not keep.

## The exact definition

The JSON Schema `PolicyFile.json` defines each field. Lucidio makes it from its contract, `policy-file.tsp`. The schema cannot check some rules, so the app checks them:

- a host in the address. The schema accepts `https://` with no host,
- no user name or password in the address,
- `http` only for an address on the laptop itself,
- the header names that the app refuses,
- one model rule for each AI product, or none,
- a unique `id` for each rule.

If this document and the schema do not agree, the schema is correct.

# Lucidio app policy file

Draft · Format version 1 · 10 December 2026

**This document is a draft. This version of the Lucidio app reads the policy file, adds the policy decision to each prompt line, removes the text of the records when `records.text` is `false`, keeps the lines on the laptop in the limit `records.localLimitMiB`, and sends the records to the OTEL address of the file.**

This document tells the security admin how to write the policy file of the Lucidio app. The app runs on the employee's laptop. It shows the AI products of your company in its own browser, and it records what it sees. The policy file tells the app which rules to check, what the records contain, and where to send them.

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
- The app reads the file at the start, and again each 60 seconds. A new file that the app can use takes the place of the old policy at once. When the app cannot use a new file, it keeps the last policy that it read, and writes an error in its console.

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
| `id` | string | Always | The name of this policy: 1 to 64 letters, digits, `.`, `_` or `-`. Each policy decision on a line has it, as `policyId`. Change it each time that you change the file. Then the lines tell you which version of the policy decided. |
| `records.text` | boolean | Optional | `false` removes the text from the records. The default is `true`. See [Text in the records](#text-in-the-records). |
| `records.localLimitMiB` | number | Optional | The size limit, in MiB, of the lines that the laptop keeps until your log tool accepts them. A whole number from 1 to 1024. The default is 100. When the lines reach the limit, the app keeps the earlier lines, and does not keep the new lines. Then it writes a gap line with the reason `log-full`, which tells how many lines it did not keep. |
| `otel.logsEndpoint` | string | Always | The full address of the OTLP/HTTP logs endpoint of your OpenTelemetry (OTEL) collector or log tool, for example `https://otel.example.com/v1/logs`. The app uses the address as it is, and adds no path. It must be `https`. Only an address on the laptop itself (`localhost`, `127.0.0.1` or `[::1]`) can be `http`, for a collector that runs on the laptop. The app refuses an address with a user name or a password (`user:password@`), because then the secret is in the address. Put the key in `otel.headers`. |
| `otel.headers` | object | Optional | The headers of each request to the logs endpoint, as names and values, for example the key. The app refuses the names that it sets itself: `Content-Type`, `Content-Encoding`, `Content-Length`, `Host` and `User-Agent`, in each case of the letters. It also refuses two names that differ only in case, and a name that is not a valid HTTP header name. A value can have only tabs, spaces and visible ASCII characters (U+0009, and U+0020 to U+007E). See [The key](#the-key). |
| `rules` | array | Always | The rules of the group. It can be empty. In this format version, each rule is a model rule. See [Model rules](#model-rules). |

The app refuses a file with a field that this document does not name.

### Text in the records

When `records.text` is `false`, the app removes this text from each line before the app writes the line:

- the `text` of prompt, response and thinking lines,
- the `input` of tool-call lines,
- the `output` of tool-response lines.

When the app removes the text from a line, the line has `textRemoved: true`, also when the text was empty. A line with none of these fields does not change, for example the tool-call line of a ChatGPT web search. The other fields stay, for example the model of a prompt, and the names, sizes and media types of files. Error and gap lines have no text from the traffic. Thus these lines do not change. This text does not go to the laptop's disk or to your log tool.

When `records.text` is `false`, the app also removes this text from each line before it sends the line to your log tool. This includes the lines that the app wrote before it read the file: with no policy file, or with a policy that kept the text. On the laptop, these lines keep their text until your log tool accepts them. Your log tool gets them with no text. A line that lost a text has `textRemoved: true`. With no policy file, the app sends no line.

When a new file keeps the text again, the lines that the app wrote with no text stay with no text.

### Model rules

A model rule tells which models the group can use in one AI product. The policy can have one model rule for each AI product. Each rule `id` must be unique in the file.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `id` | string | Always | The name of the rule: 1 to 64 letters, digits, `.`, `_` or `-`. A policy decision on a line names the rule that gave it. |
| `product` | string | Always | The ID of the AI product, as the `product` field of the lines names it: `"chatgpt-webapp"` for the ChatGPT web app, or `"claude-webapp"` for the Claude web app. The app refuses `"chatgpt"`, which the versions of the app up to 0.2.0 use. See [Product IDs and earlier versions of the app](#product-ids-and-earlier-versions-of-the-app). |
| `models` | array | Always | The models that the group can use, by the ID that the request sends, for example `"gpt-6-2"`. It has one item or more. |

For each prompt, the app compares the model of the prompt with the model rule of its AI product:

- If the rule lists the model, the decision is `permit`.
- If the rule does not list the model, the decision is `would-block`.
- If the policy has no model rule for the AI product, or the prompt has no model, the decision is `permit`, with no rule.

The comparison is exact, with the same case. The app does not block. It permits each request, and records what the policy would decide.

## New fields and earlier versions of the app

A later version of the app can know more fields. The release notes of each version name its new fields. The [list of versions](macos-install.md#the-list-of-versions) also names them, in `newPolicyFields`. An earlier version refuses a file with a field that it does not know.

- Use a new field only when each laptop of the group has a version that knows it.
- Before you go back to an earlier version of the app, remove from the file each field that the earlier version does not know. Then send the earlier version. See [Go back to an earlier version](macos-install.md#go-back-to-an-earlier-version).

When the app refuses the file at the start, it has no policy. Then it sends no line, and keeps the lines on the laptop until it gets a file that it can use. These lines keep their text on the laptop. When the file that the app can use turns off the text, the app removes the text from these lines before it sends them.

### Product IDs and earlier versions of the app

The app refuses a model rule for an AI product that it does not know. The versions of the app up to 0.2.0 know only the product `"chatgpt"`. The later versions know `"chatgpt-webapp"` and `"claude-webapp"`, and refuse `"chatgpt"`. Thus no file with a model rule is correct for version 0.2.0 and for a later version. A file with no model rule is correct for each version. The format version of the file stays `1`.

## Examples

The policy `finance-2026-12-07` keeps the text, and keeps up to 100 MiB of lines on the laptop. It sends the records to `https://otel.example.com/v1/logs` with a key. In ChatGPT, it permits only the model `gpt-6-2`:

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

- Each prompt line has a `policy` field, with the decision, the rule and the `id` of the policy.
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

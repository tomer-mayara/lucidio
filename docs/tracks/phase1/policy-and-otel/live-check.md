# Item 8: the live check on the owner's Mac

Steps · 8 December 2026 · Work item 8 of [Policy file and records to OTEL](policy-file-and-otel-records.md)

The owner does these steps by hand. The real app reads the real policy file, captures the real ChatGPT, and sends its records to a local OpenTelemetry Collector. The manager writes the result in the plan.

The check takes about 45 minutes. Most of that time is waits: the app reads the policy file again each 60 seconds, and waits up to 5 minutes before it sends again after OTEL could not be reached.

## Before you start

- Use test prompts only, for example "Hello". The text of each prompt goes to the send buffer on the disk, and to the Collector in Docker. Do not type a secret.
- Docker must run. On this Mac, Colima gives Docker. If `docker info` fails, start Colima with `colima start`.
- Run each command in the worktree of the branch `claude/policy-otel-plan`, after `bun run build`.
- The terminals of the app must have no `LUCIDIO_` variable. This command must write nothing:

  ```bash
  env | grep LUCIDIO
  ```

- You use three terminals:
  - **Terminal 1** shows the records that the Collector gets.
  - **Terminal 2** is for the commands of the steps.
  - **Terminal 3** runs the app, and shows its console errors.

## 1. Start the local Collector

In terminal 1:

```bash
node dist/test/manual/otel-collector-live.js
```

The Collector listens at `http://127.0.0.1:4318/v1/logs`. It accepts only the header `Authorization: Bearer test-key-live-check`. This is a placeholder key for a Collector on the laptop, not a secret. The helper does not show it: it is in the policy file of step 2. For each record, terminal 1 shows the type, `seq`, the model and the policy decision, but never a text or an email. Keep it open until step 11.

## 2. Write the policy file as `root`

In terminal 2. `sudo` asks for your password.

Make the folder:

```bash
sudo mkdir -p "/Library/Application Support/Lucidio"
```

Write the file. The model `model-to-replace` is not a real model. Thus the first prompt gets the decision `would-block`, and shows the real model ID:

```bash
sudo tee "/Library/Application Support/Lucidio/policy.json" > /dev/null <<'EOF'
{
  "formatVersion": 1,
  "id": "live-check-a",
  "records": { "text": true },
  "otel": {
    "logsEndpoint": "http://127.0.0.1:4318/v1/logs",
    "headers": { "Authorization": "Bearer test-key-live-check" }
  },
  "rules": [
    { "id": "live-check-models", "product": "chatgpt", "models": ["model-to-replace"] }
  ]
}
EOF
```

Set the modes:

```bash
sudo chmod 755 "/Library/Application Support/Lucidio"
```

```bash
sudo chmod 644 "/Library/Application Support/Lucidio/policy.json"
```

Look at the owner, the mode and the access control list (ACL) of each item:

```bash
ls -led "/Library/Application Support/Lucidio" "/Library/Application Support/Lucidio/policy.json"
```

Expected: the owner is `root`, the folder is `drwxr-xr-x`, and the file is `-rw-r--r--`. A line that starts with a number under an item is an ACL entry: write it down, because the app does not check ACLs (see "Risks" in the plan).

## 3. Start the app

In terminal 3:

```bash
bun run app
```

Sign in to ChatGPT, if the app asks. Expected: terminal 3 shows no error about the policy file.

## 4. Check 2: a model that the policy does not permit

Send the prompt "Hello", and wait for the answer.

Expected in terminal 1, in about 5 seconds: a `prompt` line with the decision `would-block`, the rule `live-check-models` and the policy `live-check-a`, and a `response` line. Write down the `model` of the prompt line.

## 5. Check 2: a new policy that permits the model

In terminal 2, write the file again. Put the model ID of step 4 in the place of `<model ID>`, and keep the quotes:

```bash
sudo tee "/Library/Application Support/Lucidio/policy.json" > /dev/null <<'EOF'
{
  "formatVersion": 1,
  "id": "live-check-b",
  "records": { "text": true },
  "otel": {
    "logsEndpoint": "http://127.0.0.1:4318/v1/logs",
    "headers": { "Authorization": "Bearer test-key-live-check" }
  },
  "rules": [
    { "id": "live-check-models", "product": "chatgpt", "models": ["<model ID>"] }
  ]
}
EOF
```

Wait 60 seconds. The app writes no message when it uses a new policy. Then:

1. Send a prompt with the same model. Expected: the decision `permit`, the rule `live-check-models` and the policy `live-check-b`.
2. Select another model in the model menu of ChatGPT, and send a prompt. Expected: the decision `would-block`, with the other model ID.

## 6. The employee cannot change the policy file

In terminal 2, with no `sudo`. Each command must fail with "Permission denied":

```bash
echo '{}' > "/Library/Application Support/Lucidio/policy.json"
```

```bash
rm -f "/Library/Application Support/Lucidio/policy.json"
```

```bash
touch "/Library/Application Support/Lucidio/other.json"
```

## 7. The app refuses a file that other accounts can change

Let each account write to the file:

```bash
sudo chmod 666 "/Library/Application Support/Lucidio/policy.json"
```

Expected in terminal 3, in 60 seconds or less: one error that starts with "Lucidio cannot use the policy file", and ends with "It keeps the last policy that it read." Send a prompt. Expected in terminal 1: the policy `live-check-b`, as before.

Then set the mode back:

```bash
sudo chmod 644 "/Library/Application Support/Lucidio/policy.json"
```

## 8. OTEL cannot be reached for 5 minutes

Pause the Collector:

```bash
docker pause lucidio-collector-live
```

For the next 5 minutes, send three prompts, with some time between them. Expected: terminal 1 shows no new record. The lines stay in the send buffer:

```bash
ls -l "$HOME/Library/Application Support/Lucidio Development/event-log"
```

After 5 minutes, resume the Collector:

```bash
docker unpause lucidio-collector-live
```

Expected: in 5 minutes or less, terminal 1 shows the lines of the three prompts and their answers, in their order. Some lines can show more than one time. A paused Collector does not refuse a request: it holds it. The app stops each request after 30 seconds and sends the lines again later. After the resume, the Collector also keeps the lines of each request that it held. In the run of 8 December 2026, two lines came 6 times.

## 9. The laptop is offline for 5 minutes

Turn off Wi-Fi, and unplug the network cable if there is one. Send a prompt. ChatGPT cannot answer. Expected: the app does not stop, and terminal 3 shows no error from the sender, because the Collector is on the laptop.

After 5 minutes, turn on Wi-Fi. Load the page again if ChatGPT asks, and send a prompt. Expected: ChatGPT answers, and terminal 1 shows the lines. Write down which lines terminal 1 showed for the time offline, for example an `error` line with the category `network`.

## 10. A second app with the same data folder

In terminal 2, start a second app. Use `npx electron .`, because `bun run app` builds the app again while the first app runs:

```bash
npx electron .
```

Expected: the second app writes "Lucidio did not start. Another Lucidio app uses the same data folder." and stops. No second window opens. The first app does not change.

## 11. Optional: the policy turns off the text

Write the file again, with `"id": "live-check-c"`, `"records": { "text": false }`, and the model ID of step 5. Wait 60 seconds, and send a prompt. Expected in terminal 1: the prompt and response lines have `textRemoved: true`.

## 12. End

1. Quit the app with Command-Q, in its window.
2. Wait 10 seconds. Then press Control-C in terminal 1. The helper writes the summary, and removes the Collector and its records.
3. Expected in the summary: no hole in `seq` that no gap line explains. Lines that came more than one time are expected only from step 8. Write down each hole, and each line that came more than one time.

## 13. Send the result to the manager

Copy these into the conversation. They have no text of the conversations and no email:

- the output of `ls -led` of step 2,
- the summary of step 12, and the lines of terminal 1 of steps 4, 5, 8 and 9,
- the errors in terminal 3,
- each result that was not as expected.

## 14. Clean up

Decide what to keep:

- To keep the policy file for the next checks, do nothing. With the file, the app sends its lines to `127.0.0.1:4318` at each start. When no Collector runs there, the lines stay in the send buffer.
- To remove the policy file and its folder:

  ```bash
  sudo rm -r "/Library/Application Support/Lucidio"
  ```

- The send buffer can still have lines that the Collector did not get, with the text of your test prompts. To delete them, close the app first, then:

  ```bash
  rm -r "$HOME/Library/Application Support/Lucidio Development/event-log"
  ```

  An app that is not packaged uses the data folder `Lucidio Development` since work item 3 of the [macOS plan](../macos-installer/macos-installer-and-signed-versions.md) (rule 7). An app that ran before that change kept its lines in `$HOME/Library/Application Support/Lucidio/event-log`.

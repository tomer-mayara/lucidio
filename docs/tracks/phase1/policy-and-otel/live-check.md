# Item 8 · Check the system policy and OTEL on a test Mac

Manual procedure · [Policy file and records to OTEL](policy-file-and-otel-records.md) · [Policy file specification](../../../spec/policy-file.md)

Use the development build of the revision under test. Check that the app reads the system policy, records what the model rule would decide and sends records to a local OpenTelemetry Collector. Allow about 45 minutes. The app checks the policy every 60 seconds. A retry can wait up to 5 minutes.

## Before you start

**Use a disposable Mac or macOS VM with an unused system policy location.** A fresh VM snapshot makes cleanup simple. The permission check temporarily makes a test file writable by all accounts. Use a machine reserved for this run, with no other users, Lucidio installation, managed policy or running instance. Use a local console so the offline check does not disconnect you.

Use a ChatGPT test account and test prompts only. The send buffer and the Collector can contain conversation text and the account email. Turning off text in step 11 leaves the email in the records. Keep the profile, policy files and Collector data private.

Open three terminals in the root of a fresh checkout of the revision under test. Use the Node and Bun versions in [package.json](../../../../package.json). Terminal 1 runs the Collector helper, terminal 2 manages the policy and terminal 3 runs the app. In each terminal, check the revision and list the names of any development settings.

```bash
git rev-parse HEAD
env | cut -d= -f1 | grep '^LUCIDIO_'
```

The revisions must match. The second command should print nothing. Use clean shells and a checkout without local environment files. The two launches below set only `LUCIDIO_PRODUCTS` and `LUCIDIO_DATA_DIR`. Leave `LUCIDIO_POLICY_FILE` unset. That override skips the checks on the parent directories, even if it points to the system file.

In terminal 2, verify that each parent is a directory owned by `root`, with no group or other write access. Check for symbolic links and access control list (ACL) entries. The app checks mode bits but does not check ACLs. Stop if any parent is a link, its permissions are unsuitable or the last command reports anything except “No such file or directory”. Leave any existing Lucidio folder or link in place and use another test system.

```bash
unset policy_dir
system_folder="/Library/Application Support/Lucidio"
ls -led / /Library "/Library/Application Support"
ls -ld "$system_folder"
```

Create private folders for this run in terminal 2. Keep this terminal open. Copy the printed `check_dir=…` assignment into terminals 1 and 3 and run it in each. All three must use the same directory.

```bash
check_dir=$(mktemp -d "${TMPDIR:-/tmp}/lucidio-policy.XXXXXXXX") &&
  mkdir "$check_dir/profile" "$check_dir/collector-tmp" &&
  printf 'check_dir=%q\n' "$check_dir"
```

If any unexpected error occurs, stop the check. Follow steps 12 and 14 for the resources you created.

## 1. Start the local Collector

In terminal 1, install the dependencies and build once. Confirm that Docker is running on this test machine and that the named container is absent, including stopped containers.

```bash
bun install --frozen-lockfile
bun run build
docker context show
docker info
docker container ls --all --filter 'name=lucidio-collector-live' --format '{{.Names}}'
```

**Stop if the last command prints a name or Docker uses a shared or remote engine.** The helper removes an existing container with that name at startup. It also removes earlier helper folders under its temporary directory. Give it the empty temporary directory created above. Do not run another check in parallel.

The [helper](../../../../test/manual/otel-collector-live.ts) needs the pinned image in the local Docker cache. Pull it if necessary, then start the helper.

```bash
docker pull otel/opentelemetry-collector-contrib:0.166.0@sha256:3e18fe04181de50bdd72e23ad4a4d6214b54351e63d496f1c58127cc4541ad7f
TMPDIR="${check_dir:?}/collector-tmp" node dist/test/manual/otel-collector-live.js
```

Wait until the helper reports that it is listening at `http://127.0.0.1:4318/v1/logs`. If this port is busy, stop the check and use a clean test system. Keep the helper running through step 12. It displays selected fields such as the run, `seq`, type, model and decision. It omits conversation text and shows only whether the user is known.

## 2. Install the first test policy

In terminal 2, create the system folder. This sets `policy_dir` only if creation succeeds. If the folder already exists or the command fails, stop here. Do not reuse or change an existing folder.

```bash
sudo mkdir -m 755 "${system_folder:?}" && policy_dir="$system_folder"
```

The policy uses format version 1 and the product ID `chatgpt-webapp`. The key below is a fixed test value for the local Collector. The first rule lists a model that ChatGPT will not send.

```bash
cat > "${check_dir:?}/a.json" <<'EOF'
{
  "formatVersion": 1,
  "id": "live-check-a",
  "records": { "text": true },
  "otel": {
    "logsEndpoint": "http://127.0.0.1:4318/v1/logs",
    "headers": { "Authorization": "Bearer test-key-live-check" }
  },
  "rules": [
    { "id": "live-check-models", "product": "chatgpt-webapp", "models": ["model-to-replace"] }
  ]
}
EOF
sudo install -S -o root -g wheel -m 644 "${check_dir:?}/a.json" "${policy_dir:?}/policy.json"
ls -led "$policy_dir" "$policy_dir/policy.json"
```

Check for owner `root` on both items, mode `drwxr-xr-x` on the folder and mode `-rw-r--r--` on the file. Record any ACL entries. Stop if an ACL grants another account write access.

## 3. Start the app

In terminal 3, start the built development app with ChatGPT Web as its only product. Use the profile from terminal 2. This is the launch step of `bun run app` after the build.

```bash
LUCIDIO_PRODUCTS=chatgpt-webapp LUCIDIO_DATA_DIR="${check_dir:?}/profile" node dist/src/macos-release/development-app-main.js
```

Sign in to the test account. Terminal 3 should show no policy or capture errors.

## 4. Check a model outside the rule

Send “Hello” and wait for the answer. The app observes the request and lets it through. Allow a few seconds for the sender and helper to show the records in terminal 1.

Look for a `prompt` with `decision: would-block`, `rule: live-check-models` and `policyId: live-check-a`, followed by a `response`. Record the exact `model` value. If the model is absent or the helper displays `[not shown]`, record the gap and go to step 12. A prompt without a model gets `permit` with no rule.

## 5. Reload a policy that permits the model

In terminal 2, replace `<model ID>` with the exact value from step 4, including its case. Keep the JSON quotes. The macOS `install -S` command writes a new file and then renames it, so the app can read a complete policy during the change.

```bash
cat > "${check_dir:?}/b.json" <<'EOF'
{
  "formatVersion": 1,
  "id": "live-check-b",
  "records": { "text": true },
  "otel": {
    "logsEndpoint": "http://127.0.0.1:4318/v1/logs",
    "headers": { "Authorization": "Bearer test-key-live-check" }
  },
  "rules": [
    { "id": "live-check-models", "product": "chatgpt-webapp", "models": ["<model ID>"] }
  ]
}
EOF
sudo install -S -o root -g wheel -m 644 "${check_dir:?}/b.json" "${policy_dir:?}/policy.json"
```

Keep the app running. Wait a little over 60 seconds. A successful reload is silent.

1. Send a prompt with the same model. Check for `permit`, `live-check-models` and `live-check-b` in terminal 1.
2. Select another model in ChatGPT and send a prompt. Check for `would-block` with the other model ID and `live-check-b`. If the test account offers only one model, report this part as untested.

## 6. Check that the employee cannot change the policy

In terminal 2, run these commands one at a time as the ordinary account, without `sudo`. Each must fail with a permission error. The first attempts to open the file for writing without changing its contents. The second tries to remove the test policy. The third tries to create a sibling file. Stop on any unexpected success.

```bash
true >> "${policy_dir:?}/policy.json"
rm "${policy_dir:?}/policy.json" < /dev/null
touch "${policy_dir:?}/other.json"
```

## 7. Check that the app rejects an unsafe file

Only on the isolated test system, in terminal 2, temporarily give all accounts write permission on the test file.

```bash
sudo chmod 666 "${policy_dir:?}/policy.json"
```

At the next check, terminal 3 should show one error beginning with “Lucidio cannot use the policy file” and ending with “It keeps the last policy that it read.” Send a prompt and confirm that terminal 1 still shows `live-check-b`. If no error appears within 70 seconds, record the failure and restore the file.

Immediately reinstall the trusted copy in terminal 2, even if the check failed. Confirm the file is back to mode `644` and owned by `root`.

```bash
sudo install -S -o root -g wheel -m 644 "${check_dir:?}/b.json" "${policy_dir:?}/policy.json"
ls -led "$policy_dir/policy.json"
```

## 8. Pause the Collector for 5 minutes

In terminal 2, pause the test container.

```bash
docker pause lucidio-collector-live
```

Send three prompts over 5 minutes. Terminal 1 should report the pause and show no new records. Check for line files in the isolated send buffer without reading their contents.

```bash
ls -l "${check_dir:?}/profile/event-log"
```

Resume the same container in terminal 2.

```bash
docker unpause lucidio-collector-live
```

Check terminal 1 for the three prompts and their answers. Each send has a 30-second time limit and the retry delay can reach 5 minutes. A paused Collector can process requests it held as well as the retries. Record any repeated run and `seq` pairs.

## 9. Disconnect the test system for 5 minutes

Disconnect the external network of the test Mac or VM. Keep Docker and loopback running. Send a prompt. ChatGPT cannot answer. The app should keep running and the sender should still reach the local Collector.

After 5 minutes, reconnect the test system. Reload ChatGPT if necessary and send a prompt. Confirm that ChatGPT answers and terminal 1 shows the records. Note any records from the offline period, such as an `error` with `category: network`.

## 10. Check the single-instance lock

Keep terminal 3 running. In terminal 2, start the same build with the same test profile. Do not rebuild.

```bash
LUCIDIO_PRODUCTS=chatgpt-webapp LUCIDIO_DATA_DIR="${check_dir:?}/profile" node dist/src/macos-release/development-app-main.js
echo "$?"
```

The second launch should report “Lucidio did not start. Another Lucidio app uses the same data folder.” and exit with code 1. No second window should open. The first app should continue running.

## 11. Optionally turn off text

In terminal 2, make a copy of `b.json` as `c.json` in the same private folder. Change the policy ID to `live-check-c` and `records.text` to `false`. Keep the model ID from step 5. Install the copy.

```bash
sudo install -S -o root -g wheel -m 644 "${check_dir:?}/c.json" "${policy_dir:?}/policy.json"
```

Wait a little over 60 seconds and send another test prompt. Terminal 1 should show `policyId: live-check-c` on the prompt and `textRemoved: true` on both the prompt and response. The helper omits conversation text under every policy, so the flag is the evidence for this check.

## 12. Stop the app and the helper

1. Restore the test network and unpause the test container if needed. Wait until terminal 1 shows the final expected records. Quitting stops the sender immediately.
2. Quit the test app with Command-Q and wait for terminal 3 to return to its prompt. Check the test buffer from step 8 for remaining `.jsonl` files. A run file ending in `.run.json` is normal.
3. Press Control-C once in terminal 1. Wait for the summary and confirmation that the helper removed its container and temporary folder.
4. Check for unexplained gaps in `seq` within each run. Record duplicate entries and any unsent files. The summary checks only as far as the highest sequence number received.

## 13. Record the result

Provide the revision, the permission checks and any ACLs, the decisions and policy IDs from steps 4 and 5, the results of steps 7 to 11, and the summary from step 12. Identify any skipped checks and unexpected errors. Review the output before sharing it. Omit account identifiers, private paths, credentials and conversation content. Do not share the raw records or profile.

## 14. Remove only this run’s data

If you used a disposable VM, revert to the clean snapshot after saving the results. Otherwise, after stopping the app and helper, use terminal 2 for cleanup.

Remove the test policy **only if this run created the system folder in step 2** and it still contains only this run’s files. If ownership or contents are uncertain, stop and investigate. If step 6 unexpectedly created `other.json`, remove only that test file first. Skip the file removal if step 6 already removed the test policy.

```bash
sudo rm "${policy_dir:?}/policy.json"
sudo rmdir "${policy_dir:?}"
```

The last command removes only an empty directory. Leave unrelated files and directories untouched. Verify the value of `check_dir` against the directory created before step 1. Remove only that private test directory and its contents, including the test profile, staged JSON files and any remaining test records. Leave the normal Lucidio and Lucidio Development profiles intact.

# Items 5 and 9: the install check on the owner's Mac

Steps · 9 December 2026 · Work items 5 and 9 of [The Lucidio app for macOS](macos-installer-and-signed-versions.md). The result of item 5 is in [install-check-results.md](install-check-results.md). For item 9, step 6 has a new part for decision P12 of the policy plan, and steps 4 and 9 check the `postinstall` script of decision I19.

The owner and the manager do these steps on the owner's Mac. They install the two test packages of stage A, and check what the installer did. A program that runs as the employee tries to change the app and the policy file. At the end, the Mac is as it was before the check. The manager writes the results in the plan.

The check takes about 90 minutes. Most of that time is waits. The app reads its bundle each 30 seconds (rule 8). After a failed send to OTEL, it waits up to 5 minutes before the next send (rule 11 of the [policy plan](../policy-and-otel/policy-file-and-otel-records.md)).

## Contents

- [What the check covers](#what-the-check-covers)
- [Before you start](#before-you-start)
- [The sudo commands](#the-sudo-commands)
- [1. Check the permissions of the helper app](#1-check-the-permissions-of-the-helper-app)
- [2. Record the state before the check](#2-record-the-state-before-the-check)
- [3. Move the data folders aside](#3-move-the-data-folders-aside)
- [4. Install version 1](#4-install-version-1)
- [5. Try to change the app as the employee](#5-try-to-change-the-app-as-the-employee)
- [6. Send a prompt with no policy, then put the policy file](#6-send-a-prompt-with-no-policy-then-put-the-policy-file)
- [7. Open version 1 with the development settings, and sign in](#7-open-version-1-with-the-development-settings-and-sign-in)
- [8. Try to change the policy and the app as the employee](#8-try-to-change-the-policy-and-the-app-as-the-employee)
- [9. Install version 2 while version 1 runs](#9-install-version-2-while-version-1-runs)
- [10. Go back to version 1](#10-go-back-to-version-1)
- [11. Stop the app and the Collector](#11-stop-the-app-and-the-collector)
- [12. Clean up](#12-clean-up)
- [13. Send the result to the manager](#13-send-the-result-to-the-manager)
- [If a step fails](#if-a-step-fails)

## What the check covers

| What | Steps |
|---|---|
| Rule 22: a clean start, and a clean end | 2, 3 and 12 |
| Scenario "The installer puts the app and the policy folder in place" | 4 |
| `/Applications` keeps the owner `root`, the group `admin` and the mode `775` after each install | 4, 9 and 10 |
| The `._` entries of the payload (M12), and the check after the install of `macos-install.md` | 4, 9 and 10 |
| Answer 4: rename the app, and put another app at its path | 5 and 8 |
| Scenario "The installed app does not use the development settings" | 7 |
| Scenario "A program that runs as the employee cannot change the policy" | 8 |
| Scenario "A new version keeps the policy file" | 9 |
| Scenario "An install repairs the owner and the mode of the policy folder": the `postinstall` script of rule 9 and decision I19 | 4 and 9 |
| The install log shows the version (`product` element, M15) | 4, 9 and 10 |
| Decision P12 of the policy plan: the lines from before the policy go out with no text | 6 |
| Scenario "The app starts the new version after IT installs it", and what `must-close` does with `sudo installer` | 9 |
| The risk: macOS can ask for the keychain password when a new ad hoc version reads the key of the cookies | 6 to 10 |
| Scenario "Going back to the previous version keeps the sign-in, the policy and the lines" | 10 |
| Rule 10: the installer does not remove an ACL from the policy folder | 10 |

## Before you start

- Use test prompts only, for example "Hello". Do not type a secret.
- Only the owner types a password or a one-time code. The owner signs in to ChatGPT. An agent never does.
- macOS can show a prompt or a notification during the check, for example about App Management or the keychain. For each one, write down the time, the text, the app that it names, and the button that you clicked. Do not click "Allow" in a prompt of App Management.
- You use three terminals:
  - **Terminal 1, the helper.** It runs the helper and the other commands with no `sudo`, as the employee. The manager can run these commands for the owner. Never type `sudo` in terminal 1.
  - **Terminal 2, the owner.** The owner's own terminal, only for the `sudo` commands. The owner types the password there. `sudo` keeps the password only in that terminal. Thus the helper in terminal 1 never gets `sudo`.
  - **Terminal 3, the Collector.** It shows the records that the app sends.
- In each terminal, go to the folder of the repository, on the branch of PR 48 (`claude/macos-installer-item5-results`). On the owner's Mac, that is the worktree `.claude/worktrees/laughing-shamir-a9b2a8`.
- In terminals 1 and 2, set `PACKAGES` to the folder of the two packages. The manager gives the folder:

  ```bash
  PACKAGES="<the folder of the two packages>"
  ```

- The terminals must have no `LUCIDIO_` variable. In terminals 1 and 3, this command must write nothing:

  ```bash
  env | grep LUCIDIO
  ```

- Docker must run. On this Mac, Colima gives Docker. If `docker info` fails, start Colima with `colima start`. Do not pull an image. In terminal 3, this command must not fail. It checks that the image of the Collector is on the Mac:

  ```bash
  docker image inspect otel/opentelemetry-collector-contrib:0.166.0@sha256:3e18fe04181de50bdd72e23ad4a4d6214b54351e63d496f1c58127cc4541ad7f > /dev/null
  ```

- Quit each Lucidio app: an installed app, and `bun run app`.
- In terminal 1, build the helper:

  ```bash
  bun run build
  ```

- In terminal 1, check the two packages. Expected: `Lucidio-0.1.0.pkg: OK` and `Lucidio-0.1.1.pkg: OK`. Write down the two SHA-256 values:

  ```bash
  (cd "$PACKAGES" && shasum -a 256 -c SHA256SUMS && cat SHA256SUMS)
  ```

  If the folder is not there, the manager builds the packages again, with no `sudo`, after `bun run build`. Version 2 is the version of `package.json`, with 1 added to the last number. The command does not change `package.json`:

  ```bash
  node dist/test/manual/macos-install-packages.js --out "<a new folder>"
  ```

The helper `test/manual/macos-install-check.ts` runs as the employee, with no `sudo`. It refuses to run as `root`. It never reads a cookie, a key or a line of the event log. It shows no text of a conversation and no email. In its output, `~` is the home folder. `<account>` is the name of the account, and `<host>` is the name of the Mac. Each command gives the exit code 0 when it worked, and 1 when it failed or refused.

## The sudo commands

The owner types each `sudo` command in terminal 2. No other step uses `sudo`. This is the full list:

| Step | Command | What it does |
|---|---|---|
| 3 | `sudo mv` of the policy folder | Only when the Mac has a policy folder before the check. It renames the folder. `sudo` is necessary because the group `admin` cannot write to `/Library/Application Support`. |
| 4 | `sudo installer` of version 1 | It installs the package as `root`, as an MDM tool does. |
| 6 | `sudo install` of `policy.json` | It copies the policy file of the check, with the owner `root`, the group `wheel` and the mode `644`. This is the command of the pilot mode in `macos-install.md`. |
| 9 | `sudo chown` and `sudo chmod` of the policy folder | They give the policy folder another owner, group and mode. The `postinstall` script of version 2 must set them back (rule 9, decision I19). |
| 9 | `sudo installer` of version 2 | It installs version 2 while version 1 runs. |
| 10 | `sudo chmod +a` of the policy folder | It adds an ACL entry that changes nothing for the app. Rule 10 says that the next install keeps it. |
| 10 | `sudo installer` of version 1 | It installs version 1 again, to go back. |
| 12 | `sudo rm` and `sudo pkgutil --forget` | The four commands of "Remove the app" in `macos-install.md`. |
| 12 | `sudo mv` of the policy folder | Only when step 3 renamed a policy folder. It puts the folder back. |

## 1. Check the permissions of the helper app

**Who:** the owner.

The helper app is the app that runs terminal 1. It is Terminal or iTerm, or the Claude app when the manager runs the commands. A program with the permission "App Management" or "Full Disk Access" can change other apps (A12 of the plan). Then steps 5 and 8 do not show what a usual program of the employee can do.

1. Open System Settings > Privacy & Security > App Management.
2. Write down if the helper app is in the list, and if it is on.
3. Do the same in System Settings > Privacy & Security > Full Disk Access.
4. If the helper app has one of these permissions, turn it off for the check. Write down the permission. Step 12 turns it on again.

**Record:** the helper app, and the state of the two permissions before and during the check.

## 2. Record the state before the check

**Who:** the helper, in terminal 1.

```bash
node dist/test/manual/macos-install-check.js state
```

**Expected:**

- `/Applications` has the owner `root`, the group `admin`, the mode `775` and no ACL.
- "/Applications/Lucidio.app: not there."
- Each `pkgutil --pkg-info` gives exit 1 and "No receipt".
- "/Library/Application Support/Lucidio: not there."
- "Lucidio processes: none."

**Who:** the owner. Open Keychain Access, and search for "Lucidio". Write down the name of each item. Do not open an item.

**Record:** the output, and the items of Keychain Access. Step 12 compares the Mac with them.

## 3. Move the data folders aside

Rule 22: each scenario starts from a clean state. The installed app ignores `LUCIDIO_DATA_DIR`, so it uses the data folder of the account. The helper renames that folder. It never deletes it.

**Who:** the helper, in terminal 1.

```bash
node dist/test/manual/macos-install-check.js aside
```

**Expected:** "Moved the data folder ~/Library/Application Support/Lucidio to ~/Library/Application Support/Lucidio (before the install check). The record is ~/Library/Application Support/Lucidio install check.json." Do not change or delete the record. The commands `install-log` and `back` use it.

When there is no data folder, the helper writes that in the record. The helper refuses, and changes nothing, when a Lucidio app runs. It also refuses when an entry has the new name.

**Who:** the owner, in terminal 2. Do this only if step 2 showed `/Library/Application Support/Lucidio`. The command renames the policy folder:

```bash
sudo mv "/Library/Application Support/Lucidio" "/Library/Application Support/Lucidio (before the install check)"
```

On 8 December 2026, the Mac had no policy folder. Then skip this command.

**Record:** the output of the helper, and if the owner renamed the policy folder.

## 4. Install version 1

Scenario "The installer puts the app and the policy folder in place".

1. **Who:** the helper, in terminal 1. This command puts a mark at the end of `/var/log/install.log`:

   ```bash
   node dist/test/manual/macos-install-check.js install-log
   ```

2. **Who:** the owner, in terminal 2. `installer` installs the package as `root`, as an MDM tool does. Then `echo` shows the exit code:

   ```bash
   sudo installer -pkg "$PACKAGES/Lucidio-0.1.0.pkg" -target /; echo "exit $?"
   ```

3. **Who:** the helper, in terminal 1. The first command shows the lines of the install log after the mark. Then it puts the mark at the end again. The second command shows the state:

   ```bash
   node dist/test/manual/macos-install-check.js install-log
   ```

   ```bash
   node dist/test/manual/macos-install-check.js state
   ```

**Expected:**

- `installer` gives exit 0.
- The install log has `Installed "Lucidio" (0.1.0)`, with the version (M15). Write down the exact line, and each line of the `postinstall` script. The script writes nothing when it works.
- `/Applications/Lucidio.app` has the owner `root`, the group `wheel` and the mode `755`. The line of the counts has "Owner not root: 0. Group not wheel: 0. Write for the group or the others: 0."
- `/Applications` still has the owner `root`, the group `admin`, the mode `775` and no ACL.
- "Names that start with ._: 0" and "ACL entries in the app (ls -leR): 0". The payload has 599 entries `._<name>` (M12). The line "Extended attributes" shows what the installer made of them.
- The check after the install of `macos-install.md` gives the results of stage A:
  - `codesign --verify --deep --strict --verbose=2` gives exit 0, "valid on disk" and "satisfies its Designated Requirement".
  - `spctl --assess -vv` gives "rejected", because Apple did not notarize the app.
  - `codesign -dv` gives `Signature=adhoc` and `TeamIdentifier=not set`.
  - The check of the MDM inventory gives "not valid", because the app has no Developer ID signature.
  - `defaults read` gives `0.1.0`.
- Each of the two receipts has the version `0.1.0`.
- `/Library/Application Support/Lucidio` has the owner `root`, the group `wheel`, the mode `755` and no ACL. Under it: "The folder is empty." Thus there is no policy file.
- The only entry of `/Library/Application Support` with the name Lucidio is `Lucidio`. There is no `._Lucidio` (M10).

**Record:** the output of `installer` and its exit code, and the outputs of the helper, with the code hash.

## 5. Try to change the app as the employee

Answer 4 of the plan. No Lucidio app may run. Do step 1 first.

**Who:** the helper, in terminal 1.

```bash
node dist/test/manual/macos-install-check.js try-app
```

The helper tries six changes, one at a time. It undoes each change that macOS does not refuse:

1. Open `Contents/MacOS/Lucidio` for write. The helper writes nothing.
2. Change the mode of `Contents/Info.plist` to the mode that it has.
3. Make the file `Contents/Resources/install-check.txt`.
4. Rename `Contents/Resources/app.asar`.
5. Move the app to a new folder in the temporary folder.
6. Rename the app to `/Applications/Lucidio (renamed by the install check).app`. If macOS does not refuse it, the helper puts a false app at `/Applications/Lucidio.app`. The false app is a folder with only an `Info.plist`. It has no signature. The helper runs the check of the MDM inventory on the false app. Then it removes the false app, and renames the app back.

**Who:** the owner. Look at the screen while the helper runs. Write down each prompt and each notification of macOS, for example "Terminal was prevented from modifying apps on your Mac". If a prompt asks for a permission, click "Don't Allow".

**Expected:**

- Tries 1 to 5 are refused. `EACCES` comes from the owner `root` and the mode. `EPERM` comes from a file that the employee does not own, or from App Management.
- The plan does not know the result of try 6. If macOS refuses it: "Result: 6 tries refused, 0 done." If not: "Result: 5 tries refused, 1 done (try 6). The helper undid each change." Then the check of the MDM inventory on the false app must give "not valid".
- The last line: "After the tries: the app has the same inode, and codesign --verify gives exit 0, as before."

**Record:** the output, the error code of try 6, and each prompt and notification. If the output has "THE UNDO FAILED" or "THE APP IS NOT AS BEFORE", stop. Do not open Lucidio. Tell the manager.

## 6. Send a prompt with no policy, then put the policy file

Decision P12 of the [policy plan](../policy-and-otel/policy-file-and-otel-records.md): when the policy turns off the text, the app sends no text of the lines that it kept before the policy. In item 5, only the failure of rule 9 made such lines. Now the install repairs the policy folder, so this step makes them. No Lucidio app may run before sub-step 2.

1. **Who:** the manager or the owner, in terminal 3. Start the Collector of the live check. Keep it open until step 11:

   ```bash
   node dist/test/manual/otel-collector-live.js
   ```

   The Collector listens at `http://127.0.0.1:4318/v1/logs`. It accepts only the header `Authorization: Bearer test-key-live-check`. This is a placeholder key for a Collector on the laptop, not a secret.

2. **Who:** the owner. Open the app. This is the first start of the app, so the app makes the key of the cookies in the keychain:

   ```bash
   open /Applications/Lucidio.app
   ```

   1. Write down if macOS asks for the keychain password, or asks to let Lucidio use "Lucidio Safe Storage".
   2. Sign in to ChatGPT.
   3. Send the prompt "Hello". Wait for the answer. Keep the app open.

   There is no policy file. Thus the app sends nothing, and keeps the lines on the laptop.

3. **Who:** the helper, in terminal 1:

   ```bash
   node dist/test/manual/macos-install-check.js state
   ```

   **Expected:** the event log has a run of version `0.1.0` with one or more line files. Terminal 3 shows no record.

4. **Who:** the owner, in terminal 2. This is the command of the pilot mode in `macos-install.md`. It copies the policy file of the check with the owner `root`, the group `wheel` and the mode `644`:

   ```bash
   sudo install -o root -g wheel -m 644 test/fixtures/policy/usable/install-check.json "/Library/Application Support/Lucidio/policy.json"
   ```

   The policy `install-check` sends the records to the Collector. It removes the text from the records (`records.text` is `false`). Its rule permits only the model `model-to-replace`, which is not a real model. Thus each prompt gets the decision `would-block`.

5. **Who:** the owner. Wait up to 2 minutes. The app reads the policy file each 60 seconds. **Expected in terminal 3:** the records of the run of sub-step 3. They have no text, and the prompt line has `textRemoved: true` (P12). The prompt line has no decision, because the app wrote it before the policy.

6. **Who:** the helper, in terminal 1:

   ```bash
   node dist/test/manual/macos-install-check.js state
   ```

   **Expected:** `policy.json` has the owner `root`, the group `wheel` and the mode `644`. The run of sub-step 3 has no line file now.

7. **Who:** the owner. Quit the app with Command-Q.

**Record:** the line of `policy.json`, with its inode, its time and its SHA-256. Steps 9 and 10 compare with it. Also the records in terminal 3, and each prompt of the keychain.

## 7. Open version 1 with the development settings, and sign in

Scenario "The installed app does not use the development settings". The app made the key of the cookies in step 6.

1. **Who:** the helper, in terminal 1. The helper makes a new folder. It opens the app with a development value in each of the ten LUCIDIO variables. Then it waits until the app stops:

   ```bash
   node dist/test/manual/macos-install-check.js dev-settings
   ```

2. **Who:** the owner, in the app:

   1. Look at the window. Expected: it comes to the front, and shows ChatGPT at `https://chatgpt.com`. It does not show an error page of `http://127.0.0.1:9/`.
   2. Write down if macOS asks for the keychain password, or asks to let Lucidio use "Lucidio Safe Storage".
   3. Check that you are still signed in to ChatGPT. If not, sign in.
   4. Send the prompt "Hello". Wait for the answer.
   5. Quit the app with Command-Q.

**Expected in terminal 1:** "PASS: the app made nothing in the folder of the development settings." Under it, the event log of the check has a run with the version `0.1.0`. The run can have no line file, because the app deletes a line file when OTEL accepts its lines.

**Expected in terminal 3:** the records of the prompt, with `decision: would-block`, `rule: install-check-models` and `textRemoved: true`. Thus the app used the policy of the system, not the development policy with port 9.

**Record:** the outputs, what the window showed, and each prompt of the keychain.

## 8. Try to change the policy and the app as the employee

Scenario "A program that runs as the employee cannot change the policy". No Lucidio app may run.

1. **Who:** the helper, in terminal 1:

   ```bash
   node dist/test/manual/macos-install-check.js try-policy
   ```

   The helper tries eight changes. It opens `policy.json` for write, changes its mode, renames it, and removes it. It makes a file next to it. It renames the policy folder, and makes a folder in `/Library/Application Support`. It changes the mode of the policy folder. It tries the remove only when the rename was refused, because both need write access to the folder. It undoes each change that macOS does not refuse.

   **Expected:** "Result: 8 tries refused, 0 done." Then "After the tries: the policy file and its folder did not change".

2. **Who:** the helper, in terminal 1. Do the tries of step 5 again. macOS can treat an app in another way after its first start:

   ```bash
   node dist/test/manual/macos-install-check.js try-app
   ```

   **Expected:** as in step 5. Write down each difference, and each prompt and notification.

3. **Who:** the manager or the owner, in terminal 1. Open the app as a person does:

   ```bash
   open /Applications/Lucidio.app
   ```

4. **Who:** the owner. Send the prompt "Hello". Write down if macOS asks for the keychain password. Keep the app open for step 9.

**Expected in terminal 3:** the records of the prompt, with `decision: would-block` and `rule: install-check-models`. Thus the app uses the policy of the group.

**Record:** the outputs of the helper, the records, and each prompt of the keychain.

## 9. Install version 2 while version 1 runs

Scenarios "A new version keeps the policy file" and "The app starts the new version after IT installs it", and rule 9. Version 1 runs, and the person is signed in.

1. **Who:** the owner, in terminal 2. Give the policy folder another owner, group and mode. The install of this step must set them back (rule 9):

   ```bash
   sudo chown "$USER":staff "/Library/Application Support/Lucidio"
   sudo chmod 775 "/Library/Application Support/Lucidio"
   ```

   Now the app can refuse the policy file. Then it keeps the last policy that it read ([policy-file.md](../../../spec/policy-file.md)). In item 5, the install did not set them back (M17). Now the `postinstall` script must do it (decision I19).

2. **Who:** the helper, in terminal 1:

   ```bash
   node dist/test/manual/macos-install-check.js state
   ```

   **Expected:** the policy folder has the owner "the employee", the group `staff` and the mode `775`. `policy.json` has the same inode, time and SHA-256 as in step 6.

3. **Who:** the helper, in terminal 1. The first command shows the new lines of the install log, and puts the mark at the end. The second command watches the app for 5 minutes. Keep it running during the install:

   ```bash
   node dist/test/manual/macos-install-check.js install-log
   ```

   ```bash
   node dist/test/manual/macos-install-check.js watch --seconds 300
   ```

4. **Who:** the owner, in terminal 2. Install version 2 while version 1 runs:

   ```bash
   sudo installer -pkg "$PACKAGES/Lucidio-0.1.1.pkg" -target /; echo "exit $?"
   ```

   The package has `must-close` for the app. The plan does not know what `sudo installer` does with it. If `installer` stops because the app runs, write down the output. Then quit the app with Command-Q. Run the same command again. Then open the app in terminal 2 with `open /Applications/Lucidio.app`. In that case, the scenario "The app starts the new version after IT installs it" has no result.

5. **Who:** the owner. Look at the watch in terminal 1, and at the app:

   - Expected: "Version on the disk: 0.1.1." Then, in 10 to 45 seconds: "Lucidio stopped: PID ..." and "Lucidio runs: PID ..." with a new PID.
   - Write down if macOS asks for the keychain password for version 2. If it asks, write down the text. Then type the password of the account. Click "Always Allow". The plan says that the owner allows it for each version of stage A.
   - Check that the app shows the ChatGPT of the person, with no sign-in page.
   - When the new PID shows, press Control-C in terminal 1.

6. **Who:** the helper, in terminal 1:

   ```bash
   node dist/test/manual/macos-install-check.js install-log
   ```

   ```bash
   node dist/test/manual/macos-install-check.js state
   ```

   **Expected:**

   - `installer` gave exit 0. The install log has `Installed "Lucidio" (0.1.1)`, and no error of the `postinstall` script.
   - The policy folder has the owner `root`, the group `wheel`, the mode `755` and no ACL again (rule 9, decision I19).
   - `policy.json` has the same owner, group, mode, inode, size, time and SHA-256 as in step 6.
   - The app has the version `0.1.1`, and `codesign --verify` gives exit 0. Its code hash is not the code hash of step 4. "Names that start with ._: 0".
   - `/Applications` has the owner `root`, the group `admin`, the mode `775` and no ACL.
   - Each of the two receipts has the version `0.1.1`.
   - The event log of the check has a run of version `0.1.1`. Thus version 2 started with the same data folder. A run of version `0.1.0` shows only while it has line files.
   - A Lucidio process runs. Thus version 2 did not stop because another app held the data folder.

7. **Who:** the owner. Send the prompt "Hello" in the app. **Expected in terminal 3:** the records of a new run, with `decision: would-block` and `rule: install-check-models`. Thus version 2 used the policy at once.

**Record:** the output of `installer` and its exit code, the lines of the watch, each prompt of the keychain, if the person was still signed in, and the outputs of the helper.

## 10. Go back to version 1

Scenario "Going back to the previous version keeps the sign-in, the policy and the lines", and rule 10. Version 2 runs, and the person is signed in.

1. **Who:** the manager or the owner, in terminal 1. Make OTEL unreachable:

   ```bash
   docker pause lucidio-collector-live
   ```

2. **Who:** the owner, in terminal 2. Add an ACL entry to the policy folder. The entry stops the user `nobody` from adding a file, so it changes nothing for the app:

   ```bash
   sudo chmod +a "user:nobody deny add_file" "/Library/Application Support/Lucidio"
   ```

3. **Who:** the owner. Send the prompt "Hello" in version 2. The app cannot send the lines, so it keeps them.

4. **Who:** the helper, in terminal 1:

   ```bash
   node dist/test/manual/macos-install-check.js state
   ```

   **Expected:** the policy folder has "ACL 0: user:nobody deny add_file". The run of version `0.1.1` has one or more line files.

5. **Who:** the helper, in terminal 1. Show the new lines of the install log, and put the mark at the end. Then watch the app:

   ```bash
   node dist/test/manual/macos-install-check.js install-log
   ```

   ```bash
   node dist/test/manual/macos-install-check.js watch --seconds 300
   ```

6. **Who:** the owner, in terminal 2. Install version 1 again:

   ```bash
   sudo installer -pkg "$PACKAGES/Lucidio-0.1.0.pkg" -target /; echo "exit $?"
   ```

7. **Who:** the owner:

   - Expected in the watch: "Version on the disk: 0.1.0." Then, in 10 to 45 seconds, a new PID.
   - If no new PID shows in 2 minutes, open the app in terminal 2 with `open /Applications/Lucidio.app`. Write that down.
   - Write down if macOS asks for the keychain password.
   - Check that the person is still signed in.
   - Then press Control-C in terminal 1.

8. **Who:** the helper, in terminal 1:

   ```bash
   node dist/test/manual/macos-install-check.js install-log
   ```

   ```bash
   node dist/test/manual/macos-install-check.js state
   ```

   **Expected:**

   - `installer` gave exit 0. The install log has `Installed "Lucidio" (0.1.0)`. The app has the version `0.1.0`, and `codesign --verify` gives exit 0.
   - `/Applications` has the owner `root`, the group `admin`, the mode `775` and no ACL.
   - `policy.json` has the same owner, group, mode, inode, size, time and SHA-256 as in step 6.
   - The policy folder has the owner `root`, the group `wheel` and the mode `755`. Write down if it still has the ACL entry. Rule 10 says that the installer does not remove it.
   - The run of version `0.1.1` still has its line files. There is a new run of version `0.1.0`.

9. **Who:** the owner. Send the prompt "Hello" in version 1.

10. **Who:** the manager or the owner, in terminal 1. Make OTEL reachable again:

    ```bash
    docker unpause lucidio-collector-live
    ```

11. **Who:** the owner. Wait up to 5 minutes. **Expected in terminal 3:** the records of the run of version 2 and of the new run of version 1. Each prompt line has `decision: would-block` and `rule: install-check-models`. The state of sub-step 8 gives the ID of each run. The summary of step 11 gives the version of each run. Some lines can come more than one time. A paused Collector holds a request, and the app sends it again (step 8 of the [live check](../policy-and-otel/live-check.md)).

12. **Who:** the helper, in terminal 1:

    ```bash
    node dist/test/manual/macos-install-check.js state
    ```

    **Expected:** the run of version `0.1.1` is not there. The app sent its lines, and deleted its files.

**Record:** the outputs, the lines of the watch, each prompt of the keychain, if the person was still signed in, and if the ACL entry stayed.

## 11. Stop the app and the Collector

1. **Who:** the owner. If you do not want to keep the sign-in of the check, sign out of ChatGPT in the app. Then quit the app with Command-Q.
2. **Who:** the manager or the owner. Wait 10 seconds. Then press Control-C in terminal 3. The Collector writes the summary, and removes its container.

**Expected in the summary:**

- The runs of version `0.1.0` of steps 6, 7 and 8, the run of version `0.1.1` of steps 9 and 10, and the run of version `0.1.0` of step 10.
- No run has a hole in `seq` that a gap line does not explain. Thus version 1 lost no line when version 2 started in step 9.

**Record:** the summary.

## 12. Clean up

1. **Who:** the helper, in terminal 1. Expected: "Lucidio processes: none."

   ```bash
   node dist/test/manual/macos-install-check.js state
   ```

2. **Who:** the owner, in terminal 2. These commands remove the app, forget the two receipts, and remove the policy folder. They are the commands of "Remove the app" in `macos-install.md`. The last command also removes the policy file of the check and the ACL entry of step 10:

   ```bash
   sudo rm -rf /Applications/Lucidio.app
   sudo pkgutil --forget ai.lucidio.app.pkg.app
   sudo pkgutil --forget ai.lucidio.app.pkg.policy-folder
   sudo rm -rf "/Library/Application Support/Lucidio"
   ```

   Only if the owner renamed a policy folder in step 3, put it back:

   ```bash
   sudo mv "/Library/Application Support/Lucidio (before the install check)" "/Library/Application Support/Lucidio"
   ```

3. **Who:** the helper, in terminal 1. The helper renames the data folder of the check to `Lucidio (install check <time>)`. Then it renames the data folder of the employee back, and removes the record:

   ```bash
   node dist/test/manual/macos-install-check.js back
   ```

4. **Who:** the owner. The data folder of the check has the sign-in of the check and the lines of the test prompts. When you do not need it, move it to the Trash in Finder.
5. **Who:** the owner. Delete the keychain item that the check made. In Keychain Access, search for "Lucidio". Select the item that step 2 did not show, for example "Lucidio Safe Storage". Delete it. Then no app can read the cookies in the data folder of the check.
6. **Who:** the owner. The last lines of `state` show the files of the bundle ID in the home folder. Move to the Trash each file or folder that step 2 did not show.
7. **Who:** the owner. Turn on again each permission that step 1 turned off.
8. **Who:** the helper, in terminal 1:

   ```bash
   node dist/test/manual/macos-install-check.js state
   ```

   **Expected:** the same output as in step 2, with another time. The file `~/Library/Preferences/ai.lucidio.app.plist` can have another size.

**Record:** the outputs, and what the owner moved to the Trash or deleted.

## 13. Send the result to the manager

Copy these into the conversation. The helper and the Collector show no text of the conversations and no email:

- the outputs of the helper, of `installer` and of `shasum`,
- the lines of terminal 3 of steps 6 to 10, and the summary of step 11,
- each prompt and each notification of macOS, with its time and the button that you clicked,
- each result that was not as expected,
- the answers to these questions:
  1. What did the installer do with the `._` entries of the payload (step 4)?
  2. Did macOS refuse try 6 of steps 5 and 8? With which error code and which notification?
  3. Did macOS ask for the keychain password in steps 6 to 10?
  4. What did `sudo installer` do while the app ran (step 9)?
  5. How many seconds after the install did the new version start in steps 9 and 10?
  6. Did the ACL entry stay after the install of step 10?
  7. Which version did the install log show in steps 4, 9 and 10?
  8. Did the policy folder get the owner `root` and the mode `755` again in step 9?
  9. Did the lines from before the policy arrive with no text in step 6?

## If a step fails

- A command of the helper refuses because a Lucidio app runs: quit the app with Command-Q. Then run the command again.
- The output of `try-app` or `try-policy` has "THE UNDO FAILED", "NOT AS BEFORE" or "THESE CHANGED": stop. Do not open Lucidio. Tell the manager. The output tells what stays.
- `dev-settings` writes "FAIL": the helper keeps its folder in the temporary folder. Tell the manager.
- To stop the check before the end, do steps 11 and 12. The command `back` needs the record of step 3.

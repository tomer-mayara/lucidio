# Items 5 and 9: the results of the install check

Work items 5 and 9 of [the macOS plan](macos-installer-and-signed-versions.md). The steps are in [install-check.md](install-check.md). Item 5 found that an install does not repair the policy folder (finding 1). Item 9 did the check again with the `postinstall` script of decision I19: see [Item 9: the check again](#item-9-the-check-again).

Item 5:

- **Date:** 9 December 2026, from 03:05 to 04:57 UTC.
- **Mac:** the owner's Mac, macOS 27.2.1, Apple silicon. The account of the owner is an admin.
- **Packages:** `Lucidio-0.1.0.pkg` (SHA-256 `8188503dd4a3a50310206cd77d2008933f1b86d6220be6d97976e13e0dae8fa1`) and `Lucidio-0.1.1.pkg` (SHA-256 `29458f98795ad468b7b854d9b3d4fae8f12b1aeaa546dea20098f76d1b12c980`). `test/manual/macos-install-packages.ts` made them from commit `ce6e2db`, before PR 45 came into the branch. Thus they do not have decision P12 of the policy plan.
- **Who did what:** the owner typed each `sudo` command and the password in the owner's own terminal. The manager ran the helper, with no `sudo`. The helper ran in the Claude app. That app has no App Management and no Full Disk Access (step 1).

## Contents

- [Summary](#summary)
- [The result of each step](#the-result-of-each-step)
- [The answers to the questions of step 13](#the-answers-to-the-questions-of-step-13)
- [Findings](#findings)
- [What the check did not cover](#what-the-check-did-not-cover)
- [Item 9: the check again](#item-9-the-check-again)

## Summary

- **Passed:**
  - the first install, the two installs while the app ran, and the change to a lower version,
  - the policy file after each install, and the ACL limit (rule 10),
  - the tries of the employee on the files of the app and on the policy,
  - the development settings, the send buffer across three versions, and the clean-up.
- **Failed:** rule 9. An install does not set the owner and the mode of a policy folder that is already there (finding 1).
- **New limit:** in stage A, a program that runs as an admin employee can rename the app, with no `sudo`. It can then put a false app at the path of the app. macOS does not stop it. The check of the MDM inventory finds the false app (finding 2).
- **Not recorded:** the text of each macOS prompt and notification.

## The result of each step

| Step | Expected | Result |
|---|---|---|
| 1. Permissions | The helper app has no App Management and no Full Disk Access. | As expected. The Claude app is in the list of App Management, and is off. The helper cannot read `~/Library/Safari`. Nothing was turned off. |
| 2. State | No app, no receipt, no policy folder, no keychain item. | As expected. The keychain has no item with "Lucidio" in its attributes. |
| 3. Aside | The data folder moves aside. | As expected. There was no policy folder. |
| 4. Install of 0.1.0 | Exit 0, and the owners and the modes of rule 9. | As expected. 5.2 seconds. See finding 5. |
| 5. Tries on the app | Tries 1 to 5 refused. Try 6 not known. | Tries 1 to 5 refused (finding 2). Try 6 done, and undone. |
| 6. Policy file | `root`, `wheel`, `644`. | As expected. Inode 597667077, SHA-256 `a3248180…626e`. |
| 7. Development settings | "PASS", and records with `would-block`. | PASS, two times. The owner quit the app before a prompt in the first open. In the second open, the Collector got the prompt with `decision: would-block`, `rule: install-check-models` and `textRemoved: true`. |
| 8. Tries on the policy, and on the app again | 8 tries refused. The app as in step 5. | As expected. The policy file and its folder did not change. |
| 9. Install of 0.1.1 while 0.1.0 runs | Exit 0, a new PID in 10 to 45 seconds, the policy folder `root`, `wheel`, `755` again. | Exit 0. The new version ran 28 seconds after it was on the disk. The policy folder kept the owner of the employee and the mode `775` (finding 1). |
| 10. Back to 0.1.0 while 0.1.1 runs | Exit 0, a new PID, the ACL entry stays, the lines of 0.1.1 go out. | As expected. The new PID came 12 seconds after the install. The ACL entry stayed. Version 0.1.0 sent the lines of 0.1.1 after OTEL came back (finding 4). |
| 11. Stop | The summary of the Collector has no hole. | As expected: 24 records of 4 runs, and no hole in `seq`. |
| 12. Clean-up | The same state as in step 2. | As expected. The preferences file of the app is in the Trash, as the owner decided before the check (finding 6). |

## The answers to the questions of step 13

1. **The `._` entries of the payload (M12).** The installed app has no file with a name that starts with `._`. The installer put each entry back as an extended attribute: `com.apple.provenance` on 599 items, and `com.apple.cs.CodeDirectory`, `com.apple.cs.CodeRequirements` and `com.apple.cs.CodeSignature` on 228 items. `codesign --verify --deep --strict` passes.
2. **Try 6 of steps 5 and 8.** macOS did not refuse it, so there is no error code. The owner did not record a notification.
3. **The keychain.** After the start of version 0.1.1, macOS showed a prompt. The Claude app recorded the prompt, but not its text. The owner answered it. The owner did not record the other prompts. The records of each version had `user: known`, so the person stayed signed in across the three versions.
4. **`sudo installer` while the app ran.** It did not stop, and it did not ask. It installed the new version. `must-close` has no effect on it.
5. **The time to the new version.** Step 9: 28 seconds after the new version was on the disk. Step 10: 12 seconds. In each install, the watch found no app at the path for about 3 seconds.
6. **The ACL entry.** It stayed after the install of step 10.

## Findings

1. **Rule 9 fails: an install does not repair the policy folder.** In step 9, the owner changed the folder. It got the owner of the employee, the group `staff` and the mode `775`. The install of 0.1.1 did not change them, although the component says `overwrite-permissions="true"`. The install of 0.1.0 in step 10 also did not change an ACL entry. The installer kept `policy.json` each time. Version 0.1.1 started after the install. It refused the policy file, because a folder in its path did not have the owner `root` ([policy-file.md](../../../spec/policy-file.md)). It had no policy, so it sent no line, and kept the lines on the laptop. After the owner set `root`, `wheel` and `755` again with `sudo`, the app took the policy at its next check, and sent the lines. Only an account with `sudo` can make the folder wrong. Thus this is not a way for a program of the employee to change the policy. But a new version then runs with no policy until IT repairs the folder. Decision I19 of the plan is for this.
2. **Answer 4: the rename of the app works in stage A.** A program ran as the employee (an admin, with no `sudo`). macOS refused these tries:

   - open a file of the app for write (`EACCES`),
   - change a mode (`EPERM`),
   - make a file (`EACCES`),
   - rename a file in the app (`EACCES`),
   - move the app to another folder (`EACCES`).

   But the program renamed `/Applications/Lucidio.app`, and put a false app at its path. The false app had only an `Info.plist` and no signature. The check of the MDM inventory of `macos-install.md` gave "not valid" for it. The helper then removed the false app, and renamed the app back. The app had the same inode, and `codesign --verify` passed. The app of stage A has an ad hoc signature, and Apple did not notarize it. Work item 8 tries the rename again with the notarized app of stage B.

3. **The lines from before the policy went out with their text.** In step 9, version 0.1.1 had no policy, and it wrote three lines. When it got the policy, it sent them with their text, and with no `textRemoved`. The policy turns off the text. The packages did not have decision P12 of PR 45. The text went only to the Collector on the laptop, which deleted it at the end. A new check with packages made from `main` must show that the app removes the text (P12).
4. **The same line came 10 times.** In step 10, OTEL was paused while version 0.1.1 sent a prompt line. The paused Collector held each request, and the app sent the request again each time. When the Collector came back, it got the line 10 times. The summary shows each copy. A log tool must remove copies by the run and `seq`. The live check of the policy plan already says that a line can come more than one time.
5. **The install log has no version.** Each install wrote `Installed "Lucidio" ()`. The distribution file has `<title>` but no `<product>` element with the version. The log also says "Parent bundle ai.lucidio.app will be atomically shoved", so the installer did not put the app in another folder. `installer` also installed the lower version 0.1.0 over 0.1.1, and wrote "Upgrading". Each install of the same package gave the same code hash (`c93fd854…f202` for 0.1.0).
6. **The app makes a preferences file.** The app writes `~/Library/Preferences/ai.lucidio.app.plist`. Before the check, it had one key of StoreKit, maybe from a start of the app in an earlier test. After the check, it had 199 bytes. "Remove the app" in `macos-install.md` does not name it.

## What the check did not cover

- The text of each macOS prompt and each notification.
- Decision P12 in the installed app (finding 3). Item 9 covered it.
- An install by an MDM tool. It waits for Phase 0 task 1.
- The app of stage B, with the Developer ID signature, the hardened runtime and notarization (work item 8).

## Item 9: the check again

- **Date:** 9 December 2026, from 05:49 to 06:26 UTC.
- **Mac and roles:** the same Mac and the same roles as in item 5. The helper app still could not read `~/Library/Safari` (no Full Disk Access).
- **Packages:** `Lucidio-0.1.0.pkg` (SHA-256 `2f1bdf24aa72cfa740ed10dd641c9e1e9f807707eebf20a9f9a14be3c72b1753`) and `Lucidio-0.1.1.pkg` (SHA-256 `15a65044146d2a5164b81a1595231a211fc08d8c89e26b32a41b6f538ce2f613`), from commit `b733c99` of PR 48. They have the `postinstall` script of decision I19, the `product` element of the distribution file, and decision P12. Each release check passed.
- **Steps:** the steps of `install-check.md` for item 9. Step 6 has the new part for P12.

### The result of each step

| Step | Result |
|---|---|
| 1 and 2 | No app, no receipt, no policy folder, no keychain item and no preferences file. |
| 3 | The data folder of the owner went aside. There was no policy folder. |
| 4. Install of 0.1.0 | Exit 0, 6.2 seconds. The log has `Executing script "postinstall"` and `Installed "Lucidio" (0.1.0)`. The script wrote nothing. The app has `root`, `wheel`, `755`, 598 entries and no `._` name. The policy folder has `root`, `wheel` and `755`, and is empty. |
| 5. Tries on the app | As in item 5: tries 1 to 5 refused, try 6 done and undone. |
| 6. A prompt with no policy (P12) | The run `b6726b6b` kept 1 line file of 800 bytes, and sent nothing. The owner put `policy.json` at 05:54:53. At 05:55, the Collector got the prompt, thinking and response lines of that run, each with `textRemoved: true` and no text. The prompt line had no decision, because the app wrote it with no policy. |
| 7. Development settings | PASS. The run `2b1ffdd9` sent `would-block` and `install-check-models`. |
| 8. Tries on the policy and on the app | 8 tries on the policy refused, and nothing changed. The app as in step 5. The run `7a72e7b5` sent `would-block`. |
| 9. Install of 0.1.1 while 0.1.0 runs | The owner gave the folder the owner of the employee, the group `staff` and the mode `775`. `installer`: "The upgrade was successful", exit 0, 5.7 seconds. The log has the script and `Installed "Lucidio" (0.1.1)`. **The folder had `root`, `wheel` and `755` again.** `policy.json` had the same inode and SHA-256. The new version was on the disk at 06:06:59, and started at 06:07:26 (27 seconds). macOS asked for the keychain password. The owner typed it, and clicked "Always Allow". The person stayed signed in. The run `444604a5` sent `would-block` at once. |
| 10. Back to 0.1.0 while 0.1.1 runs | The Collector was paused. The owner added the ACL entry. Version 0.1.1 kept 2 line files (853 bytes). `installer`: exit 0, 5.3 seconds, `Installed "Lucidio" (0.1.0)`, and the script ran. The version was on the disk at 06:17:01, and started at 06:17:37 (36 seconds). The code hash was the code hash of step 4. **The ACL entry stayed.** After the Collector came back, it got lines 4 to 6 of `444604a5` and lines 1 to 3 of the new run `36d325e7` in 10 seconds. Line 4 came 9 times. |
| 11. Stop | 26 records of 5 runs, no hole in `seq`, and `textRemoved: true` on each line. |
| 12. Clean-up | The same state as in step 2. The data folder of the check and the preferences file are in the Trash. The keychain item is deleted. |

### Findings of item 9

1. **Decision I19 works.** The `postinstall` script gave `root`, `wheel` and `755` again to a folder of the employee with the mode `775`. It kept `policy.json` and the ACL entry. Version 0.1.1 then used the policy at once. In item 5, it refused the policy.
2. **The script gets the volume in `$3`.** Each install passed, and the script wrote nothing. Thus `"${3%/}/Library/Application Support/Lucidio"` was the policy folder. With another `$3`, the script stops with exit code 1, and the install fails.
3. **The install log has the version.** The `product` element of the distribution file changed `Installed "Lucidio" ()` to `Installed "Lucidio" (0.1.0)`.
4. **Decision P12 works in the installed app.** The lines from before the policy went out with no text.
5. **macOS names the app that started the install.** The log has `Set responsibility to pid …, responsible_path: /Applications/Claude.app/…` for the script, because the owner typed `sudo installer` in the Claude app. With an MDM, it is maybe the agent of the MDM. Nobody tested this.
6. **The keychain asks again for each new version.** After the start of version 0.1.1, macOS asked for the keychain password. The owner did not record a prompt for the change back to 0.1.0.
7. **The same line can come more than one time** (finding 4 of item 5): line 4 came 9 times after the pause.

### What item 9 did not cover

- The text of the keychain prompt, and a prompt at the change back to 0.1.0.
- An install by an MDM tool. It waits for Phase 0 task 1.
- The app of stage B (work item 8).

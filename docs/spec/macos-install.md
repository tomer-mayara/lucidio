# Lucidio app for macOS: install, check, go back and remove

Draft · Stage A · Updated 17 December 2026

**Stage A is for internal use only.** Lucidio built packages of versions 0.1.0 and 0.1.1, and on 9 December 2026 [checked installation, upgrade and rollback with them on a Mac](../tracks/phase1/macos-installer/install-check-results.md). The app has an ad hoc signature. The package is unsigned. The [internal install guide](../../release/README.md) covers the private team release. No customer gets a Stage A build.

**Stage B is planned.** The Developer ID signatures, Apple notarization, download page for signed releases and customer deployment steps below apply to that stage. Lucidio will provide its Team ID separately from the download page.

This document is for IT. It tells you how to install the Lucidio app with MDM, and how to check that a version is genuine. It also tells you how to hold a version, how to go back to an earlier version, and how to remove the app. The app runs on the employee's laptop. It shows the AI products of your company in its own browser, and it records what it sees. The [macOS plan](../tracks/phase1/macos-installer/macos-installer-and-signed-versions.md) gives the reasons for each rule.

## Contents

- [The package](#the-package)
- [What the package installs](#what-the-package-installs)
- [Check a version](#check-a-version)
- [Send the app with MDM](#send-the-app-with-mdm)
  - [Prepare the app and policy together](#prepare-the-app-and-policy-together)
  - [Deploy a signed version](#deploy-a-signed-version)
  - [Hold a version](#hold-a-version)
- [Go back to an earlier version](#go-back-to-an-earlier-version)
- [Remove the app](#remove-the-app)
- [Pilot mode](#pilot-mode)
- [Limits](#limits)
- [The list of versions](#the-list-of-versions)
- [The exact definition](#the-exact-definition)

## The package

- The package is one file, `Lucidio-<version>.pkg`, for example `Lucidio-0.2.0.pkg`. The version has three numbers. Each new release gets a distinct version number. Local test builds can reuse a release number.
- The package is a product archive with a distribution file. It has two component packages: the app, and the policy folder. Only the policy folder component has a script, `postinstall`. The installer runs it as `root`. It only gives the folder `/Library/Application Support/Lucidio` the owner `root`, the group `wheel` and the mode `755`. It is the only code of Lucidio that runs as `root`. To read it, run `pkgutil --expand Lucidio-<version>.pkg <new folder>`, and open `<new folder>/policy-folder.pkg/Scripts/postinstall`.
- The package installs only on the system volume, not in a home folder. It has no choices.
- In stage B, Lucidio signs the package with its Developer ID Installer certificate, and Apple notarizes it. Lucidio also signs the app with its Developer ID Application certificate, and Apple notarizes the app. In stage A, the app has an ad hoc signature with no team, and the package has no signature.
- The app never downloads or installs a version or connects to the download page. IT can install a package with MDM. In [pilot mode](#pilot-mode), the person installs it manually. A running app detects a change of the installed version and restarts.
- The installed app does not accept command-line arguments. When a program starts it with an argument, the app writes the reason to its console and stops with exit code 1. It ignores only one argument of the form `-psn_<digits>_<digits>`, which macOS can give when Finder starts an app. Start the app with Finder, the Dock or `open -a Lucidio`.

| Item | Value |
|---|---|
| App | `/Applications/Lucidio.app` |
| Bundle ID | `ai.lucidio.app` |
| Package identifier of the app | `ai.lucidio.app.pkg.app` |
| Package identifier of the policy folder | `ai.lucidio.app.pkg.policy-folder` |
| Team ID | None in stage A, because no version has a signature of Lucidio's team. In stage B, Lucidio gives its Team ID outside the download page: in the security design, in the contract and in the onboarding mail. |
| Minimum macOS | 13.0 |
| Architectures | Apple silicon (`arm64`) only. The app does not run on a Mac with an Intel processor. |
| Version | `CFBundleShortVersionString` and `CFBundleVersion` of the app, for example `0.2.0`. |

## What the package installs

| Path | Package identifier | Owner | Group | Mode |
|---|---|---|---|---|
| `/Applications/Lucidio.app`, and each folder and file in it | `ai.lucidio.app.pkg.app` | `root` | `wheel` | No write for the group or the others |
| `/Library/Application Support/Lucidio` | `ai.lucidio.app.pkg.policy-folder` | `root` | `wheel` | `755` |

- The package installs nothing else.
- The package never puts, changes or deletes the policy file `/Library/Application Support/Lucidio/policy.json`. Put the policy file in the folder with MDM. The [policy file](policy-file.md) document tells you how to write it.
- When the folder `/Library/Application Support/Lucidio` is already there, the `postinstall` script gives it the owner, the group and the mode of the table again. It keeps the files in the folder, and an access control list (see [Limits](#limits)). When the path is a symbolic link or not a folder, the script changes nothing, and the install fails.
- The package does not change the data folder of each person, `~/Library/Application Support/Lucidio/`. This folder has the sign-in and the lines that the app did not send yet.
- The package replaces the app in `/Applications`, also when the installed version is later. It replaces only an app with the bundle ID `ai.lucidio.app`. It does not change a copy of the app in another folder, for example in Downloads.

## Check a version

In stage A, a version has no signature of Lucidio's team. Thus it does not pass steps 2 to 4, and you cannot check that it is genuine. No customer gets a version of stage A.

In stage B, do these steps before you install a version:

1. Run `shasum -a 256 Lucidio-<version>.pkg`. The SHA-256 must be the same as on the download page. This step finds a broken download. It does not find a false version, because a person who can change the download page can change the page and the file together.
2. Run `pkgutil --check-signature Lucidio-<version>.pkg`. The signature must be valid and trusted. The chain of certificates must go from "Developer ID Installer", with Lucidio's name and Team ID, to Apple's root certificate.
3. Compare the Team ID of step 2 with the Team ID that Lucidio gave you outside the download page. They must be the same. This is the main check. The download page also shows the Team ID, but a person who can change the page can also change that Team ID.
4. Run `spctl --assess --type install -vv Lucidio-<version>.pkg`. The output must say `accepted` and `Notarized Developer ID`.

You can also run `gh release verify-asset <tag> Lucidio-<version>.pkg -R <owner>/<repository>` with the GitHub CLI. It checks that the file is the file of that release on GitHub. It is not a signature of Lucidio.

After the install, check the app on the laptop, in this order:

1. `codesign --verify --deep --strict --verbose=2 /Applications/Lucidio.app` must say `valid on disk` and `satisfies its Designated Requirement`. This command checks that no file of the app changed after the signature.
2. `spctl --assess -vv /Applications/Lucidio.app` must say `accepted` and `source=Notarized Developer ID`. This command checks that Apple notarized the app.
3. `codesign -dv /Applications/Lucidio.app` writes `TeamIdentifier=` and the Team ID. It must be the same Team ID. This command only shows the data in the signature. It does not check the signature, and it does not check that Apple issued the certificate. A changed app, or an app with a certificate that someone made with Lucidio's Team ID in it, also shows Lucidio's Team ID. Thus the Team ID counts only when steps 1 and 2 passed. The command writes to the error output, so a script must read both outputs.
4. `defaults read /Applications/Lucidio.app/Contents/Info.plist CFBundleShortVersionString` gives the version of the app.

Lucidio adds an example of the correct output of each command with the first signed version.

An inventory script of your MDM can check the app on each laptop with one command. Put Lucidio's Team ID in `TEAM_ID`. Get it from a source that is not the download page (see [Check a version](#check-a-version)):

```sh
TEAM_ID=EXAMPLE123
if codesign --verify --deep --strict \
  -R="anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] and certificate leaf[field.1.2.840.113635.100.6.1.13] and certificate leaf[subject.OU] = \"$TEAM_ID\"" \
  /Applications/Lucidio.app 2>/dev/null; then
  echo "Lucidio $(defaults read /Applications/Lucidio.app/Contents/Info.plist CFBundleShortVersionString)"
else
  echo "not valid"
fi
```

The command checks that no file of the app changed after the signature. It also checks the requirement after `-R`:

- The chain of certificates goes to Apple's root certificate (`anchor apple generic`).
- The certificate above the app's certificate is Apple's Developer ID certification authority (`field.1.2.840.113635.100.6.2.6`).
- The app's certificate is a Developer ID Application certificate (`field.1.2.840.113635.100.6.1.13`).
- The team in the app's certificate is Lucidio's team (`subject.OU`).

The command does not use Gatekeeper, so it also works when Gatekeeper is off. It does not check the notarization. Step 2 above checks it.

When the result is `not valid`, the app in `/Applications` is not Lucidio's app, a file of the app changed, or the app is not there. An app of stage A always gives `not valid`, because it has no Developer ID signature.

## Send the app with MDM

Lucidio did not test the package with an MDM yet. Lucidio will test it with your MDM and a test group of your company. Until then, these steps are general. The documents of the MDM tools that Lucidio read say:

- Jamf Pro: a policy can install the package, also with no signature. A PreStage package needs a trusted signature.
- Microsoft Intune: the line-of-business type needs the Developer ID Installer signature of stage B. The type "macOS app (PKG)" also accepts a package with no signature.
- Iru, the new name of Kandji: a custom app can be a package.
- Apple Business: the package needs a signature that the Mac can check, the download address, the SHA-256 and the bundle ID.

Intune installs an app "as managed" only from a package with one app in `/Applications`. The Lucidio package also has the policy folder. If you need a managed install, ask Lucidio for two packages: the app, and the policy folder.

### Prepare the app and policy together

Check the policy against the target build **before the first start on each laptop**, in either direction. The installer leaves `policy.json` in place. A running app can restart automatically during a version change. If the new process rejects the file, it sends nothing and keeps text locally even if that file specifies `records.text: false`. A failed reload in a running process instead leaves its last valid policy active.

Check field names and [product IDs](policy-file.md#product-ids-and-earlier-versions-of-the-app). The published internal release `v0.2.0` accepts `chatgpt`. The current source accepts `chatgpt-webapp` and `claude-webapp`. Both use policy format 1. A local package built from the current source can still have the version number `0.2.0`.

- If the policies are incompatible, quit the app and install the target package and matching policy before the app starts again.
- If a temporary pause in model checks is acceptable, first deploy a compatible policy with `"rules": []`. Keep the text setting, buffer limit, OTEL address and headers. Confirm that the app uses this policy before changing the package. Restore the appropriate model rules as soon as the target build is in place.

### Deploy a signed version

1. Get the package from the download page, and do the steps of [Check a version](#check-a-version).
2. Add the package to your MDM. Your MDM can find the installed app with the bundle ID `ai.lucidio.app` and its version.
3. Deploy to a small test group first. [Prepare the app and policy together](#prepare-the-app-and-policy-together) on each laptop.
4. Start the target build with its final policy. Send a test prompt. Verify the decision, the expected rule if one applies, and the text setting. Check that OTEL receives new records and any buffered records from earlier runs. Use the body fields `formatVersion` and `product` to identify the line format. When run metadata is available, `service.version` identifies the app version that wrote the line. See [Records in OTEL](log-structure.md#records-in-otel).
5. Repeat the same steps for the other groups.

When a person installs the package, the installer asks the person to quit the app first. An MDM install can occur while the app runs. The app checks the installed version every 30 seconds. If the version number changes and stays changed on a second check 10 seconds later, the app closes its event log and restarts. Unsent drafts can be lost. A replacement with the same version number does not trigger a restart.

### Hold a version

The app never changes its own version. To keep a group at the version that it has, do not send a later package to the group. Each laptop of the group keeps its version until your MDM sends another package.

## Go back to an earlier version

Before you send the earlier package with MDM, [prepare the app and policy together](#prepare-the-app-and-policy-together). The package replaces the app. Each person's data folder and the policy folder stay in place.

- **The policy file.** Remove unsupported fields and use only product IDs that the earlier build accepts. For the internal `v0.2.0` release, change any ChatGPT rule back to `chatgpt` and remove any Claude rule. Verify the final policy after a full quit and restart. See [New fields and earlier versions of the app](policy-file.md#new-fields-and-earlier-versions-of-the-app).
- **The lines on the laptop.** The earlier version can send lines the later version left in the buffer. They keep their original format and product. With `records.text: false`, the sender removes text from outgoing copies. Existing text stays on disk until those lines leave the buffer. Check that records from both runs arrive. See [The files](log-structure.md#the-files).
- **The sign-in.** The release notes say when a version has a new major version of Electron. When you go back over such a version, the person can be signed out. Then the person signs in again.
- **An MDM that refuses a lower version.** Intune's line-of-business type updates only to a higher version. Jamf Pro has no option to install a lower version: remove the app first, then install the earlier package. For such an MDM, ask Lucidio for a revert release: the code of the earlier version, with a new, higher version.
- **The signature of an old package.** A Developer ID certificate is valid for one year. Apple's pages do not agree if a package with an expired certificate still installs. Thus, when Lucidio renews its certificate, it signs the packages of the last two versions again. Each package with a new signature goes in a new release on GitHub, with a new download address, a new size and a new SHA-256. The download page and the [list of versions](#the-list-of-versions) then give the new package. Use that package.

## Remove the app

The app has no uninstaller. Run these commands in the terminal, or in a script of your MDM. A script of your MDM runs as `root`, and does not need `sudo`:

```sh
sudo rm -rf /Applications/Lucidio.app
sudo pkgutil --forget ai.lucidio.app.pkg.app
sudo pkgutil --forget ai.lucidio.app.pkg.policy-folder
sudo rm -rf "/Library/Application Support/Lucidio"
```

- The last command also deletes the policy file.
- If the app runs when you delete it, it does not stop. It stops when the person quits it.
- The data folder of each person stays: `~/Library/Application Support/Lucidio/`. It has the sign-in and the lines that the app did not send yet. Delete it only when you do not need these lines.
- The preferences file of the app in the home folder of each person also stays: `~/Library/Preferences/ai.lucidio.app.plist`. macOS makes it when the app runs. You can delete it with the data folder.

## Pilot mode

In pilot mode, the person installs the app on the laptop, with admin rights. In stage A there is no pilot, because no customer gets a version of stage A.

1. Download the package from the download page, and do the steps of [Check a version](#check-a-version).
2. Open the package. If the app runs, the installer asks you to quit it. macOS asks for the name and the password of an admin account.
3. Check that the group's policy [matches the installed build](policy-file.md#product-ids-and-earlier-versions-of-the-app). Before opening the app, put the file in its folder with owner `root`, group `wheel` and mode `644`.

   ```sh
   sudo install -o root -g wheel -m 644 policy.json "/Library/Application Support/Lucidio/policy.json"
   ```

4. Open the app from `/Applications`, and sign in to the AI product.
5. In your log tool, check that the records of the laptop arrive, with the version of the app in `service.version`.

## Limits

- **Access control lists.** The package does not remove an access control list (ACL) from the policy folder. Only `root` can add one. A new install makes the folder with no ACL. To see the ACL of the folder, run `ls -led "/Library/Application Support/Lucidio"`. A `+` after the mode, for example `drwxr-xr-x+`, shows that the folder has an ACL. Each line that starts with a number and a colon, for example `0:`, is an entry of the ACL. To remove each entry, run `sudo chmod -N "/Library/Application Support/Lucidio"`.
- **An admin employee and `/Applications`.** The group `admin` can write to the folder `/Applications`. Thus a program that runs as an admin employee can rename `Lucidio.app`, and put another app at its path. In a test of stage A, macOS did not stop this. Such a program cannot change a file in the app without `sudo`, because the owner of each file is `root`. The other app has no signature of Lucidio's team. Thus the check of the Team ID in your MDM inventory finds it. Your log tool also gets no records from that laptop, or records with another version.
- **Stage A.** Apple does not notarize a version of stage A. In stage A, only the owner `root` protects the files of the app, and nothing protects its name.
- **The owner and the mode of the policy folder.** An account with `sudo` can change the owner or the mode of the policy folder. Then the app refuses the policy file, and keeps the lines on the laptop, until the next install of the package repairs the folder. To repair it before that, run these commands, or put them in a script of your MDM:

  ```sh
  sudo chown root:wheel "/Library/Application Support/Lucidio"
  sudo chmod 755 "/Library/Application Support/Lucidio"
  ```
- **Permissions of other programs.** A program with the permission "App Management" or "Full Disk Access" can change other apps. Do not give these permissions to terminals or AI agents with MDM.
- **`sudo`.** An admin employee can use `sudo`. Then the employee can change or remove the app and the policy file. Lucidio does not protect against an employee who attacks the app.
- **Intel.** The app runs only on Macs with Apple silicon.

## The list of versions

The planned Stage B download page uses `releases.json` to list signed versions. The private Stage A release has no such file. A script can read the list to find the newest version and its SHA-256. The file is one JSON object in UTF-8.

| Field | Type | Meaning |
|---|---|---|
| `formatVersion` | number | The version of the file format. Now `1`. |
| `versions` | array | Each signed version, from the newest to the oldest. It has one item or more. |
| `version` | string | The version of the app: three numbers with no zero in front, for example `"0.2.0"`. |
| `date` | string | The day when Lucidio published the version, for example `"2027-01-20"`. |
| `minimumMacOS` | string | The earliest version of macOS that the app runs on, for example `"13.0"`. |
| `architectures` | array | The architectures that the app supports. Now always `["arm64"]`. |
| `teamId` | string | The Team ID of the signatures: 10 capital letters or digits. Compare it with the Team ID that Lucidio gave you outside the download page. |
| `packageIdentifiers` | array | The identifiers of the component packages, for example for `pkgutil --forget`. |
| `changes` | array | The changes of the version, in plain text. It has one item or more. |
| `newPolicyFields` | array | The fields of the policy file that this version knows and the version before it does not know. Each name has the form of the [policy file](policy-file.md#fields) document, for example `"records.text"`. It can be empty. |
| `electronMajorVersionChanged` | boolean | `true` when this version has another major version of Electron than the version before it. |
| `package.fileName` | string | The file name of the package: `Lucidio-<version>.pkg`. |
| `package.url` | string | The download address of the package: `https://github.com/<owner>/<repository>/releases/download/<tag>/Lucidio-<version>.pkg`. It has no query. |
| `package.size` | number | The size of the package, in bytes. |
| `package.sha256` | string | The SHA-256 of the package: 64 hex digits in lower case, as `shasum -a 256` gives it. |

The fields from `version` to `package` are the fields of each item of `versions`. Each field is always present. A new field comes only with a new format version.

Each version is in the list one time, with one package. After a new signature, the item of the version gets the download address, the size and the SHA-256 of the new package. The tag of its release is new, for example `v0.2.0-resigned-20270210`.

The following example uses fictional Stage B data. The published internal release `v0.2.0` has no Developer ID signature or entry in this list.

```json
{
  "formatVersion": 1,
  "versions": [
    {
      "version": "0.2.0",
      "date": "2027-01-20",
      "minimumMacOS": "13.0",
      "architectures": ["arm64"],
      "teamId": "EXAMPLE123",
      "packageIdentifiers": ["ai.lucidio.app.pkg.app", "ai.lucidio.app.pkg.policy-folder"],
      "changes": ["The first signed version."],
      "newPolicyFields": [],
      "electronMajorVersionChanged": false,
      "package": {
        "fileName": "Lucidio-0.2.0.pkg",
        "url": "https://github.com/example-owner/lucidio-releases/releases/download/v0.2.0/Lucidio-0.2.0.pkg",
        "size": 120586240,
        "sha256": "8a5ce010730aecc95814083b07ea2317460bbd198b6005966751ed67b184a2c1"
      }
    }
  ]
}
```

## The exact definition

The JSON Schema `ReleaseList.json` defines each field of the list. Lucidio makes it from its contract, `release-list.tsp`. The schema cannot check some rules, so the release tool of Lucidio checks them when it writes the list:

- each version is in the list one time,
- the versions go from the newest to the oldest: each version is lower than the version before it,
- the file name of a package has the version of its item,
- the download address of a package ends with its file name.

If this document and the schema do not agree, the schema is correct.

# The Lucidio app for macOS: installer, signed versions and download page

Plan · 16 December 2026 · Version 11 · On 8 December 2026, the owner decided I8, I11 and I12, and accepted the recommendations of the other decisions. I8: no Apple account for now. I11: the source stays private, and a public GitHub repository gives the downloads. I12: no macOS workflow for now, and the tests run on the owner's Mac. Version 4 has the changes from the review of PR 43. They are in rules 4, 8, 9, 11, 16, 18 and 21, the dependency rules, the facts M9, M10, A18 and G3, and the new decision I17, which the owner accepted on the same day. Version 5 comes from the build of stage A (PR 44). Work item 4 found fact M11: with the hardened runtime, an app with an ad hoc signature does not start. The owner then decided I18 on 8 December 2026: stage A has no hardened runtime. This changes answer 3, the parts, rules 6 and 16, and the risks. The review of PR 44 changed answer 4 and rules 11 and 20. Version 6 comes from the end of work item 4. It adds the facts M12 to M14. It changes rule 9 (how the build sets the properties of the app component), rule 16 (the digest and the `._` entries), decision I18 and its risk (the tested `DYLD_INSERT_LIBRARIES` risk), and work item 7. Version 7 comes from work item 6. It changes rule 18 (the download address is the link of the file name), rule 21 (the stricter page check and the command), and work item 7 (the main copy of `releases.json`, and no address in a change note). Version 8 comes from work item 5, the install check on the owner's Mac on 9 December 2026 ([install-check-results.md](install-check-results.md)). It adds the facts M15 to M18 and A19, and the decision I19, which the owner decided on 9 December 2026: a `postinstall` script repairs the policy folder at each install. Work item 9 added the script, and did the install check again on the same day: the script repaired the folder (M19). It changes answer 4, rules 8, 9, 10 and 16, the list of facts that nobody verified, the risks, and the work (item 5 is done, and the new item 9). Version 9 comes from the [internal pre-MVP release](../internal-pre-mvp/internal-pre-mvp-release.md). On 9 December 2026, the owner changed decision I16 (R9 of that plan). Now the builds of stage A go to the named people of the owner's team, in this private repository. This changes "Two stages", answer 2, decision I16 and the risks of stage A. Version 10 adds rule 25. On a Mac, the menu bar of `bun run app` said "Electron", not "Lucidio". The owner asked for the name "Lucidio" in development on 16 December 2026 ("Yes, patch dev runs"). Now `bun run app` starts the app from a copy of Electron with the name "Lucidio". Version 10 also adds the facts M20 and A20, the class `DevelopmentApp`, the entry point `development-app-main.ts`, a change of `CommandRunner`, and work item 10. Version 11 changes rule 24 for the Mac switcher scenario of the [title bar plan](../multi-product/title-bar-agent-switcher.md#tb13-open-a-supported-mac-app) (pull request 105). The scenario brings two test windows to the front and needs an unlocked desktop. Each test removes the preferences and the Launch Services entry of its signed test app. The owner accepted the new words on 16 December 2026.

This plan is build item 1 of phase 1. See "Build order" and "Updates of the app" in the [product brief](../../../brief/product-brief.md#build-order), and section 5 of the [phase 1 checklist](../checklist.md#5-build-item-1-the-app-for-macos).

## Contents

- [Goal](#goal)
- [Scope](#scope)
- [Answers to the five questions](#answers-to-the-five-questions)
- [Facts](#facts)
- [Design](#design)
- [The changed contracts](#the-changed-contracts)
- [The four constraints](#the-four-constraints)
- [Scenarios](#scenarios)
- [Tests and CI](#tests-and-ci)
- [Work](#work)
- [Decisions for the owner](#decisions-for-the-owner)
- [Risks](#risks)
- [Sources](#sources)

## Goal

IT sends the Lucidio app to the laptops of a group with MDM. In pilot mode, a person with admin rights installs it. Then:

- The app is `/Applications/Lucidio.app`. When the owner has an Apple account, Lucidio signs it with its Apple Developer ID, and Apple notarizes it (stage B).
- The installer makes the policy folder `/Library/Application Support/Lucidio/` with the owner `root`. Thus the test "Policy file" can pass.
- IT and the person can check that a version is genuine before they install it.
- To go back, IT sends the previous version. The app keeps the sign-in, the policy and the records that it did not send.
- A download page gives the signed versions. It gets no customer data. The app never connects to it.
- The app has no update code.

## Scope

| Topic in the brief | This plan |
|---|---|
| "Phase 1: Local Only", row "Distribution" | All of it, for macOS. |
| "Phase 1: Local Only", row "Lucidio's cloud" | All of it: the download page. |
| "Updates of the app" | Signed versions, and no update code. IT does the other steps with MDM: a small group first, hold a version, go back. This plan gives IT the package and the steps. The MDM test with the customer's MDM waits for Phase 0 task 1. |
| Test "Bad update" | A manual scenario on the owner's Mac, with two versions of the package (I12). The part with the customer's MDM ("other laptops do not get it") waits for Phase 0 task 1. |
| Test "Policy file" | The installer makes the folder. A manual scenario on the owner's Mac (I12). |
| Risk "A false app version" | All of it. |
| Open decisions 1, 5 and 18 | Electron, macOS first, and the policy file in a system folder. |
| "Pilot mode" | The person opens the package and installs it, with admin rights. The person puts the policy file in its folder with `sudo`, as [`policy-file.md`](../../../spec/policy-file.md) says. |

### Two stages

The owner has no Apple account for now (decision I8). Thus the work has two stages:

- **Stage A, now.** The build makes the app with an ad hoc signature, and the package with no signature (A6). Each rule applies, except the Developer ID signature, the notarization and the check of the Team ID. The tests run on the owner's Mac (I12). No customer gets a version of stage A. Only the named people of the owner's team get the builds of stage A, in this private repository (I16). See the [internal pre-MVP release](../internal-pre-mvp/internal-pre-mvp-release.md). The brief asks for signed versions, and a person cannot check that a version of stage A is genuine.
- **Stage B, when the owner has an Apple account.** The Developer ID signature, the notarization, the release command and the first signed release (work item 7). See "What waits for the Apple account".

Not in this plan:

- Windows.
- Code that gets or installs a new version.
- The policy as an MDM configuration profile. Decision P3 of the [policy plan](../policy-and-otel/policy-file-and-otel-records.md#decisions-for-the-owner) keeps a JSON file until Phase 0 task 1.
- Lucidio's own signing key for the rule data of phase 2.
- A record in the log tool when a program starts the app with a debug switch. See "Risks".

## Answers to the five questions

### 1. Which installer format works with the common MDM tools, and what could Phase 0 task 1 change?

A flat installer package (`.pkg`), made with `productbuild`, signed with the Developer ID Installer identity, notarized and stapled (rule 9). Each MDM tool that we read accepts a package:

- Microsoft Intune: the line-of-business type takes a package with a Developer ID Installer signature, up to 2 GB. The type "macOS app (PKG)" takes a package up to 8 GB, also with no signature (A1).
- Jamf Pro: a policy takes a package, and the package needs no signature. A PreStage package needs a trusted signature (A2).
- Iru, the new name of Kandji: a custom app can be a package (A3).
- Apple Business, with its own MDM, and the MDM command `InstallEnterpriseApplication`: the package must have a signature that the Mac can check. Apple Business also needs the address, the SHA-256 and the bundle ID (A4).
- Mosyle lists packages, but we found no documents.

A disk image (`.dmg`) with only the app also works in Intune and Iru, but it cannot make the policy folder. Our package is about 120 MB, under each limit. No document that we read says that an MDM needs notarization. We notarize because a person in pilot mode opens the package from the browser, and Gatekeeper then checks it (A11).

Phase 0 task 1 can change these parts (see "What waits for Phase 0 tasks 1 and 11"):

- **A package with only the app.** Intune installs an app "as managed" only when the package has one app in `/Applications`. On macOS 11 to 13, Apple's `InstallAsManaged` needs a package with only one signed app (A1, A4). Our package also has the policy folder. If the customer needs a managed install, we make two packages: the app, and the folder.
- **A lower version.** Intune's line-of-business type updates only to a higher `CFBundleShortVersionString`. Jamf Pro has no option to go back, and says to remove the app first (A1, A2). Our package can replace a later version (rule 9). If the customer's MDM refuses a lower version, Lucidio makes a revert release: the code of the previous version with a new, higher version (rule 11).
- The policy as a configuration profile (P3), and how the MDM quits the app before an install (rule 8).
- Intel laptops (I2).
- How the MDM sends a version to a test group first, and holds it for the others.

### 2. How do the build and CI work before the owner has the Apple certificates, and where do the keys live after that?

Before the certificates (stage A), each step works except the Developer ID signature and the notarization:

- `bun run package:mac` makes the app and the package on a Mac. It signs the app ad hoc, and does not sign the package, because a package has no ad hoc signature (A6).
- The tests run on the owner's Mac, and need no identity (answer 3).
- No customer gets a version before the owner has the certificates. The release command refuses to run without them. The [internal pre-MVP release](../internal-pre-mvp/internal-pre-mvp-release.md) to the owner's team does not use the release command (I16).

After that, in stage B (decision I9):

- The private keys of the two Developer ID certificates (Application and Installer) are in the login keychain of the owner's Mac. One backup is an encrypted export on an offline medium, in a safe place.
- The credential of the notary service is an App Store Connect API key, in a `notarytool` keychain profile on the same Mac.
- Only the owner runs `bun run release:mac`, in the owner's own terminal. Agents never run it, and never see a key, a password or a one-time code.
- No release in CI in phase 1. On the GitHub Free, Pro and Team plans, an environment with a required reviewer works only in a public repository (G2), and the source repository is private.

### 3. How do the tests check the installer and the packaged app in CI without the keys?

Decision I12: no macOS workflow for now. The tests run on the owner's Mac, which has Apple silicon. At three levels:

- `bun run check`, as now, on Linux in CI and on the owner's Mac. It runs the unit and interface tests of the release classes. A fake command runner takes the place of the Apple tools. The page check reads the download page.
- `bun run test:macos`, only on a Mac. It makes the app and the package in a temporary folder, with no Apple account. It runs the release checks that need no Apple service. These checks look at the signature, the entitlements and the fuses. In stage A, the app has no hardened runtime (I18). They also look at `Info.plist`, the files of `app.asar`, the payload, the owners and the modes. Then it starts the app from the temporary folder, and runs the scenarios with the tag `@macos-app`. In these scenarios, the app stops before it opens a data folder. Thus the command uses no `sudo`, and does not touch the installed app or its data (rule 24). Agents can run it.
- The scenarios with the tag `@manual` install the package, or use the data folder of the account. The owner does them by hand on the owner's Mac, and types the `sudo` password (work item 5). A helper in `test/manual/` does each check that needs no `sudo`.

The packaged app accepts no debug port and no Node inspector (rules 3 and 4). Thus Playwright cannot drive it. The scenarios observe the app from outside: its exit code, its console, the files of the send buffer, and the test receiver.

Later, a macOS workflow can run the manual scenarios on a GitHub-hosted runner, with a stand-in of ChatGPT. That needs a new yes of the owner (I12). See "Later: the macOS workflow".

The checks that need Apple (notarization, stapling, Gatekeeper) come in stage B, in the release command on the owner's Mac (rule 16).

### 4. An admin employee can replace the app in /Applications without sudo. What does item 1 do about this, or which limit does it write down?

What item 1 does:

- The installer gives each file of the app the owner `root` and no write for the group or the others (rule 9). Thus a program that runs as the employee cannot change or delete a file in the app without `sudo`. It also cannot move the app to another folder, because that needs write access to the folder of the app itself, or delete it, because that needs the removal of each file in it (M8).
- In stage B, Apple notarizes the app. On macOS 13 and later, App Management stops a program of another team that tries to change a notarized app. This is mandatory access control, so it also applies to `root` (A12). The app does not set `NSUpdateSecurityPolicy`, so only Lucidio's team can update it.
- `macos-install.md` gives IT a check of the installed app, which an MDM inventory script can run on each laptop. `codesign --verify --deep --strict -R` checks that no file changed, and that the signature is a Developer ID signature from Apple with Lucidio's Team ID. `codesign -dv` alone does not check the signature, so the Team ID that it shows proves nothing.

What item 1 does not stop, and writes down as a limit:

- `/Applications` gives write access to the group `admin` (M1). In a test on the owner's Mac, an account could rename a folder of mode `555` in a folder that it can write to (M8). Work item 5 tried it on the owner's Mac on 9 December 2026 (M18). A program that ran as the admin employee, with no `sudo`, renamed `Lucidio.app` in `/Applications`, and put a false app at its path. macOS did not refuse it. The program could not change, add, rename or move a file in the app.
- In stage A, Apple does not notarize the app, and App Management did not stop the rename of the app (M18). Thus, in stage A, only the owner `root` protects the files of the app, and nothing protects its name. Work item 8 tries the rename again with the notarized app of stage B.
- A program with the App Management permission, or with Full Disk Access, can change other apps (A12). IT must not give these permissions to terminals or agents with MDM.
- An admin employee can also use `sudo`. The threat model of the brief does not protect against an employee who attacks the app.

The false app has no Lucidio signature. The check of the Team ID in the MDM inventory finds it: in item 5, it gave "not valid" for the false app (M18). The log tool also gets no records from that laptop, or records that do not agree with its version. Phase 1 has no service that runs as `root` and checks the app. That can come later.

### 5. Where does the download page run, and how does a person or IT check that a version is genuine?

Decision I11 (the owner, 8 December 2026): the source stays private. A public GitHub repository, or a gist if it fits, gives the download links.

A gist does not fit:

- A gist is a Git repository (H6). GitHub blocks a file over 100 MiB in a Git push (H1). The app in a ZIP file is about 115 MB (M6).
- A gist has no release files, no download count and no immutable releases.
- The Gist API cuts the content of a file over 1 MB (H6).

Thus the plan uses a public GitHub repository that has only the releases, for example `lucidio-releases`. It has no source code. Then:

- GitHub Releases keeps the packages. A file can be up to 2 GiB, and GitHub sets no limit on the bandwidth (H1). Turn on immutable releases, so that a release cannot change after GitHub publishes it (G3). Thus a package with a new signature goes in a new release (rule 11).
- GitHub Pages serves the HTML page and `releases.json` from the same repository (H2). Later, the page can have a domain of Lucidio, for example `download.lucidio.ai`.
- It costs nothing, needs no payment card, and needs no new tool.
- Lucidio gets no customer data. It sees only the number of downloads of each file (H1). GitHub keeps the IP addresses of the visitors of Pages for security, and Lucidio cannot see them (H2).

The other hosts that we read have a problem for the pilot (H3 to H5). Render serves 5 GB each month with no payment card, that is 25 to 40 downloads. Then it stops the services of the workspace. Cloudflare Pages accepts no file over 25 MiB, and R2 needs a payment card. Amazon S3 with CloudFront needs an AWS account with a payment card.

**What becomes public.** A public release makes the app public, and also its JavaScript: Electron keeps the code of the app in `app.asar`, and each person can open it. The tests, the plans, the documents and the history stay private. Before stage B, nothing goes to the public repository (decision I16).

In stage B, a person or IT checks a version with rule 20. In stage A, a version has no Apple signature, so a person can only compare the SHA-256. That does not show that a version is genuine. The main check is the Team ID in Apple's signature, which they compare with the Team ID that Lucidio gives outside the download page (rule 17). A person who can change the download page can change the page and the file together. Thus the SHA-256 on the page only finds a broken download. With immutable releases, `gh release verify-asset` also checks that the file is the file of the release on GitHub (G3). This is an extra check, not a Lucidio signature.

## Facts

Claude read these pages on 8 December 2026, through Context7 and a fetch tool. The Context7 server with the lowercase name refused its API key, and the server `Context7` worked. Context7 has no page for `@electron/packager`, so N1 comes from `npm view`. M3 to M7 are what we saw on the owner's Mac on the same day, with macOS 27.2.1. M8 comes from a research agent on the same Mac. M9 and M10 come from tests on the same Mac in the review of PR 43. M11 to M14 come from tests on the same Mac in work item 4. M15 to M18 come from the install check of work item 5 on the same Mac, on 9 December 2026, and M19 from the check again in work item 9. M20 comes from a check of the manager on the same Mac on 16 December 2026, for rule 25. We did not test the other facts on a Mac.

| # | Fact | Source |
|---|---|---|
| M1, M2 | `/Applications` has the group `admin` with write access, and the owner's account is in the group `admin`. `/Library/Application Support` has the owner `root` and the mode `755`. | M1 and M2 of the [policy plan](../policy-and-otel/policy-file-and-otel-records.md#facts), seen again on 8 December 2026 |
| M3 | `pkgbuild --analyze` of an app gives `BundleIsVersionChecked` true, `BundleHasStrictIdentifier` true and `BundleOverwriteAction` `upgrade`. It does not write `BundleIsRelocatable`. `man pkgbuild` says that this key is false by default only "for packages built with pkgbuild on macOS 27 and later". The CI images are macOS 26 or earlier (G1). Thus the component property list must set it. | `pkgbuild --analyze` on a test app. `man pkgbuild` |
| M4 | `man pkgbuild` says that `BundleIsVersionChecked` means "Don't install bundle if newer version on disk", and that `BundlePreviousNames` (macOS 27 and later) gives the earlier names of a renamed bundle. | `man pkgbuild` |
| M5 | `pkgbuild` of a root folder that has the empty folder `Lucidio`, with the install location `/Library/Application Support`, gives a payload with the owner `root`, the group `wheel` and the mode `755`, and the package says `overwrite-permissions="true"` and `auth="root"`. It also adds the entry `._Lucidio`, for the attribute `com.apple.provenance` of the folder. `xattr -c` does not remove that attribute. | `pkgbuild`, `pkgutil --payload-files`, `lsbom` |
| M6 | Electron 45.5.0 for `arm64` has `LSMinimumSystemVersion` 13.0. `Electron.app` is 253 MB on the disk and 115 MB in a ZIP file. It has `Squirrel.framework`. | `Info.plist` and `du` of `node_modules/electron/dist/Electron.app` |
| M7 | The Command Line Tools, with no Xcode, have `pkgbuild`, `productbuild`, `productsign`, `pkgutil`, `codesign`, `spctl`, `installer`, `xcrun notarytool` and `xcrun stapler`. | `which` and `xcrun --find` |
| M8 | An account renamed a folder of mode `555` that it owns, in a folder that it can write to. It could not move that folder to another folder, or delete it. `rename(2)` needs write access to the folder `..` of the moved item only when the item goes to another folder. We did not try this in `/Applications`, or with a folder that `root` owns. | A test in the scratch folder on the owner's Mac. `man 2 rename` |
| M9 | An ad hoc signature (`codesign --force --sign - --options runtime --timestamp`) gives `Signature=adhoc`, `TeamIdentifier=not set` and the flags `adhoc,runtime` in `codesign -dv`, and no timestamp. `codesign --verify --strict` accepts it. But such an app does not start (M11). | A test in the scratch folder on the owner's Mac |
| M10 | `pkgbuild` with an empty `--root` folder and `--install-location "/Library/Application Support/Lucidio"` gives a payload with one entry, `. 40755 0/0`, and no `._Lucidio`. The package says `overwrite-permissions="true"` and `auth="root"`. We did not install it. | A test in the scratch folder on the owner's Mac. `lsbom` |
| M11 | `Lucidio.app` with an ad hoc signature and the hardened runtime, from `@electron/osx-sign`: `codesign --verify --deep --strict` passes, and `codesign -dv` gives the flags `adhoc,runtime`. But the app does not start. dyld refuses the Electron Framework, with "mapping process and mapped file (non-platform) have different Team IDs", and the process ends with `SIGABRT` before the code of the app runs. The hardened runtime turns on library validation, which needs the same Team ID in the process and in the library. An ad hoc signature has no Team ID. A copy of Electron with an ad hoc signature and no hardened runtime starts. `codesign --verify` does not find this problem. Only a start finds it. | A test in a temporary folder on the owner's Mac, work item 4, 8 December 2026 |
| M12 | `pkgbuild --root` with the folder that has `Lucidio.app` gives the payload entry `.` the owner `root`, the group `wheel` and the mode `755`, and the package says `overwrite-permissions="true"`. But `/Applications` has `root`, `admin` and `775`. `pkgbuild --component Lucidio.app` gives the entry `.` the mode `0`, so it does not set an owner or a mode on `/Applications`. Its `PackageInfo` has `relocatable="false"`, an empty `<relocate/>`, `strict-identifier` and `upgrade-bundle` with the bundle ID, and `bundle-version` with the bundle ID (the version check). Only `--root` accepts a component property list. Each file and folder with an extended attribute gets an entry `._<name>` in the payload: 599 for `Lucidio.app`. Each has `com.apple.provenance`, and 228 also have the signature that osx-sign gives to a file that is not Mach-O (`com.apple.cs.*`). `codesign --verify --deep --strict` also passes on a copy with no `com.apple.cs.*` attribute. We did not install the package. | `pkgbuild`, `pkgutil --expand`, `lsbom` on the owner's Mac (macOS 27.2.1), work item 4 |
| M13 | `@electron/packager` with `asarIntegrityDigest: true` writes a digest of the `ElectronAsarIntegrity` entries of `Info.plist` into the Electron Framework (Electron 41 and later). Test: in a copy of the app, a changed `main.js` in `app.asar`, the new hash in `Info.plist`, and a new ad hoc signature (`codesign --verify --deep --strict` passes). With the digest, Electron stops at once with "Failed to get integrity for validatable asar archive", and the changed code does not run. With no digest, the changed code runs. A program that can write the app can also change the digest and sign again, so the digest does not stop it in stage A. | A test in a temporary folder on the owner's Mac, work item 4 |
| M14 | The stage A app (ad hoc, no hardened runtime) loads a library from `DYLD_INSERT_LIBRARIES`: the code of a test library ran in Lucidio, and then rule 4 stopped the app. On a small test program, the flag `restrict` (`codesign --options restrict`) and the hardened runtime each make dyld ignore the variable. But Electron with `restrict` does not start: dyld does not expand the `@rpath` path of the Electron Framework in a restricted process ("security policy does not allow @ path expansion"). | A test with a test library in a temporary folder on the owner's Mac, work item 4 |
| M15 | `sudo installer` of the package of stage A, on macOS 27.2.1: the app has the owner `root`, the group `wheel` and no write for the group or the others. It has no file with a name that starts with `._`. The installer puts each `._` entry of the payload (M12) back as an extended attribute: `com.apple.provenance` on 599 items, and `com.apple.cs.*` on 228. `/Applications` keeps `root`, `admin`, `775` and no ACL. The install log says "Parent bundle ai.lucidio.app will be atomically shoved", and `Installed "Lucidio" ()`, with no version, because the distribution file has no `<product>` element. The same package gives the same code hash each time. | Work item 5, [install-check-results.md](install-check-results.md) |
| M16 | `sudo installer` installs a new version while the app runs. It does not stop, and it does not ask: `must-close` has no effect on it. For about 3 seconds, the app is not at its path. The running app (rule 8) started the new version 28 seconds after the install, and 12 seconds after the install of a lower version. `installer` installs a lower version, and writes "Upgrading". | Work item 5 |
| M17 | An install does not set the owner and the mode of the folder `/Library/Application Support/Lucidio` when it is already there, although the component says `overwrite-permissions="true"`. A folder with the owner of the employee, the group `staff` and the mode `775` kept them. The install kept `policy.json` and an ACL entry of the folder. The new version then refused the policy file, kept the lines with no policy, and took the policy when the owner set `root`, `wheel` and `755` again. | Work item 5 |
| M18 | A program that runs as an admin employee, with no `sudo`, in an app that has no App Management and no Full Disk Access, on the app of stage A: open a file of the app for write (`EACCES`), change a mode (`EPERM`), make a file (`EACCES`), rename a file in the app (`EACCES`), move the app to another folder (`EACCES`): refused. Rename `/Applications/Lucidio.app`, and put a false app at its path: done. On the policy: 8 tries refused (`EACCES`, `EPERM`). | Work item 5 |
| M19 | The package of item 9, with the `postinstall` script of I19: on a folder of the employee with the mode `775`, the install set `root`, `wheel` and `755`, and kept `policy.json` and an ACL entry. The script wrote nothing, so `$3` gave the system volume. The log has `Executing script "postinstall"`, and `Set responsibility to pid …` with the app that started `sudo installer`. With the `product` element, the log has `Installed "Lucidio" (0.1.0)`. The new version started 27 and 36 seconds after the install. | Work item 9, [install-check-results.md](install-check-results.md#item-9-the-check-again) |
| M20 | The `Electron.app` of `node_modules` (Electron 45.5.0) has the name "Electron" in `CFBundleName` and `CFBundleDisplayName`. Its `en.lproj` has no `InfoPlist.strings`. Its signature is the ad hoc signature of the linker: `codesign -dv` gives `Info.plist=not bound` and `Sealed Resources=none`. `codesign --verify` gives the same error for it and for a copy with another `CFBundleName`: "code has no resources but signature indicates they must be present". Thus a change of these two keys does not change what the signature covers. An APFS clone of the bundle (`cp -c`) took 0.12 seconds. The built app, started from such a copy with the name "Lucidio", got the name "Lucidio" in LaunchServices (`lsappinfo`). It still read the development settings: it used `LUCIDIO_DATA_DIR` and the address of `LUCIDIO_PRODUCT_URL_CHATGPT_WEBAPP`. | Check of the manager for rule 25 |
| N1 | On 8 December 2026: `@electron/packager` 20.3.1 (ES modules, Node 22.12 or later). It depends on `@electron/osx-sign` ^2.2, `@electron/notarize` ^3.1, `@electron/universal` ^3.0.1, `@electron/asar` ^4 and `@electron/get` ^5. `@electron/fuses` 2.1.3 has no dependencies. `@electron/osx-sign` 2.7.2. `electron-builder` 26.18.0: its `app-builder-lib` uses the earlier `@electron/osx-sign` 1.3.3, `@electron/notarize` 2.5.0, `@electron/universal` 2.0.3, `@electron/asar` 3.4.1 and `@electron/fuses` ^1.8. Electron Forge 8.0.1. | `npm view` |
| C1 | Electron Forge `maker-pkg` has the options `install`, `scripts`, `identity` and `keychain`. It signs with `@electron/osx-sign` (`productbuild --component`). It has no option for a component property list. | [Forge `maker-pkg`](https://www.electronforge.io/config/makers/pkg) through Context7 |
| C2 | `electron-builder` for `pkg` has `scripts`, `installLocation`, `isRelocatable`, `overwriteAction`, `mustClose`, `identity` and others. Its source also has `isVersionChecked`, true by default (A5). | [electron-builder PKG](https://www.electron.build/pkg) through Context7 |
| H1 | GitHub Releases: each file must be under 2 GiB, with "no limit on the total size of a release, nor bandwidth usage". The owner sees only a `download_count` for each file. The traffic page shows no IP address. GitHub refuses a file over 100 MiB in a repository, unless Git LFS keeps it. | [About releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases). [Release assets API](https://docs.github.com/en/rest/releases/assets). [Traffic](https://docs.github.com/en/repositories/viewing-activity-and-data-for-your-repository/viewing-traffic-to-a-repository). [Large files](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github) |
| H2 | GitHub Pages: "the visitor's IP address is logged and stored for security purposes", by GitHub. A site can be up to 1 GB, with a soft limit of 100 GB each month. Pages must not be free hosting "to run your online business", an online shop or SaaS. | [About Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages). [Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits). [Terms for additional products](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features) |
| H3 | Render: a static site is free, but its traffic counts against the 5 GB each month of the Hobby workspace, then $0.15 for each GB. With no payment method, Render stops the services of the workspace until the next month. "Render does not emit logs for static sites." | [Static sites](https://render.com/docs/static-sites). [Pricing](https://render.com/pricing). [Outbound bandwidth](https://render.com/docs/outbound-bandwidth). [Logging](https://render.com/docs/logging) |
| H4 | Cloudflare Pages Free: 25 MiB for each file at most. R2: 10 GB-month free, and no charge for traffic out. `r2.dev` addresses are for "non-production traffic". R2 needs a subscription, and Cloudflare needs a payment method to buy a product. Logs with the client IP only when the owner makes a Logpush job. | [Pages limits](https://developers.cloudflare.com/pages/platform/limits/). [R2 pricing](https://developers.cloudflare.com/r2/pricing/). [Public buckets](https://developers.cloudflare.com/r2/buckets/public-buckets/). [Billing profile](https://developers.cloudflare.com/billing/get-started/create-billing-profile/). [HTTP requests dataset](https://developers.cloudflare.com/logs/logpush/logpush-job/datasets/zone/http_requests/) |
| H5 | Amazon S3 and CloudFront keep no access logs by default. The CloudFront flat-rate Free plan: $0 for 1 million requests and 100 GB each month, with no access logs. An AWS account asks for payment information. | [S3 access logs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/enable-server-access-logging.html). [CloudFront flat-rate plans](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/flat-rate-pricing-plan.html). [Create an account](https://docs.aws.amazon.com/accounts/latest/reference/manage-acct-creating.html) |
| H6 | GitHub Gist: "Every gist is a Git repository". The Gist API cuts the content of a file over 1 MB (2014). We found no page about the size limit of a gist file. | [Creating gists](https://docs.github.com/en/get-started/writing-on-github/editing-and-sharing-content-with-gists/creating-gists). [Gist API change](https://developer.github.com/changes/2014-05-06-gist-api-now-truncating-large-files) |
| G1 | GitHub Actions: a macOS runner costs $0.062 for each minute, and a Linux runner with 2 cores $0.006. The Free plan includes $12 each month, and Pro $18. With no payment method, "usage is blocked" when the account spends the included amount. The macOS images for `arm64` are `macos-15`, `macos-26` and `macos-latest` (macOS 26). The runners have `sudo` with no password. | [Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions). [Runner pricing](https://docs.github.com/en/billing/reference/actions-runner-pricing). [GitHub-hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners). [Runner images](https://github.com/actions/runner-images) |
| G2 | GitHub environments: on Free, only for public repositories. On Free, Pro and Team, a required reviewer works only in a public repository. Pro gives environment secrets and branch or tag limits in a private repository. | [Manage environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments). [Deployments and environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments) |
| G3 | Artifact attestations work in public repositories on each plan. A private repository needs GitHub Enterprise Cloud. Immutable releases (since 28 October 2025) give a claim that GitHub signs, for the tag, the commit and the files. `gh release verify-asset TAG FILE` checks a file. Nobody can change or delete the files of a published immutable release. Thus GitHub says to attach the files to a draft first. When somebody deletes a release, nobody can use its tag again. | [actions/attest](https://github.com/actions/attest). [Artifact attestations](https://docs.github.com/en/actions/concepts/security/artifact-attestations). [Immutable releases](https://blog.github.com/changelog/2025-10-28-immutable-releases-are-now-generally-available/). [Verify release integrity](https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/secure-your-dependencies/verify-release-integrity). [Immutable releases docs](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases) |
| S1 | OpenSSH 8.1 and later sign and verify a file: `ssh-keygen -Y sign` and `ssh-keygen -Y verify` with a file of allowed signers. macOS 27.2.1 has OpenSSH 10.5p1, and no `gpg` or `minisign`. | [ssh-keygen](https://man.openbsd.org/ssh-keygen). [OpenSSH 8.1](https://www.openssh.org/txt/release-8.1). `ssh -V` on the owner's Mac |
| A1 | Intune line-of-business type: "a component package or a package containing multiple packages", signed with Developer ID Installer, up to 2 GB. "Install as managed" works only for one app in `/Applications`. An update needs a higher `CFBundleShortVersionString`. The type "macOS app (PKG)": up to 8 GB, also with no signature or with scripts, and the admin can add scripts. A disk image can have only an app. | [Intune LOB apps for macOS](https://learn.microsoft.com/en-us/intune/intune-service/apps/lob-apps-macos) (12 November 2026). [macOS PKG apps](https://learn.microsoft.com/en-us/intune/intune-service/apps/macos-unmanaged-pkg). [macOS DMG apps](https://learn.microsoft.com/en-us/intune/intune-service/apps/lob-apps-macos-dmg) |
| A2 | Jamf Pro 11.34: a policy takes DMG, PKG and MPKG files. "Packages deployed via a Jamf Pro policy do not need to be signed." A PreStage package needs a trusted signature. "There is no option in Jamf Pro to downgrade versions of installed apps": remove the app, then install the earlier package. | [Package deployment](https://learn.jamf.com/r/en-US/jamf-pro-documentation-current/Package_Deployment). [Signing certificate](https://learn.jamf.com/r/en-US/technical-articles/Creating_a_Signing_Certificate_Using_Jamf_Pros_Built-in_CA_to_Use_for_Signing_Configuration_Profiles_and_Packages). [Downgrade](https://support.jamf.com/en/articles/11028786-downgrade-application-versions-on-computers-managed-by-jamf-pro) |
| A3 | Kandji has the name Iru since 22 October 2025. A custom app can be PKG, MPKG, ZIP, or DMG with only an app, up to 30 GB, with scripts. The page says nothing about signatures. | [Kandji is now Iru](https://iru.com/newsroom/kandji-now-iru). [Custom apps](https://docs.iru.com/en/endpoint/library/library-items-profiles/configure-the-custom-apps-library-item) |
| A4 | Apple's `InstallEnterpriseApplication` (macOS 10.13.6 and later) uses a manifest with a hash. "A package needs to be signed with a signature verifiable by the device." `InstallAsManaged` on macOS 11 to 13 "requires that the pkg only contains a single signed app". Apple Business replaced Apple Business Manager and Apple Business Essentials on 14 April 2026, with its own MDM. A package there needs an address, a SHA-256 and a bundle ID, and an installer signature of the Apple Developer Program. | [Install enterprise application](https://developer.apple.com/documentation/devicemanagement/install-enterprise-application-command). [Command data](https://developer.apple.com/documentation/devicemanagement/installenterpriseapplicationcommand/command-data.dictionary). [Deployment guide](https://support.apple.com/guide/deployment/dep873c25ac4/web). [Apple Business](https://www.apple.com/la/newsroom/2026/03/introducing-apple-business/). [Packages in Apple Business](https://support.apple.com/guide/business/axm20c32e0c6/web) |
| A5 | `BundleOverwriteAction`: "both upgrade and update do no version checking", and `upgrade` "atomically replaces any version on disk". `BundleIsVersionChecked` is a separate key. Reports of developers, not Apple: with the version check, the installer skips the app of an earlier package ("Skipping component … because the version … is already installed"), but its scripts run and its receipt changes. `electron-builder` sets `isVersionChecked` to true by default. | `man pkgbuild`. [Forum 725467](https://developer.apple.com/forums/thread/725467). [Forum 680897](https://developer.apple.com/forums/thread/680897). [pkgOptions.ts](https://raw.githubusercontent.com/electron-userland/electron-builder/master/packages/app-builder-lib/src/options/pkgOptions.ts) |
| A6 | `productsign` needs a certificate identity: a package has no ad hoc signature. `installer -allowUntrusted` accepts a package with a certificate that the Mac does not trust. | `man productsign`. `man installer` |
| A7 | Developer ID Application signs apps, and Developer ID Installer signs packages, up to five of each. Only the Account Holder can make them. A custom package cannot have a cloud-managed Installer signature. The first Developer ID intermediate certificate expires on 1 February 2027. From then, packages with a certificate from it "will no longer install". Notarized apps with a secure timestamp still work. The new (G2) certificates "are valid for one year and must be renewed annually". Two pages of Apple do not agree if a package with an expired certificate and a timestamp still installs. With a revoked certificate, the software "can no longer be installed nor launch". The program costs 99 USD each year. | [Create Developer ID certificates](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/). [Forum 847152](https://developer.apple.com/forums/thread/847152). [News, 1 October 2026](https://developer.apple.com/news?id=w4atic4c). [Replace certificates](https://developer.apple.com/help/account/certificates/replace-developer-id-certificates). [Certificates](https://developer.apple.com/support/certificates/). [Enrollment](https://developer.apple.com/help/account/membership/program-enrollment) |
| A8 | `notarytool` signs in with an App Store Connect API key, an Apple ID with an app-specific password, or a keychain profile that `store-credentials` makes. Only an Admin makes a team key. Apple names no role for `notarytool`. A forum user says that "Developer" works, and `@electron/notarize` asks for "App Manager". | `man notarytool`. [API keys](https://developer.apple.com/documentation/appstoreconnectapi/creating-api-keys-for-app-store-connect-api). [Forum 133063](https://developer.apple.com/forums/thread/133063). [@electron/notarize](https://cdn.jsdelivr.net/npm/@electron/notarize@3.1.1/README.md) |
| A9 | Notarization needs a Developer ID signature, the hardened runtime, a secure timestamp, and no `get-task-allow`. Apple advises at most 75 notarizations each day. `stapler` staples an app, a disk image or a signed flat package, but not a ZIP file. With a stapled ticket, Gatekeeper finds the ticket "even when a network connection isn't available". | [Notarizing](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution). [Notarization workflow](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow). `man stapler` |
| A10 | `@electron/osx-sign` turns on the hardened runtime by default. It gives `allow-jit` to the app and to the Renderer and GPU helpers. The Plugin helper also gets `allow-unsigned-executable-memory` and `disable-library-validation`. | [osx-sign entitlements](https://github.com/electron/osx-sign/tree/main/entitlements) |
| A11 | Gatekeeper checks a package when a person downloads and opens it. When that check passes, "Gatekeeper does no further checks on the content it installed" (Apple DTS). A blog that is not Apple (2019) says that `installer` and management tools do not set the quarantine, and that Gatekeeper does not check their packages. | [Gatekeeper](https://support.apple.com/guide/security/gatekeeper-and-runtime-protection-sec5599b66df/web). [Forum 706379](https://developer.apple.com/forums/thread/706379). [Notarization for Mac admins](https://scriptingosx.com/2019/10/notarization-for-macadmins/) |
| A12 | App Management (macOS 13 and later): Gatekeeper stops other apps from changing a notarized app. Apps of the same team can update it. `NSUpdateSecurityPolicy` can allow more. The MDM key `SystemPolicyAppBundles` can give a program the right to update or delete other apps. Apple DTS (18 September 2026): this is mandatory access control, and "all processes on the system, including those running as root" are subject to it. Reports that are not Apple: a person put back a changed copy of an app that the account owns, with `tar` (July 2026). Full Disk Access also gives App Management (2022). | [WWDC22 10096](https://developer.apple.com/videos/play/wwdc2022/10096/). [NSUpdateSecurityPolicy](https://developer.apple.com/documentation/bundleresources/information-property-list/nsupdatesecuritypolicy). [Privacy services](https://developer.apple.com/documentation/devicemanagement/privacypreferencespolicycontrol/services-data.dictionary). [Forum 678819](https://developer.apple.com/forums/thread/678819). [Mysk](https://mysk.blog/2026/07/23/macos-overwrite-app-executables/). [App Management](https://lapcatsoftware.com/articles/AppManagement.html) |
| A13 | From macOS 13, Gatekeeper checks the integrity of each notarized app, not only of apps with the quarantine. On Apple silicon, an ad hoc signature is enough to run, but it cannot pass Gatekeeper. | [WWDC22 10096](https://developer.apple.com/videos/play/wwdc2022/10096/). [Big Sur 11.0.1 notes](https://developer.apple.com/documentation/macos-release-notes/macos-big-sur-11_0_1-universal-apps-release-notes) |
| A14 | `pkgutil --check-signature` gives the validity, the trust and the chain of a package signature. `spctl -a -t install` runs the install check of Gatekeeper. `codesign --verify --deep --strict` does not check the policy of the system, and checks the notarization only with `--check-notarization`. `codesign -dv` gives `TeamIdentifier`. `stapler validate` needs the network. | `man pkgutil`, `man spctl`, `man codesign`, `man stapler` |
| A15 | The defaults of the fuses in Electron 45: `RunAsNode` on, `EnableCookieEncryption` off, `EnableNodeOptionsEnvironmentVariable` on, `EnableNodeCliInspectArguments` on, `EnableEmbeddedAsarIntegrityValidation` off, `OnlyLoadAppFromAsar` off, `LoadBrowserProcessSpecificV8Snapshot` off, `GrantFileProtocolExtraPrivileges` on, `WasmTrapHandlers` on. Set the fuses before the signature. Asar integrity works on macOS from Electron 16, needs `OnlyLoadAppFromAsar` and `ElectronAsarIntegrity` in `Info.plist`, and stops the app when the hash is wrong. | [Fuses](https://www.electronjs.org/docs/latest/tutorial/fuses). [fuses.json5 v45.6.2](https://raw.githubusercontent.com/electron/electron/v45.6.2/build/fuses/fuses.json5). [Asar integrity](https://www.electronjs.org/docs/latest/tutorial/asar-integrity) |
| A16 | Electron 45 came on 20 October 2026, with support until 27 April 2027. Electron recommends to turn off `RunAsNode` (2024). | [endoflife.date](https://endoflife.date/electron). [Electron statement](https://electronjs.org/blog/statement-run-as-node-cves) |
| A17 | `--remote-debugging-port` is a switch of Electron, and no fuse covers it. An Electron maintainer (2022): it "is not affected by fuses … can be filtered by the main app bundle". `app.commandLine.removeSwitch` exists. | [Command-line switches](https://www.electronjs.org/docs/latest/api/command-line-switches). [fuses issue 6](https://github.com/electron/fuses/issues/6). [CommandLine](https://www.electronjs.org/docs/latest/api/command-line) |
| A18 | `app.relaunch()` starts the new instance when the current instance ends, and does not quit the app. `app.exit()` ends the app at once, and does not send `before-quit` or `will-quit`. `app.quit()` sends `before-quit`, and a page can stop it with `beforeunload`. `app.releaseSingleInstanceLock()` releases the lock of `requestSingleInstanceLock()`. | [app](https://www.electronjs.org/docs/latest/api/app) through Context7 |
| A19 | Distribution XML: `require-scripts` "Indicates whether the distribution uses JavaScript code". It is not about the scripts of a component package. The element `product` has the attributes `id` and `version`, which "should be the same as" the bundle ID and the short version of the app. With `enable_anywhere` false, the product "cannot be installed at the root of a volume" that is not the system volume. The page does not give the arguments of a `postinstall` script. | [Distribution XML Reference](https://developer.apple.com/library/archive/documentation/DeveloperTools/Reference/DistributionDefinitionRef/Chapters/Distribution_XML_Ref.html) (2012) |
| A20 | `app.setName()` "overrides the name used internally by Electron; it does not affect the name that the OS uses". A renamed app for macOS has its own `Info.plist`, executable and helper names. | [app](https://www.electronjs.org/docs/latest/api/app) and [Application distribution](https://www.electronjs.org/docs/latest/tutorial/application-distribution), through Context7, on 16 December 2026 |

The research agents did not verify these: what an MDM install does with `must-close` (`sudo installer` ignores it, M16); if an MDM needs notarization; if App Management stops the rename of a notarized app (it does not stop it for the app of stage A, M18); if `spctl` and `pkgutil` work with no network; which arguments the installer gives to a `postinstall` script (item 9 showed only that `$3` gives the volume, M19); if `removeSwitch` or a check of the arguments stops the debug server; if LaunchServices still gives an argument `-psn_<digits>_<digits>` to an app that Finder starts; the documents of Mosyle and Omnissa.

## Design

### Parts

A new component `macos-release`, in `src/macos-release/`, makes the package and the download page. Since version 10, it also makes the copy of Electron that `bun run app` starts on a Mac (rule 25). It runs in Bun or Node on a Mac, not in Electron. The app does not import it, and it does not import the app.

| Class | Does | Wraps |
|---|---|---|
| `CommandRunner` | Runs a program with arguments, and gives the exit code and the output. The only class that starts a process. Since version 10, it can also start a program that shares the terminal, give it `SIGINT` and `SIGTERM`, and give how it ended (rule 25). | `node:child_process` |
| `StagedApp` | Copies only the files of the app to a new folder (rule 2). | `node:fs` |
| `AppPackager` | Makes `Lucidio.app` from the staged folder, with no signature. | `@electron/packager` (I1) |
| `AppFuses` | Sets the fuses (rule 3), and reads them back. | `@electron/fuses` (I1) |
| `CodeSigner` | Signs each binary of the app from the inside out, with the entitlements (rule 6). Ad hoc and with no hardened runtime in stage A (I18). With the hardened runtime in stage B. | `@electron/osx-sign` (I1) |
| `InstallerPackage` | Makes the two component packages and the product archive, and signs it in stage B (rule 9). | `pkgbuild`, `pkgutil`, `productbuild` through `CommandRunner` |
| `PolicyFolderScript` | Keeps the text of the `postinstall` script of the policy folder component, in POSIX `sh` (rule 9, decision I19). | — |
| `Notary` | Stage B. Sends the app and the package to the notary service, waits, and staples the ticket (rule 15). | `xcrun notarytool`, `xcrun stapler` through `CommandRunner` |
| `AsarArchive` | Lists the files in `app.asar`, and reads a file from it (rules 2 and 5). Bun and Node cannot read in `app.asar`. Only the `fs` of Electron can. | `@electron/asar` (I17) |
| `ReleaseChecks` | The checks of rule 16. Each check gives a result that a test can read. | `pkgutil`, `codesign`, `spctl`, `plutil`, `lsbom`, `AppFuses`, `AsarArchive` |
| `ReleaseList` | Reads and writes the list of versions (`releases.json`). | — |
| `DownloadPage` | Makes the HTML page from the release list (rules 18 to 21). | — |
| `DevelopmentApp` | Version 10. On a Mac, makes the copy of the `Electron.app` of `node_modules` with the name "Lucidio", and gives the program that starts the app. On another system, gives the Electron of `node_modules` (rule 25). | `node:fs`, `plutil` through `CommandRunner`, `InstalledElectron` |

Entry points: `package-main.ts` (`bun run package:mac`), `download-page-main.ts` (`bun run download-page`) and, since version 10, `development-app-main.ts` (`bun run app`). `release-main.ts` (`bun run release:mac`) is planned work of stage B (work item 7). It does not exist yet.

The app changes in three places: `LaunchSettings` (rules 4 and 7), `main.ts` (rules 4, 7 and 8) and a new `BundleWatch` class in `shell/` (rule 8).

### Rules

#### The app

1. **One app in one place.** The app is `/Applications/Lucidio.app`, with the bundle ID of decision I3. Its name in Finder, the Dock and the menu is "Lucidio". `CFBundleShortVersionString` and `CFBundleVersion` are the `version` of `package.json`, with three numbers, for example `0.2.0`. Each release has a version that no earlier release had. The app gives this version to the run files and to `service.version`, as now.

2. **Only the code of the app goes in.** The packaged app has `package.json` (only `name`, `version`, `type` and `main`), `dist/src/lucidio-app/`, the files of `dist/src/shared/` that the app imports, and `assets/icons/`. All of it is in `app.asar`. It has no tests, no fixtures, no `node_modules`, no test relay and no development tool. The production code imports only Electron and the modules of Node, so the app needs no package. The bundle icon is `assets/icons/lucidio.icns`. A release check lists the files in `app.asar`, and refuses a file that is not in this list.

3. **The fuses.** The fuses are switches in the Electron binary. The signature covers them, so another program cannot change them. Decision I4 sets them:

   | Fuse | Electron default (A15) | Value | Reason |
   |---|---|---|---|
   | `RunAsNode` | On | Off | With `ELECTRON_RUN_AS_NODE`, a program can run its own script in Lucidio's binary, with Lucidio's signature. Then the script can read the key of the cookies in the keychain. |
   | `EnableNodeOptionsEnvironmentVariable` | On | Off | `NODE_OPTIONS` can load a script into the app. |
   | `EnableNodeCliInspectArguments` | On | Off | `--inspect` opens a debugger on the main process. |
   | `EnableEmbeddedAsarIntegrityValidation` | Off | On | The app refuses an `app.asar` that does not have the hash in `Info.plist`. The signature covers `Info.plist`. |
   | `OnlyLoadAppFromAsar` | Off | On | The app loads its code only from `app.asar`, not from a folder `app/` next to it. |
   | `EnableCookieEncryption` | Off | On | The app encrypts the cookies of the sign-in on the disk, with a key in the keychain. Only Lucidio's signature reads the key with no prompt. |
   | `GrantFileProtocolExtraPrivileges` | On | Off | The app opens no `file:` page. |

   `LoadBrowserProcessSpecificV8Snapshot` (off) and `WasmTrapHandlers` (on) keep their defaults. `AppFuses` sets the fuses before the signature, as Electron says (A15). Asar integrity needs `OnlyLoadAppFromAsar`, and the hash `ElectronAsarIntegrity` in `Info.plist`.

   Cookie encryption is on in the first version that a customer gets, and never goes off. A version with it off cannot read the cookies, and the person must sign in again (rule 11). A release check reads the fuses of the built app.

4. **No command-line arguments.** A packaged app that gets an argument stops at once with exit code 1. The only exception is one argument of the exact form `-psn_<digits>_<digits>` (`/^-psn_\d+_\d+$/`), which LaunchServices can give when Finder starts an app. The app ignores that argument. A unit test of `LaunchSettings` checks it, and an argument that is almost the same, for example `-psn_0_12x`. It does not open a window or the data folder. It writes the reason to the console. Thus a program cannot start the app with a Chromium debug switch, for example `--remote-debugging-port`, or with `--js-flags`. Finder, the Dock and `open -a Lucidio` start an app with no argument. `app.relaunch()` gives no argument (rule 8). An app in development accepts arguments, as now. The scenario "The packaged app does not start with a debug switch" also checks that no program can connect to the port. No fuse covers `--remote-debugging-port`. An Electron maintainer says that the app can filter it (A17). If Chromium opens the port before `main.ts` runs, we write it as a limit (see "Risks").

5. **No update code.** The app does not use Electron's `autoUpdater`. It has no address that gives versions, and it never connects to the download page. Electron's `Squirrel.framework` stays in the bundle, because Electron needs it, but no code calls it. Checks: an ESLint rule refuses the import of `autoUpdater` from `electron` in `src/`. A release check searches `app.asar` for the host of the download page.

6. **The signature.** Each binary has the entitlements of this rule. In stage A, the signature is ad hoc (`codesign --sign -`), with no team and with no hardened runtime (decision I18). With the hardened runtime, macOS does not load the Electron Framework into an app with an ad hoc signature, because that signature has no Team ID (M11). In stage B, the signature is the Developer ID Application identity of Lucidio's team, with the hardened runtime and a secure timestamp. The entitlements are the fewest that let the scenarios pass. `@electron/osx-sign` gives `com.apple.security.cs.allow-jit` to the app and to its Renderer and GPU helpers. By default, it also gives `allow-unsigned-executable-memory` and `disable-library-validation` to the Plugin helper (A10). The app uses no plugin, so the Plugin helper gets only `allow-jit`. The app never has `com.apple.security.get-task-allow`, `com.apple.security.cs.disable-library-validation` or `com.apple.security.cs.allow-dyld-environment-variables`. These let another program put its code into the app. Then that code runs with Lucidio's signature and sees the conversations. A release check reads the entitlements of each binary, and refuses these three.

7. **Development is separate.** An app that is not packaged uses the data folder `~/Library/Application Support/Lucidio Development` by default, not `Lucidio` (decision I6). Thus `bun run app` on a laptop that has the installed app does not share the sign-in, the send buffer or the single-instance lock with it. Electron in development has no cookie encryption, so it cannot read the cookies of the installed app. This changes rule 16 of the [browser capture spike](../browser-capture/lucidio-app-browser-capture.md) and the README. `LUCIDIO_DATA_DIR` still sets another folder.

8. **A new version while the app runs.** IT can install a new version while the app runs. The running app then starts new helper processes from the new files, and they do not agree with it. Decision I7: the app starts the new version. The app loses a prompt that the person did not send yet. An interactive install asks the person to quit the app first (rule 9). `sudo installer` does not wait for the app. In item 5, the app started the new version 12 to 28 seconds after the install (M16).

   - **When.** `BundleWatch` reads `Contents/Info.plist` of its own bundle each 30 seconds, and compares the version on the disk with its own version. When they are different, it reads the file again 10 seconds later. It acts only when the second read gives the same new version. Thus it does not act in the middle of an install.
   - **Errors.** When the file is not there, or `BundleWatch` cannot read or parse it, it ignores that read and reads again 30 seconds later. It never stops or starts the app because of such an error. For example, an install is not complete, or IT removed the app (rule 12).
   - **The steps.** `main.ts` does these steps in order. First it waits for `capture.quit()`, which stops the tap, the policy file source and the sender, and closes the event log. Then it calls `app.releaseSingleInstanceLock()`, so that the new version gets the lock. Then it calls `app.relaunch({ args: [] })` and `app.exit(0)`. Electron starts the new version when this process ends (A18). `app.exit()` does not send `before-quit`, so `holdQuit()` does not run. The first step does its work. `app.exit()` also closes the page with no `beforeunload` prompt.
   - **Tests.** Unit tests of `BundleWatch` use a fake clock and a fake file: a new version, a version that changes again in the 10 seconds, a missing file and a file that it cannot parse. The last `@manual` scenario checks the steps with the installed app.

#### The installer

9. **One package with one script.** The installer is `Lucidio-<version>.pkg`. `productbuild --distribution` makes it. In stage B, it signs it with the Developer ID Installer identity, the notary service notarizes it, and the release command staples the ticket to it (rule 15). In stage A, the package has no signature (A6). It has two component packages. Only the policy folder component has a script, `postinstall` (decision I19). The app component has no script:

   - **The app.** The identifier is `<bundle ID>.pkg.app`. The install location is `/Applications`. The owner of each file is `root` and the group is `wheel`, with no write for the group or the others. `pkgbuild --component` makes this component, so the payload does not set an owner or a mode on `/Applications` (M12). `pkgbuild` sets three of the properties below itself. `InstallerPackage` sets the fourth: it opens the component with `pkgutil --expand`, removes the version check from its `PackageInfo`, and closes it with `pkgutil --flatten`. The release check reads each property in the `PackageInfo`. On macOS 26 or earlier, `pkgbuild` maybe makes the bundle relocatable (M3). Then the release check fails, and `InstallerPackage` must also change `<relocate>`. The component has these properties:

     | Key | Value | Reason |
     |---|---|---|
     | `BundleIsRelocatable` | `false` | The installer puts the app only in `/Applications`. With `true`, it replaces a copy with the same bundle ID in another folder, for example in Downloads. |
     | `BundleIsVersionChecked` | `false` | With `true`, the installer does not replace a later version (M4). Then IT cannot go back. |
     | `BundleHasStrictIdentifier` | `true` | The installer replaces only a bundle with the same bundle ID. |
     | `BundleOverwriteAction` | `upgrade` | The installer replaces the bundle, and removes the files that the new version does not have. |

   - **The policy folder.** The identifier is `<bundle ID>.pkg.policy-folder`. `pkgbuild` gets an empty `--root` folder with the mode `755`, and the install location `/Library/Application Support/Lucidio`. Thus the payload has one entry, the folder itself, with the owner `root`, the group `wheel` and the mode `755`, and no `._Lucidio` (M10). The package says `overwrite-permissions="true"` (M5, M10). Item 5 found that the installer does not set this owner and mode on a folder that is already there with another owner or mode (M17). It keeps the files in it. Then the app refuses the policy file, and keeps the lines with no policy, until IT repairs the folder. Thus the component has a `postinstall` script (decision I19). Item 9 showed that it repairs the folder (M19). The installer runs it as `root` after it installs the component. The script:

     - finds the folder from `$3`, the volume of the install: `volume="$3"`, then `"${volume%/}/Library/Application Support/Lucidio"`. The distribution file permits only the system volume (A19), so `$3` is `/`. The `sh` of macOS (bash 3.2) does not apply `set -u` to `${3%/}`, so the script copies `$3` first, and stops when the installer gives no volume.
     - stops with exit code 1 and changes nothing when the path is a symbolic link or not a folder. Then the install fails, and IT sees it.
     - sets the owner first, and then the mode: `/usr/sbin/chown -h root:wheel` and `/bin/chmod -h 755`, with no `-R`. Thus the earlier owner cannot change the mode after the script.
     - does not touch `policy.json`, another file, or an access control list (rule 10).
     - uses only `/bin/sh`, with `set -eu`, and the full path of each program.

     `PolicyFolderScript` keeps the text of the script. `InstallerPackage` writes it to the scripts folder of `pkgbuild` with the mode `755`. The release check compares the script in the package with this text. `pkgbuild` writes `<postinstall file="./postinstall" timeout="600"/>` in the `PackageInfo` (macOS 27.2). It also puts the extended attributes of the script in the file `._postinstall` of the scripts. The installer runs only `preinstall` and `postinstall`. The installer never puts, changes or deletes `policy.json`.

   - **The distribution file.** Only the system volume (`enable_localSystem`), not a home folder. No choices (`customize="never"`). No JavaScript (`require-scripts="false"`: this attribute is about the JavaScript of the distribution file, not about the script of a component, A19). The element `product` with the bundle ID and the version, so that the install log shows the version (M15). The architectures of decision I2 and the minimum macOS of decision I15. `must-close` with the bundle ID: an interactive install asks the person to quit the app. The documents that we read do not say what an MDM install does with `must-close`. `sudo installer` ignores it (M16). Rule 8 is for that case.

   The `postinstall` script is the only code of ours that runs as `root`. It is short, so the security team of the customer can read it in the package (`macos-install.md` tells how). Item 5 showed that the payload cannot repair the folder (M17). Thus the owner decided I19 on 9 December 2026: the script in POSIX `sh`, an exception to "Write all code in TypeScript".

10. **Access control lists.** The installer does not remove an access control list (ACL) from the policy folder. Only `root` can add one (M2 of the policy plan). The installer scenario checks that a new install has none. Item 5 confirmed it: after an install, the folder kept an ACL entry (M17). `macos-install.md` writes this limit.

11. **Going back.** IT sends the package of the previous version. The installer replaces the app (rule 9). The data folder of each person and the policy folder stay. Going back works only when the previous version can read what the later version left:

    - **The send buffer.** The previous version sends the lines of the later version as they are. The names of the files keep their form. A run file can get new fields, and the app ignores the fields that it does not know (it already does). The log structure ("The files") gets this rule.
    - **The policy file.** The app refuses a policy file with a field that it does not know ([`policy-file.md`](../../../spec/policy-file.md)). Thus IT uses a new field only when each laptop of the group has a version that knows it. Before IT goes back, IT removes the fields that the previous version does not know. The release notes of each version name its new policy fields.
    - **The sign-in.** Chromium keeps the cookies in a database. A Chromium that is earlier than the database can refuse it. Then the person must sign in again. The release notes say when the Electron major version changes. Before each release, the owner runs the check "Bad update" with the previous release and the new one (rule 15).
    - **The signature of the old package.** A Developer ID certificate is valid for one year (A7). Apple's pages do not agree if a package with an expired certificate still installs. When the owner renews the Installer certificate, the owner signs and notarizes again the packages of the last two versions. The release command keeps the unsigned package of each version for this. A published immutable release cannot get a new file, and nobody can use the tag of a deleted release again (G3). Thus each package with a new signature goes in a new release with a new tag, for example `v0.2.0-resigned-20271015`. The entry of that version in `releases.json` then gets the new download address, the new size and the new SHA-256 (rule 18).

    Some MDM tools refuse a lower version (answer 1). For them, Lucidio makes a revert release: the release command builds the tag of the previous version with a new, higher version. The same conditions apply.

12. **Remove.** `macos-install.md` tells IT how to remove the app: delete the app, forget the two package receipts with `pkgutil --forget`, and delete the policy folder. The data folder of each person stays, unless IT deletes it. No uninstaller in phase 1.

#### Signed versions and keys (stage B)

13. **Who signs.** Only the owner runs `bun run release:mac`, in the owner's own terminal on the owner's Mac. Agents write and test the code, but never run this command, and never see a key, a password, an API key or a one-time code. The command reads the Team ID and the names of the two identities from a file in the repository. These values are public, not secrets.

14. **Where the keys are.** See answer 2 and decision I9. The owner makes the two Developer ID certificates and the API key in the Apple accounts, and puts them in the keychain. An agent gives the steps, but does not do them.

15. **The release steps.** The command does these steps in order, and stops at the first error:
    1. Check that the tree is clean, and that `HEAD` has the tag `v<version>`.
    2. `bun run check`.
    3. Build, stage (rule 2), package, set the fuses (rule 3), and sign the app (rule 6).
    4. Send the app to the notary service in a ZIP file, wait for "Accepted", and staple the ticket to the app (decision I14).
    5. Make the package (rule 9), keep a copy with no signature (rule 11), and sign it.
    6. Send the package to the notary service, wait for "Accepted", and staple the ticket to it.
    7. The release checks (rule 16), with the Apple checks.
    8. Write the SHA-256 and the new entry of `releases.json`, with the changes, the new policy fields, and if the Electron major version changed.

    The command has two other modes, with the same checks: a revert release, and a new signature for the package of an earlier version (rule 11).

    Then the owner installs the new version and the previous version on a test Mac (scenario "Bad update", by hand), and uploads the package and the page to the download host.

16. **The release checks.** `ReleaseChecks` runs in `bun run test:macos`, with no Apple service, and in the release command of stage B, with the Developer ID identities:

    | Check | In `test:macos` | In the release |
    |---|---|---|
    | `pkgutil --check-signature`: the identity and the Team ID of the package | No signature (stage A) | Developer ID Installer of Lucidio's team |
    | `codesign --verify --deep --strict` on the app | Yes | Yes |
    | The hardened runtime (`runtime` in the flags of `codesign -dv`) | No. Stage A has no hardened runtime (I18, M11). | Yes |
    | `codesign -dv`: the kind of signature | `Signature=adhoc` (M9) | Developer ID Application of Lucidio's team |
    | `codesign -dv`: the Team ID and the secure timestamp | No. An ad hoc signature has no team and no timestamp (M9). | Yes |
    | The entitlements of each binary (rule 6) | Yes | Yes |
    | The fuses (rule 3) | Yes | Yes |
    | `Info.plist`: the bundle ID, the versions, the minimum macOS, and the hash of `app.asar` | Yes | Yes |
    | The digest of the `app.asar` hash in the Electron Framework (M13) | Only in the interface test of `AppPackager` | Yes. Item 7 adds it to `ReleaseChecks`. |
    | The files of `app.asar` (rule 2), and no host of the download page in it (rule 5) | Yes | Yes |
    | The payload of each component: the files, the owners, the modes, and the component properties (rule 9) | Yes | Yes |
    | The scripts: only the `postinstall` of the policy folder component, with the mode `755` and the text of `PolicyFolderScript`. No script in the app component (rule 9, I19). | Yes | Yes |
    | `xcrun stapler validate` on the app and the package | No | Yes |
    | `spctl --assess` on the app and on the package (`--type install`): "Notarized Developer ID" | No | Yes |

    The entries `._<name>` in the payload of the app (M12) give a note, not a failure. The installer puts them back as extended attributes (M15). The file `._postinstall` in the scripts of the policy folder component also gives a note. The check needs the exact `<scripts>` element that `pkgbuild` writes on macOS 27.2. A `pkgbuild` on an earlier macOS can write another form, and then the check fails.

17. **Second signature.** None in phase 1 (decision I10). The Developer ID signature meets the rule of the brief, "Lucidio signs each version with a key that is not on the download page", when the person also checks the Team ID. The private key is in the owner's keychain, not on the download host. A person who changes the download page cannot sign a package with Lucidio's Team ID. Lucidio gives its Team ID outside the download page: in the security design, the contract and the onboarding mail. Lucidio's own signing key comes in phase 2, with the signed rule data. In stage A, no version has this signature, so no version goes to a customer.

#### The download page

18. **What it has.** One static HTML page, the file `releases.json` (decision I13), and the packages. For each version: the version, the date, the file name, the download address (as the link of the file name: the page shows no address as text, rule 21), the size, the SHA-256, the minimum macOS, the architectures, the Team ID, the package identifiers, the changes, the new policy fields, and if the Electron major version changed. The page also tells how to check a version (rule 20) and how to go back (rule 11). `releases.json` keeps the download address of each package. The page does not make the address from the version and the file name, because a package with a new signature is in another release (rule 11).

19. **What it does not do.** No cookie, no script, no form, no analytics, and no font, image or style from another host. The page loads nothing from another host. Its only links to another host are the links to the packages on GitHub Releases, which go to GitHub's file host. Each address is HTTPS. The page asks for nothing and keeps nothing. The host keeps its own logs (H2), and Lucidio does not see them. The app never connects to the page (rule 5).

20. **How a person or IT checks a version.** In stage B, before the install:
    1. `shasum -a 256 Lucidio-<version>.pkg` gives the same SHA-256 as the page. This finds a broken download. It does not find a false version, because one person can change the page and the file together.
    2. `pkgutil --check-signature Lucidio-<version>.pkg` says that the signature is valid and trusted, and gives the chain of certificates from "Developer ID Installer" with Lucidio's name and Team ID to Apple's root (A14). Item 7 writes the exact output of the first release into `macos-install.md`.
    3. The Team ID is the same as the Team ID from a source that is not the download page (rule 17).
    4. `spctl --assess --type install -vv Lucidio-<version>.pkg` says "accepted" and "Notarized Developer ID".

    After the install: `codesign --verify --deep --strict /Applications/Lucidio.app` passes, `spctl --assess -vv /Applications/Lucidio.app` says "accepted", and then `codesign -dv /Applications/Lucidio.app` gives the same Team ID. `codesign -dv` only shows the data in the signature and does not check it, so its Team ID counts only after the two checks. `macos-install.md` has these steps with an example of the correct output.

21. **The page generator.** `DownloadPage` makes the page from `releases.json`. A test of the page refuses `<script`, `<form`, `<iframe`, an attribute `on…`, and `http://`. It refuses each resource from another host: in `src`, in `<link`, in `<style>` and in `url(…)`. It accepts only one kind of link to another host: an `<a href>` link to a package in the GitHub Releases of the releases repository (rule 19). The address starts with `https://github.com/<owner>/<repository>/releases/download/`. It refuses each other absolute address. The check of work item 6 (`DownloadPageCheck`) reads the tags as a browser does, and refuses more: `<frame`, `<object`, `<embed`, `<svg`, `<math`, `<select`, `<noscript`, `http-equiv`, an absolute address in each attribute, and a character reference or a control character in the value of an attribute. All the links to the packages go to one repository, `lucidio-releases`. `bun run download-page <path of releases.json>` writes `index.html` and `releases.json` to the folder `download-page/`, which git ignores, only when the list and the page pass each check.

#### Tests on a macOS machine

22. **Each manual scenario starts from a clean machine state.** A packaged app ignores `LUCIDIO_DATA_DIR`, so it uses the data folder of the account. On the owner's Mac, the steps first move that data folder and the policy folder aside, and put them back at the end. Then they remove the app and the package receipts. The later workflow does the same on its runner.

23. **Only on a GitHub-hosted runner.** The steps that use `sudo`, change `/etc/hosts`, or trust a test certificate authority run only when `GITHUB_ACTIONS` is `true` and `RUNNER_ENVIRONMENT` is `github-hosted`. Else they stop with an error. Thus they never change the owner's Mac. They are for the later workflow (I12).

24. **The local tests keep the owner's installation and data separate.** `bun run test:macos` makes the package in a temporary folder. The packaged app stops before it opens a data folder. The [Mac switcher scenario](../multi-product/title-bar-agent-switcher.md#tb13-open-a-supported-mac-app) runs the development shell with a temporary profile, local sites and a signed test app. It needs an unlocked desktop. The tests use no `sudo`, install no package and leave the installed app, its data folder and the keychain alone. They delete their temporary folders at the end. Before a test deletes the folder of its signed test app, the test removes the preferences of that app and its Launch Services entry.

#### Development on a Mac

25. **The name "Lucidio" in development (version 10).** macOS takes the name of an app in the menu bar from the `Info.plist` of the bundle that runs. `app.setName("Lucidio")` does not change it (A20). `electron .` starts the `Electron.app` of `node_modules`, so the menu bar of `bun run app` said "Electron". Thus `bun run app` builds the code, and then starts the app with `development-app-main.ts`:
    - **On a Mac**, `DevelopmentApp` makes a copy of the `Electron.app` of `node_modules`, and the app starts from the copy. The copy is at `node_modules/.cache/lucidio-development/<Electron version>/Electron.app`. Git ignores it, and it goes when `node_modules` goes.
    - **Only the name changes.** In the copy, `CFBundleName` and `CFBundleDisplayName` are "Lucidio". The executable keeps the name `Electron`. Thus the app is still not packaged, and it still reads the development settings and arguments (rules 4 and 7). The bundle ID, the helpers, the fuses and the signature do not change (M20). The `Electron.app` of `node_modules` does not change. Thus the tests and `AppPackager` keep the original.
    - **A copy in its place is complete.** `DevelopmentApp` makes the copy only when the folder of that Electron version is not there. It makes the copy in a temporary folder next to that folder, sets the name, and then renames the temporary folder. Thus it never starts the app from a half-made copy, and it never deletes a copy that a running app uses. When another start made the same copy first, it deletes its own temporary folder and uses that copy. The copy is an APFS clone when the disk can do it. It writes one console line when it makes a copy. The copies of earlier Electron versions stay until `node_modules` goes. On APFS, they use almost no space.
    - **A failure stops the start.** When `DevelopmentApp` cannot make the copy, for example because `plutil` fails, `bun run app` writes the reason to the console and stops with exit code 1. It does not start the app with the name "Electron".
    - **On Linux and Windows**, `bun run app` starts the Electron of `node_modules` as before. `InstalledElectron` gives its path from `node_modules/electron/path.txt`.
    - **The terminal.** `development-app-main.ts` gives the path of the repository and then its own arguments to the app, as `electron .` did. The app writes to the same terminal. When `development-app-main.ts` gets `SIGINT` or `SIGTERM`, it gives the signal to the app. It ends when the app ends, with the exit code of the app. When a signal stopped the app, it ends with exit code 1, as `electron .` does.

## The changed contracts

| Contract | Change | Item |
|---|---|---|
| `docs/spec/macos-install.md` (new) | For IT: what the package installs (the paths, the owners, the modes, the bundle ID, the package identifiers, the Team ID, the minimum macOS, the architectures), how to check a version (rule 20), how to send it with MDM, how to hold a version, how to go back (rule 11), how to remove the app (rule 12), the pilot steps, and the limits (rule 10, answer 4). | 1 |
| `contracts/macos-release/release-list.tsp` (new, decision I13) | The form of `releases.json`. Each package has its own download address (rules 11 and 18). | 1 |
| `docs/spec/policy-file.md` | "Where the file is": the installer makes the folder. The pilot steps refer to `macos-install.md`. Going back: the fields that the previous version knows (rule 11). | 1 |
| `docs/spec/log-structure.md`, "The files" | A run file can get new fields. The app ignores the fields that it does not know. The names of the files keep their form (rule 11). | 1 |
| `LaunchSettings` and `README.md` | A packaged app refuses each argument (rule 4). The default data folder in development is `Lucidio Development` (rule 7). The commands `package:mac`, `release:mac`, `download-page` and `test:macos`. | 1 (README), 3 (code) |
| The package itself | The paths, the identifiers, the owners and the modes of rule 9. An interface test compares the table of `macos-install.md` with the payload of the package. | 4 |
| `docs/spec/macos-install.md`, "The package", "What the package installs", "Remove the app" and "Limits" | The `postinstall` script of the policy folder, and how to read it. The script repairs the policy folder at each install. The preferences file of the app in "Remove the app" (I19, M15, M17). | 9 |
| `test/acceptance/macos-app.feature` | The `@manual` scenario "An install repairs the owner and the mode of the policy folder" (I19). | 9 |
| `README.md`, "Run the Lucidio app", and `package.json` | On a Mac, `bun run app` starts the app from a copy of Electron with the name "Lucidio" (rule 25). Where the copy is, and that a failure of the copy stops the start with exit code 1. The script `app` runs `development-app-main.ts` in the place of `electron .`. | 10 |

## The four constraints

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | A new feature file with the scenarios in "Scenarios". The feature has the tag `@macos`, which the Linux check does not run. Each scenario also has `@macos-app` (automatic on a Mac) or `@manual` (by hand on the owner's Mac, item 5), and `@wip` until its work starts. The test receiver acts as the company's OTEL. The MDM test with the customer's MDM and the pilot install with a double-click are manual (item 8). | `test/acceptance/macos-app.feature`, written in item 1 | `bun run test:macos` on the owner's Mac runs `@macos-app`. The Linux check: `bun run test:acceptance`, which now excludes `@macos`. The `@manual` scenarios: the steps of item 5, with the result in this plan. |
| Observability | The records in the log tool are the signal, as in the policy plan. `service.version` shows the app version of each laptop. After IT sends a version to a test group, the log tool shows which laptops have it, and that the lines of the previous version arrive. The MDM inventory shows the version and the signature of the app on each laptop. The app writes a console error when it refuses to start (rules 4 and 8). No service objective: phase 1 has no Lucidio service. The download host gives only the number of downloads. | Rule 1. The section "Going back" of `macos-install.md` | Scenario "Bad update" checks `service.version` of the records in the test receiver. |
| Architecture | `macos-release/` is a new component. It does not import `lucidio-app/` or `test-relay/`, and they do not import it. Only the wrapper file of each packaging package imports it (I1, I17). Only `CommandRunner` imports `node:child_process`. The app's rule "production uses no development packages except Electron" changes: `src/macos-release/` can use the packaging packages, and no other development package. | New rules and one changed rule in [.dependency-cruiser.json](../../../../.dependency-cruiser.json): `macos-release-is-separate`; `macos-release-uses-only-its-dev-packages` (from `^src/macos-release/` to `npm-dev`, except the packages of I1 and I17); one rule for each packaging package, so that only its wrapper file imports it (`app-packager.ts`, `app-fuses.ts`, `code-signer.ts`, `asar-archive.ts`); `macos-release-runs-processes-only-in-command-runner`; and the changed `production-uses-no-dev-packages-except-electron` (`pathNot` `^src/macos-release/`). A new component map `src/macos-release/component.yaml`, and the root map lists it. An ESLint rule refuses `autoUpdater` (rule 5). All written in item 1. | `bun run boundaries` and `bun run lint`. Break each new or changed rule once with a temporary import, and see it fail. `bun run unused`. |
| Interface | The package is a new boundary to IT and MDM: `macos-install.md` gives it, and an interface test checks the package against it. `releases.json` is a new boundary with a TypeSpec contract (I13). The download page is HTML for people: the page check. The Apple tools are boundaries that Apple owns: no TypeSpec, but each wrapper class has interface tests. `LaunchSettings` changes (rules 4 and 7). | `docs/spec/macos-install.md`, `contracts/macos-release/release-list.tsp`, the changes in "The changed contracts" | `bun run contracts` also compiles `release-list.tsp`. Interface tests: each example of `macos-install.md` and `releases.json` against the schema; the payload of the package against `macos-install.md`; `CommandRunner` with a real program; `AppPackager`, `AppFuses`, `CodeSigner` and `AsarArchive` in `bun run test:macos`. Unit tests of `LaunchSettings`, `BundleWatch`, `InstallerPackage`, `ReleaseList` and `DownloadPage`. |

The four constraints of rule 25 (version 10):

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | The user of rule 25 is a developer. Thus, as for the development settings (ticket T02 of the [multi-product plan](../multi-product/multi-product-and-claude-web-app.md)), an acceptance test in `test/acceptance/` is the specification of the scenario in "Scenarios", and the feature file does not change. The test starts the entry point of `bun run app` after the build, with the test sites, a new data folder and the window in the background. It runs only on a Mac, and on another system it is skipped with a reason, as the `macOSOnly` tests are. The failure case (the copy fails, and the start stops with exit code 1) is a unit test. | `test/acceptance/development-app-name.test.ts`. It runs in Node and Bun, not in Electron, because `bun run app` runs its entry point in Node. | `bun run check` on the owner's Mac. On Linux, the test is skipped. |
| Observability | No production signal: rule 25 changes only development, and a packaged app does not use `development-app-main.ts`. For the developer, the signal is the name in the menu bar, the console line when a copy is made, and the console error with exit code 1 when the copy fails. | Rule 25 | The acceptance test reads the name from LaunchServices. |
| Architecture | The new files are in `src/macos-release/`. The rules that are there cover them: `macos-release-is-separate`, `app-and-test-relay-use-no-macos-release`, `macos-release-uses-only-its-dev-packages` and `macos-release-runs-processes-only-in-command-runner`. Thus `development-app-main.ts` and `DevelopmentApp` start the app only through `CommandRunner`. No rule is new or changed. `src/macos-release/component.yaml` lists the new entry point. | [.dependency-cruiser.json](../../../../.dependency-cruiser.json) (no change), `src/macos-release/component.yaml` | `bun run boundaries` and `bun run unused`. |
| Interface | No TypeSpec: no data goes across a boundary that the project owns. The command `bun run app` changes, and `README.md` gives it. `CommandRunner` gets a new operation. `InstalledElectron` gives the path of the Electron program. | `README.md`, "Run the Lucidio app" | An interface test of the new operation of `CommandRunner` with a real program: the exit code, the signal that it gives, and exit code 1 after a signal. An interface test of `DevelopmentApp` on a Mac, with the real `plutil` and a temporary folder. Unit tests of `DevelopmentApp` with fake commands, and of `InstalledElectron`. |

### What waits for Phase 0 tasks 1 and 11

The brief says that build item 1 needs Phase 0 tasks 1 and 11. Items 1 to 7 of this plan need no customer. Only these parts wait:

| Part | Waits for | Until then |
|---|---|---|
| The MDM of the customer: how it sends a package, and its rules for it | Task 1 | The package of rule 9, which Intune, Jamf Pro, Iru and Apple Business accept (answer 1). `macos-install.md` gives general steps. |
| A managed install that needs a package with only one app | Task 1 | One package with the app and the policy folder. `InstallerPackage` makes the two components anyway, so two packages are a small change. |
| An MDM that refuses a lower version | Task 1 | The package replaces a later version. The revert release (rule 11). |
| The policy as an MDM configuration profile (P3) | Task 1 | The JSON file. |
| How the MDM quits the app before an install | Task 1 | Rule 8. |
| Intel laptops (decision I2) | Task 1 | Apple silicon only. |
| "Other laptops do not get it", and hold a version | Task 1: a test group in the customer's MDM | Manual steps in `macos-install.md`. |
| The sign-in stays after going back, with the customer's sign-in method | Task 11 | The scenario with the cookie of the stand-in. |

### What waits for the Apple account (I8)

| Part | Until then (stage A) |
|---|---|
| The Developer ID signature of the app and of the package, and the notarization (rules 6, 9 and 15) | An ad hoc signature on the app. No signature on the package. |
| The genuine check with the Team ID (rules 17 and 20) | Only the SHA-256. No version goes to a customer. |
| The release command and the first signed release (work item 7) | `bun run package:mac` on the owner's Mac. |
| Intune's line-of-business type and Apple Business, which need an installer signature (A1, A4) | Jamf Pro policies and Intune's type "macOS app (PKG)" accept a package with no signature (A1, A2). |
| App Management for the app (answer 4) | The owner `root` of the files. |
| The checklist item "Signed versions", and the first pilot | — |

## Scenarios

Item 1 writes these into `test/acceptance/macos-app.feature`, with the tag `@wip` on each scenario.

```gherkin
@macos
Feature: The Lucidio app for macOS

  IT installs the Lucidio package on the laptops with MDM. In pilot mode,
  the person installs it with admin rights. The package puts the app in
  /Applications and makes the folder of the policy file. To go back, IT
  installs the previous version.

  These scenarios run only on a Mac. The macos-app tag marks a scenario
  that "bun run test:macos" runs. It starts the packaged app from a
  temporary folder, and the app stops before it opens a data folder. The
  manual tag marks a scenario that installs the package with sudo, as MDM
  does. The owner does it by hand on the owner's Mac, with ChatGPT and a
  test receiver that acts as the company's OTEL.

  The wip tag marks a scenario that has no code yet. CI does not run
  it. Remove the tag when you start to implement the scenario.

  @manual
  Scenario: The installer puts the app and the policy folder in place
    Given a Mac with no Lucidio app
    When IT installs the Lucidio package
    Then the app is in "/Applications/Lucidio.app"
    And only root can change the files of the app
    And the folder "/Library/Application Support/Lucidio" has the owner root and the mode 755
    And the folder has no policy file

  @manual
  Scenario: A new version keeps the policy file
    Given IT installed the Lucidio app
    And the policy file of the group is in its folder
    When IT installs a new version of the Lucidio package
    Then the policy file did not change, and has the same owner and mode

  @manual
  Scenario: An install repairs the owner and the mode of the policy folder
    Given IT installed the Lucidio app
    And the policy file of the group is in its folder
    And an account with sudo gave the policy folder another owner and the mode 775
    When IT installs a new version of the Lucidio package
    Then the folder "/Library/Application Support/Lucidio" has the owner root and the mode 755
    And the policy file did not change, and has the same owner and mode

  @manual
  Scenario: A program that runs as the employee cannot change the policy
    Given IT installed the Lucidio app
    And the policy file of the group is in its folder
    When a program that runs as the employee tries to change, replace or remove the policy file
    And it tries to replace the policy folder
    Then each change fails
    And the app uses the policy of the group

  @manual
  Scenario: Going back to the previous version keeps the sign-in, the policy and the lines
    Given version 2 of the app runs with the policy of the group
    And the person is signed in
    And the app cannot reach the company's OTEL, so it keeps the lines of version 2
    When IT installs version 1 again
    And the person opens the app
    Then the person is still signed in
    And the app uses the same policy
    When the app can reach the company's OTEL again
    Then OTEL gets each line of version 2, with the version 2
    And OTEL gets each line of version 1, with the version 1

  @manual
  Scenario: The installed app does not use the development settings
    Given IT installed the Lucidio app
    And the environment has a development setting for each LUCIDIO variable
    When the employee opens the app
    Then the app opens ChatGPT at "https://chatgpt.com"
    And the app captures the prompts in its own data folder
    When the employee opens the title menu
    Then Web lists "ChatGPT" and "Claude" with a check beside "ChatGPT"
    When the employee selects "Claude" under Web in the title menu
    Then the app opens Claude at "https://claude.ai"

  @macos-app
  Scenario: The packaged app does not start with a debug switch
    Given the packaged Lucidio app
    When a program starts the app with "--remote-debugging-port=9222"
    Then the app stops with an error before it opens a window
    And no program can connect to port 9222

  @macos-app
  Scenario: The packaged app does not run a script as Node
    Given the packaged Lucidio app
    When a program starts the app with ELECTRON_RUN_AS_NODE and a script
    Then the script does not run

  @manual
  Scenario: The app starts the new version after IT installs it
    Given version 1 of the app runs
    When IT installs version 2
    Then version 1 closes its event log
    And version 2 starts with the same data folder
    And version 2 does not stop because another app holds the data folder
```

The last scenario is for rule 8 (decision I7).

Rule 25 (version 10) has this scenario for a developer. It is not in the feature file: an acceptance test is its specification (see "The four constraints").

```gherkin
  Scenario: The app in development has the name Lucidio on a Mac
    Given a developer on a Mac built the Lucidio app
    When the developer starts it with "bun run app"
    Then macOS gives the app the name "Lucidio"
    And the app reads the development settings
    And the Electron app of node_modules keeps the name "Electron"
```

The test "Bad update" of the brief also says "Other laptops do not get it". That is a property of the customer's MDM. Item 8 checks it by hand after Phase 0 task 1.

## Tests and CI

| Level | Subject | How it runs |
|---|---|---|
| Acceptance | The two scenarios with `@macos-app` | `bun run test:macos` on the owner's Mac. |
| Acceptance, by hand | The seven scenarios with `@manual` (item 9 adds the seventh, I19) | On the owner's Mac (item 5), with the helper `test/manual/macos-install-check.ts`. |
| Interface | `CommandRunner` | In Node and Bun, with a real program, on Linux and macOS. |
| Interface | `AppPackager`, `AppFuses`, `CodeSigner`, `AsarArchive`, `InstallerPackage` and `ReleaseChecks` with the real tools | `bun run test:macos`. |
| Interface | `macos-install.md` and the payload of the package | `bun run test:macos`. |
| Interface | `releases.json` and the examples of `macos-install.md` against the schema | In Node and Bun. |
| Unit | `StagedApp`, `InstallerPackage` (the change of the `PackageInfo` and the distribution file), `ReleaseChecks` (each check with the output of a fake command runner), `ReleaseList`, `DownloadPage` and the page check, `LaunchSettings`, `BundleWatch` | In Node and Bun. |
| Acceptance | Rule 25: the app in development has the name "Lucidio" on a Mac | `bun run check` on a Mac. Skipped on Linux. |
| Interface | Rule 25: the new operation of `CommandRunner` | In Node and Bun, with a real program, on Linux and macOS. |
| Interface | Rule 25: `DevelopmentApp` with the real `plutil` | `bun run check` on a Mac, in a temporary folder. Skipped on Linux. |
| Unit | Rule 25: `DevelopmentApp` with fake commands (the copy is there, the copy is not there, another start made it first, `plutil` fails, not a Mac), `InstalledElectron` (the path of the program) | In Node and Bun. |

The fixtures go to `test/fixtures/`: the outputs of the Apple tools for the fake command runner, and two policy files.

`bun run check` does not run `bun run test:macos`, because that command makes an app of about 250 MB each time. The manager runs it after each item that changes `src/macos-release/` or `src/lucidio-app/shell/`, and before each release. The Linux workflows do not change, except that `test:acceptance` excludes `@macos`.

### Later: the macOS workflow (I12)

Decision I12 keeps this as a placeholder. It needs a new yes of the owner, because it costs money (G1). The workflow `.github/workflows/macos-package.yml` then runs the `@manual` scenarios on a GitHub-hosted runner (rules 22 and 23):

1. Install the packages, build, and make version 1 and version 2 of the package with a test identity in a temporary keychain. The test identity is the same for both versions, so the key of the cookies stays readable.
2. Run the release checks.
3. Map `chatgpt.com` to `127.0.0.1` in `/etc/hosts`, and trust a test certificate authority for this run. A stand-in of ChatGPT, from the test site, serves `https://chatgpt.com`, and its page sends the prompts.
4. Install the packages with `sudo installer -allowUntrusted` (A6), and run the scenarios.
5. Keep the packages and the logs of the run as artifacts for 7 days. They have no secret: the test identity is new for each run.

A run takes about 15 minutes, which costs about $0.93 (G1).

## Work

Do one scenario at a time, with red, green and refactor. The manager reviews the change after each item. `bun run check` must pass after each item.

| # | Work | Scenarios | Can run with |
|---|---|---|---|
| 0 | The owner decides. Done on 8 December 2026: the owner decided I8, I11 and I12, and accepted the recommendations of the other decisions, also I17. | — | — |
| 1 | Write the feature file, `macos-install.md`, the release list contract, the dependency rules, the component maps, the ESLint rule, the changes of `policy-file.md` and the log structure, and the README. Change `test:acceptance` to exclude `@macos`. No new package. | None | — |
| 2 | Package the app with no Apple signature: add the packages of I1 and I17, `StagedApp`, `AppPackager`, `AppFuses`, `AsarArchive`, and `bun run package:mac`. The manager runs it on the owner's Mac, with no key and no `sudo`. | None. Release checks: rules 2, 3 and 5. | Item 3 |
| 3 | The app rules: no arguments (rule 4), the data folder in development (rule 7), and `BundleWatch` (rule 8, decision I7). Unit tests. | None yet. They run in items 4 and 5. | Item 2 |
| 4 | Sign the app ad hoc, and make the package with no signature: `CommandRunner`, `CodeSigner`, `InstallerPackage`, `ReleaseChecks`, and `bun run test:macos`. No `sudo`. | The packaged app does not start with a debug switch. Then: it does not run a script as Node. | — |
| 5 | The manual install check on the owner's Mac. Write the steps in `install-check.md` next to this plan, and the helper `test/manual/macos-install-check.ts`, which uses no `sudo`. The owner types the `sudo` password for each install. The steps move the data folder and the policy folder aside first (rule 22). A program that runs as the employee (an admin, with no `sudo`) tries to change a file in `/Applications/Lucidio.app`, and to rename the app and put another app at its path (answer 4). Then install over a policy folder that has another owner or mode. Check that the installer sets `root`, `wheel` and `755`, and keeps `policy.json` (rule 9). Check that `/Applications` keeps `root`, `admin` and `775`, and what the installer does with the `._` entries of the payload (M12). Write the result in this plan. **Done on 9 December 2026** ([install-check-results.md](install-check-results.md)). Rule 9 failed for the policy folder (M17). The rename of the app works in stage A (M18). The packages did not have P12. | The six `@manual` scenarios | — |
| 6 | The download page: `ReleaseList`, `DownloadPage`, the page check, `bun run download-page`. Agents test the page on the owner's Mac. Before stage B, nothing goes to the public repository (decision I16). The owner makes that repository for the first signed release, and turns on Pages and immutable releases (I11). | None. The page check. | Item 5 |
| 7 | Stage B, when the owner has an Apple account (I8): the Developer ID signature, `Notary`, the Apple checks and `bun run release:mac`. Turn on `CodeSigner.hardenedRuntime`. Then its release check runs. Add the release check of the digest (M13). Test with the hardened runtime that a helper with no `allow-jit` can run V8. Ask the owner if the app needs the microphone or the camera in ChatGPT. With the hardened runtime, each needs an entitlement that rule 6 does not give. Decide where the main copy of `releases.json` is kept. When the release command adds a version, it refuses a change note with an address, because the page check refuses such a note. Agents write and test it with a fake command runner. The owner runs the first signed release on the owner's Mac. | None | — |
| 8 | Manual checks of stage B. The owner checks the steps of rule 20 on the first signed release. The owner installs it with a double-click on a second Mac, from the download page, with the quarantine of the browser. Step 5 of `install-check.md` (`try-app`) again with the notarized app: does App Management stop the rename of the app (answer 4, M18)? After Phase 0 task 1: the MDM test with a test group of the customer (send, hold, go back, other laptops do not get it). Update the checklist. | — | — |
| 9 | **Done on 9 December 2026** ([results](install-check-results.md#item-9-the-check-again)). The script repaired the folder, `$3` gave the volume, the log showed the version, and the lines from before the policy went out with no text (M19). The fixes from item 5. The `postinstall` script of rule 9 (I19): `PolicyFolderScript`, `InstallerPackage` and the release check. A test in `bun run test:macos` runs the script on a temporary folder: it refuses a symbolic link and a path that is not a folder, and, with no `root`, it stops at the owner before it changes the mode. Add the `<product>` element with the version to the distribution file (M15). Add the preferences file `~/Library/Preferences/<bundle ID>.plist` to "Remove the app" in `macos-install.md`. Then do steps 1 to 12 of `install-check.md` again with packages from `main`. Steps 3 and 4 move the data folder aside and make the policy folder, and step 4 checks the `product` element and the script on a first install. In step 9, the install repairs the folder, so the app is never without a policy there. Thus add a step for P12 to `install-check.md` after step 4: open the app, sign in, and send one prompt with no policy file. The app keeps the line. After step 6 puts `policy.json` with `records.text` false, the app takes the policy at its next check (60 seconds by default), and sends the line. The Collector must get it with no text and with `textRemoved` true. Then quit the app before step 7. | "An install repairs the owner and the mode of the policy folder". Then the `@manual` scenarios again. | — |
| 10 | **Done on 16 December 2026.** `bun run check` and `bun run test:macos` passed. The manager started `bun run app` on the owner's Mac with a new data folder: the menu bar showed "Lucidio", "File", "Edit", "View" and "Window", and a `SIGTERM` to the command stopped the app with exit code 0. Version 10. The name "Lucidio" in development (rule 25): `DevelopmentApp`, the new operation of `CommandRunner`, the path of the program in `InstalledElectron`, `development-app-main.ts`, the script `app` in `package.json`, the entry in `src/macos-release/component.yaml`, and `README.md`. The manager then starts `bun run app` on the owner's Mac, and looks at the menu bar. | The scenario of rule 25 (an acceptance test) | — |
| Later | The macOS workflow (I12), if the owner says yes. | The `@manual` scenarios in CI | — |

## Decisions for the owner

On 8 December 2026, the owner decided I8, I11 and I12, and accepted each other recommendation. I9 and I14 apply when the owner has an Apple account (stage B). I17 comes from the review of PR 43, and the owner accepted it on 8 December 2026. I18 comes from work item 4, and the owner decided it on 8 December 2026. I19 comes from work item 5, and the owner decided it on 9 December 2026. The other options stay here as a record.

| # | Decision | Recommendation | Other options |
|---|---|---|---|
| I1 | Which tool makes the app and the package? | `@electron/packager` 20.3.1, `@electron/fuses` 2.1.3 and `@electron/osx-sign` 2.7.2, from the Electron project, and Apple's `pkgbuild` and `productbuild` (N1). These are three new development packages. `@electron/packager` already brings `@electron/osx-sign` with it. We write the distribution file ourselves, and set the component properties, so going back works (rule 9). (Version 6: `InstallerPackage` changes the `PackageInfo` of `pkgbuild --component`, not a component property list, M12.) Each package has a wrapper class with interface tests, as the coding principles say. | `electron-builder` 26.18.0: one package that does all of it, but with many dependencies and older versions of the Electron libraries (N1). It can turn off the version check (C2), but it makes the distribution file itself. Or Electron Forge 8 with `maker-pkg`: it has no option for the component property list (C1). |
| I2 | Which architectures? | Apple silicon (`arm64`) only, for the pilot. Add Intel (`x64`, or a universal app) if Phase 0 task 1 finds Intel laptops. A universal app is about two times as large (M6). | A universal app now. |
| I3 | Which bundle ID and package identifiers? | A reverse domain name that Lucidio owns. If Lucidio owns `lucidio.ai` (the brief uses `acme.mcp.lucidio.ai`): the bundle ID `ai.lucidio.app`, and the packages `ai.lucidio.app.pkg.app` and `ai.lucidio.app.pkg.policy-folder`. Do not change it after the first pilot: MDM rules, the keychain item of the cookies and the macOS permissions use it. | Another domain that Lucidio owns. |
| I4 | Which fuses? | The values of rule 3, with cookie encryption on from the first version. | Cookie encryption off. Then a program that runs as the employee can read the sign-in cookies from the disk. |
| I5 | Does a packaged app refuse each argument? | Yes (rule 4). | Refuse only a list of known debug switches. Chromium has many switches, and a list can miss one. |
| I6 | Does development use its own data folder? | Yes, `Lucidio Development` (rule 7). | No. Then a developer with the installed app must set `LUCIDIO_DATA_DIR` each time. |
| I7 | What does the app do when IT installs a new version while it runs? | It starts the new version (rule 8). | It shows a message and waits for the person. Or it only quits. Then it records nothing until the person opens it again. Or it does nothing. Then new helper processes can fail. |
| I8 | How does Lucidio join the Apple Developer Program? | **The owner, 8 December 2026: not now.** No Apple account. Stage A makes the app with an ad hoc signature and the package with no signature. When the owner joins, the recommendation stays: as an organization, so that the certificates show the company's legal name. This needs a D-U-N-S number. Use two-factor authentication with security keys on the Account Holder's Apple Account. Only the Account Holder can make Developer ID certificates (A7), so the owner is the Account Holder. The fee is 99 USD each year. The owner makes an App Store Connect team API key for `notarytool`, with the lowest role that works: try "Developer" first (A8). | As an individual. Then the certificates show the owner's personal name. |
| I9 | Where are the keys, and who runs the release? | Waits for I8. Then: answer 2: the owner's keychain, one offline backup, and only the owner runs the release. | A release job in CI, with the keys as secrets. A required reviewer works only in a public repository on our plans (G2). Without one, each account that can change a workflow can get the keys. |
| I10 | Is a second signature necessary? | No, not in phase 1 (rule 17). IT and MDM check Apple's signature already. A second signature needs its own key, its own backup and its own check steps. | A signature of Lucidio on `releases.json` with `ssh-keygen -Y sign`. macOS has OpenSSH, so IT needs no new tool on a Mac (S1). IT also needs the public key from a source that is not the download page, as for the Team ID. MDM tools do not check it. Or `minisign` or GPG, which macOS does not have (S1). Before stage B, an SSH signature is the only way to sign a public version (I16). |
| I11 | Where does the download page run? | **The owner, 8 December 2026:** the source stays private, and a public GitHub repository, or a gist if it fits, gives the download links. A gist does not fit (answer 5). Thus: a public GitHub repository with only the releases: GitHub Releases for the packages, with immutable releases, and GitHub Pages for the page. The owner chooses the name of the repository and of the account or organization. | Render, Cloudflare Pages with R2, or Amazon S3 with CloudFront (H3 to H5). Each needs a payment card for the packages, or stops after 25 to 40 downloads. A risk of GitHub: its terms say that Pages is not for an online business or SaaS (H2). A download page of releases is a common use, but if GitHub objects, move the page to one of these hosts. |
| I12 | Does the macOS workflow run, and when? | **The owner, 8 December 2026: a placeholder.** No macOS workflow for now. The tests run on the owner's Mac (answer 3). The design stays in "Later: the macOS workflow", and needs a new yes. My earlier recommendation: run it on demand, on each pull request that changes `src/macos-release/`, the workflow or the Electron version, and before each release. A run takes about 15 minutes, which costs about $0.93 at $0.062 for each minute (G1). | On each pull request that changes the app. On a plan with no payment method, GitHub blocks all workflows, also the Linux checks, when the account spends the included amount: $12 each month on Free, about 13 runs (G1). Or no macOS workflow: then only the owner's Mac checks the package, and the policy scenario cannot run, because it needs `sudo`. |
| I13 | Does `releases.json` get a TypeSpec contract? | Yes. IT can read it with a script, so it is a boundary. | No: only the HTML page. |
| I14 | Is the app notarized alone too, or only the package? | Waits for I8. Then: both. With the ticket stapled to the app, Gatekeeper can find the ticket with no network (A9). | Only the package. One submission less in each release. |
| I15 | Which macOS is the minimum? | The minimum of Electron 45, macOS 13 (M6), until Phase 0 task 1 tells the versions of the customer's laptops. | A later version, for example macOS 15. Then the tests need fewer versions. |
| I16 | What goes to the public repository before stage B? | **The owner, 9 December 2026:** nothing goes to a public place before stage B. This is R9 of the [internal pre-MVP release](../internal-pre-mvp/internal-pre-mvp-release.md). The builds of stage A go only to the named people of the owner's team, in the private place of R1 of that plan. Before this change, I16 said: "The builds of stage A stay on the owner's Mac." A version of stage A has no genuine check, and Gatekeeper blocks it after a download, so each person must go around Gatekeeper to open it. Note for each public release, also in stage B: anyone can read the app's JavaScript in `app.asar` (answer 5). | Publish the builds of stage A as pre-releases, with the steps to open them, and with an SSH signature (I10). Or make the JavaScript harder to read with the minifier of swc, which the project already has. That does not keep the code secret, and it makes the errors in the console harder to read. |
| I17 | How does `ReleaseChecks` read `app.asar`? | **The owner, 8 December 2026: yes.** `@electron/asar` 4.3.4 (MIT), from the Electron project, as a direct development package, with the wrapper class `AsarArchive`. `@electron/packager` already brings it, but `knip` and the dependency rules need it in `package.json`. Work item 2 adds it. | Our own reader of the ASAR header. No new package, but our own code for a format that Electron owns and can change. |
| I18 | Does the app of stage A have the hardened runtime? | **The owner, 8 December 2026: no.** Stage A signs the app ad hoc with no hardened runtime. Stage B turns it on with the Developer ID, and its release check requires it (rule 16). With the hardened runtime, an app with an ad hoc signature does not start (M11). The cost: until stage B, the app has no library validation. Thus a program that runs as the person can put its code into the app with `DYLD_INSERT_LIBRARIES` (M14). The flag `restrict` does not help, because Electron then does not start (M14). No customer gets stage A (I16). | Keep the hardened runtime and add `disable-library-validation` in stage A only. This tests more of stage B early, but it uses an entitlement that rule 6 forbids. Or wait for stage B. Then the two `@macos-app` scenarios wait until then. |
| I19 | How does an install set the owner and the mode of a policy folder that is already there (M17)? | **The owner, 9 December 2026: a `postinstall` script.** The script in POSIX `sh` in the component of the policy folder, the fallback of rule 9. It runs as `root`. It only sets the owner `root`, the group `wheel` and the mode `755` on `/Library/Application Support/Lucidio`, with no `-R`, and only when the path is a folder and not a symbolic link (rule 9). It does not touch `policy.json` or an ACL (rule 10). It is about 10 lines. A release check compares it with the text in the code, and a test runs it on a temporary folder. The cost: the package runs code of Lucidio as `root`. This is an exception to "Write all code in TypeScript". `require-scripts` stays `false`, because it is about JavaScript (A19). | No script. `macos-install.md` tells IT to run `chown` and `chmod` on the folder with MDM after each install. The app stays safe: it refuses the policy, and keeps the lines on the laptop. But a laptop can then send no records until IT repairs the folder. Or another payload: the install location `/Library/Application Support` with the folder `Lucidio` in it. That gives the entry `._Lucidio` (M5), and nobody tested if the installer then sets the owner. |

## Risks

| Risk | Action |
|---|---|
| An admin employee, or a rogue agent that runs as that employee, renames the app in `/Applications` and puts another app at its path (M1, M8). | Answer 4. Work item 5 found that App Management does not stop it in stage A (M18). `macos-install.md` writes the limit, and IT checks the Team ID of the app in the MDM inventory. Work item 8 tries it with the notarized app. |
| Apple's first Developer ID intermediate certificate expires on 1 February 2027. Then a package with a certificate from it no longer installs (A7). | Make the certificates from the new (G2) intermediate certificate. They are valid for one year, so renew them each year, and sign the last two packages again (rule 11). |
| Apple revokes Lucidio's certificate. Then the app does not install or start (A7). | Keep the Account Holder's account safe (I8). Write the steps for a new certificate in `macos-install.md`. |
| Electron 45 gets support only until 27 April 2027 (A16). Thus a version with a new Electron major version comes during the pilot, and going back across it can lose the sign-in (rule 11). | The release notes say when the Electron major version changes. The owner runs the check "Bad update" before each release. |
| The Plugin helper with only `allow-jit` fails in a page that needs a plugin (rule 6). | The scenarios use no plugin. If a page of ChatGPT needs one, the owner decides. |
| In stage A, Gatekeeper blocks the app or the package after a download from a browser. | No version of stage A goes to a customer (I16). The people of the owner's team use "Open Anyway" in Privacy & Security for each package. This is way B of the [internal pre-MVP release](../internal-pre-mvp/internal-pre-mvp-release.md). Work item 5 of that plan tested it. |
| With an ad hoc signature, each new version has a new code hash. Then macOS can ask for the keychain password when the new version reads the key of the cookies (rule 3). Not verified. | Items 5 and 9: macOS asked for the keychain password after the start of the second version. The owner typed it, and clicked "Always Allow". The person stayed signed in across the three versions. In stage B, the signature stays the same. |
| In stage A, the app has no hardened runtime (I18). A program that runs as the person can put its code into the app with `DYLD_INSERT_LIBRARIES`, and see the conversations (M14). | No customer gets stage A (I16). The named people of the owner's team get stage A. The notice of the [internal pre-MVP release](../internal-pre-mvp/internal-pre-mvp-release.md) tells them this limit. Stage B turns on the hardened runtime, and its release check requires it (rule 16). |
| In stage A, App Management does not stop the rename of the app (answer 4, M18). | Only the owner `root` protects the files in stage A. No customer gets stage A. The named people of the owner's team get stage A. The notice of the [internal pre-MVP release](../internal-pre-mvp/internal-pre-mvp-release.md) tells them this limit. |
| An account with `sudo` changes the owner or the mode of the policy folder. A new install does not repair it. Then the app refuses the policy, and sends no records, until IT repairs the folder (M17). | Decision I19: the `postinstall` script repairs the folder at each install (M19). Until the next install, `macos-install.md` tells IT the two commands. |
| The `postinstall` script runs as `root`. An error in it can change another folder, or make the install fail (I19). | The script has a fixed path under the volume of the install, no `-R`, `-h` on each command, and refuses a symbolic link. A wrong `$3` gives a path that is not a folder, so the script changes nothing, and the install fails. The release check compares the script with the code, and item 9 runs the install check again. |
| A public release makes the JavaScript of the app readable (answer 5). | Decision I16. |
| Chromium opens the debug port before `main.ts` stops the start (rule 4). | The scenario "The packaged app does not start with a debug switch" finds it. If the port opens, write it as a limit in `macos-install.md` and in this plan, and look for a fix in Electron. |
| A program starts the app with a debug switch, and the log tool gets no record of it. | Not in this plan. A new line type for app events needs a change of the line contract. Ask the owner after item 5. |
| Going back with a policy file that has a field of the later version. The previous version refuses the file, and keeps the lines with no policy. | Rule 11. `macos-install.md` and the release notes. |
| Cookie encryption asks for the keychain in the later workflow, and the scenario waits. | The test identity is the same for both versions of a run. |
| A person with the Account Holder's Apple Account makes a new Developer ID certificate with Lucidio's Team ID. | Two-factor authentication with security keys (I8). Apple can revoke a certificate. |
| The packaging packages run code on the build machine, with access to the keychain in the release. | Fixed versions. The release runs from a clean checkout of a tag. The packages come from the Electron project. |
| `pkgbuild` adds the file `._Lucidio` when the payload has the folder `Lucidio` in it (M5). | The build uses the empty root of M10, which has no such entry. A release check reads the payload, and the installer scenario checks that no other item comes into `/Library/Application Support`. |
| Phase 0 task 1 finds an MDM that needs another format, or a configuration profile. | Change rule 9 or P3 then. The package has no scripts, so it is easy to wrap. |

## Sources

- [Product brief](../../../brief/product-brief.md), version 15: "Phase 1: Local Only", "Updates of the app", "Build order", "Tests", "Pilot mode", "Risks" and "Open decisions".
- [Phase 1 checklist](../checklist.md), sections 5 and 7.
- [Policy plan](../policy-and-otel/policy-file-and-otel-records.md), version 3: "What waits for build item 1 and Phase 0 task 1", P3, M1, M2 and "Risks".
- [Browser capture spike](../browser-capture/lucidio-app-browser-capture.md), version 19: rules 15, 16 and 17.
- [New feature planning](../../../engineering-guidelines/new-feature-planning.md), [coding principles](../../../engineering-guidelines/coding-principles.md) and [Gherkin guide](../../../engineering-guidelines/gherkin-guide.md).
- The pages in "Facts".

# The owner's steps for an internal release

Only the owner does these steps. An agent can do the build and write the notes. An agent never sees a key of the log service, types a password, or sends a message to the team.

The plan: [the internal pre-MVP release](../docs/tracks/phase1/internal-pre-mvp/internal-pre-mvp-release.md), answer 7.

## Before the first release (one time)

1. **The legal check.** Do the legal check of the [Risks](../docs/tracks/phase1/internal-pre-mvp/internal-pre-mvp-release.md#risks) of the plan. You read the personal conversations of the team, and the team gives no written yes.
2. **Immutable releases.** In the settings of this repository, turn on immutable releases. Then check:

   ```bash
   gh api repos/tomer-mayara/lucidio/immutable-releases
   ```

   Expected: `"enabled":true`. Done on 9 December 2026.
3. **The log service.** Make the account, the dataset and a key for your own Mac (work item 2 of the plan). Do the live check of work item 3. Then put the address and the headers of the log service in [`policy-template.json`](policy-template.json), and the same JSON in part 5 of [`README.md`](README.md). Change `id`. `bun run check` fails if the two are not the same. Done on 9 December 2026: Axiom, with the address of work item 3.
4. **The Gatekeeper check.** Do work item 5 of the plan. Then put the exact text of each dialog in part 4 of `README.md`. Done on 9 December 2026: way B works, and part 4 has the dialogs.
5. **The notice.** In [`notice.md`](notice.md), put the name of the log service and the number of days that it keeps the records.
6. **The notice to each person.** Send the text of `notice.md` to each named person in a private message. Do this before you send the link.
7. **The collaborators.** Add the GitHub account of each person as a collaborator of this repository.
8. **The keys.** In the log service, make one key for each person. Each key can only add records. Send each key only to its person, in a private message.

## Each release

1. **The version.** A pull request changes `version` in `package.json`: `0.2.0` first, then `0.2.1`, `0.2.2` and up. After the merge, put the tag on that commit of `main`:

   ```bash
   git tag v<version> <commit>
   git push origin v<version>
   ```

2. **The commits.** Read the commits of `main` since the last release. Each collaborator can push to `main`. A commit that you did not make or approve is a stop.
3. **The build.** In a clean checkout of the tag, with the Node version of `.nvmrc`:

   ```bash
   bun run check
   bun run test:macos
   bun run package:mac
   shasum -a 256 macos-package/Lucidio-<version>.pkg
   ```

   Each check must pass. Keep the package and its SHA-256.
4. **Your own install.** Install the package with the guide, as a person of the team does. Make sure that your records arrive in the log service.
5. **The release.** Make the release as a draft, with the package. Then publish it. After you publish it, nobody can change its file.

   ```bash
   gh release create v<version> macos-package/Lucidio-<version>.pkg --verify-tag --draft --title "Lucidio <version>" --notes-file <the notes file>
   gh release edit v<version> --draft=false
   ```

   Do not delete a published release: nobody can use its tag again.
6. **The team message.** Send the message of the template below.
7. **The list of the releases.** Make sure that it has only the releases that you made.

## The notes of a release (template)

The notes have no SHA-256. Each collaborator can change the notes, so the SHA-256 goes only in your message.

```text
Lucidio <version>, <date>

A test version for the team only. Install it with the guide: release/README.md.
Use the SHA-256 in the owner's message. It is not in these notes.

Changes:
- <change>

Format version of the lines: 2. The versions up to 0.2.0 wrote format version 1.
In format version 2, each line of ChatGPT has the product "chatgpt-webapp", not "chatgpt".
A query that counts the lines of ChatGPT must accept "chatgpt" and "chatgpt-webapp".
A model rule of the policy file names "chatgpt-webapp". The app refuses a rule with "chatgpt".
See docs/spec/log-structure.md, "Changes from format version 1".

New fields in the policy file: <none, or the fields>
New Electron major version: <no, or the version>
```

## The team message (template)

```text
Lucidio <version> is ready: https://github.com/tomer-mayara/lucidio/releases/tag/v<version>
SHA-256 of Lucidio-<version>.pkg: <the SHA-256>
Install it with parts 3 and 4 of the guide (release/README.md). Then open the app, and allow the keychain prompt (part 9).
```

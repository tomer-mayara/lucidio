# Lucidio for the team: the install guide

This guide is for the people of the owner's team who use the Lucidio app before its first public version. Read all of it before you install.

This version of the app is a test version, only for the team. It has no Apple signature. Do not give the package or this guide to other people. Install only a version that the owner names in a message to you.

The packages are in the [releases of this repository](https://github.com/tomer-mayara/lucidio/releases).

## Contents

- [1. Before you install](#1-before-you-install)
- [2. What you need](#2-what-you-need)
- [3. Download the package and check it](#3-download-the-package-and-check-it)
- [4. Install the app](#4-install-the-app)
- [5. Write the policy file](#5-write-the-policy-file)
- [6. Open the app and sign in](#6-open-the-app-and-sign-in)
- [7. Check that the records arrive](#7-check-that-the-records-arrive)
- [8. Daily use](#8-daily-use)
- [9. Install a new version](#9-install-a-new-version)
- [10. Remove the app](#10-remove-the-app)
- [11. If a step fails](#11-if-a-step-fails)

## 1. Before you install

Read the [notice](notice.md). The owner also sends it to you in a private message before the link.

The most important points:

- The owner can read each prompt and each answer that you send in the Lucidio window.
- The app records only the Lucidio windows, and only while the app runs. For a conversation that the owner must not read, use ChatGPT or Claude in another browser.
- If you do not agree, do not install the app.

## 2. What you need

- A Mac with Apple silicon. Open the Apple menu > About This Mac. The line "Chip" must start with "Apple M". The app does not install on a Mac with an Intel processor.
- macOS 13 or later.
- An admin account on the Mac. The Installer and `sudo` need it.
- A GitHub account. Send its name to the owner. The owner adds it to this repository.
- A personal account for each AI product that you use in the app: ChatGPT, Claude, or both.
- Your key, from the owner, in a private message. Do not give it to other people.

## 3. Download the package and check it

1. Open the link in the owner's message. Sign in to GitHub.
2. In the release with the version of the owner's message, click `Lucidio-<version>.pkg`. The browser puts the file in Downloads.
3. Open the Terminal: Applications > Utilities > Terminal. Run this command. Put the version in place of `<version>`:

   ```bash
   shasum -a 256 ~/Downloads/Lucidio-<version>.pkg
   ```

4. Compare the result with the SHA-256 in the owner's message. They must be the same. Do not use a SHA-256 from a GitHub page: each person of the team can change these pages. If the two values are not the same, do not install. Tell the owner.

## 4. Install the app

The package has no Apple signature. Thus macOS blocks it the first time that you open it. These steps allow only this one package. Do not change other settings of your Mac.

1. If Lucidio runs, quit it: click its window, then push Command-Q.
2. In Finder, open Downloads, and double-click `Lucidio-<version>.pkg`. macOS shows "“Lucidio-<version>.pkg” Not Opened" and "Apple could not verify “Lucidio-<version>.pkg” is free of malware that may harm your Mac or compromise your privacy." Click "Done". Do not click "Move to Trash", and do not push Return: "Move to Trash" is the default button.
3. Open System Settings > Privacy & Security. Scroll down to "Security". Next to the message about `Lucidio-<version>.pkg`, click "Open Anyway". Do this not more than one hour after step 2.
4. macOS asks if you want to open the package. Click "Open". Then use Touch ID, or type the password of your Mac account.
5. The Installer opens. Click "Continue", then "Install". Use Touch ID, or type the name and the password of an admin account.
6. Expected: "The installation was successful." Click "Close".
7. The Installer asks if you want to move the package to the Trash. Click "Keep" or "Move to Trash". To install this version again later, download it again (part 3).

Do not do these things. They make your Mac less safe for all apps:

- Do not select "Anywhere" in Privacy & Security.
- Do not remove the quarantine of a file with `xattr`.
- Do not turn off System Integrity Protection.
- Do not give the Terminal "Full Disk Access" or "App Management".

## 5. Write the policy file

Do this before you open the app the first time. The policy file tells the app where to send its records.

1. In the Terminal, open a new file in the text editor `nano`:

   ```bash
   nano ~/Downloads/lucidio-policy.json
   ```

2. Copy this text, and paste it into `nano` with Command-V:

```json
{
  "formatVersion": 1,
  "id": "team-2026-12-09",
  "records": { "text": true },
  "otel": {
    "logsEndpoint": "https://us-east-1.aws.edge.axiom.co/v1/ingest/end-user-logs/logs",
    "headers": { "Authorization": "Bearer <your key>" }
  },
  "rules": []
}
```

3. Replace `<your key>` with the key in the owner's message. Keep `Bearer`, the space after it, and the quotes. Do not change the other lines.
4. Push Control-O, then Return, to save the file. Push Control-X to close `nano`.
5. Put the file in its place. When `sudo` asks, type the password of your Mac account. The Terminal shows no characters while you type.

   ```bash
   sudo install -o root -g wheel -m 644 ~/Downloads/lucidio-policy.json "/Library/Application Support/Lucidio/policy.json"
   ```

6. Check the file:

   ```bash
   ls -l "/Library/Application Support/Lucidio/policy.json"
   ```

   Expected: the line starts with `-rw-r--r--`, and it has `root` and `wheel`.
7. Delete the copy in Downloads. Then your key is only in the policy file.

   ```bash
   rm ~/Downloads/lucidio-policy.json
   ```

Do not use TextEdit for this file. TextEdit can change the quotes, and then the app cannot read the file.

## 6. Open the app and sign in

1. Open Lucidio from the Applications folder in Finder, or with Spotlight. Do not start it from the Terminal with an argument: then the app stops.
2. The window shows ChatGPT the first time. If you use ChatGPT, sign in to your personal ChatGPT account.
3. To use Claude, click "ChatGPT" in the title of the window. Under "Web", click "Claude". Then sign in to your personal Claude account in one of two ways:
   - **With Google.** Click "Continue with Google". The Google sign-in opens in a separate window of Lucidio. Sign in in that window. The window closes at the end of the sign-in. If Google asks for a passkey with Touch ID, read the paragraph about the passkey below.
   - **With a link in an email.** On the page of Claude in the Lucidio window, type the email address of your Claude account, and ask for the email. Claude sends you an email with a link. Open the link. It opens in your default browser and shows a code. Type the code in the Lucidio window.
4. Use ChatGPT and Claude in the Lucidio window when you want the app to record them.

Each AI product has its own sign-in in Lucidio. A sign-in in your other browsers does not sign you in to Lucidio. The app records nothing in the Google window.

**A passkey with Touch ID does not work in the Google window.** The app does not turn on the Touch ID passkeys of the Mac. In the Google window, select another second step of your Google account. Or sign in to Claude with the link in an email.

## 7. Check that the records arrive

1. In the Lucidio window, send the prompt "Hello".
2. Wait 2 minutes.
3. Run this command:

   ```bash
   ls ~/Library/Application\ Support/Lucidio/event-log/
   ```

   Expected: only files with a name that ends with `.run.json`. No file name ends with `.jsonl`. The app deletes a `.jsonl` file when the team sink accepts its lines.
4. Tell the owner that you sent "Hello". The owner checks that the team sink has your records.

If a `.jsonl` file stays for more than 5 minutes:

- Do step 6 of part 5 again.
- Make sure that the JSON and the key are correct. If necessary, do part 5 again.
- Tell the owner.

The app keeps the lines on your Mac, and sends them when the problem is gone. After the sink refuses a key, the app tries again only when the policy file changes or when the app starts again.

## 8. Daily use

- The app records only what you do in its windows, and only while it runs.
- To stop the records, quit the app with Command-Q.
- To change the AI product, click its name in the title of the window, and click the other product under "Web". Or push Command-1 for ChatGPT and Command-2 for Claude. A page that you opened stays open in its window until you close that window, and the app records it while the app runs.
- To change the product with one click, open the menu of the title, and click "Pin menu". The title then shows a button for each product. The pin is only for this window. A new window, and the next start of the app, use your last pin choice. To unpin, click the filled pin in the title, or click "Unpin menu" in the open menu.
- To open one more window, push Command-N. The app records each Lucidio window that shows ChatGPT or Claude. The windows of one product share its sign-in.
- For a conversation that the owner must not read, use ChatGPT or Claude in another browser.

## 9. Install a new version

1. The owner sends the link, the version and the SHA-256 of the new version.
2. Do parts 3 and 4 with the new package. macOS blocks each package that you download, also a version that you installed before. Thus you click "Open Anyway" each time.
3. Open the app. macOS asks for the password of your Mac account, to let Lucidio use "Lucidio Safe Storage" in your keychain. This occurs one time for each new version, because each test version has a new code signature. Type the password, and click "Always Allow". When you go back to a version that you used before, macOS can open the app with no prompt.
4. Make sure that you are still signed in to each AI product that you use. If the app asks you to sign in, sign in again.

The policy file stays. You do not do part 5 again.

**Go back to an earlier version.** Do parts 3 and 4 with the earlier package from the list of the releases. Use the SHA-256 that the owner sent for that version.

**A new key.** The owner sends you a new key. Do part 5 again with the new key. The app reads the new file in 60 seconds or less.

## 10. Remove the app

1. Quit the app with Command-Q.
2. Run these commands. When `sudo` asks, type the password of your Mac account:

   ```bash
   sudo rm -rf /Applications/Lucidio.app
   sudo pkgutil --forget ai.lucidio.app.pkg.app
   sudo pkgutil --forget ai.lucidio.app.pkg.policy-folder
   sudo rm -rf "/Library/Application Support/Lucidio"
   ```

3. Delete the data of the app in your home folder. This folder has the lines that the app did not send yet, and the ChatGPT and Claude sign-ins of the app.

   ```bash
   rm -rf ~/Library/Application\ Support/Lucidio
   rm -f ~/Library/Preferences/ai.lucidio.app.plist
   ```

4. Delete the keychain item of the app. If macOS asks, use Touch ID or type the password of your Mac account:

   ```bash
   security delete-generic-password -s "Lucidio Safe Storage"
   ```

   Expected: the last line is "password has been deleted." If the command says that the item "could not be found", the item is not there, and you can continue.
5. Tell the owner. The owner stops your key, and deletes your records in the team sink.

## 11. If a step fails

| Problem | What to do |
|---|---|
| "Open Anyway" is not there. | More than one hour went by after the double-click. Do part 4 again from step 2. |
| You clicked "Move to Trash", or pushed Return in the first dialog. | Download the package again (part 3). |
| The Installer refuses the package. | The Mac has an Intel processor, or a macOS before 13. Tell the owner. |
| The app does not open. | Write down the message, and tell the owner. |
| You clicked "Deny" in the keychain prompt. | If the app asks you to sign in, sign in again. |
| The Google sign-in asks for a passkey with Touch ID, and the passkey does not work. | Select another second step in the Google window, or sign in to Claude with the link in an email (part 6). |
| The Google sign-in of Claude fails, or its window does not close. | Close the Google window. Sign in to Claude with the link in an email (part 6). Tell the owner. |
| The records do not arrive. | See part 7. |

For each other problem, ask the owner. Do not send your key, or a screenshot that shows it.

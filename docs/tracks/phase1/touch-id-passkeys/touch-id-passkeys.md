# Touch ID passkeys in the Lucidio app

Stopped plan · Version 3 · 13 December 2026 · The owner asked for this plan on 13 December 2026. The worker of T26 wrote the first draft, and the manager checked it against its sources. On the same day, the owner accepted the recommendations of the decisions TP1 to TP5 (version 2). Then the owner did the first step of the check TV1, and gave a rule: the employee must use a passkey that exists. The route of this plan does not meet the rule, and no other way meets it with Electron 45.5.0. Thus the owner stopped this plan on the same day (decision TP7). No work of this plan starts, and the limit of today stays. This document stays as a record.

## Contents

- [The owner's rule, and the result of TV1](#the-owners-rule-and-the-result-of-tv1)
- [Outcome](#outcome)
- [Why it does not work today](#why-it-does-not-work-today)
- [Facts](#facts)
- [Design](#design)
- [The four constraints](#the-four-constraints)
- [Decisions for the owner](#decisions-for-the-owner)
- [Checks before the build](#checks-before-the-build)
- [Work](#work)
- [Risks](#risks)
- [Sources](#sources)

## The owner's rule, and the result of TV1

**The rule.** On 13 December 2026, after the first step of the check TV1, the owner said: "if the user needs to create a new passkey it is a show stopper for this feature. We need to use existing (already enrolled) passkey".

**What it means.** The route of this plan gives the employee a new passkey of Lucidio for each AI product (see [Outcome](#outcome)). Thus the route does not meet the rule. The rule replaces the decision TP1.

**A passkey that exists.** Such a passkey is in the store of another program, for example iCloud Keychain. The app can use it only if macOS lets the app use that store. macOS has two ways:

| Way | What it needs | With Electron 45.5.0 |
|---|---|---|
| The site lists the app | Google names the Lucidio app in a file on its domain (TF3). | Electron has this way: the option `platformPasskeys`. But Google does not list Lucidio, and Lucidio cannot change that. |
| Apple's permission for web browsers | Apple accepts the app as a web browser (TF13). Lucidio is not one: it shows only the AI products, and it sends each other address to the default browser. | Electron does not use this permission (TF14). This way needs a changed build of Electron. |

Thus no way meets the rule today. The request of Google is not the gap: the notes of the worker of T26 say that a virtual USB key works in a sign-in window. The gap is the store of the passkey.

The Claude app for macOS also uses Electron, and it has only these two ways (TF15). Its first way is for `claude.ai`, the site of its own company.

**The result of TV1.** The owner did the first step on 13 December 2026, in Chrome, with a personal Google account. Then the owner stopped the check.

- The page where Google makes a passkey is on `myaccount.google.com`. This host is not a sign-in host of the app. Thus a sign-in window and a page of a product do not go to it.
- Before that page, Google asked for an identity check on `accounts.google.com`, which is a sign-in host.
- Not checked: the pages after the button "Create a passkey", an offer of Google to make a passkey during a sign-in, and a Google Workspace account.

With the rule, the employee makes no passkey. Thus these hosts and the decision TP6 do not matter now.

**The decision.** On 13 December 2026, the owner accepted the recommendation of TP7: this plan is stopped. The limit of today stays. The employee uses another second step of the Google sign-in, or signs in with the link in an email. The question opens again if Electron gets a way to use a passkey that exists for a site that does not list the app. The parts below tell the route with a new passkey. They stay as a record.

## Outcome

Some employees use a passkey with Touch ID as the second step of the Google sign-in. Today that step does not work in the app: see the risk "A passkey with Touch ID in the sign-in window" of the [plan for more AI products](../multi-product/multi-product-and-claude-web-app.md#risks). The employee uses another second step, or signs in with the link in an email.

After this plan, the employee can use Touch ID in the app:

1. The employee makes a new Touch ID passkey for the Google account, inside the Lucidio app. This is one time for each AI product.
2. At the next sign-in, Google asks for the passkey in the sign-in window. macOS shows a Touch ID request with the name of the app and the site, for example `"Lucidio" is trying to verify your identity on google.com`.
3. The employee touches Touch ID, and the sign-in goes on.

These limits stay:

- **A passkey from another program does not work in the app.** This is a passkey that the employee made in Chrome, in Safari, in iCloud Keychain or in a password manager (TF3). The employee makes one more passkey, for Lucidio.
- **A Lucidio passkey is on one Mac only.** It does not go to other devices (TF4). The Mac must have a Secure Enclave.
- **A Lucidio passkey is for one AI product** (TF5). An employee who signs in to ChatGPT and to Claude with Google makes two passkeys.
- **A security key with a PIN, and a phone as a security key,** do not work after this plan either (TF10).
- **Nothing changes before stage B.** The app needs a signature of Lucidio's team (TF6, TF9).

## Why it does not work today

- **The app does not turn on a platform authenticator.** It does not call `app.configureWebAuthn()`. Until an app calls it, Electron tells each page that the Mac has no platform authenticator (TF1). Thus Google sees no Touch ID.
- **The rules of the sign-in window are not the cause.** The worker of T26 tested a virtual security key in a sign-in window, and in a window of Electron with no rule of the app. The 9 cases gave the same result in the two windows. The manager did not run this test again.

## Facts

The manager compared each fact with its source on 13 December 2026, if the table does not say another thing.

| ID | Fact | Source |
|---|---|---|
| TF1 | "Until this is called, `PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()` resolves to `false` and platform-authenticator requests are not serviced." | The types of Electron 45.5.0, `app.configureWebAuthn(options)` |
| TF2 | The option `touchID` has `keychainAccessGroup`. This value "**must** also be present in your app's `keychain-access-groups` code-signing entitlement, and is typically of the form `<TEAM_ID>.<BUNDLE_ID>.webauthn`". macOS shows the request as `"<App Name>" is trying to <promptReason>`. The default reason is `verify your identity on $1`, where `$1` is the ID of the site. | The same types, `TouchId` |
| TF3 | The option `platformPasskeys` uses the passkeys of the system: iCloud Keychain and the password managers. The site of the passkey must list the app in a file on its domain (`apple-app-site-association`). The app also needs the Associated Domains entitlement, a provisioning profile in the app, and a signature that is not ad hoc. Lucidio cannot make Google list it. | The same types, `app.configureWebAuthn(options)` |
| TF4 | Touch ID credentials "are device-bound and are not synced via iCloud Keychain". They are only on a Mac with a Secure Enclave: Apple silicon, or an Intel Mac with a T2 chip. | The same |
| TF5 | Electron keeps one secret for each session, "so that credentials created in one partition are not visible to another". Each AI product has its own partition. | The same. The catalog table of the plan for more AI products |
| TF6 | On macOS, a profile must authorize the entitlement `keychain-access-groups`: "the fact that the `keychain-access-groups` entitlement must be authorized by a profile means that other developers can't impersonate your app in order to steal its keychain items". A profile needs an Apple team. | Apple's technical note TN3125, "Inside Code Signing: Provisioning Profiles" |
| TF7 | A session has the event `select-webauthn-account`. If the app has no listener, Electron cancels each request that finds Touch ID passkeys, "even when only a single credential matches". The listener gets the ID of the site and the list of the accounts. It calls the callback with the ID of one credential. A call with no value cancels the request. An account of the list can have a name, for example an email address. | The types of Electron 45.5.0, `Session` and `WebAuthnAccount` |
| TF8 | `configureWebAuthn` is for all the app, and not for one session. A request to Electron for a switch for each session is open: [electron/electron#52302](https://github.com/electron/electron/issues/52302). | The types of Electron 45.5.0. The issue, read on 13 December 2026 |
| TF9 | The app of today has an ad hoc signature with no team, no hardened runtime, and only the entitlement `allow-jit`. The owner has no Apple account. | Rule 6 and the decisions I8 and I18 of the macOS installer plan. `src/macos-release/code-signer.ts` |
| TF10 | Electron 45.5.0 cannot ask for the PIN of a security key, and cannot use a phone as a security key. | The notes of the worker of T26. The manager did not check this. |
| TF11 | `@electron/osx-sign` 2.7.2 has the option `provisioningProfile`, which puts a profile into the app. | `node_modules/@electron/osx-sign/dist/types.d.ts` |
| TF12 | A development build (`bun run app`) runs the Electron program of `node_modules`. That program does not have Lucidio's signature. Thus only a packaged app of stage B can have Touch ID passkeys of Lucidio. | `package.json`. A conclusion from TF2 and TF6, with no test |
| TF13 | Apple has the entitlement `com.apple.developer.web-browser.public-key-credential`. It lets an app make passkey requests "for any relying party identifier". Apple gives it only to an app that can act as the web browser of the user. Such an app names the HTTP and HTTPS schemes in its `Info.plist`. At its start, it shows a field for an address, search tools or a list of bookmarks. It goes directly to each address that it opens. The Account Holder of an organization's Apple Developer account sends the request, and Apple reviews it. | Apple's page for the entitlement |
| TF14 | Electron 45.5.0 does not use the code of Chromium for iCloud Keychain, because that code needs the entitlement of TF13: "Electron apps don't (and can't) carry that entitlement". Its own code is for an app that names an associated domain (TF3). The function `CreatePlatformDiscoveries` adds only this code for the passkeys of the system. | The Electron source at the tag `v45.5.0`: the comment at the start of `shell/browser/webauthn/electron_platform_passkeys_authenticator_mac.mm`, and `electron_authenticator_request_client_delegate.cc` in the same folder |
| TF15 | The Claude app for macOS, version 19.9903.1, has Electron 45.7.0. Its entitlements name the associated domain `webcredentials:claude.ai` and a keychain access group that ends in `.webauthn`. It has a provisioning profile. It does not have the entitlement of TF13. | `codesign -d --entitlements` and the `Info.plist` files of the app on the owner's Mac |

## Design

The plan has two parts. Each part is small.

**Part 1 · The app turns on Touch ID.** A new class `TouchIdPasskeys` in `src/lucidio-app/shell/`:

- **At the start of the app,** it calls `app.configureWebAuthn()` with the option `touchID` and the access group of the build (TP4). A build with no access group does not call it. Thus a development build and an app of stage A act as today (TF12).
- **For the session of each AI product,** it listens to `select-webauthn-account` (TF7). When one passkey matches, it gives that passkey to the page. When more than one passkey matches, it gives none, and the page can offer another way to sign in (TP3). It calls the callback one time for each event.
- **It does not turn on `platformPasskeys`** (TF3).
- **It writes no name of an account.** A development build writes a console line with the ID of the site and the count of the passkeys only.

**Part 2 · The release gives the app its permission.** In stage B, in `src/macos-release/`:

- **The entitlement.** The binary of the app gets `keychain-access-groups` with the value `<TEAM_ID>.ai.lucidio.app.webauthn` (TF2). The helpers do not get it. The check TV3 shows if the profile needs more entitlements.
- **The profile.** `CodeSigner` puts the Developer ID provisioning profile into the app (TF6, TF11).
- **The release checks** accept this entitlement on the binary of the app only. They also check that the app has the profile.
- **The macOS installer plan changes first:** its rules 6 and 16 name the entitlements and the release checks.

What does not change: rule 13 of the plan for more AI products (the sign-in window), the capture, the line contract and the policy file.

## The four constraints

These are the decisions of today. Before the code starts, the manager writes the scenarios with their final words, and changes the artifacts.

**Part 1, `src/lucidio-app/shell/`:**

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | A test has no Touch ID and no Google. Thus the acceptance tests are two manual scenarios of the owner, with a signed app of stage B. The selection of a passkey has two specifications: interface tests in Electron, which send the event with test accounts. See the draft scenarios below. | `test/acceptance/macos-app.feature` for the manual scenarios. `test/interface/touch-id-passkeys.electron-test.ts` (new) | `bun run test:electron`. The owner's manual run. |
| Observability | No signal in the event log: the app records no sign-in (rule 13 of the plan for more AI products). A development build writes a console line when it gives a passkey, and when it gives none. The line has the ID of the site and the count only. | — | The interface tests read these lines. |
| Architecture | No new rule. `main.ts` makes `TouchIdPasskeys`, and gives it the session of each product. The class imports only `electron`. | [.dependency-cruiser.json](../../../../.dependency-cruiser.json), with no change | `bun run boundaries` |
| Interface | No change of the line contract or of the policy file. The access group is a value of the build (TP4). | — | — |

**Part 2, `src/macos-release/`:**

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | The scenarios of the packaged app stay. The signed app starts with the new entitlement and the profile (TV3). | `test/acceptance/macos-app.feature` | `bun run test:macos` |
| Observability | The release checks are the signal. They refuse the entitlement on a helper, and an app with no profile. | Rule 16 of the macOS installer plan | `bun run test:macos`, and the release command of stage B |
| Architecture | No change: `macos-release` signs the app today. | — | `bun run boundaries` |
| Interface | The file of the public release values gets the access group, or the Team ID gives it (TP4). | The file of rule 13 of the macOS installer plan | The release checks |

Draft scenarios:

```gherkin
  @macos @manual @wip
  Scenario: The employee signs in to Claude with Google and a Touch ID passkey of Lucidio
    Given the owner installed a signed app of stage B
    And the owner made a Touch ID passkey of Lucidio for the Google account, in Claude
    When the owner signs in to Claude with Google in a sign-in window
    And Google asks for the passkey, and the owner touches Touch ID
    Then the window closes
    And Claude shows that the owner is signed in

  @macos @manual @wip
  Scenario: A passkey of another program does not show in the Lucidio app
    Given the owner installed a signed app of stage B
    And the Google account has a passkey of Chrome, and no passkey of Lucidio
    When the owner signs in to Claude with Google in a sign-in window
    Then Google does not use that passkey
    And the owner can sign in with another second step
```

The two specifications of the selection, as tests in Electron:

```gherkin
  Scenario: The app gives the one Touch ID passkey that matches
    Given a page of a test product
    When a request of the page finds one Touch ID passkey
    Then the app gives that passkey to the page

  Scenario: The app gives no passkey when more than one Touch ID passkey matches
    Given a page of a test product
    When a request of the page finds two Touch ID passkeys
    Then the page gets no passkey
```

## Decisions for the owner

On 13 December 2026, the owner accepted the recommendations of TP1 to TP5. Later on the same day, the owner gave the rule that the employee must use a passkey that exists (see [The owner's rule](#the-owners-rule-and-the-result-of-tv1)). The rule replaces TP1. With the rule, TP6 is not necessary. TP2 to TP5 are for the route with a new passkey. TP7 is new. The owner accepted its recommendation on the same day: the plan is stopped. The other rows stay here as a record.

| ID | Question | Recommendation | Alternative |
|---|---|---|---|
| TP1 | Does the app get Touch ID passkeys, and when? | Yes, but only when the checks TV1, TV2 and TV4 pass. Do TV1 now. Do no other work before the Apple account (I8). If a check fails, the limit of today stays. The reason: each employee must make one more passkey for each AI product, and the other second steps work today. | Decide now to build it as the first item of stage B. Or decide now that the limit stays, and stop this plan. |
| TP2 | Which pages can use Touch ID? | All pages of the AI products and the sign-in windows. Electron has the switch only for all the app (TF8). macOS shows the name of the app and the site in each request, and the employee must touch Touch ID each time. | Wait until Electron has a switch for each session. |
| TP3 | What does the app do when more than one passkey matches? | It gives none. The page gets an error, and can offer another way to sign in. This can occur when one storage has two passkeys for the same site, for example of two Google accounts. | A window in which the employee selects the account. This is a later ticket. |
| TP4 | Where does the access group come from? | One value, in the file of the public release values, next to the Team ID. The build gives it to the packaged app. A build with no value does not turn on Touch ID. The ticket names how the app reads it. | A constant in the code of the app. Then the Team ID is in two places. |
| TP5 | Does IT get a switch in the policy file? | No. A switch changes the contract of the policy file. Decide again if a customer asks. | A value in the policy file that turns Touch ID off. |
| TP6 | Where does the employee make the passkey? | It waits for TV1. If Google offers it during the sign-in, on a sign-in host, nothing more is necessary. If Google offers it only on another host, the app needs a second ticket: a way to open that page in the storage of the product. Then the owner decides again if the feature is worth it. | Add the other host to the sign-in hosts now, with no check. |
| TP7 | No way meets the owner's rule today. What does Lucidio do? | Stop this plan. The limit of today stays: the employee uses another second step, or signs in with the link in an email. Open the question again if Electron gets a way to use a passkey that exists for a site that does not list the app. | Change the product so that Apple accepts Lucidio as a web browser, and use a changed build of Electron (TF13, TF14). Or accept a new passkey for each AI product: the route of version 2. |

## Checks before the build

Each check answers a question that no source answers. The owner does the checks that need an account. An agent never signs in to an account.

| ID | Question | Who | When |
|---|---|---|---|
| TV1 | Where does Google let a person make a passkey? Does Google offer it during a sign-in? Which hosts does the page show in the address bar? The owner does this in Chrome, and gives the manager only the hosts. | Owner | Now |
| TV2 | Does the Developer ID provisioning profile of `ai.lucidio.app` authorize the access group? | Owner | Stage B, with the Apple account |
| TV3 | Does the signed app start with the entitlement and the profile? Does a page then see a platform authenticator? Which other entitlements does the profile need? Does Apple notarize the app? | Worker, with a test build that the owner signs | Stage B |
| TV4 | Does Google offer Touch ID to the app, to make a passkey and to use it? | Owner, by hand | Stage B, with the test build of TV3 |

The owner stopped TV1 after its first step on 13 December 2026: see [The owner's rule](#the-owners-rule-and-the-result-of-tv1). TV2 to TV4 do not start.

## Work

After the owner's rule of 13 December 2026, no step of this table starts. The table stays as a record of the route with a new passkey.

| Step | Outcome | Who | Needs |
|---|---|---|---|
| TV1 | We know where Google makes a passkey. The first step is done, and the owner stopped the check. | Owner | — |
| Decisions | The owner decided TP1 to TP5 on 13 December 2026. The owner's rule of the same day replaces TP1. With TP7, the owner stopped the plan. | Owner | — |
| TV2 to TV4 | A test build shows that Touch ID works with Google in the app | Owner and worker | The Apple account (I8). Work item 7 of the macOS installer plan |
| K1 | The macOS installer plan has the entitlement, the profile and their release checks | Manager | TV2 to TV4 |
| K2 | The release puts the entitlement and the profile into the app | Worker | K1 |
| K3 | The app turns on Touch ID, and selects the passkey | Worker | K2 |
| K4 | The owner does the two manual scenarios. The team guide tells how to make the passkey. | Owner | K3 |

When K1 starts, this plan goes into the component maps of `lucidio-app` and `macos-release`.

## Risks

- **Google does not offer Touch ID to the app.** Google can refuse the browser of an app. Only TV4 shows this, and it needs stage B. If it fails, the limit of today stays.
- **The employee cannot get to the page where Google makes a passkey.** The app has no address bar, and a sign-in window shows only the sign-in hosts. TV1 and TP6 are for this risk.
- **One more passkey for each AI product.** This is work for each employee, and it is one more thing in the Google account. TP1 names it.
- **A passkey that stops working.** Electron keeps a secret for each session (TF5). We did not check what occurs when the employee deletes the data folder of the app. The passkey can stop working then. The employee then signs in with another second step, and removes the passkey from the Google account.
- **Each page of an AI product can ask for Touch ID** (TP2). A page cannot use a passkey with no touch: macOS asks each time, and names the app and the site.
- **One more entitlement.** Rule 6 of the macOS installer plan gives the fewest entitlements. `keychain-access-groups` is not one of the three that rule 6 forbids, and a profile must authorize it (TF6).
- **The Apple account.** All work other than TV1 waits for the owner's decision I8.

## Sources

Read on 13 December 2026.

- The types of Electron 45.5.0 in `node_modules/electron/electron.d.ts`: `app.configureWebAuthn`, `ConfigureWebAuthnOptions`, `TouchId`, `WebAuthnAccount`, and the `Session` event `select-webauthn-account`.
- Apple's technical note TN3125, [Inside Code Signing: Provisioning Profiles](https://developer.apple.com/documentation/technotes/tn3125-inside-code-signing-provisioning-profiles).
- The issue [electron/electron#52302](https://github.com/electron/electron/issues/52302), open on 13 December 2026.
- The [macOS installer plan](../macos-installer/macos-installer-and-signed-versions.md), version 9: rules 6, 13 and 16, and the decisions I8 and I18.
- The [plan for more AI products](../multi-product/multi-product-and-claude-web-app.md), version 15: rule 13, and the risk "A passkey with Touch ID in the sign-in window".
- The code at commit `c52536c`: `src/macos-release/code-signer.ts`, `src/lucidio-app/shell/product-storage.ts` and `package.json`. The code of the app has no call of `configureWebAuthn`.
- The owner's report of 13 December 2026 about the second steps of the Google sign-in, and the first draft of this plan, in the notes of the worker of T26.
- The owner's first step of TV1 and the owner's rule, of 13 December 2026, in the notes of the guide of TV1. The notes have hosts only.
- Apple's page for the entitlement [com.apple.developer.web-browser.public-key-credential](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.web-browser.public-key-credential).
- The Electron source at the tag `v45.5.0`: [electron_platform_passkeys_authenticator_mac.mm](https://github.com/electron/electron/blob/v45.5.0/shell/browser/webauthn/electron_platform_passkeys_authenticator_mac.mm), and `electron_authenticator_request_client_delegate.cc` in the same folder.
- The Claude app for macOS on the owner's Mac, version 19.9903.1: its entitlements and its `Info.plist` files. The manager read them, and did not sign in or sign out.

# Switch AI agents from the Lucidio title bar

Employees can switch web agents without losing a row of conversation space.
Pinning adds one-click shortcuts to the same title bar.

**16 December 2026 · TB01–TB13 implemented and [reviewed](#implementation-review)**

The [Lucidio app shell](../../../../src/lucidio-app/component.yaml) owns this work.
The owner paused Mac app support in all builds. The Mac scenarios below
document the launcher and its isolated tests for future use.

Use the [Tickets appendix](#tickets) to implement one outcome at a time.

## What the employee sees

### Web-only startup

```gherkin
Scenario: Offer only configured web agents while Mac apps are disabled
  Given ChatGPT and Claude are installed on the Mac
  And the development build offers ChatGPT Web and Claude Web
  When the employee opens the title menu
  Then Web lists ChatGPT and Claude
  And the picker and pinned row have no Mac apps
  And Lucidio has made no request to discover installed apps
```

- **Behavior** — Skip disabled catalog entries before discovery in both
  development and packaged builds. Keep the explicit Web list and its order.
  A single Web choice uses the native title. Run the [startup tests](../../../../test/integration/mac-app-startup.test.ts)
  and [product switching scenarios](../../../../test/acceptance/product-switch.feature)
  with `bun run check`.
- **Observability** — With all Mac apps disabled, expect zero discovery calls
  and no Mac diagnostics. Audit events and service objectives stay unchanged.
- **Architecture** — Keep eligibility in the [Mac catalog](../../../../src/lucidio-app/shell/mac-app-catalog.ts)
  and [window startup](../../../../src/lucidio-app/shell/window-startup.ts).
  The existing bar omits empty groups. Run `bun run boundaries`.
- **Interface** — A disabled Mac entry is internal to the shell. Keep Web
  settings, preferences, capture and policy formats unchanged. Run
  `bun run contracts` and `bun run typecheck`. Use only signed test apps
  for the launcher scenario in `bun run test:macos`.

**Verification on macOS.** Before the change, startup tried to discover
Mac apps in both development tests. After the change, the startup tests
recorded zero discovery calls. In a separate profile with local test sites,
the normal app entry point showed ChatGPT and Claude under **Web**.
Switching worked from the picker and the pinned row. Starting with either
web product alone kept the native title.

### Switch web agents

The [opening scenario](#development-defaults) checks that the employee
can see both choices without loading the other product.

| State | Behavior |
| --- | --- |
| Collapsed | Show the active service logo, name, globe, **Web** and chevron beside the native window controls. The whole title opens the picker. |
| Open | Anchor **Switch agent** below the title. Put **Pin menu** or **Unpin menu** at the top right. Show one **Web** column. Each row shows the logo and name. A check identifies the current web page. |
| Pinned | Close the picker. Keep the name and chevron, followed by **Web** and its icons in the same order. Underline and highlight the active web shortcut. A filled pin unpins the row. Keep the full picker available from the title. |
| Narrow | Keep room for the native controls, dragging and unpinning. Shorten the title to its logo and chevron. Replace the last N shortcuts with **+N** to open the full picker. Hide empty groups. If no shortcuts fit, keep the title and pin. Never wrap. |

Start with a 36-pixel title row, 18-pixel logos in 34 × 28 shortcut buttons
and 20-pixel logos in 40-pixel picker rows. Use logical pixels. Reserve a
stable title width so switching never moves the shortcuts. Fit the picker
within the window, up to 406 pixels wide. Scroll long lists under visible
headings. Keep visible focus and contrast in both system appearances. Each
icon needs a tooltip and an accessible name such as “Claude, Web”.
Use initials if a logo is missing.

## Which destinations appear

In development, `bun run app` offers ChatGPT Web and Claude Web by default.
Since T25, the packaged app also offers ChatGPT Web and Claude Web, in this
order. Mac apps remain disabled.

- **One destination** keeps the native title and full page, even with a saved pin.
- **Two or more** enable the switcher. Thus the packaged app and the default
  development app have the switcher.
- **Sign-in windows and traffic recording** always omit the switcher.

### Development defaults

On a fresh profile, opening the title menu shows both web products without
loading Claude. The [Lucidio app shell](../../../../src/lucidio-app/component.yaml)
owns the change.

```gherkin
Scenario: See available agents without leaving the conversation
  Given the development app uses its default web products
  And the Lucidio app shows ChatGPT
  When the employee opens the title menu
  Then Web lists "ChatGPT" and "Claude" with a check beside "ChatGPT"
  And the ChatGPT page stays in place
  And Claude received no request
```

- **Behavior** — In [LaunchSettings](../../../../src/lucidio-app/shell/launch-settings.ts),
  use all web products in catalog order for a missing or empty
  `LUCIDIO_PRODUCTS`. Keep explicit lists in the given order, the last
  selection and lazy loading. Packaged builds use only released products.
  Traffic recording still requires exactly one product. Check the
  [picker](../../../../test/acceptance/product-switch.feature),
  [settings](../../../../test/unit/launch-settings.test.ts) and
  [catalog](../../../../test/unit/product-catalog.test.ts) with `bun run check`.
- **Observability** — Verify the checked Web choice and zero requests to
  Claude before selection. This development default changes no production
  signal, audit event or service objective.
- **Architecture** — Keep the catalog as the sole source of product order.
  The shell uses existing [dependency rules](../../../../.dependency-cruiser.json).
  Run `bun run boundaries`.
- **Interface** — Only the fallback for the [development setting](multi-product-and-claude-web-app.md#rules)
  changes. URL checks and errors stay the same. No capture, policy or
  preference format changes. Run `bun run contracts`, `bun run typecheck`
  and `bun run test:macos` for the packaged app.

**Verification on macOS.** With the product list unset, the opening
scenario first failed because ChatGPT had no title menu. After the
change, the menu listed both products and Claude received no request.
In a separate profile, selecting Claude from the pinned row and restarting
kept Claude selected and both shortcuts visible.

## Implementation

The [multi-product plan](multi-product-and-claude-web-app.md#rules) covers
web eligibility, storage, capture and the bar’s isolation. Follow the
[planning checklist](../../../engineering-guidelines/new-feature-planning.md)
and [test one scenario at a time](../../../engineering-guidelines/coding-principles.md).

### 1. Move web switching into the title bar

[AppWindow](../../../../src/lucidio-app/shell/app-window.ts) places
[ProductBar](../../../../src/lucidio-app/shell/product-bar.ts) in the
title row. The conversation needs no second inset for the picker.

- **Frame.** For Mac windows with a switcher, use a [hidden native title](https://www.electronjs.org/docs/latest/tutorial/custom-title-bar)
  with real window controls. Leave their area clear. Make only empty space
  [draggable](https://www.electronjs.org/docs/latest/tutorial/custom-window-interactions).
  Keep the system window title equal to the web product name. On Linux, keep
  the native frame and use the existing header position for the same controls.
- **Overlay.** Keep the page inset equal to the title row height. Expand only
  the title view over the page while the picker is open. Make the area outside
  the picker transparent in [the native view](https://www.electronjs.org/blog/migrate-to-webcontentsview)
  and its document. Keep the bar [above newly added pages](https://www.electronjs.org/docs/latest/api/view).
  On dismissal, a failed picker load or a bar crash, immediately shrink the
  view to the row so the page receives input. Recover the selection and pin.
  Close the bar's web contents with its window.
- **Actions.** Keep the [bar document](../../../../src/lucidio-app/shell/product-bar-page.ts)
  script-free, with no preload, network, permissions, developer tools or
  persistent storage. Map its existing intercepted links to explicit actions.
  Resolve each choice by kind and offered ID in the owning window. Reject
  other navigation, dropped links and new windows. Keep labels as escaped text
  and ship trusted inline artwork in the [existing build](../../../../src/macos-release/staged-app.ts).
- **Selection.** Send every web choice through `AppWindow.select`, including
  the View menu. A Cmd-click or middle click still selects once. Dismiss the
  picker even on reselect. Mark the visible page when it is shown, so a slow
  earlier load cannot undo a later choice. Reuse [WindowPages](../../../../src/lucidio-app/shell/window-pages.ts)
  for lazy loading, drafts, sign-in and background capture.
- **Keyboard.** Offer **View → Switch Agent…** for keyboard access from a web
  page when the switcher is available. Use [existing window routing](../../../../src/lucidio-app/shell/app-windows.ts).
  Keep [web shortcuts](../../../../src/lucidio-app/shell/app-menu.ts) in offer order
  through digit 9. Tab reaches controls, arrows move among choices, Enter
  selects and Escape returns focus to the opener. A web selection focuses
  the page. Hidden and background windows never request focus.
- **Dismissal.** Close the picker on a second press of the title or loss of
  window focus. The first click on the page behind it only dismisses the
  picker. Native controls and pinned shortcuts still work on the first click.

**Check first on macOS.** Prove dragging, keyboard access and dismissal on
Electron 45.5.0 with scripting off. Use [input handling](https://www.electronjs.org/docs/latest/api/web-contents#event-before-input-event)
only in the focused bar. Repeat after loading another product and resizing.
In the [window test](../../../../test/interface/app-window.electron-test.ts),
compare the page bounds before and after opening the picker. The expanded
view height must never determine the expected page position.

### 2. Pin the row and remember the choice

**Default.** Start unpinned on first use. Pinning changes only the current
window. New windows use the last explicit pin choice. A restart restores
the last successful save.

```gherkin
Scenario: Switch directly from the pinned row
  Given the employee is using ChatGPT with Claude Web in the pinned row
  When the employee selects the Claude Web shortcut
  Then Claude opens in the same window without showing the picker
  And the shortcuts stay in place
```

[AppState](../../../../src/lucidio-app/shell/app-state.ts) reads the optional
boolean `switcherPinned` in version 1 of `app-state.json`. Only a web selection
changes `lastProduct`. Only pin and unpin change the pin choice. Each write
saves both current values from shared state.

- Missing or invalid pin data means unpinned. A stale web ID falls back to
  the first offered product. Keep atomic replacement, mode `0600` and in-memory
  preferences on a write failure. Verify rollback preserves the web ID.
  An older build may drop the pin on its next write.
- **Two-window check.** Start with two unpinned windows. Select Claude in B
  and pin the row in A while A shows ChatGPT. B stays unpinned. A new window
  and the next launch show Claude with the row pinned. Unpinning leaves the
  current draft and page bounds intact.
- **Overflow check.** In TB09, use eight Web choices. Repeat with five
  Web and three Mac entries. With room for
  two shortcuts and the count, expect **+6**. Choose a hidden Web entry from
  the full list. Verify the accessible title and the check on reopening. Widen
  the window and verify all eight return in order. Opening, resizing and
  pinning alone must never load products.

### 3. Launch Mac apps separately

The [Mac app catalog](../../../../src/lucidio-app/shell/mac-app-catalog.ts)
marks ChatGPT and Claude as `disabled`. All builds skip these entries
before discovery. The launcher tests supply their own eligible entries.
Development builds can discover `development` and `released` entries.
Packaged builds can discover only `released` entries.

For each eligible name, the
[launcher](../../../../src/lucidio-app/shell/mac-app-launcher.ts) checks
`/Applications` and then the employee’s `Applications` folder. It uses
the first matching bundle. The folder and the bundle must be real folders,
not symbolic links. Both the signed app name and bundle identifier must
match the catalog, along with the signing requirement. An entry can approve
more than one bundle identifier. Then the identifier in the signature and
the identifier in the `Info.plist` must be the same approved one. Thus a
bundle that has one approved identifier in its signature and another in its
`Info.plist` does not match. The entry keeps one Mac ID, and the picker
shows the app once. ChatGPT approves `com.openai.codex` and
`com.openai.chat`. The owner decided this on 16 December 2026. Earlier
ChatGPT builds possibly use `com.openai.chat`, but no build with it was
checked on a Mac yet. At startup, a fast `codesign` check verifies the
signature, the `Info.plist` that it seals and the signer, but not the
other files of the bundle. The launcher checks the
apps at the same time, and each app gets its own result. If the check of an
app gives no result, the launcher does not offer that app in this run. The
launcher also skips the next folder for that app, because the first folder
comes first.

[Main](../../../../src/lucidio-app/shell/main.ts) supplies one discovery
operation to [startup](../../../../src/lucidio-app/shell/startup.ts).
[Window startup](../../../../src/lucidio-app/shell/window-startup.ts) shares
the result across windows and the View menu. For each app with no result,
it reports only the operation, the Mac ID and `discovery-failed`. If
discovery fails as a whole, start with Web alone. Mac IDs stay separate
from web product IDs.

On a Mac choice, close the picker and recheck the same installation before
asking macOS to open it or activate the running instance. This full check
verifies the whole bundle, with the same requirement. The page cannot
specify a path, command or URL. Ignore repeat requests while one is pending.
Discard late results after the window closes.

| Scenario | Expected result |
| --- | --- |
| Claude is offered in both groups | **Claude under Web** selects the Lucidio page. **Claude under Mac apps** brings its own window forward once. Returning restores the web draft, title and focus. |
| Claude was removed or cannot open | Show a short message in Lucidio. Keep the web page and saved selection intact. Allow retry. Rebuild the installed list on the next launch. |

Mac activation creates no web page, capture session or startup selection.
The title bar stays with Lucidio when another window covers it. Desktop capture,
new policy settings and a floating palette are outside this change.

## Constraints and release checks

| Constraint | Decision and check |
| --- | --- |
| Behavior | Update [product switching](../../../../test/acceptance/product-switch.feature) and [multiple windows](../../../../test/acceptance/app-windows.feature). Keep existing draft, sign-in, streamed response and shutdown coverage. Run `bun run test:acceptance` and `bun run test:electron`. |
| Observability | Check the selected page and focused app. Verify shell diagnostics for recovery and failures use only operation, known ID and reason code. A failed save of the preferences can also give the system error code, such as `ENOSPC`, but never the message or the path. Menu actions add no [audit event](../../../spec/log-structure.md). Background responses still record normally. No service objective or OpenSLO change. |
| Architecture | The [import rules](../../../../.dependency-cruiser.json) restrict product folder imports from outside capture to the web catalog. Only the Mac launcher can import `child_process` in the app. Verify with `bun run boundaries`. |
| Interface | Only `AppState` owns the preference file. Cover old, new and invalid files in [its interface tests](../../../../test/interface/app-state.test.ts). No shared format changes. Keep the [capture](../../../../contracts/lucidio-app/capture-record.tsp) and [policy](../../../../contracts/lucidio-app/policy-file.tsp) TypeSpec contracts. Run `bun run contracts` and `bun run typecheck`. |

- Use the [driver](../../../../test/fixtures/lucidio-app-driver.ts) and
  [bar harness](../../../../test/fixtures/product-bar-harness.ts) to check
  the title, pinned group and open picker separately. Test rendered
  layout and accessible names in Electron.
  Keep synthetic entries and a fake launcher in fixtures. Use the [local sites](../../../../test/fixtures/product-settings.ts)
  for real web selections without adding fake capture IDs.
- Run `bun run check` on a Mac and in [Linux CI](../../../../.github/workflows/check.yml).
  Run [`bun run test:macos`](../../../../test/macos-test-runner.ts) for Mac interfaces
  and packaging. Check the visible window separately in development.
  Verify native controls, full screen, VoiceOver, both appearances and widths
  of 320, 736 and 1,024 logical pixels. Compare page bounds at each width
  before and after opening, pinning and unpinning.
- Use the fake launcher to test both Mac outcomes in CI. Before enabling a
  real app, check launch, focus of an existing instance and return to Lucidio
  on a Mac. Record results and obtain human review before merge.

## Implementation review

The [Lucidio shell](../../../../src/lucidio-app/component.yaml) owns these
corrections. The ticket notes below record earlier test runs.

**Behavior**

```gherkin
Scenario: A late Mac error respects the latest choice in that window
  Given a request from a pinned Mac shortcut is pending
  When the employee chooses another Mac app or reselects the current Web page
  And the first request fails
  Then the first error does not interrupt the later choice
  And only a failure of the latest requested app can offer a retry
```

**TB11–12.** A pinned choice can change without a redraw. The old guard
could therefore offer a retry for the wrong app. The [acceptance test](../../../../test/acceptance/title-bar.electron-test.ts)
and [bar tests](../../../../test/interface/product-bar.electron-test.ts)
now check the latest accepted request in either completion order.
Ignored repeats leave that request intact.

```gherkin
Scenario: Keep the focused choice visible when the picker gets shorter
  Given a keyboard user has moved to a choice in a long picker
  When the window shrinks to 320 by 145 logical pixels
  Then the complete focused row stays visible below its heading
  And Enter selects that choice
```

**TB02, TB09–10.** Keyboard focus could move out of sight even though
Enter still worked. The [picker](../../../../src/lucidio-app/shell/product-bar-page.ts)
now keeps keyboard focus visible without shifting the row during a click.

```gherkin
Scenario: Reach retry controls in a very short window
  Given a Mac app failed to open
  When the window shrinks to 300 by 100 logical pixels
  Then the employee can scroll to Dismiss and Try again
  And Tab can bring the retry action into view
```

**TB09–11.** At this height the browser clipped the retry buttons and
could collapse a list. The panel itself now scrolls when its controls
and one row cannot fit. At normal heights the headings stay fixed.

```gherkin
Scenario: Zoom preserves the title row and shortcut targets
  Given a pinned title bar has keyboard focus
  When the employee uses a zoom command from View
  Then the bar stays at its original scale and visible shortcuts work
  And the same command still zooms a focused web page
```

**TB01–02, TB09.** Zooming the bar could show a shortcut that failed its
width check. The bar now keeps its scale. The [menu test](../../../../test/interface/app-menu.electron-test.ts)
checks the native command on both the bar and a web page.

**TB13.** The launcher checks approved apps concurrently. On 16 December
2026, a MacBook Pro with an M1 Pro chip and macOS 27.2.1 had ChatGPT
26.1212.41730 and Claude 19.28495.1 in `/Applications`. In five runs,
discovery of both apps took a median of 36 ms and at most 52 ms. The full
signature check of both apps took a median of 484 ms and at most 740 ms.
The [Mac launcher tests](../../../../test/interface/mac-app-launcher.macos-test.ts)
check catalog order and rechecking the original path. Each app still uses
the first matching folder. A moved app requires rediscovery.

```gherkin
Scenario: A slow signature check does not delay the first window or hide another app
  Given ChatGPT and Claude are installed
  And the check of ChatGPT gives no result
  When Lucidio starts
  Then the first window opens with no full signature check
  And Mac apps offers Claude
  And the diagnostic names only the operation, the Mac ID of ChatGPT and the reason
```

**TB13.** Discovery ran the full `codesign` check of each bundle before the
first window opened. ChatGPT is 1.5 GB, so the check was slow. A check with
no result, for example a timeout, also removed every Mac app from that run.
Discovery now adds `--ignore-resources`, so it skips the other files of the
bundle. Each app gets its own result, and the click still checks the whole
bundle. The [launcher tests](../../../../test/interface/mac-app-launcher.test.ts)
and [startup tests](../../../../test/integration/mac-app-startup.test.ts) use
fake tools for a check with no result. The [Mac launcher tests](../../../../test/interface/mac-app-launcher.macos-test.ts)
still hide a wrong signer at startup and refuse a changed file at the click.

```gherkin
Scenario: Quit before Mac discovery finishes
  Given discovery is pending when Lucidio starts closing capture
  When discovery finishes or fails before shutdown completes
  Then Lucidio installs no menu and opens no window or product page
```

**TB13.** When a test held shutdown open, startup could still create a
window after capture had started closing. [Window startup](../../../../src/lucidio-app/shell/window-startup.ts)
now checks [capture’s shutdown state](../../../../src/lucidio-app/shell/app-capture.ts)
after discovery. The [startup tests](../../../../test/integration/mac-app-startup.test.ts)
cover both outcomes.

**TB01, TB07–08.** [WindowPages](../../../../src/lucidio-app/shell/window-pages.ts)
now validates a new choice once and reuses an existing page and its pending
load. All 19 [selection tests](../../../../test/unit/app-window-selection.test.ts)
passed before and after the change.

**Constraints and checks**

- **Observability** — Retain the safe, single diagnostic for each failure in
  a live window. No audit events or service objectives change.
- **Architecture** — Keep window-specific alerts in [ProductBar](../../../../src/lucidio-app/shell/product-bar.ts)
  and the shared launch guard in [MacAppLaunch](../../../../src/lucidio-app/shell/mac-app-launch.ts).
  Keep the [import rules](../../../../.dependency-cruiser.json) and run
  `bun run boundaries`.
- **Interface** — Keep preferences and shared capture and policy formats
  unchanged. Run `bun run contracts` and `bun run typecheck`.

**Combined checks, 16 December 2026**

- On macOS, `bun run check` passed with 1,460 tests each in Node and Bun, 284
  Electron tests, 95 Cucumber scenarios and all static checks.
- `bun run test:macos` passed all 36 Mac tests, both packaged-app
  scenarios and the release checks. A signed test app verified cold
  launch, reactivation and keyboard focus on return.
- The first [Linux checks](https://github.com/tomer-mayara/lucidio/pull/105/checks)
  found that “WW” filled all 16 pixels of the title badge. Both the
  title and picker must leave space on each side of the initials.
- After the fixes of the review, on macOS: `bun run check` passed with
  1,474 tests each in Node and Bun, 284 Electron tests, 95 Cucumber
  scenarios and all static checks. `bun run test:macos` passed all 36 Mac
  tests, both packaged-app scenarios and the release checks. After the
  runs, `~/Library/Preferences` had no file of a test app.
- **Before releasing the web switcher** — Verify native dragging with a
  mouse or trackpad and listen to the picker and pinned controls in
  VoiceOver. Test the narrow layout and its overflow menu too.
- **Before enabling either Mac app** — Check a cold start of that vendor's
  app, focus of an existing instance and return to Lucidio. The earlier
  activation check used two running apps. Only the controlled test app
  demonstrated a cold start. These checks stay deferred while the
  [Mac entries are disabled](#3-launch-mac-apps-separately).

## Tickets

Work in number order. Each ticket assumes the earlier tickets pass. For
unstarted tickets, verify the predicted first failure during implementation.

| Work | Pick up in order | Milestone |
| --- | --- | --- |
| Web picker | [TB01](#tb01-switch-web-agents-from-the-window-title) · [TB02](#tb02-switch-from-the-keyboard) · [TB03](#tb03-dismiss-the-picker-safely) · [TB04](#tb04-recover-from-a-failed-picker) · [TB05](#tb05-identify-services-by-logo-and-name) | Verify the title bar on a Mac before adding shortcuts. |
| Pinned shortcuts | [TB06](#tb06-pin-the-menu-for-direct-switching) · [TB07](#tb07-inherit-the-pin-in-new-windows) · [TB08](#tb08-restore-the-pin-after-restart) · [TB09](#tb09-keep-every-shortcut-reachable-in-a-narrow-window) | Release the web switcher after TB09. |
| Mac app behavior | [TB10](#tb10-distinguish-two-destinations-with-the-same-name) · [TB11](#tb11-explain-a-failed-mac-launch-and-allow-retry) · [TB12](#tb12-prevent-duplicate-mac-activations) | Use fixtures. Keep real Mac entries hidden. |
| Mac activation | [TB13](#tb13-open-a-supported-mac-app) | Paused in all builds. Keep the isolated launcher tests. |

**How to run each ticket**

1. Write the scenario first in the indicated suite under `test/acceptance/`.
   Reuse existing steps and add the missing ones. For a TypeScript specification,
   use the scenario title as the test name and exercise the public entry point.
   Run it. Confirm the stated failure. Fix missing steps, build errors or broken
   fixtures before counting a result as red. If the scenario already passes,
   check that it exercises the intended action and find the uncovered case.
2. While the scenario is red, work down its table one row at a time. Write
   the focused test, see it fail, make the smallest change to pass, then
   refactor and rerun it. Keep passing behavior as regression coverage.
   If a row already passes, verify the assertion and skip the extra code.
3. Rerun the scenario with its supporting tests, then `bun run check`.
   Record the first failure, the passing checks and any outstanding Mac checks.
   Keep unstarted Cucumber scenarios tagged `@wip`. Remove that tag for the
   one in progress.

Use `bun run build` before focused runs and `bun run contracts` after a build
when the suite reads schemas. Run feature files with `bun run test:acceptance`
and Electron specifications with `bun run test:electron`. The file
`title-bar.electron-test.ts` exercises the real bar or window with controlled
inputs. Keep test doubles under `test/fixtures/` and supporting tests in
[their respective suites](../../../engineering-guidelines/coding-principles.md#test-locations).
Extend the existing [bar](../../../../test/interface/product-bar.electron-test.ts),
[window](../../../../test/interface/app-window.electron-test.ts) and
[menu](../../../../test/interface/app-menu.electron-test.ts) suites where they
already exercise the boundary.

### TB01. Switch web agents from the window title

```gherkin
Scenario: Choose Claude from the window title
  Given the Lucidio app offers ChatGPT and Claude
  And the Lucidio app shows ChatGPT
  When the employee selects "Claude" under Web in the title menu
  Then the app shows the start page of Claude
  And the title shows Claude Web with the picker closed
  And the page starts directly below the title row
```

**First failure** — Both this scenario and the [opening scenario](#what-the-employee-sees)
reached the running app. Both failed when they tried to click the collapsed
title. All steps were defined. The old row had only the two product links.

**TB01 scope.** The [four constraints](#constraints-and-release-checks) apply
to the web picker. Only [switching](../../../../test/acceptance/product-switch.feature)
and [multi-window behavior](../../../../test/acceptance/app-windows.feature)
change. The window title and current web choice show the result. Keep existing
diagnostics, import rules and shared contracts. The title link stays private
to the isolated bar. Keyboard commands, outside dismissal, service logos,
pinning and Mac activation belong to later tickets.

| Level | Red | Green | Refactor |
| --- | --- | --- | --- |
| Unit | The closed bar lacks a title action. The open bar lacks an ordered Web group with one check. | Render both states in `ProductBarPage` from the offered products. | Share the escaped label and ID mapping. |
| Interface | Activating the title fails to open the picker or navigates away. | Intercept only recognized actions from the bar. Retain the isolated session and script restrictions. | Use one action lookup for ordinary and modified clicks. |
| Interface | The page loses height to the old row or covers the open picker. | In `AppWindow`, reserve the title height once. Expand the transparent bar above the page only while open. | Separate page bounds from overlay bounds. |
| Integration | Selecting a row leaves the menu open or shows the wrong title. | Route to `AppWindow.select` once, including reselect. Close and mark the visible product immediately. | Share the selection path with the View menu. |

**Implementation and checks on macOS, 16 December 2026**

- The [unit tests](../../../../test/unit/product-bar-page.test.ts) first failed
  on the missing title and Web group. The [bar tests](../../../../test/interface/product-bar.electron-test.ts)
  then caught a click that did nothing and a missing inset for the Mac buttons
  at 320 pixels. All seven unit tests and 14 bar tests passed after the fixes.
- The [window tests](../../../../test/interface/app-window.electron-test.ts)
  first found a second native title area and a picker clipped to 36 pixels.
  Only the title view now expands. Opening, resizing, switching and closing
  keep the page below the same 36-pixel row.
- The [slow-load integration test](../../../../test/integration/title-bar.electron-test.ts)
  passed on its first run. The picker and the View menu already share
  `AppWindow.select`. A late response cannot change the latest selection.
  Reselecting closes the picker with one redraw.
- Both new scenarios passed. All 15 switching and multi-window scenarios
  passed after the driver migration, including drafts, sign-in, background
  responses and restart.
- `bun run check` passed on macOS with 1,384 tests each in Node and Bun,
  196 Electron tests, 84 acceptance scenarios and all static checks.
  `bun run test:macos` passed the release checks, 29 interface tests and
  two packaged-app scenarios. Linux CI has not run on this change.
- In a visible development window with local sites, switching both ways,
  reopening the picker, resizing, native zoom and closing a second window
  worked. Double-clicking the empty title area zoomed and restored the window.
  Automated dragging moved neither this window nor the unchanged native
  one-product window. **Check with a mouse or trackpad** before sign-off.
  Drag the empty area before and after switching and resizing. Verify that
  the window moves and the title link still opens the picker.

### TB02. Switch from the keyboard

```gherkin
Scenario: The View menu opens the picker in the correct window
  Given two windows show ChatGPT
  And the second window was opened last
  When the employee chooses "Switch Agent…" in the View menu
  Then the picker opens in the second window only
  And ChatGPT is marked under Web
```

**First failure** — Both background windows opened and showed ChatGPT.
The [driver](../../../../test/fixtures/lucidio-app-driver.ts) could not find
**Switch Agent…** in the View menu. All steps were defined.

**TB02 scope and checks**

- **Behavior.** [The two-window scenario](../../../../test/acceptance/app-windows.feature)
  checks View → Switch Agent… in the newest window when neither has focus.
  Otherwise use the last focused window that is still open. Keep the direct
  shortcuts for the first nine web products. Open on the current choice.
  Test Tab, Shift+Tab, Up, Down and Enter in the bar, including selection
  from the keyboard after a switch. Escape and outside dismissal stay in TB03.
  Run the menu and window unit tests, Electron tests and acceptance suite.
- **Observability.** Verify the visible focus indicator, active check, page
  and title. Opening or moving focus alone must keep the draft and selection.
  No new audit event, key logging or service objective.
- **Architecture.** Keep menu routing in the shell and input handling inside
  the focused, script-free title view. Give focus only in normal windows.
  Keep existing import rules and run `bun run boundaries`.
- **Interface.** The command and focus changes stay within the app. No
  persisted setting or shared contract changes. Run `bun run contracts`
  and `bun run typecheck` as part of `bun run check`.

| Level | Red | Green | Refactor |
| --- | --- | --- | --- |
| Unit | The command is missing with two choices. | Offer it only when a picker exists. | Reuse the window's availability decision. |
| Unit | The open command cannot reach the last focused, non-closing window. | Route it through `AppWindows`. | Reuse the existing front-window lookup. |
| Interface | The focused bar cannot move from ChatGPT to Claude and activate it. | Support Tab, arrows and Enter in the bar. Focus the chosen page in normal windows only. | Keep key handling local to the focused bar. |

**Implementation and checks on macOS, 16 December 2026**

- [Menu tests](../../../../test/unit/app-menu.test.ts) caught the missing
  command and an invalid shortcut for product ten. [Window tests](../../../../test/unit/app-windows.test.ts)
  failed until the command used the same front window as product selection.
  Repeating the command keeps the picker open.
- The [Electron keyboard test](../../../../test/interface/product-bar.electron-test.ts)
  first found no focused choice. The Web group now uses native arrow
  navigation. The current link starts with focus. Tab and Shift+Tab move
  between the title and Web. Enter selects once. No script or key listener
  runs in the picker.
- The visible Mac test caught a second problem. After Cmd+2 then Cmd+1,
  reloading the title took focus from the draft. The title view now leaves
  focus changes to `AppWindow`. After the fix, switching from a ChatGPT
  draft to Claude and back with the keyboard preserved both drafts.
  Each prompt received the next keystroke without another click.
- In a separate Mac test with a normal window and a newer background
  window, only the first window opened the picker. After switching and
  resizing, the first window returned to its original draft. The background
  window kept its page and never received focus.
- The new acceptance scenario passed, followed by all 16 switching and
  multi-window scenarios. `bun run check` passed on macOS with 1,389 tests
  each in Node and Bun, 199 Electron tests, 85 acceptance scenarios and
  all static checks. `bun run test:macos` passed the release checks, 29
  interface tests and two packaged-app scenarios. Linux CI has not run
  on this change.

### TB03. Dismiss the picker safely

```gherkin
Scenario: The first outside click only closes the picker
  Given the title menu is open above a draft with a visible "Send" button
  When the employee presses "Send" outside the picker
  Then the picker closes
  And the page has sent nothing
```

**First failure** — The [Electron scenario](../../../../test/acceptance/title-bar.electron-test.ts)
opened the picker and clicked the center of the local Send button.
The picker stayed open. The [input fixture](../../../../test/fixtures/window-input.ts)
uses the bounds and stacking order of the window's visible views to deliver
each press at the same point. The test never clicks the button directly.

**TB03 scope and checks**

- **Behavior.** Use the executable scenario above and the bar and window
  interface tests. The first click on the page closes the picker. A second
  click at the same point reaches the page once. Escape returns focus to
  the title if it opened the picker, or to the conversation for a View
  command. A second title press also closes the picker. Losing window
  focus closes it without taking focus back. Run `bun run test:electron`.
- **Observability.** Check the title, fixed page bounds, draft, send count
  and focus. Dismissal saves no selection and adds no audit event, key
  logging or service objective.
- **Architecture.** Keep pointer and keyboard handling inside the isolated,
  script-free bar. The owning window handles loss of focus. Preserve the
  existing import rules and check them with `bun run boundaries`.
- **Interface.** Dismissal is local to the window. No changes to stored
  preferences, product pages, policy or capture contracts. Run
  `bun run contracts` and `bun run typecheck` through `bun run check`.

| Level | Red | Green | Refactor |
| --- | --- | --- | --- |
| Interface | The outside press leaves the picker open or triggers the page. | Consume the press and restore the row bounds. Verify the next press reaches the button exactly once. | Keep dismissal separate from product selection. |
| Interface | Escape leaves focus in the picker. | Close and restore the opener on Escape. | Reuse the close operation for a second title press. |
| Interface | Moving to another window leaves the overlay visible. | Close on blur without taking focus back. | Share dismissal while keeping focus restoration explicit. |

**Implementation and checks on macOS, 16 December 2026**

- After the first failure, the [bar tests](../../../../test/interface/product-bar.electron-test.ts)
  reproduced the missed click. The [page tests](../../../../test/unit/product-bar-page.test.ts)
  found no outside action. The open picker now accepts a click below the
  title and outside the panel without adding a Tab stop or selecting a product.
  The acceptance test uses a background window because a hidden page missed
  the second click. It passed three consecutive runs with the same assertions.
- Escape initially left the picker open. The bar now remembers the first
  opener and handles Escape only while focused. The [window tests](../../../../test/interface/app-window.electron-test.ts)
  caught the missing return to the visible conversation and a full-height
  overlay after blur. Blur now restores the 36-pixel row immediately, with no
  request for focus and no page reload.
- In a visible Mac window, two pairs of clicks over Send resulted in exactly
  two submissions to the local test site. Each first click kept the draft
  unsent. Escape returned to the title or the draft, and opening another
  window left focus there. Outside dismissal, Escape and switching windows
  also worked after changing products and resizing.
- `bun run check` passed on macOS with 1,408 tests each in Node and Bun,
  211 Electron tests including the new scenario, 85 Cucumber scenarios and
  all static checks. `bun run test:macos` passed the release checks, 29
  interface tests and two packaged-app scenarios. Linux CI has not run on
  this change.

### TB04. Recover from a failed picker

```gherkin
Scenario: The conversation remains usable after the open picker stops
  Given the employee has a draft "Hello" in Claude and the title menu is open
  When the title menu stops unexpectedly
  Then the employee can continue editing "Hello"
  And reopening the menu shows Claude selected
```

**First failure** — The [scenario](../../../../test/acceptance/title-bar.electron-test.ts)
opened the picker over a Claude draft. After the [fixture](../../../../test/fixtures/product-bar-harness.ts)
stopped the picker process, the title view still covered all 860 pixels of
the window. It should have shrunk to 36 pixels.

**TB04 scope and checks**

- **Behavior.** In the [Electron scenario](../../../../test/acceptance/title-bar.electron-test.ts),
  crash the open picker above a Claude draft. Release the overlay before
  loading the closed title. Keep the conversation, selection and draft.
  Restore typing only in an active normal window. In a visible Mac window,
  type one more character without clicking after recovery. Check that a
  replacement renderer cannot take focus back from the draft. If the
  title was already closed, preserve the focus of the visible page.
  The [bar tests](../../../../test/interface/product-bar.electron-test.ts)
  also cover failed loads. The [integration tests](../../../../test/integration/title-bar.electron-test.ts)
  cover superseded loads and shutdown. Run `bun run test:electron`.
- **Observability.** Report one shell diagnostic per current failure. Include
  only the operation, offered web ID and a fixed reason code. Exclude page
  data, addresses, exception text and stacks. Superseded loads and closing
  windows stay quiet. No audit event or service objective changes.
- **Architecture.** Keep recovery inside the isolated bar. Use the existing
  window callbacks for bounds and focus and the window's close guard. Try
  the closed title once per failure. If that load also fails, leave the
  page accessible and allow a later explicit action. Keep existing import
  rules and run `bun run boundaries`.
- **Interface.** Recovery changes no shared format or stored preference.
  Keep product capture and policy contracts unchanged. Run `bun run contracts`
  and `bun run typecheck` through `bun run check`.

| Level | Red | Green | Refactor |
| --- | --- | --- | --- |
| Interface | A crash leaves the page covered. | Shrink the view before reloading the closed bar. | Reuse the normal dismissal bounds. |
| Interface | A failed picker load leaves a transparent view intercepting input. | Release input immediately and report one safe reason. | Share recovery for both failures. |
| Integration | A late load overwrites the newest choice or tries to restore a closing window. | Ignore superseded completions and skip recovery during close. Keep the product view alive until normal shutdown. | Reuse the window's existing close guard. |
| Interface | On macOS a replacement title renderer can take focus back from the draft. | Keep the draft focused after the closed title loads. Never move focus after another selection, on blur or during shutdown. | Reuse the current load and focus checks. |
| Integration | A crash in the closed title interrupts typing on the page. | Return focus only if the page had it and the new title took it. | Use the same visible page lookup as Escape. |

**Implementation and checks on macOS, 16 December 2026**

- The bar tests caught the same full-height overlay on a crash and on a
  rejected load. Both paths now close the picker before loading the title
  once. A failed retry leaves the page usable. A later action can reopen
  the picker. A failed first load also recovers without requesting focus.
- The integration tests caught an old rejection closing a newer picker
  and an old success allowing a second retry. Only the current load can
  change recovery state. The window stops recovery as soon as it starts
  closing, while the product page stays alive until capture ends.
- In a visible Mac window, starting the replacement renderer took focus
  from the draft. This also happened with the picker closed. The bar now
  starts its retry and immediately returns focus, so a later load
  completion cannot move focus.
- On the local Claude test page, the draft accepted a character without
  another click after each of three failures. The open picker crashed,
  **View → Switch Agent…** failed to load, and the closed title crashed.
  Claude stayed selected. Switching to ChatGPT and back preserved the
  edited draft. Each shell diagnostic contained only `title-bar`,
  `claude-webapp` and `renderer-gone` or `load-failed`. Chromium also
  printed graphics warnings during the forced crash.
- All 78 focused Electron tests passed. `bun run check` passed on macOS
  with 1,408 tests each in Node and Bun, 231 Electron tests, 85 Cucumber
  scenarios and all static checks. `bun run test:macos` passed the release
  checks, 29 interface tests and two packaged-app scenarios. Linux CI has
  not run on this change.

### TB05. Identify services by logo and name

```gherkin
Scenario: Recognize a service even when its logo is missing
  Given ChatGPT has its service logo and Claude has no artwork
  When the employee opens the title menu
  Then ChatGPT shows its logo and Claude shows its initials
  And both choices have accessible names that include Web
```

**First failure** — The [scenario](../../../../test/acceptance/title-bar.electron-test.ts)
opened the real picker. Both marks were missing. It expected the ChatGPT
logo and the initial “C” beside Claude. The TB03 and TB04 scenarios passed.

**TB05 scope and checks**

- **Behavior.** Run the [Electron scenario](../../../../test/acceptance/title-bar.electron-test.ts)
  with a missing Claude icon key in the fixture. Ship both logos. Use
  the same mark in the title and the picker, with 16 and 20 logical pixels
  respectively. If artwork is missing, show the first letter of each of
  the first two words. Give each control a tooltip and an accessible name
  such as “Claude, Web”. Keep title width, row alignment, focus and the
  check mark stable. Check both appearances and widths of 320, 736 and
  1,024 pixels in the [bar tests](../../../../test/interface/product-bar.electron-test.ts).
- **Observability.** Check the rendered marks, keyboard focus and names
  in the accessibility tree. Confirm that no network requests leave the
  bar. Missing artwork needs no logging, audit event or service objective.
- **Architecture.** Bundle the two SVG paths from the selected design in
  the shell. [ProductBarPage](../../../../src/lucidio-app/shell/product-bar-page.ts)
  accepts only known keys for artwork, defaults to the product ID and
  escapes fallback text. Keep scripts and external resources blocked.
  Use the existing build and check the packaged archive with
  `bun run test:macos`. Keep current import rules. Run `bun run boundaries`.
- **Interface.** The optional icon key belongs to the title bar. No change
  to capture, policy, product eligibility or preferences. Check escaping
  and selection in the [page tests](../../../../test/unit/product-bar-page.test.ts).
  Run `bun run check` for contracts, types, Electron and Cucumber.

| Level | Red | Green | Refactor |
| --- | --- | --- | --- |
| Unit | A known icon key yields no mark and a missing key yields an empty space. | Map trusted keys to bundled artwork and use escaped initials otherwise. | Keep one fallback rule for titles and rows. |
| Interface | A logo hides the service name from assistive technology or shifts the title. | Give the control its full name and tooltip. Reserve a fixed logo slot and title width. | Scope the harness to the named control instead of parsing link text. |
| Unit and interface | Wide initials or letters that expand in uppercase overflow the mark. | Limit each word to one uppercase letter and keep a pair inside the icon slot. | Share the same rule for both sizes. |

Check both appearances, visible keyboard focus and zero network requests
from the bar. Verify artwork is present in the packaged files.

**Implementation and checks on macOS, 16 December 2026**

- The unit tests first found no service marks. The [bundled artwork](../../../../src/lucidio-app/shell/service-logos.ts)
  now uses the two paths from the selected design. Unknown keys produce
  escaped initials. Artwork cannot change which service a click opens.
- The next failure was the missing “Web” in the row names. The title
  and picker now share the full accessible name and tooltip. The tests
  distinguish the title from a Web choice by its position in the document.
  All 16 product switching and window scenarios passed.
- At 320 pixels, “WW” took more than 18 pixels in a 16-pixel slot.
  Two initials now use a smaller size, and each word contributes one
  letter even when an uppercase conversion gives two. The bar tests
  measure the text inside the title and row for “WW” and “東京”.
- In a visible Mac window, the title stayed 36 pixels high and the page
  stayed in place in dark mode at 320 pixels and light mode at 736 pixels.
  The arrow keys moved the focus ring while the check stayed on the
  active service. Enter switched services. The Mac accessibility tree
  showed “ChatGPT, Web” and “Claude, Web”. VoiceOver speech was not tested.
  Electron tests covered both appearances at all three widths, including
  1,024 pixels, and found no network requests from the bar.
- The [package test](../../../../test/interface/release-checks.macos-test.ts)
  first found no artwork module in the old archive. It now checks both
  SVG paths and compares the packaged file with the build byte for byte.
  The package still offers only released products.
- All 82 focused Electron tests passed. `bun run check` passed on macOS
  with 1,411 tests each in Node and Bun, 235 Electron tests, 85 Cucumber
  scenarios and all static checks. `bun run test:macos` passed the release
  checks, 30 interface tests and two packaged-app scenarios. Linux CI has
  not run on this change.

### TB06. Pin the menu for direct switching

```gherkin
Scenario: Pin shortcuts without moving the draft
  Given the Lucidio app offers ChatGPT and Claude
  And the employee typed the draft "Hello" in ChatGPT
  When the employee pins the title menu
  Then the picker closes and the title row shows ChatGPT and Claude shortcuts
  And the ChatGPT page keeps its size, position and draft
  And Claude received no request
```

**First failure** — The [scenario](../../../../test/acceptance/product-switch.feature)
opened the real picker over “Hello” and found no visible **Pin menu** link.
All steps were defined. The [direct switch scenario](#2-pin-the-row-and-remember-the-choice)
later reached the pinned Claude shortcut, but ChatGPT stayed on screen.

**TB06 scope and checks**

- **Behavior.** Start unpinned. In [product switching](../../../../test/acceptance/product-switch.feature),
  pin above a ChatGPT draft, then check unpinning and direct selection.
  Pin and unpin close the picker. The 36-pixel row, page bounds, document
  and draft stay in place. Keep the full picker available from the title.
  Preserve the pin through a bar failure. Check keyboard access, focus,
  both appearances at widths of 320, 736 and 1,024 pixels in
  [Electron](../../../../test/interface/product-bar.electron-test.ts).
- **Observability.** Check the visible title, active shortcut, picker
  check, focus and local site requests. Pinning alone must never select
  a product, save a product choice or load a page. Keep the existing
  recovery diagnostics. No new log, audit event or service objective.
- **Architecture.** [ProductBar](../../../../src/lucidio-app/shell/product-bar.ts)
  owns one pin flag per window. Use the script-free
  [bar page](../../../../src/lucidio-app/shell/product-bar-page.ts), existing
  artwork and existing window callbacks. The [integration tests](../../../../test/integration/title-bar.electron-test.ts)
  check the same web selection path with the picker open and closed.
  Keep the dependency rules and run `bun run boundaries`.
- **Interface.** Only accept actions present in the current bar. Test
  the private links in the [page tests](../../../../test/unit/product-bar-page.test.ts).
  Keep preferences, product eligibility, capture and policy unchanged.
  TB07 and TB08 cover inheritance and storage. TB09 covers overflow
  counts. Run `bun run check` for contracts, types, Electron and Cucumber,
  and `bun run test:macos` for the packaged app.

| Level | Red | Green | Refactor |
| --- | --- | --- | --- |
| Unit | Pinning cannot produce a single row of labeled Web shortcuts with one active mark. | Render the pinned row and a filled unpin control in offer order. | Reuse TB05's marks and accessible names. |
| Interface | Pin and unpin cannot close the picker while preserving page bounds. | Change the window's pin state and redraw only the bar. Support unpinning from the row and the picker. | Use one operation to set the requested state. |
| Integration | Selecting a shortcut fails to update the active mark in place. | Route through the web selection path, including when the picker is open. | Share the selected ID with the title and picker. |

Verify unpinning restores the compact title with the same draft. Keep the
single-destination and recovery checks green with the pin set.

```gherkin
Scenario: Unpin shortcuts without moving the draft
  Given the Lucidio app offers ChatGPT and Claude
  And the employee typed the draft "Hello" in ChatGPT
  And the employee pinned the title menu
  When the employee unpins the menu from the title row
  Then the compact ChatGPT title returns without shortcuts
  And the ChatGPT page keeps its size, position and draft
  And Claude received no request
```

**Implementation and checks on macOS, 16 December 2026**

- The first unit test found no pinned shortcuts. The bar now reuses the
  Web choices in offer order, with one highlighted and underlined shortcut.
  The picker has a **Pin menu** or **Unpin menu** link, and the pinned row
  has a filled pin. The page rejects actions that are absent in that state.
- The [window test](../../../../test/interface/app-window.electron-test.ts)
  found the new control, but activating it left the picker open. Each bar
  now keeps its own pin choice. Pinning and unpinning redraw only that bar
  and request focus for the visible page only in the active window. A
  second window kept its own layout. The same code passed the unpin
  scenario. In both scenarios the draft, page bounds and document stayed
  the same, and Claude received no requests.
- A shortcut click saved no selection. The page rejected web links when
  the picker was closed. It now accepts an offered Web choice when the
  picker is open or the menu is pinned. The [integration test](../../../../test/integration/title-bar.electron-test.ts)
  confirmed one selection per click. Switching redrew the 36-pixel row
  once, with the icons in the same positions. Selecting the current
  shortcut again kept the closed row intact. All three scenarios passed.
- Two earlier click tests also failed on the TB05 code in a background
  window. The [test fixture](../../../../test/fixtures/product-bar-harness.ts)
  now emulates document focus on the loaded test page. The original
  assertions passed on three consecutive runs. The app has no focus
  emulation.
- Background app checks passed at 320, 736 and 1,024 pixels in both
  appearances with the local sites. Pinning, switching away and back,
  then unpinning kept the same document and editable draft. The page
  stayed 36 pixels below the top edge. The Mac was locked during TB06.
  [TB07](#tb07-inherit-the-pin-in-new-windows) later verified focus in
  a visible window. Native controls, full screen and VoiceOver still
  need a manual check for the pinned row.
- `bun run check` passed on macOS with 1,415 tests each in Node and Bun,
  242 Electron tests, 88 Cucumber scenarios and all static checks.
  `bun run test:macos` passed the release checks, 30 interface tests
  and two packaged-app scenarios. Linux CI has not run on this change.

### TB07. Inherit the pin in new windows

```gherkin
Scenario: One window changes the default without changing its neighbor
  Given the first window shows ChatGPT and the second shows Claude
  And both menus are unpinned and Claude was selected last
  And the employee pinned the menu in the first window
  When the employee opens a new window
  Then the new window shows Claude with shortcuts pinned
  And the second window still shows Claude without shortcuts
```

**First failure** — The [scenario](../../../../test/acceptance/app-windows.feature)
confirmed that the first window showed ChatGPT with shortcuts and the
second showed Claude without them. The third window opened Claude with
the correct title, but its shortcut list was empty.

**TB07 scope and checks**

- **Behavior.** Start unpinned. In [multiple windows](../../../../test/acceptance/app-windows.feature),
  select Claude in the second window and pin the first. A new window
  must show Claude with shortcuts. Repeat with the actions reversed.
  Unpinning sets the default for the next window. All other open windows
  keep their own rows and pages.
- **Observability.** Check the visible page, title and active shortcut in
  each window. Count product saves and explicit pin changes in tests.
  Opening a window or recovering its bar must not change either default.
  Keep existing diagnostics and [audit records](../../../spec/log-structure.md).
  No new log, metric or service objective.
- **Architecture.** The [shell](../../../../src/lucidio-app/component.yaml)
  already shares one [AppState](../../../../src/lucidio-app/shell/app-state.ts)
  across all windows. Keep the pin default there in memory. Use the same
  [window initialization](../../../../src/lucidio-app/shell/app-window.ts)
  for every window. Each [ProductBar](../../../../src/lucidio-app/shell/product-bar.ts)
  takes a copy and reports only explicit pin and unpin actions. Verify with
  the [title bar integration tests](../../../../test/integration/title-bar.electron-test.ts)
  and `bun run boundaries`. No dependency rule changes.
- **Interface.** Add a separate pin operation to the internal
  [selection state](../../../../src/lucidio-app/shell/window-pages.ts).
  Check independent choices in [unit tests](../../../../test/unit/app-window-selection.test.ts)
  and the unchanged file format in [state tests](../../../../test/interface/app-state.test.ts).
  Persistence belongs to TB08. The project contracts, policy, product
  eligibility and capture stay unchanged. Run `bun run check` for contracts,
  types, tests and static checks, and `bun run test:macos` for packaging.

| Level | Red | Green | Refactor |
| --- | --- | --- | --- |
| Unit | A pin change cannot update the default independently of the last web choice. | Keep the last explicit pin choice in shared in-memory state. | Give pin and product changes separate operations. |
| Interface | The shared app state has no pin default. | Start unpinned and keep the choice in memory. | Keep the existing product file and writer. |
| Integration | A new window ignores that default or the change alters both existing rows. | Copy the default at window creation. Update it only on an explicit pin or unpin. | Use the same initialization for the first and later windows. |

Check both action orders and the effect of an explicit unpin.

```gherkin
Scenario: Selecting a web product in an unpinned window preserves the pinned default
  Given two windows show ChatGPT
  And the employee pinned the menu in the first window
  And the employee selected "Claude" under Web in the title menu of the second window
  When the employee opens a new window
  Then the new window shows Claude with shortcuts pinned
  And the second window still shows Claude without shortcuts

Scenario: Unpinning changes the default for future windows only
  Given the Lucidio app shows ChatGPT
  And the employee pinned the menu in the first window
  And the employee opened a new window
  And the employee selected "Claude" under Web in the title menu of the second window
  And the second window shows Claude with shortcuts pinned
  And the employee unpinned the menu in the first window
  When the employee opens a new window
  Then the new window shows Claude without shortcuts
  And the second window still shows Claude with shortcuts pinned
```

**Implementation and checks on macOS, 16 December 2026**

- The [unit test](../../../../test/unit/app-window-selection.test.ts) first
  failed because a window could not report a pin change separately from
  a product choice. Each window now reads both defaults when it opens.
  Pinning the first window kept Claude as the last choice and made no
  page requests or product saves.
- The [state test](../../../../test/interface/app-state.test.ts) found no
  initial pin value. In TB07 each app session started unpinned. Pinning kept
  the saved product file and its contents intact. All 18 selection tests
  and 19 state tests passed in both Node and Bun.
- The [integration test](../../../../test/integration/title-bar.electron-test.ts)
  still found no shortcuts in the new window. Each bar now starts with
  the window's copy of the default. Only explicit pin and unpin actions
  report a change. Recovering the unpinned bar in the second window
  kept that window unpinned. The third showed Claude with shortcuts.
  The test counted one product save and one pin action.
- Both additional scenarios passed with that implementation. To check
  the assertions, we tested two temporary copies. Reporting a window's
  pin on web selection failed the reverse order check. Ignoring unpin
  failed the last scenario. The unchanged app passed all three.
- We used **File → New Window** in the visible Mac app with local sites.
  The first window kept its ChatGPT draft and regained input focus after
  pinning and unpinning. The second showed Claude without shortcuts.
  The third opened with Claude pinned and kept its shortcuts after the
  first window unpinned. The fourth opened with Claude unpinned.
  Desktop automation could not confirm ⌘N or native title dragging.
- A separate desktop check showed a blank window while Electron reported
  the page as hidden. With the page visible, the new ChatGPT window
  rendered the same pinned row as the first. Electron screenshots of
  the two rows matched byte for byte. On TB06 the new row was compact.
- `bun run check` passed on macOS with 1,417 tests each in Node and Bun,
  243 Electron tests, 91 Cucumber scenarios and all static checks.
  `bun run test:macos` passed the release checks, 30 interface tests
  and both packaged-app scenarios. Linux CI has not run on this change.

### TB08. Restore the pin after restart

```gherkin
Scenario: Restart with the last web product and pin choice
  Given the Lucidio app offers ChatGPT and Claude
  And the employee pinned the title menu in ChatGPT
  And the employee selected the Claude Web shortcut
  When the employee restarts the Lucidio app
  Then the Lucidio app shows Claude with the shortcuts pinned
```

**First failure** — The [restart scenario](../../../../test/acceptance/product-switch.feature)
showed both shortcuts with Claude marked before quit. After restart the
Claude page and closed title returned, but the shortcut list was empty.

**TB08 scope and checks**

- **Behavior.** In [product switching](../../../../test/acceptance/product-switch.feature),
  restart after pinning and selecting Claude. Check the visible page,
  closed title and marked shortcuts. Repeat after an explicit unpin.
  In [multiple windows](../../../../test/acceptance/app-windows.feature),
  select Claude in one window and pin ChatGPT in another. Restart with
  Claude pinned. With one destination, keep the native title.
- **Observability.** Report one `app-state` diagnostic with reason
  `save-failed` per failed preference write. Add the system error code,
  such as `ENOSPC`, when the error has one. Exclude paths, file contents
  and raw exceptions. Keep the in-memory choices for later windows and
  the last successful file for restart. Test both failures in the
  [selection tests](../../../../test/unit/app-window-selection.test.ts)
  and a failed pin in [Electron](../../../../test/integration/title-bar.electron-test.ts).
  No [audit record](../../../spec/log-structure.md) or service objective changes.
- **Architecture.** Only [AppState](../../../../src/lucidio-app/shell/app-state.ts)
  reads or writes the file. Use the shared state from TB07. Keep the
  [window selection code](../../../../src/lucidio-app/shell/window-pages.ts)
  responsible for reporting a failed save. Keep disk access out of the
  title bar. Check the existing [import rules](../../../../.dependency-cruiser.json)
  with `bun run boundaries`.
- **Interface.** The private version 1 file stays inside the
  [app](../../../../src/lucidio-app/component.yaml). Read an optional
  `switcherPinned` boolean. Only `true` enables it. Validate `lastProduct`
  independently against the offers. Ignore both fields for unreadable
  files or an unsupported version. Every explicit choice writes the
  current version, product ID and boolean together. Keep atomic replacement
  and mode `0600`. Check [file compatibility](../../../../test/interface/app-state.test.ts)
  and read the new file with the previous reader. No shared TypeSpec
  boundary changes. Run `bun run check` for contracts, types, tests and
  static checks, then `bun run test:macos` for packaging.

| Level | Red | Green | Refactor |
| --- | --- | --- | --- |
| Interface | A version 1 file with `switcherPinned` set to true restores an unpinned row. | Read the optional boolean independently of the offered web ID. | Parse the file once and apply each fallback separately. |
| Interface | Saving the pin then the product, or the reverse, loses one choice on reopen. | Persist both current values on either change. Update the exact file-shape test. | Reuse the atomic writer and mode `0600`. |
| Unit | A save throws out of the pin handler or the error includes a private path. | Catch both save failures and report only a fixed operation and reason. | Keep page load errors separate from preference errors. |
| Integration | A failed pin write loses the in-memory choice or leaks details in diagnostics. | Keep the choice for new windows and report a safe save failure. | Share the failure reporting path. |

Check missing, malformed and old files, stale IDs and an explicit unpin
followed by restart. An older reader must still recover the web ID.

```gherkin
Scenario: Restart after unpinning the menu
  Given the Lucidio app offers ChatGPT and Claude
  And the employee pinned the title menu in ChatGPT
  And the employee selected the Claude Web shortcut
  And the employee unpinned the menu from the title row
  When the employee restarts the Lucidio app
  Then the compact Claude title returns without shortcuts

Scenario: Restart with choices from two different windows
  Given the first window shows ChatGPT and the second shows Claude
  And both menus are unpinned and Claude was selected last
  And the employee pinned the menu in the first window
  When the employee restarts the Lucidio app
  Then the Lucidio app shows Claude with the shortcuts pinned

Scenario: New windows still inherit choices when saving fails
  Given the Lucidio app shows ChatGPT
  And the app cannot save preferences
  And the employee selected "Claude" under Web in the title menu
  And the app reported a preference save failure without private details
  And the employee pinned the title menu
  When the employee opens a new window
  Then both windows show Claude with shortcuts pinned
  And the app reported a preference save failure without private details
```

The last two scenarios use the existing two-product background in
[multiple windows](../../../../test/acceptance/app-windows.feature).
Block writes only inside the [driver's temporary data folder](../../../../test/fixtures/lucidio-app-driver.ts).

**Implementation and checks on macOS, 16 December 2026**

- The reader lost a valid pin with both valid and stale product IDs.
  It now reads the file once and checks the two fields separately.
  The first writer tests also showed that pinning created no file and
  product saves omitted the pin. Both actions now use one atomic writer.
  All 25 [state tests](../../../../test/interface/app-state.test.ts)
  passed on Node and Bun, including recovery after a blocked write.
- The restart, explicit unpin and two-window scenarios passed. Six
  additional app starts with local sites checked the restored row, stale
  product, old file, invalid pin, unknown version and single destination.
  Startup left each file unchanged. With one offer the page used the
  full window, even with a saved pin.
- The reader from commit `82c99c7` recovered Claude from the new file
  without rewriting it. Saving with that older build removed the pin.
  The current reader then restored the older build's product unpinned.
- The failed-save scenario first exposed a raw file error on product
  selection. The [unit tests](../../../../test/unit/app-window-selection.test.ts)
  also found an uncaught pin error. Both saves now report only
  `app-state` and `save-failed`. The [window test](../../../../test/integration/title-bar.electron-test.ts)
  confirmed one report per failure. The draft survived pinning and
  unpinning, and later windows used both current choices.
- With writes blocked in a temporary data folder, an unpin changed the
  next window. Restart restored the last successful save with Claude
  pinned. After another failed unpin, the next successful product change
  saved both choices. Restart then opened ChatGPT unpinned.
- `bun run check` passed on macOS with 1,424 tests each in Node and Bun,
  244 Electron tests, 95 Cucumber scenarios and all static checks.
  `bun run test:macos` passed the release checks, 30 interface tests
  and both packaged-app scenarios. The four TB08 scenarios also passed
  with `LUCIDIO_WINDOW=normal` (42 steps). The Mac was locked, so this
  was an automated run. Linux CI has not run on this change.

### TB09. Keep every shortcut reachable in a narrow window

```gherkin
Scenario: Reach a hidden web choice through the overflow count
  Given eight web shortcuts are pinned in their offered order
  And the window has room for two shortcuts and the overflow control
  When the employee chooses the fifth web agent through "+6"
  Then the title identifies the fifth agent
  And the first two shortcuts stay in their original positions
```

**First failure** — The [acceptance test](../../../../test/acceptance/title-bar.electron-test.ts)
showed all eight shortcuts at 800 pixels. At a width with room for two
shortcuts and a count, it found no **+6** control. The three existing
scenarios passed. Use display keys for the eight choices and the two
local sites for page switches. Keep the test keys out of the catalog
and capture contract.

**TB09 scope and checks**

- **Behavior.** Start with the [Electron acceptance test](../../../../test/acceptance/title-bar.electron-test.ts).
  Keep the first shortcuts in offer order. Shorten the title before
  hiding icons. Keep space for the native controls, the pin and a
  28-pixel drag area. Show all shortcuts if they fit. Otherwise reserve
  room for **+N** and show as many shortcuts as fit, starting with the
  first. If none fit, omit the Web label and count. Keep the title and
  pin. The count opens the full picker. Keep its headings visible when scrolling.
  Check the selected item on reopening, focus, and widening without jumps
  or page loads in [Electron](../../../../test/interface/product-bar.electron-test.ts).
- **Observability.** Check visible and accessible names, bounds, the
  selected ID, the picker check and the number of callbacks. Verify
  resizing alone never chooses a service, saves state, reloads a document
  or logs an [audit event](../../../spec/log-structure.md). Keep recovery
  diagnostics unchanged. No new service objective.
- **Architecture.** Keep the ordered choices in the [bar page](../../../../src/lucidio-app/shell/product-bar-page.ts).
  Derive responsive CSS and link availability from one set of width
  rules. Use the [bar's](../../../../src/lucidio-app/shell/product-bar.ts)
  current view width when checking actions. Keep scripts and network
  access disabled. Scope display keys to the bar and [test fixture](../../../../test/fixtures/product-bar-harness.ts).
  Use only the two existing web products for real [window tests](../../../../test/integration/title-bar.electron-test.ts).
  Keep the catalog, capture IDs and [dependency rules](../../../../.dependency-cruiser.json)
  unchanged. Run `bun run boundaries`.
- **Interface.** The count uses the existing picker. Reject unoffered
  IDs and hidden shortcuts when the picker is closed. Check exact fits
  and one pixel below in [unit tests](../../../../test/unit/product-bar-page.test.ts).
  Verify the existing [number shortcuts](../../../../test/unit/app-menu.test.ts)
  through digit 9. No public interface, shared TypeSpec contract or
  preference change. Run `bun run check` and `bun run test:macos`,
  then record the [release checks](#constraints-and-release-checks).

| Level | Red | Green | Refactor |
| --- | --- | --- | --- |
| Unit | At the first width below an exact fit, the last icon overlaps a control or the count is wrong. | Reserve native controls, drag area, title, pin and any needed count. Fit as many shortcuts as possible in order. | Keep one width calculation for render and resize. |
| Unit | A tenth web item gets an invalid number shortcut in the View menu. | Keep every item. Assign digits only to the first nine. | Keep numbering in the web menu builder. |
| Interface | Narrowing hides a choice permanently or wraps the row. | Open the complete picker from **+N**. If no icon fits, leave the title and pin. Scroll long lists below the headings. | Reuse the title's open action. |
| Integration | Choosing a hidden entry or widening loses the active mark or changes order. | Select by ID in the full list. Resize without changing selection. | Derive visible entries from the unchanged offers. |

Check all eight fit again after widening. Run the [release checks](#constraints-and-release-checks)
for web switching. The Mac launcher is independent of this release.

**Implementation and checks on macOS, 16 December 2026**

- The first width test accepted a shortcut below the space needed for
  one shortcut and the count. The [page](../../../../src/lucidio-app/shell/product-bar-page.ts)
  now uses the same breakpoints for CSS and link checks. Each shortcut
  occupies 34 × 28 logical pixels. At 349 pixels on Mac, two shortcuts
  and **+6** fit. All eight fit at 519 pixels. One pixel below that,
  the row shows six shortcuts and **+2**. The last icon takes the same
  space as **+1**, so the row always shows the icon when it fits.
- The bar accepts display keys separately from control links. The tests
  include a key named `pin`, two-digit counts, the first and last widths
  of each layout, and both native insets. All 20 page tests passed in
  Node and Bun. The [existing tenth-product test](../../../../test/unit/app-menu.test.ts)
  already verified the first nine accelerators and a clickable tenth
  item on both runners. The View menu needed no change.
- Click and Enter first failed to open the picker from **+6**. Both
  now open the full list. Arrow keys scroll to the eighth choice below
  the headings. Escape returns focus to the count, or to the title if
  the count has disappeared. The [acceptance test](../../../../test/acceptance/title-bar.electron-test.ts)
  selected the fifth choice, saw its check on reopening and restored
  all eight shortcuts in order after widening.
- The [window test](../../../../test/integration/title-bar.electron-test.ts)
  first found shortcuts still visible at 300 pixels on Mac. With just
  the title and pin visible, the employee can select Claude from the
  title. Widening then restores the active mark. The ChatGPT draft
  and Claude document stayed intact. Resizing did not save a preference
  or reload the title or conversation.
- The six new Electron tests passed eight consecutive runs. A review
  test then found that the link check ignored the width in the page
  state and accepted a hidden shortcut at 314 pixels. Rendering and
  link checks now read the same width from that state.
- In light and dark mode at 320, 736 and 1,024 pixels, opening, pinning
  and unpinning kept the page 36 pixels below the top edge. A Mac test
  window went from 300 pixels to full screen and back. Both shortcuts
  appeared and disappeared as expected. The draft survived. At 360
  pixels, the native window buttons were clear of the controls.
- Five pin, switch and restart scenarios passed with `LUCIDIO_WINDOW=normal`
  (48 steps). `bun run test:macos` passed the release checks, 30 interface
  tests and both packaged-app scenarios.
- `bun run check` passed on macOS with 1,429 tests each in Node and Bun,
  250 Electron tests, 95 Cucumber scenarios and all static checks.
  Run the desktop preview separately. Giving it focus during an earlier
  run interfered with the background window test.
- Before release, check dragging with a mouse or trackpad and listen
  to the overflow control and menu in VoiceOver. Desktop automation
  could verify the button positions but could not drag the window.
  Linux CI has not run on this change.

### TB10. Distinguish two destinations with the same name

```gherkin
Scenario: Open Claude for Mac while keeping a Claude web draft
  Given Claude Web is the only web product and Claude for Mac is available
  And the employee typed the draft "Hello" in Claude Web
  When the employee chooses Claude under Mac apps
  Then the Claude Mac app is requested once
  And the Claude web page keeps its draft and selected mark
```

**First failure** — The [acceptance test](../../../../test/acceptance/title-bar.electron-test.ts)
opened the local Claude page with one web offer and one
[fake Mac app](../../../../test/fixtures/fake-mac-apps.ts). It failed with
“The window has no title bar.” The window counted only web products.
The other four title bar scenarios passed.

**TB10 scope and checks**

- **Behavior.** Run the scenario above in the [Electron acceptance suite](../../../../test/acceptance/title-bar.electron-test.ts)
  against a local Claude page. Show **Web** and **Mac apps** side by side.
  Keep each group reachable by keyboard and at narrow widths. Use a
  check only for the current web page and an outward arrow for a Mac app.
  Pin both groups in that order. Count hidden entries across both groups
  and omit a group label when none of its icons fit. Repeat the
  [overflow check](#tb09-keep-every-shortcut-reachable-in-a-narrow-window).
  The View menu opens the same picker. When both groups are available,
  label direct web items with “(Web)”. Only web items get number keys.
  Check the title, menu and pin in `bun run test:electron`.
- **Observability.** Check the group names, accessible links, active mark
  and one request for the offered Mac ID. The [window tests](../../../../test/integration/title-bar.electron-test.ts)
  check the draft, title, web requests, capture sessions and saved state
  before and after. No new [audit event](../../../spec/log-structure.md),
  diagnostic or service objective. Failure reporting belongs to TB11.
- **Architecture.** Keep both groups in the [shell](../../../../src/lucidio-app/component.yaml).
  [AppWindow](../../../../src/lucidio-app/shell/app-window.ts) and the
  [View menu](../../../../src/lucidio-app/shell/app-menu.ts) share the
  availability rule. Require a web choice and at least two destinations.
  Exclude traffic recording and sign-in windows. Keep web pages and
  storage independent of Mac actions. Only tests supply a fake launcher.
  No discovery, OS launcher dependency or release catalog change.
  Keep [import rules](../../../../.dependency-cruiser.json) and check
  them with `bun run boundaries`.
- **Interface.** The [bar](../../../../src/lucidio-app/shell/product-bar.ts)
  gets optional Mac offers and a callback within the shell. Accept
  only an exact link for a visible choice from the isolated bar. Resolve
  the kind and ID from the offers. Close the picker before requesting
  the app. Reject unknown targets and vendor-page requests. Check these
  rules in the [page tests](../../../../test/unit/product-bar-page.test.ts)
  and [bar tests](../../../../test/interface/product-bar.electron-test.ts).
  This internal callback adds no process boundary, preference or shared
  [capture](../../../../contracts/lucidio-app/capture-record.tsp) or
  [policy](../../../../contracts/lucidio-app/policy-file.tsp) format.
  Run `bun run check` and `bun run test:macos`.

| Level | Red | Green | Refactor |
| --- | --- | --- | --- |
| Unit | The same service name collapses two choices into one. | Give each offer a kind and ID. Count both and preserve order within each group. | Share the availability decision between title and View menu. |
| Interface | A user cannot tell which Claude opens separately. | Add the Mac apps heading, outward arrow and distinct accessible names. Group pinned icons the same way. | Reuse one row renderer with a destination-specific indicator. |
| Integration | The Mac action selects a web page or changes startup state. | Dispatch the offered Mac ID to the launcher once and close the picker. Leave web selection, capture and storage alone. | Keep web and Mac effects in separate handlers. |

Exercise both choices from the picker and pinned row. Reject unknown IDs and
requests from vendor pages. Repeat TB09 with five web and three Mac entries.
Assert that sign-in windows and traffic recording still omit the switcher.

**Implementation and checks on macOS, 16 December 2026**

- The first unit tests found that a Mac offer did not enable the picker
  and its link had no action. The [page](../../../../src/lucidio-app/shell/product-bar-page.ts)
  and [menu](../../../../src/lucidio-app/shell/app-menu.ts) now count both
  groups. Even identical names and IDs resolve to separate actions.
  The 26 [page tests](../../../../test/unit/product-bar-page.test.ts) and
  19 [menu tests](../../../../test/unit/app-menu.test.ts) passed in Node and Bun.
- Electron first found no “Open Claude, Mac app” link. The picker and
  pinned row now show both groups. With five web offers and three Mac
  offers, **+6** opened the complete picker. Tab moved between groups.
  Arrow keys and Enter opened a hidden Mac choice. Widening restored
  all eight shortcuts with the fifth web choice still marked. With
  one web and one Mac offer, **+1** fits before the Mac label and icon.
- The [window tests](../../../../test/integration/title-bar.electron-test.ts)
  first found no Mac choice in an existing web picker. Now the bar
  closes and requests the app once. The acceptance test kept the
  Claude draft “Hello” and its web check. From ChatGPT, requesting
  Claude for Mac left Claude Web unloaded. The title, saved choice
  and capture sessions stayed unchanged. Following the same link
  from a vendor page made no app request. Sign-in windows and traffic
  recording showed no switcher.
- At 300 × 145 pixels only 23 pixels of the first row were visible.
  Reducing the spacing in short windows kept both headings and both
  40-pixel rows visible. The [regression test](../../../../test/interface/product-bar.electron-test.ts)
  passed five more times. In light and dark mode at 320, 736 and
  1,024 pixels, the native View menu opened the picker. Pinning,
  requesting an app and unpinning kept the original draft, document
  and 36-pixel page inset.
- `bun run test:macos` passed the release checks, 30 Mac interface
  tests and both packaged-app scenarios. Only fixtures supplied Mac
  offers. Actual installation checks, activation and return to Lucidio
  remain in TB13.
- `bun run check` passed on macOS with 1,438 tests each in Node and Bun,
  260 Electron tests, 95 Cucumber scenarios and all static checks.
  Linux CI, VoiceOver speech and the manual drag check remain open.

### TB11. Explain a failed Mac launch and allow retry

```gherkin
Scenario: Claude disappears after the picker opens
  Given the picker offers Claude for Mac and ChatGPT contains a draft
  And Claude for Mac is no longer installed
  When the employee chooses Claude under Mac apps
  Then Lucidio explains that Claude could not open
  And the ChatGPT draft is still available
```

**First failure** — The [acceptance test](../../../../test/acceptance/title-bar.electron-test.ts)
set the fake launcher to unavailable after the picker opened. The bar
requested Claude once. Electron found no visible alert within five
seconds. The other five title bar scenarios passed.

**TB11 scope and checks**

- **Behavior.** First run the scenario above in the
  [Electron acceptance suite](../../../../test/acceptance/title-bar.electron-test.ts).
  Close the picker before requesting the app. On failure, show a short
  alert below the title. Name the Mac app, explain the problem and
  offer **Dismiss** and **Try again**. Dismiss, Escape or the first
  outside click restores page input. A retry requests only the same
  app. Selecting it again from the picker or pinned row also retries.
  Keep the web draft, title, pin, page bounds, saved choice and capture
  intact. Verify both outcomes in the [window tests](../../../../test/integration/title-bar.electron-test.ts).
- **Observability.** Report each failure once through the shell diagnostic
  callback with operation `mac-app`, the offered app ID and reason
  `unavailable` or `failed`. Never show or log raw errors or paths.
  Check the accessible message and diagnostic in the
  [bar tests](../../../../test/interface/product-bar.electron-test.ts).
  No new [audit event](../../../spec/log-structure.md) or service objective.
- **Architecture.** Keep result handling in the [shell](../../../../src/lucidio-app/component.yaml).
  The [bar](../../../../src/lucidio-app/shell/product-bar.ts) owns the
  alert for its window. Reuse its isolated, script-free view and
  [window](../../../../src/lucidio-app/shell/app-window.ts) focus rules.
  Only the [fake launcher](../../../../test/fixtures/fake-mac-apps.ts)
  supplies apps. No OS integration or [dependency rule](../../../../.dependency-cruiser.json)
  change. Run `bun run boundaries`. Duplicate requests belong to TB12.
- **Interface.** The internal launcher accepts an offered ID and returns
  `opened`, `unavailable` or `failed` asynchronously. Treat thrown or
  rejected errors as `failed`. Check the [result](../../../../src/lucidio-app/shell/mac-app-launch.ts)
  in [unit tests](../../../../test/unit/mac-app-launch.test.ts) on Node and Bun.
  The [bar page](../../../../src/lucidio-app/shell/product-bar-page.ts)
  accepts a retry only while its alert is visible. Resolve the target
  from the window state. Test links and escaped names in the
  [page tests](../../../../test/unit/product-bar-page.test.ts).
  No new external interface, preference or shared TypeSpec contract.
  Keep the [capture](../../../../contracts/lucidio-app/capture-record.tsp)
  and [policy](../../../../contracts/lucidio-app/policy-file.tsp) formats.
  Run `bun run check` and `bun run test:macos`.

| Level | Red | Green | Refactor |
| --- | --- | --- | --- |
| Unit | An unavailable app or failed activation has no safe result for the window. | Distinguish unavailable and failed outcomes and map each to a safe reason. | Keep raw OS errors outside the view. |
| Interface | The failure cannot be read or dismissed after the picker closes. | Show a brief, accessible message in Lucidio. Restore page input on dismissal. | Reuse the bar's dismissal behavior. |
| Integration | A retry keeps the error or opens a web alternative. | Retry the same app ID on the next explicit choice. Clear the message on success. | Share the first and subsequent activation paths. |

**Implementation and checks on macOS, 16 December 2026**

- Six of seven [launcher tests](../../../../test/unit/mac-app-launch.test.ts)
  failed before result handling. All seven now pass in Node and Bun.
  Only offered IDs reach the launcher. An unavailable app gets an
  installation hint. For other failures, Lucidio suggests trying again
  or opening the app from Applications. Rejected promises, thrown errors
  and unexpected results expose no error details.
- The [acceptance scenario](../../../../test/acceptance/title-bar.electron-test.ts)
  now finds “Couldn’t open Claude for Mac” and both actions. The draft
  stays “Hello” in ChatGPT. The alert uses the title view. It does not
  move the page. The app name wraps on narrow windows and both actions
  fit at 300 × 145 pixels.
- The [window tests](../../../../test/integration/title-bar.electron-test.ts)
  caught two focus errors. Dismissal now returns keyboard input to the
  page. If loading the alert itself fails, the collapsed title cannot
  take focus. A delayed failure cannot replace a reopened picker.
- **Try again**, the picker and the pinned shortcut each requested the
  same Mac ID once per explicit choice. Success left the alert closed.
  Claude Web received no request. No preference write or new capture
  session occurred. The shell reported each failure once.
- All 78 title bar Electron tests passed together. One separate visible
  window run timed out waiting for an alert. Four consecutive reruns
  passed in light and dark mode at 320, 736 and 1,024 pixels. Each run
  checked Escape, Dismiss, the outside click and keyboard retry. The
  test typed into the original draft after every action.
- `bun run test:macos` passed the release checks, 30 Mac interface tests
  and both packaged-app scenarios. Activation used the fake launcher.
  No real Mac app was opened.
- `bun run check` passed on macOS with 1,449 tests each in Node and Bun,
  271 Electron tests, 95 Cucumber scenarios and all static checks.
  Linux CI, VoiceOver speech and the manual drag check remain open.

### TB12. Prevent duplicate Mac activations

```gherkin
Scenario: Repeated choices during startup open one app
  Given Claude for Mac has been requested from the pinned row
  And that request has not finished
  When the employee chooses Claude for Mac again
  Then there is still only one request to open Claude for Mac
```

**First failure** — The [acceptance test](../../../../test/acceptance/title-bar.electron-test.ts)
clicked the pinned Claude shortcut twice while the first request was
pending. It counted one `claude-mac` request after the first click and
two after the second. The other six title bar scenarios passed.

**TB12 scope and checks**

- **Behavior.** Run the scenario above in the [Electron acceptance suite](../../../../test/acceptance/title-bar.electron-test.ts).
  Hold the first request in the [fake launcher](../../../../test/fixtures/fake-mac-apps.ts).
  While it is pending, ignore a repeat for the same app from any window
  that shares that launcher. Keep other apps and web choices available.
  Allow a new explicit request after success or failure. Check the
  [bar](../../../../test/interface/product-bar.electron-test.ts) and
  [two windows](../../../../test/integration/title-bar.electron-test.ts)
  in `bun run test:electron`.
- **Observability.** Count calls to the launcher. Ignored choices cause
  no extra focus request, alert or diagnostic. Only the requesting
  window handles a failure. Drop the result once that window starts
  closing. Keep TB11's safe failure details, the web selection and saved
  state. No new [audit event](../../../spec/log-structure.md) or service
  objective.
- **Architecture.** Keep pending IDs with the [launch logic](../../../../src/lucidio-app/shell/mac-app-launch.ts).
  Track them per launcher, independently of each window. Set the guard
  before calling the launcher and release it in one place on settlement.
  Reuse the [bar's](../../../../src/lucidio-app/shell/product-bar.ts)
  closing check. Keep [dependency rules](../../../../.dependency-cruiser.json)
  and real app eligibility unchanged. Run `bun run boundaries`.
- **Interface.** Preserve the offered IDs and asynchronous results of the
  internal launcher. A duplicate does not wait for or receive the first
  request's result. Check independent IDs, retry and cleanup after thrown
  or rejected errors in [unit tests](../../../../test/unit/mac-app-launch.test.ts)
  on Node and Bun. No new external interface, preference or shared
  [capture](../../../../contracts/lucidio-app/capture-record.tsp) or
  [policy](../../../../contracts/lucidio-app/policy-file.tsp) format.
  Run `bun run check` and `bun run test:macos`.

| Level | Red | Green | Refactor |
| --- | --- | --- | --- |
| Unit | The same ID can start twice while pending. | Ignore a repeat until the first request settles. Allow another attempt after success or failure. | Release pending state in one place. |
| Interface | An ignored choice still asks the page to take focus. | Dismiss the overlay and return focus only when a request starts. | Use the same path for the pinned row, picker and retry. |
| Integration | A delayed failure targets a closed window or changes another window. | Drop that window's late result. Leave the other window usable. | Reuse the existing closing check. |

**Implementation and checks on macOS, 16 December 2026**

- The [unit tests](../../../../test/unit/mac-app-launch.test.ts) first
  reproduced the second request. After blocking repeats, six checks
  exposed IDs that stayed blocked. The launcher now releases each ID
  in `finally`. All ten tests passed in Node and Bun. Other app IDs and
  independent launchers remain available throughout a request.
- The [bar test](../../../../test/interface/product-bar.electron-test.ts)
  caught an extra focus request on the second click. The launcher now
  reserves the ID before the bar dismisses the picker or returns focus.
  A repeat causes no redraw. If the first attempt fails, its window
  gets one alert and one diagnostic.
- The [two-window test](../../../../test/integration/title-bar.electron-test.ts)
  first counted two requests for the same app. Both windows now share
  the guard. The test held capture shutdown open while the failure
  arrived. The existing closing check suppressed the late result.
  Neither window received an alert or focus change. The second window
  then opened the app through the fake launcher with its web choice
  and pin intact.
- A separate Electron check passed three times. After a pinned click,
  pressing Enter on the same app through the overflow menu kept focus
  in the picker. Another Mac app and Claude Web remained usable.
  In Node and Bun, bursts of 1,000 repeats each produced no extra
  request. Retry worked after success, unavailability, failure and
  rejection.
- `bun run test:macos` passed the release checks, 30 Mac interface tests
  and both packaged-app scenarios. Only the fake launcher supplied
  Mac offers. Real app discovery and activation remain in TB13.
- `bun run check` passed on macOS with 1,452 tests each in Node and Bun,
  274 Electron tests, 95 Cucumber scenarios and all static checks.
  Linux CI, VoiceOver speech and the manual drag check remain open.

### TB13. Open a supported Mac app

```gherkin
Scenario: Bring an installed app to the front from Lucidio
  Given a supported Mac app is installed and closed
  And the employee is working on a web draft in Lucidio
  When the employee chooses that app under Mac apps
  Then the installed app comes to the front
  And returning to Lucidio restores the same draft and keyboard focus
```

**First failure** — With a signed test app installed, the employee entered
a draft and opened the picker. [The Mac scenario](../../../../test/acceptance/mac-app-launch.macos-test.ts)
failed at “Mac apps should offer Test Agent”. The picker listed Web alone.
The test uses local sites, a temporary profile and an identity supplied
only by the test entry point.

**Decisions before implementation** for the [Lucidio app](../../../../src/lucidio-app/component.yaml)

- **Behavior** — Exercise the scenario above with a temporary, ad hoc signed
  app. Give each run its own `org.lucidio.tests.agent.` identifier and
  signature requirement. Only the test fixture can offer it. Check a cold
  start, a second activation and return to the web draft with
  `bun run test:macos`. Real destinations require explicit approval.
- **Observability** — If discovery fails, log only the operation and
  `discovery-failed`. Verify Web still starts and no path or command output
  reaches diagnostics in the startup tests in `bun run check`. Keep the
  [audit log](../../../spec/log-structure.md) and service objectives unchanged.
- **Architecture** — Only the Mac launcher in the shell can run system tools.
  Check the [import rule](../../../../.dependency-cruiser.json) with
  `bun run boundaries`. Verify the configured bundle ID and signature at
  discovery and again before opening its absolute path. The picker supplies
  only an offered ID. Skip discovery during recording and on other platforms.
- **Interface** — Reuse the internal [MacApps port](../../../../src/lucidio-app/shell/mac-app-launch.ts).
  No preference, capture, policy or other shared format changes. Run
  `bun run contracts` and `bun run typecheck`. Cover missing, mismatched
  and replaced apps with `bun run test:macos`.

| Level | Red | Green | Refactor |
| --- | --- | --- | --- |
| Interface | The adapter cannot identify a supported installation among unrelated apps. | Resolve only configured identities. Exclude missing or mismatched apps. | Keep identity lookup in the adapter. |
| Interface | A controlled Mac app cannot be opened or focused by its supported ID. | Recheck identity at activation. Open once or bring the existing instance forward. Reject arbitrary targets. | Reuse lookup for both operations. |
| Integration | Normal startup still omits the installed app. | Wire the launcher in `main.ts` and append verified installations to web offers. | Use one list for all windows and the menu. |
| Integration | A discovery error prevents startup. | Start with Web alone and report a safe failure reason. | Keep the fallback at the discovery boundary. |

**Catalog approval on 16 December 2026**

The owner approved both Mac apps below. Both installed builds passed a local
[code signature check](https://developer.apple.com/library/archive/technotes/tn2206/_index.html).
Each failed the same check with a different team ID.

| Signed name | Bundle identifier | Developer ID team |
| --- | --- | --- |
| ChatGPT | `com.openai.codex` | `2DC432GLL2` |
| Claude | `com.anthropic.claudefordesktop` | `Q6L2SF6YDW` |

- **Behavior** — Offer each installed, verified app under **Mac apps** with
  its service logo and its own Mac ID. Check the catalog in `bun run check`
  and the foreground scenario in `bun run test:macos`.
- **Observability** — Keep the existing fixed diagnostics and audit behavior.
  Run the startup tests in `bun run check`. No service objective changes.
- **Architecture** — Change only the trusted catalog. The launcher still owns
  signature checks and activation. Run `bun run boundaries`.
- **Interface** — Use the existing `MacAppIdentity` fields and `MacApps`
  port. Web eligibility and all shared contracts stay unchanged. Run
  `bun run typecheck` and `bun run contracts`.

**Resize check during final review** — After a resize, the [test harness](../../../../test/fixtures/product-bar-harness.ts)
could read shortcuts from the preceding width. Twelve of 20 isolated runs
failed. The harness now waits for the renderer to report the requested
size before measuring. All 20 repeats passed with the original
[interface assertions](../../../../test/interface/product-bar.electron-test.ts)
and [acceptance assertions](../../../../test/acceptance/title-bar.electron-test.ts).
This changes only test synchronization. Production behavior, diagnostics,
dependencies and interfaces stay the same.

**Test results**

- [Launcher interface](../../../../test/interface/mac-app-launcher.macos-test.ts)
  — Discovery first returned no offers. The open request then returned
  `unavailable` for the valid app. The launcher now verifies both operations
  and rejects missing, renamed, linked, modified or unlisted targets.
- [Startup integration](../../../../test/integration/mac-app-startup.test.ts)
  — The first window initially had no launcher. A failed discovery then
  stopped startup. Five cases now cover the shared offers, platform and
  recording rules, and the Web fallback with a fixed diagnostic.
- [Catalog test](../../../../test/unit/mac-app-catalog.test.ts) — The approved
  list initially returned no entries. The test now verifies the order,
  service icons, bundle IDs and Developer ID requirements of both apps.
  With the installed apps, swapping both signing teams excluded both
  entries. Correcting either team restored just its app.
- `bun run check` passed on macOS with 1,458 tests each in Node and Bun,
  274 Electron tests, 95 Cucumber scenarios and all static checks. A
  separate negative test confirmed that `bun run boundaries` rejects an
  import of `child_process` in another shell file.
- Three isolated development runs covered both the picker and the pinned
  shortcut. Each could start the closed test app or reactivate the same
  process. The web draft accepted more text. Restarting Lucidio left the
  app closed.
- `bun run test:macos` passed on the unlocked Mac with both entries enabled.
  All 35 tests passed, including the foreground scenario. Both packaged-app
  scenarios and the release checks passed. The signed test app covered a
  cold launch, reactivation, keyboard focus on return and restart.
- In a normal development window with local sites, the picker and the
  pinned shortcut each brought ChatGPT and Claude to the front. Both kept
  their original process IDs. After each return, typing continued in the
  same draft. Both vendor apps were already running and stayed open.
  Cold launches of the vendor apps remain unverified.

# Development checks

Read the [repository instructions](../AGENTS.md), the relevant client instructions, the [behavior specification](../specs/BEHAVIOR_SPEC.md) and its [verification ledger](../specs/FEATURE_PARITY.md) first. Use targeted tests and no-emit checks during development. Full packages require an explicit owner request at the end of a milestone.

From a clean checkout, follow the [development setup](../README.md) and run `pnpm install --frozen-lockfile` using the pinned pnpm version. Run the following from the repository root.

```powershell
pnpm typecheck
pnpm --filter @nextspace/android typecheck
pnpm --filter @nextspace/nextcloud typecheck
pnpm --filter @nextspace/nextcloud test
node --test win/tests/spec-vectors.test.mjs android/tests/spec-vectors.test.mjs web/tests/spec-vectors.test.mjs
```

All three vector consumers load `specs/TEST_VECTORS.json` and exercise production rules. For 0.6.60, choose the group covering the code you changed. Each command below runs against repository fixtures.

```powershell
# Saved Calendar dates, dense history, touch input and frame-related work
node --test tests/saved-calendar-pan.test.mjs tests/touch-gestures.test.mjs tests/calendar-rendering-performance.test.mjs android/tests/indexed-source-view.test.mjs

# Foreground return, closed-app publication and upload identity recovery
node --test android/tests/startup-sync.test.mjs android/tests/headless-read-store.test.mjs android/tests/durable-edits.test.mjs tests/background-state.test.mjs

# Notes folders, tags, widget excerpts and targeted Windows publication
node --test tests/notes-page.test.mjs tests/incremental-notes.test.mjs tests/widget-notes.test.mjs win/tests/floating-changes.test.mjs win/tests/note-previews.test.mjs
```

For native Java checks, first prepare the Android plugins and JDK/SDK as described in [Android setup](../android/README.md#clean-checkout-setup). From `android/android/` on Windows:

```powershell
.\gradlew.bat :app:compileDebugJavaWithJavac :app:testDebugUnitTest --tests com.nextspace.app.NativeSourceViewQueryTest
```

The JVM test covers the query and its budget. Real SQLite, Android scheduling and a scrolling WebView also have device checks.

Browser and Electron fixture tests use isolated profiles, fictional records and loopback servers. Keep screenshots/logs under ignored `artifacts/` or `.runtime/`; never copy an account or private source data into fixtures. Some UI scripts start a development server but must not invoke an asset build during iterations. Read a script before running it.

For source hygiene, run `pnpm check:repository` before staging and `node scripts/check-repository.mjs --staged` afterward. The latter reads the actual Git index, including content hidden by later working-tree edits. Also review `git diff --cached --check` and the staged file list. Automated patterns do not replace reviewing examples and images for personal information. Old one-off live-account diagnostic scripts and retired client prototypes are not part of the published source.

Web host PHP fixtures use a PHP 8.2+ CLI (`PHP_BINARY` may point to it). Without PHP, those cases report skips; do not count them as passing. `pnpm --filter @nextspace/nextcloud test:ui` verifies the embedded presentation in a fictional Nextcloud-like shell. These checks do not establish actual Server 34/35 middleware/session or installation compatibility.

## Repeating the Android phone checks

Use an authorized device, an installed build and a populated test account. Record the version, device model, network policy and Calendar zoom. Keep logs and traces local. The [December measurements](NOTES-AND-PERFORMANCE-PLAN.md) distinguish an initial cold view, navigation on a warm view and a completed server check.

1. **Cold Calendar.** Select Calendar, wait for a successful refresh, and record which visible dates contain same-day timed events across the weeks you will visit. Leave Calendar selected. Use Home, then `adb shell am force-stop com.nextspace.app` and `adb shell am start -W -n com.nextspace.app/.MainActivity`. Time the first visible saved appointments separately from Activity launch and server verification.
2. **Fast swipes.** As soon as the saved Calendar appears, make eight nearly screen-wide horizontal swipes starting on empty grid space, then eight back. The measured phone gesture lasted 65 ms per swipe with about 65 ms between swipes. Repeat from a cold open in the opposite direction. Match each date against the settled view. For the release comparison, samples were taken on animation frames at least 72 ms apart. Divide the number of visible date samples with zero expected appointments rendered by the total number with appointments in the settled view. Record the date span and how long the destination takes to fill after the final swipe. Repeat on the warm view while idle and during Refresh. Include a section where the all-day band's height changes. A local WebView Performance trace can supply frame intervals for the gesture. Report the 95th percentile and longest interval as well as the empty-date count.
3. **Manual refresh.** On a settled account, tap Refresh five times in separate runs. Each run ends when all five sources show a successful check newer than that tap. Capture the individual results and the time until Refresh is available again.
4. **Closed-app worker.** Use the tablet procedure below for Calendar and Tasks. The Deck and Notes job IDs are `671202` and `671208`. The December phone and tablet comparisons used forced jobs. A natural wake remains an independent check. [Background sync guide](ANDROID-BACKGROUND-SYNC.md)

## Editing and creation in 0.6.61

Run `node tests/card-tasks-ui.mjs` to exercise the two directions of dependency creation, task and checklist dialogs, draft preservation and navigation in the shared inspector. Run `node --test tests/card-tasks.test.mjs tests/widgets.test.mjs tests/notes-page.test.mjs` for lost-response recovery, widget colours and Notes categories. Each client also runs the shared vectors. Use the parity ledger for the device and floating-window checks actually performed. [Parity](../specs/FEATURE_PARITY.md)

Use `node android/tests/touch-gestures-ui.mjs --event-hold` for the real Android entry in touch-enabled Chromium. The fixture moves one event on Calendar and Timeline and checks the viewport offsets and confirmed native edit count. The corresponding input timing, coalescing, late release, pinch and cancellation cases run with `node --test tests/calendar-touch-adapter.test.mjs tests/touch-gestures.test.mjs`.

## Tablet background Calendar and Tasks

Use a connected, authorized device with a saved account and background Calendar/Tasks enabled. Let the initial source refresh complete, then send the activity to the background. The following commands invoke the registered Android scheduler job and show its application diagnostics.

```powershell
adb shell input keyevent KEYCODE_HOME
adb shell cmd jobscheduler run -u current -f com.nextspace.app 671201
adb logcat -d -s NextGlanceSync
```

Record whether the job published, the number of bodies downloaded, elapsed time and local processing time. A zero-body check can reuse the saved view. For the changed-data case, edit an authorized test event from a second client after backgrounding the tablet and verify that the updated item is available there. Running the scheduler command exercises the worker immediately. To test normal Android scheduling, omit the command and observe the next eligible run. Keep raw device output out of source control.

## Final packages

After authorized source freeze:

- Windows: `pnpm package:win` writes `win/release/`. Run `node tests/desktop-smoke.mjs --packaged` against that unpacked package with an isolated profile, and compare packaged assets/shared modules with frozen source.
- Android: `pnpm --filter @nextspace/android apk:debug` runs the final asset/native build and JVM tests; output is under `android/release/`. Check manifest version/build, application ID, signature, bundled frontend/worker assets and absence of a development-server URL.
- Nextcloud Web: follow [manual deployment](../web/DEPLOYMENT.md) for the explicit asset build, package layout/source archive, checksum, installation and rollback. No live deployment is implied by creating an archive.
- Record hashes, exact results and known limitations in [release evidence](RELEASES.md). Preserve previous packages and signing/profile identities.

Compilation, fixture parity, packaged smoke and physical-device acceptance are different evidence levels. Device upgrades, Files authorization, real server behavior and sustained frame/thermal performance must be tested separately before claiming them. No publication, upload, signing-certificate purchase or license selection is implied by creating local packages.

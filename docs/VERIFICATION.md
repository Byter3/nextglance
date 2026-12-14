# Development checks

Choose the smallest check that exercises the changed path. Run commands from the repository root unless a different directory is shown. Install the locked workspace dependencies with the pnpm version pinned in the root manifest. Use an isolated profile, fictional records and a loopback server for integration tests. [Setup](../README.md) · [Repository instructions](../AGENTS.md) · [Acceptance ledger](../specs/FEATURE_PARITY.md)

## Fast checks

For shared behavior, update the specification first and adapt the exact shared vectors where the acceptance criteria change. All three client harnesses load the same `specs/TEST_VECTORS.json` and call production rules.

```powershell
node --test win/tests/spec-vectors.test.mjs android/tests/spec-vectors.test.mjs web/tests/spec-vectors.test.mjs
```

Select the no-emit checks for the code touched. The Windows package has its own TypeScript project. The installed Nextcloud package is named `@nextspace/nextcloud`.

```powershell
pnpm typecheck
pnpm exec vue-tsc --noEmit -p win/tsconfig.json
pnpm --filter @nextspace/android typecheck
pnpm --filter @nextspace/nextcloud typecheck
```

| Change | Targeted command |
| --- | --- |
| Connection failures, retrying discussion reads, posting and avatars | `node --test tests/connection-failure.test.mjs tests/card-comments.test.mjs tests/deck-edit14-ui.test.mjs win/tests/deck-comments.test.mjs web/tests/native-session.test.mjs` |
| Recurring event editing, conditional writes and checkpoint reuse | `node --test tests/event-details-forms.test.mjs tests/event-details-protocol.test.mjs tests/dav-checkpoint.test.mjs android/tests/native-edit-services.test.mjs` |
| Date ranges, collection changes and planner folder reads | `node --test tests/dav-delta.test.mjs tests/dav-window-reuse.test.mjs tests/planner-folder.test.mjs web/tests/scoped-sync-volume.test.mjs` |
| Saved Android view, pending edits and closed-app publication | `node --test android/tests/indexed-source-view.test.mjs android/tests/startup-sync.test.mjs android/tests/headless-read-store.test.mjs android/tests/durable-edits.test.mjs` |
| Checklist tasks after process exit, a lost response or a planner write race | `node --test --test-name-pattern="three locally accepted checklist tasks" android/tests/metadata.test.mjs` |
| Dense Calendar, panning and touch timing | `node --test tests/saved-calendar-pan.test.mjs tests/calendar-rendering-performance.test.mjs tests/calendar-touch-adapter.test.mjs tests/touch-gestures.test.mjs` |
| Markdown, folders, widget excerpts and floating-window updates | `node --test tests/markdown.test.mjs tests/notes-page.test.mjs tests/widget-notes.test.mjs win/tests/floating-changes.test.mjs win/tests/note-previews.test.mjs` |
| Web session changes, ordered saves, snapshot release and signed-in transport | `node --test web/tests/session-controller.test.mjs web/tests/session-transport.test.mjs` |

For Java, prepare the installed Capacitor plugins and the JDK/SDK using the Android setup guide. From `android/android/` on Windows, run the focused JVM tests. These use Java fixtures. Android's actual scheduler, SQLite performance and a physical launcher require device checks. [Android setup](../android/README.md#clean-checkout-setup)

```powershell
.\gradlew.bat :app:testDebugUnitTest --tests com.nextspace.app.NativeBackgroundStatusTest --tests com.nextspace.app.NativeSourceSyncTest
.\gradlew.bat :app:testDebugUnitTest --tests com.nextspace.app.NativeSourceViewQueryTest
```

## Interactive fixture entry points

These scripts use fictional data. The browser fixtures use a development server or an isolated fixture host. To choose a browser and run the installed-session presentation checks, see the Web guide. PHP host tests require PHP 8.2+ CLI (`PHP_BINARY` can select it). Record PHP skips separately. [Web setup and tests](../web/README.md#architecture-and-fast-checks)

| Workflow | Command and observation |
| --- | --- |
| Windows connection refusal and recovery | `node win/tests/task-creation-ipc.mjs` opens an isolated Electron session, exercises creation and disconnects its loopback server. Inspect retained data and recovery. |
| Windows Notes picker and stickies | `node win/tests/note-folders-ui.mjs` exercises nested folders and capture destinations. `node win/tests/note-sticky-ui.mjs` checks the pinned editor and theme. |
| Dependencies and touch scheduling | `node tests/card-tasks-ui.mjs` checks both directions of dependency creation, task and checklist dialogs, and drafts. `node android/tests/touch-gestures-ui.mjs --event-hold` checks held Calendar and Timeline gestures through the Android browser entry point. |
| Installed Web presentation | `pnpm --filter @nextspace/nextcloud test:ui` mounts the planner inside a fictional Nextcloud shell. Check real middleware, session expiry, permissions and native edits on separate Server 34 and 35 test installations. [Server acceptance](../web/DEPLOYMENT.md) |

## Repeating the Android phone checks

Use an authorized device and test account. Record client version, device, connection type, Wi-Fi policy, view, history setting and whether the app was idle, backgrounded or force-stopped. Keep recordings and raw diagnostics local. The 0.6.60 phone report supplies the original comparison data. [Measurements and workloads](NOTES-AND-PERFORMANCE-PLAN.md)

1. **Cold saved Calendar.** In a settled view, record which dates contain same-day timed events across the weeks to be tested. Leave Calendar selected. Send the app Home, then use `adb shell am force-stop com.nextspace.app` and `adb shell am start -W -n com.nextspace.app/.MainActivity` for a fresh process. Time the first useful saved view, first usable interaction and current verification independently. This force-stop/relaunch sequence is specific to the cold-start test.
2. **Fast swipes.** Immediately after the Calendar appears, make eight nearly full-width swipes on empty grid space, then eight back. Repeat from a cold open in the opposite direction. The comparison used 65 ms swipes about 65 ms apart, sampling visible dates on animation frames at least 72 ms apart. Record the fraction of samples where a date with settled appointments displayed none, dates crossed and time for the destination to fill. Include a warm idle run, one during Refresh and one crossing a change in all-day band height. Report 95th-percentile and longest frame intervals.
3. **Manual refresh.** Start five separate refreshes on an already-synced account. Time each from the tap until Tasks, Calendar, Deck, Notes and Collectives have each recorded a new success. Retain all five timings. For a changed-data check, make one authorized edit to an ordinary event and count collections listed, documents downloaded, records reprojected and local bytes written.
4. **Create while history is busy.** Measure local acknowledgement, first visible pending row and confirmed server item separately. Close and reopen after acknowledgement. Check exactly one remote item, the intended links, the stable Timeline order and the emptied queue. Repeat the checklist case with three selected entries. Use fixtures to reproduce an applied write whose response was lost. [Ordinary edits](../android/tests/durable-edits.test.mjs) · [Checklist recovery](../android/tests/metadata.test.mjs)

## Tablet background Calendar and Tasks

Use an already-synced, authorized device with Calendar/Tasks scheduled. Leave the app with Home or dismiss it from Recents. Android Settings **Force stop** suspends scheduling until the user opens the app again. For a separate diagnostic run, request the registered job only when its constraints are satisfied. Use `671201` for the periodic job or `671209` for a pending Calendar/Tasks continuation after an interrupted refresh. A requested dispatch cannot establish how long Android would have waited.

```powershell
adb shell input keyevent KEYCODE_HOME
adb shell cmd jobscheduler run -s -u current com.nextspace.app 671201
adb logcat -d -s NextGlanceSync
```

Capture the job outcome, `published` flag, per-collection reuse, full listings, downloaded bodies, local bytes, sandbox time and elapsed time. Check the saved generation on reopen and the configured widget after publication. Compare recovery and unchanged runs on the same connection. For natural periodic delivery, leave the job to the OS and record the actual attempt and publication times. [Job groups, limits and prior device results](ANDROID-BACKGROUND-SYNC.md)

## Ordered edit regression checks

Run the following from the repository root with dependencies already installed. They use fictional accounts. The last check launches Electron with its own local server and temporary profile.

```powershell
node --test tests/record-edits.test.mjs tests/sync-actions-app-setup.test.mjs tests/calendar-delete-protocol.test.mjs tests/task-delete-protocol.test.mjs
node --test android/tests/durable-edits.test.mjs android/tests/native-edit-services.test.mjs android/tests/startup-sync.test.mjs android/tests/indexed-source-view.test.mjs
node --test win/tests/native-edit-queue.test.mjs win/tests/publication.test.mjs
node win/tests/task-creation-ipc.mjs
```

Check the local receipt separately from eventual delivery. Pause the reply to a successful move, confirm deletion and verify that the row is hidden before releasing the reply. A newer unrelated server change must prevent the delete. A lost delete reply must trigger verification before another attempt. Reopen with work pending and check the same source, widget and cloud menu. Verify that an unrelated pending change does not prevent confirmation.

For Android refresh timing, count only fresh successful source timestamps after the tap. Record the last of the five confirmations separately from the time until Refresh is enabled again. Switch to Home during another refresh and check one-time continuation jobs independently of the periodic jobs. Keep a system-dispatched continuation separate from a manually dispatched job and from a naturally scheduled periodic run.

## Source review and final packages

Run `pnpm check:repository` when reviewing source and `node scripts/check-repository.mjs --staged` after staging. Inspect `git diff --cached --check`, the file list and examples for personal information. Store local logs, account exports, raw recordings and screenshots of real accounts outside tracked source.

Full application builds and packaging require an explicit owner request at the end of a milestone. The release-specific checks below follow fast verification and source freeze.

| Package | Verify after an authorized package is produced |
| --- | --- |
| Windows | Inspect the portable file version, extracted payload and packaged startup/restart in an isolated profile. `node tests/desktop-smoke.mjs --packaged` targets the unpacked executable. Verify the versioned portable separately and compare its hash with `win/release/NextGlance-Latest.exe`. [Windows guide](../win/README.md) |
| Android | Check application ID, versionCode and signer against the previous APK. Compare the packaged frontend, foreground worker and headless worker with the frozen outputs and check the matching native bridge. Physical installation, Files authorization, scheduling and launcher behavior each need device evidence. [Android guide](../android/README.md) |
| Nextcloud | Inspect the installable directory layout, manifest, compiled assets, corresponding source and checksum. Run the package against a fixture shell, then track actual server installation, mounting, permissions, source access and upgrade/rollback separately. [Web deployment guide](../web/DEPLOYMENT.md) |

Record the exact version, command, environment and result for each check in the parity or release ledger. Preserve previous versioned packages and the established application, account and signing identities. [Release evidence](RELEASES.md) · [Feature parity](../specs/FEATURE_PARITY.md)

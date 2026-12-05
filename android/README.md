# NextGlance for Android

The Android client shares its planner interface, portable core and Nextcloud protocol with Windows and the Nextcloud web client. The signed 0.6.61 debug APK is a local package. GitHub hosts the 0.6.56 APK. [Package checksums](../docs/RELEASES.md) · [Published downloads](https://github.com/Byter3/nextglance/releases/tag/v0.6.56)

The Android client is **0.6.61 / versionCode 63**. Opening or returning to NextGlance shows the saved view while enabled sources and planner files check for changes. On the tested phone, the saved Calendar first appeared in 4.17 and 5.46 seconds after a cold launch. The cloud indicator shows a check in progress or a wait for Wi-Fi. Sources set to **Manual only** wait for **Refresh sources**. [Phone measurements](../docs/NOTES-AND-PERFORMANCE-PLAN.md)

The Notes page opens after List in each Space. Choose **Notes** in widget settings for a collection or a pinned note. Scheduled Notes checks run while a Notes widget exists, at the shortest enabled Calendar or Deck interval and with the same Wi-Fi setting. Setting both families to manual disables the Notes job. The launcher can open a note or start a capture in NextGlance. A confirmed note creation keeps its native file ID while outstanding Files tags retry.


Open an item to see icons beside its Details, Schedule, Dependencies and Attachments tabs where available. Deck cards also have a **Comments** tab, including on read-only boards. Swipe the tab row sideways on a narrow screen. **Dependencies** lets you create a prerequisite, a dependent item or an explicit Deck subtask. Notes widgets show formatted excerpts, the note colour and readable attachments. The cloud button shows how many native edits are waiting to upload.

An indexed saved view loads the visible Calendar period independently of full source restoration. More dates can be read on demand. An ordinary task can appear after the device saves its upload request while Calendar keeps loading. The default periodic check interval for Calendar, Tasks and Deck is six hours. See [Releases](../docs/RELEASES.md) for packages, signing and remaining device checks.

Calendar history defaults to All history. Settings & connection can limit the number of past days for this account on this device. Foreground and background reads reuse existing downloaded calendar files and surface safety limits if a projection cannot finish. Native source data can refresh independently when planner metadata needs attention.

[BEHAVIOR_SPEC.md](../specs/BEHAVIOR_SPEC.md) defines behavior; [FEATURE_PARITY.md](../specs/FEATURE_PARITY.md) records actual verification and remaining acceptance checks. See the root [README](../README.md) for workspace setup.

See [Android background sync](../docs/ANDROID-BACKGROUND-SYNC.md) for saved-state reopening, interval settings, per-source status and Android scheduling limits.

## Connect and use

On a phone or tablet, **Continue with Nextcloud Files** is the primary account flow. **Sign in using browser** provides independent Nextcloud authorization. The browser development preview uses browser sign-in through its local trusted bridge. Credentials remain in the native host or preview server, never planner metadata.

Overview, Calendar, Timeline, Board, List and Notes use the shared responsive interface across Spaces. Native operations include

- Notes content, Markdown checklists, native Files tags and expanded editing.
- Task/card creation, descriptions, dates, completion and native statuses/stacks.
- Calendar creation, editing, deletion, Busy/Free, repeat presets, reminders and supported organizer/attendee operations. Linked scheduling preserves its recoverable create-and-link journal.
- Tags on new tasks and events. Tasks created from a Deck card and events scheduled from existing work start with that item's tag names. You can change the selection before saving.
- Native Deck dependencies, labels, colors, note/file attachments, upload and detach.
- Collectives page text/images, native related-resource recommendations and planner metadata export to a chosen file.

The event editor opens a supported recurring event as a series and shows the master dates. Update details and availability there. Use Nextcloud Calendar for individual occurrences, complex recurrence and recurring invitation or deletion operations.

## Home widgets

Long-press an empty area of your Android home screen, choose **Widgets → NextGlance**, and add a widget. Choose its name, Space, sources and view (Overview, Calendar, Timeline, Board, List or Notes). For example, give a Calendar widget access to calendar events and a Board widget access to Tasks and Deck. Each widget offers filters and appearance settings for its view. Choose a solid background for stronger contrast or adjust the transparency.

Tap an item to select it on the widget's configured planner page and Space. The planner keeps its own filters. **+** opens the editor with eligible widget destinations. Choose a day, week or month grid for Calendar, or pick Agenda for a list of named items. In Month, tap a date to see that day's itinerary. **Open day** opens the full Calendar. Removing a widget removes its own settings and display.

Widgets use saved data and the existing account sync schedule. They do not each start a network sync or keep a WebView running. Source and planner timestamps describe their last verified data. Planner organization is refreshed on ordinary app entry; background source refreshes currently retain the last verified planner metadata. On devices without a supported background JavaScript provider, opening NextGlance updates widget projections. Android decides background timing, so refreshes are not guaranteed at exact intervals.

Choose weekend days in **Settings & connection → Appearance**. Saturday and Sunday are selected initially; any combination, including none, is allowed. The subtle date tint applies across all Spaces, planner pages and widgets on this device. Changing it repaints saved widgets without syncing sources. This appearance preference is local to the installation.

## Storage and synchronization

The app-private SQLite database holds indexed rows for the saved view, complete source archives, planner data, device sync preferences and outgoing edits. Normal source publication populates the index. The guarded saved launch snapshot remains available while the index is empty or a changed headless refresh has published a newer snapshot. Complete native documents and checkpoints remain available for refresh and edit verification. Shared organization and cross-source links use workspace schema 2 / folder protocol 1 under `/Workspace/Nextspace/`. Source data stays native to Nextcloud. Identifiers, application ID `com.nextspace.app` and signing identity are preserved across upgrades.

The first cached display is separate from authorization and data freshness. Verified current collection permissions enable target-checked edits during a longer source refresh. Reads/parsing/cache work run in the background worker; confirmed edits are persisted before success. Incremental scans reuse exact ETags and certified inventories. Partial reads never claim a complete source or delete unseen data.

On opening, the app verifies current access and starts an incremental content check for enabled sources. The six-hour default governs periodic work. Returning to the app adopts newer validated background data while preserving drafts and acknowledged edits. Cache reads prefer the newest valid generation, with corruption fallback.

Background intervals and the Wi-Fi preference are available in Settings. Android controls actual job timing. On a direct connection, the foreground and background Calendar readers can use a DAV change report for a collection with a verified sync token. Files authorization uses listings and ETags. With matching collection, access and saved-state evidence, a background pass can reuse the verified display. On API 26+ with a capable JavaScriptSandbox provider, background reads can update the saved view without opening a WebView. Older or unsupported providers retain downloaded resources and report that projection is unavailable. [Files SSO](android/SSO.md) · [Android background sync](../docs/ANDROID-BACKGROUND-SYNC.md)

With a direct connection and a supported Android JavaScript provider, saved planner changes such as Spaces and dependencies can upload after you close NextGlance. On API 26 and later with a compatible JavaScript provider, submitted supported native edits also have a durable queue. A locally saved edit stays available across app close and process loss. A single app-context worker uses the account and source checks for an immediate attempt and scheduled retry. Android controls the wake-up timing based on battery, connectivity and your Wi-Fi preference.

The durable path covers task creation, status, descriptions and dates, ordinary calendar event creation and edits, Deck card creation, completion, descriptions, dates and moves, and note creation and content edits. Eligible Deck checklist conversions use the durable queue to finish creating and linking the selected tasks. Linked bookings, scheduling with attendees, recurring event operations, attachments and deletes use the interactive flow. An uncertain Deck or Notes creation may need review to identify the server item. Devices without the required background JavaScript features can use the interactive path. Android can defer jobs while the device is idle or offline, and Settings **Force stop** pauses them until the app is opened again.

### Record a sync or editing slowdown

Open **Settings & connection → Troubleshooting** and start recording. Reproduce the slowdown or switch out of NextGlance and return. The app keeps up to 24 hours of elapsed capture in a rolling buffer of 5,000 entries. If Android restarts the app, recording resumes from the latest confirmed local checkpoint. Return to Troubleshooting to stop, copy or save the report. It includes timings, counts and error codes. Item text, server URLs and account details are excluded.

## Clean-checkout setup

Install the workspace dependencies as described in the root README. Native checks also need JDK 21, Android SDK platform/build-tools 36, `JAVA_HOME`, and `ANDROID_HOME` (or a local, ignored `android/android/local.properties`).

From the repository root, prepare the installed Capacitor plugins:

```sh
pnpm --filter @nextspace/android native:prepare
```

This regenerates ignored Gradle/plugin configuration for the current dependency paths. It creates the empty native asset directory needed by Capacitor's update step; it does not build or copy the application UI, run Gradle, download an SDK, or produce an APK. Run it after installing or changing native plugins. Generated `capacitor.settings.gradle`, `app/capacitor.build.gradle`, native assets, caches, SDK paths and signing files do not belong in the public repository.

## Development checks

During regular iterations, use targeted checks only:

```powershell
pnpm --filter @nextspace/android typecheck
node --test android/tests/spec-vectors.test.mjs
node --test android/tests/native-edit-services.test.mjs android/tests/source-write-policy.test.mjs android/tests/planner-export.test.mjs
node --test android/tests/worker.test.mjs android/tests/startup-sync.test.mjs
node --test tests/saved-calendar-pan.test.mjs android/tests/indexed-source-view.test.mjs
node --test android/tests/controller-dav.test.mjs android/tests/headless-read-store.test.mjs android/tests/durable-edits.test.mjs
```

The provisioned Java/Android toolchain supports targeted `:app:testDebugUnitTest --tests <class>` and `:app:compileDebugJavaWithJavac`. Full frontend/APK builds require explicit final-milestone authorization. Follow [AGENTS.md](AGENTS.md); do not run an emulator, publish or install onto a personal device during automated verification.

For an explicitly requested local debug APK on Windows, `pnpm --filter @nextspace/android apk:debug` builds the UI/headless assets, synchronizes native configuration and packages the app. The helper accepts `-JavaHome` and `-SdkRoot` when invoked directly. Keep release signing credentials outside source control; the debug APK is not a store release.

Fixtures and compilation do not establish physical-device startup time, provider reliability, touch behavior, background timing or thermals. These remain separate phone/tablet acceptance checks in the parity ledger.

## Application icon

BRAND-01 fixes the NextGlance symbol in [canonical artwork](../packages/ui/src/branding/). Android uses the solid blue/white launcher badge, an inset foreground on adaptive launchers, and the same monochrome geometry for supported themed launchers. The existing `nextspace_icon` resource remains the splash icon; application and account identifiers are unchanged. The browser preview uses the canonical badge as its favicon.

`scripts/generate-branding.mjs` converts the canonical assets into Android vectors, density PNGs and the preview favicon. It accepts `--sharp-module=<installed sharp module path>` when the renderer is not available through normal module resolution. This is an asset-only conversion; it does not build or package the application. Resource compilation and image checks do not establish installed launcher or device acceptance.

UI builds copy the maintained root notice, project license, Apache license and Lucide license into `dist/legal/`; Capacitor includes them at `assets/public/legal/` in the APK. The artwork's third-party provenance and modifications are recorded in [NOTICE.md](../NOTICE.md). Updating notices does not retroactively alter existing APKs.

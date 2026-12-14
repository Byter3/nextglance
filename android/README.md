# NextGlance for Android

The local build target is **0.7.2** (versionCode 70). The build writes `android/release/NextGlance-0.7.2-Android-debug.apk`. It supports Android 7.0 (API 24) and later. To update a previous local build, open the matching signed APK on the device and choose **Update**. The application ID is `com.nextspace.app`. If Android rejects an update, check the installed version and signing certificate before changing the installation. [Release packages and SHA-256 checksums](../docs/RELEASES.md) · [Published downloads](https://github.com/Byter3/nextglance/releases)

## Connect and use

1. Open **Settings & connection**. Choose **Continue with Nextcloud Files** to select an account in the installed Files app and grant access. Alternatively, choose **Sign in using browser** and authorize NextGlance on your server.
2. To switch an existing Files connection, choose **Use direct connection** and authorize the **same Nextcloud user**. This retains that user's saved planner, edits and sync settings. A saved account that needs consent again offers reconnection.
3. Open a Space or **My overview**, then choose Overview, Calendar, Timeline, Board, List or Notes. Create items in a writable native source. The cloud button shows how many accepted native edits still await upload. [Illustrated user guide](../docs/GETTING-STARTED.md) · [Native account and transport details](android/SSO.md)

In **Overview**, choose **Priorities** in the date toolbar to sort open tasks and Deck cards into four quadrants. Tap a dependency name or its arrow to open the related item. An arrow toward the bar (→|) shows a prerequisite. An arrow away from the bar (|→) shows work that depends on this item. Timeline widgets use the same symbols for connections they cannot draw. Use **High priority** when creating a task or Deck card, or change it later under **Details**. The main menu lets you adjust the default 48-hour urgency window. NextGlance remembers your Overview mode for each Space on this device.

In **Dependencies**, choose **Link existing** to search tasks and Deck cards together, or **Create new** to add work. Choose **Waits for** or **Needed by** to set the direction. To group tasks under a card, use the separate **Subtasks** section.

On a Deck card, **Assigned to** shows names with avatars or initials. Open **Comments** to read the discussion and use **Post comment** where permitted. If confirmation is lost after posting, refresh the discussion before deciding whether to send the draft again. **Mark done** sets completion and leaves the card in its current Deck stack. Use **Move to Done** to change its stack. **Archive card** removes the card from active work after Deck confirms the change.

In **Notes**, choose **New folder** at the Notes root or inside an existing folder. **Delete note** asks for confirmation and preserves related items.

When editing or deleting a supported repeating appointment, choose **This occurrence** or **Entire series**. Check the occurrence date before confirming deletion. Use Nextcloud Calendar for recurring invitations and unsupported series changes.

## Saved views, edits and refresh

On reopening, NextGlance can show the selected Space and dates from the account's saved data while it checks access and looks for changes. Calendar reads additional saved dates as you navigate. **Calendar history** defaults to **All history** and can be limited by account and device.

The default periodic check is **six hours** for Calendar/Tasks and Deck. Set each interval and the Wi-Fi preference under **Settings & connection → Background sync**. Opening or returning to the app also checks enabled sources. **Manual only** opts that source group out of automatic checks. Use **Refresh sources** for a manual pass. Planner metadata has its own check. Settings distinguishes **Nextcloud unreachable** from **Source refresh incomplete** and retains the time of the last successful source check.

A direct connection can use a DAV change report for a verified Calendar or Tasks collection. Files uses bounded listings and exact versions. On API 26+ with a supported Android JavaScript sandbox, a background job can verify and publish the saved view after the activity closes. The previous valid view remains available if publication is interrupted. Android may defer jobs for network or battery conditions. Removing the activity from Recents allows background work to continue. An Android Settings **Force stop** requires reopening the app. Older or unsupported providers can save downloaded resources for foreground processing. [Background sync settings and diagnostics](../docs/ANDROID-BACKGROUND-SYNC.md)

On supported devices, the durable upload queue saves eligible ordinary tasks, non-inviting events, Deck cards and notes locally before upload. Eligible checklist conversions queue the selected tasks and their intended card links for recovery across a restart. Local acknowledgment and server confirmation are separate. Check the pending count and resolve reported conflicts before retrying uncertain creations. Direct connections with a supported provider can also upload pending planner changes after the app closes.

Starting in 0.7.2, you can confirm deletion of an eligible saved task or an event without guests or recurrence while a previous change is uploading. The item disappears from your views and widgets while the cloud indicator tracks delivery. NextGlance sends changes to each item in order, even after a restart. If it cannot verify the version to delete, it stops for review and shows the item again where access permits. Attachments, other deletions, linked bookings, invitations and recurring-event changes still require a live connection.

## Home widgets

Long-press an empty area of the Android home screen, choose **Widgets → NextGlance**, then configure the widget's Space, sources, page, filters and appearance. Each widget reads its own saved display and shares the account's refresh schedule.

- **Calendar** offers Agenda, Day, Week and Month layouts. Tap a date in Month for that day's itinerary. **Open day** opens the full Calendar.
- **Notes** can show a collection or a pinned note. Previews display formatted excerpts up to 240 displayed characters. An uncoloured note follows the widget theme. A selected colour adds an accent and tint. The transparency slider and high-contrast setting control the background.
- **Overview, Timeline, Board and List** show the configured sources in the selected Space. Tap an item to open it. **+** opens the planner editor with the widget's eligible destinations. The planner keeps its own filters.

A Notes widget enables a scheduled Notes check at the shortest enabled Calendar/Tasks or Deck interval. Setting both to **Manual only** disables that Notes job. Source and planner timestamps describe the last verified data. Background source refresh uses the last available planner organization. Change weekend shading under **Settings & connection → Appearance** to repaint widgets on this installation. [Illustrated widget examples](../docs/WIDGET-EXAMPLES.md)

## Clean-checkout setup

From the repository root, install the pinned workspace dependencies. `Start-NextGlance-Android-Preview.cmd` on Windows, or `pnpm --filter @nextspace/android dev`, serves the responsive browser preview at `http://127.0.0.1:5174`. Its loopback bridge supports browser authorization. Native Files consent, launcher widgets and Android background scheduling require the installed app. [Workspace setup](../README.md)

For Java checks, install a complete JDK 21 and Android SDK platform/build tools 36, set `JAVA_HOME` and `ANDROID_HOME` (or configure the SDK in an ignored `android/android/local.properties`). After installing or changing native plugins, run the following at the repository root.

```powershell
pnpm --filter @nextspace/android native:prepare
```

This prepares the ignored Capacitor plugin configuration for the current checkout. Native assets, local SDK paths, Gradle caches and signing material stay outside Git.

## Development checks

Use targeted Node, no-emit and JVM checks during development. For a slowdown, open **Settings & connection → Troubleshooting**, record the interaction, then stop and export the report. The rolling diagnostic buffer captures timing, counts and error codes across restarts. Keep device exports private. [Android verification commands and device checks](VERIFICATION.md) · [Behavior and evidence ledger](../specs/FEATURE_PARITY.md)

For an explicitly requested APK milestone on Windows, run `pnpm --filter @nextspace/android apk:debug` from the repository root. It builds the frontend and headless assets, runs Capacitor sync, assembles the debug APK, runs JVM tests and copies the versioned file to `android/release/`. The standalone `sync` script also triggers a full UI build. The PowerShell helper accepts `-JavaHome` and `-SdkRoot`. [Build helper](scripts/build-debug.ps1)

The Android launcher and splash use the shared NextGlance artwork. `scripts/generate-branding.mjs` regenerates vectors, density PNGs and the preview favicon from the canonical assets. It accepts `--sharp-module` for an existing renderer. The packaged UI includes project and dependency notices at `assets/public/legal/`. [Canonical branding](../packages/ui/src/branding/README.md) · [Third-party notices](../NOTICE.md)

# Android background sync

The behavior specification defines when Android checks for changes. The parity ledger records fixture and device results. [Foreground checks](../specs/BEHAVIOR_SPEC.md#sync-36-check-for-changes-when-android-opens) · [Verification](../specs/FEATURE_PARITY.md)

## How it works

NextGlance can display the saved planner before network verification finishes. On launch and each time you switch back to the app, it checks enabled sources for changes while you work. With a valid calendar checkpoint the reader can reuse unchanged event bodies. An event edited elsewhere appears as the check applies it. Local edits keep their existing permission and conflict checks.

If you open offline or on mobile data with Wi-Fi-only enabled, the check resumes when an allowed connection returns. Connection settings show foreground errors alongside the separate Calendar/Tasks and Deck background results.

Android schedules background jobs for Calendar/Tasks and Deck. When a Notes widget is configured, Android also schedules a Notes check at the shortest enabled interval for those jobs. Each job verifies the relevant sources and publishes saved records and widget contents without opening the app. Connection settings show whether publication succeeded. Planner metadata refreshes when the app opens or resumes. Collectives are checked while the app is active.

If a widget layout cannot be projected, the background job can still publish valid saved source data. The widget keeps its previous snapshot and timestamp while the next successful projection catches up, subject to account and access restrictions.

Opening gives foreground work priority and can cancel an unfinished background pass. Completed checkpoints and atomically published generations survive. Publication checks account identity, file revisions, denial state and acknowledged edits. If you leave before the app finishes applying a published result, it can pick up that result on the next opening. Registration is reconciled from saved identity and settings even offline.

### Diagnosing a download that finishes without updating the screen

Check the Calendar/Tasks job receipt and its publication result separately. If processing reaches the time limit, downloaded records and the last usable view remain on the device. A retry can reuse the verified data. A local projection error identifies the stage that failed. If the device has never saved a usable first view, open the app to finish that first save. For a slow job, compare network time with local input size and the time spent preparing the view before increasing any timeout.

## Intervals and Android limits

Periodic checks default to **every six hours** for Calendar/Tasks and Deck, with Wi-Fi-only off. You can change each interval in **Settings & connection → Background sync**. Selecting **Manual only** also opts that group out of automatic content checks when you open the app. **Refresh sources** checks immediately.

Persistent [JobScheduler jobs](https://developer.android.com/reference/android/app/job/JobInfo.Builder#setPersisted(boolean)) survive normal process termination and reboot. The requested interval is not an exact appointment: connectivity, Wi-Fi policy, battery management and [Doze](https://developer.android.com/training/monitoring-device-state/doze-standby) can delay it. WorkManager is also subject to Doze, so changing scheduler libraries would not remove those restrictions.

[Force-stop](https://developer.android.com/about/versions/15/behavior-changes-all#stopped-state) intentionally suspends background operation until user interaction reactivates the app; Android 15 also disables its widgets until launch. NextGlance does not keep a permanent process/WebView alive or promise instantaneous cold-process startup.

## Reading the status

Calendar/Tasks and Deck keep independent evidence:

| Evidence | Meaning |
| --- | --- |
| Enabled / scheduled | The interval allows automatic work / a matching Android job exists. This is not proof it ran. |
| Last attempt | A native pass started. |
| Downloaded | A native source read completed. |
| Usable read generation | Shared processing durably published a usable local result. |
| Projection unavailable or incomplete | Downloads may exist, but the previous usable planner remains in place. |

An earlier successful timestamp is history, not confirmation of current server access. A later Deck success does not imply Calendar/Tasks succeeded. The compatibility aggregate success timestamp describes downloads, not usable planner publication.

## Why Nextcloud Files is involved

With **Continue with Nextcloud Files**, the native bridge delegates account authorization and HTTP requests to the installed Files service through [Nextcloud Android SSO](https://github.com/nextcloud/Android-SingleSignOn). That service can be used without opening the Files screen. Browser sign-in instead uses NextGlance's native HTTP transport. A reported Files crash needs its own crash trace and provider version; a NextGlance network error alone does not establish its cause.

## Where to investigate

| Symptom | Start here | Evidence to collect |
| --- | --- | --- |
| Calendar looks empty while swiping | [Pan request planner](../packages/ui/src/saved-calendar-reads.mjs), [Android controller](../android/src/controller.mjs), [indexed read adapter](../android/src/indexed-source-view.mjs), [native SQLite query](../android/android/app/src/main/java/com/nextspace/app/NativeSourceViewStore.java) | Compare dates on screen with the settled view. With diagnostic recording enabled, inspect the row count, byte count and duration for `visible-date-read` and `prefetch-date-read`. The latter can hit its budget and cover a shorter interval. Only the returned interval counts as read. |
| A closed-app refresh is slow despite zero downloaded bodies | [Native sync engine](../android/android/app/src/main/java/com/nextspace/app/NativeSyncEngine.java), [native projector](../android/android/app/src/main/java/com/nextspace/app/NativeHeadlessProjector.java), [background read store](../android/src/headless-read-store.mjs) | Compare collection listings, downloaded bodies, foreground verification reuse, local input bytes, time spent in the projection sandbox and the publication result. Keep the account, access, revision and pending-edit checks intact when investigating a missed reuse opportunity. |
| A newly accepted task disappears or stays read-only after confirmation | [Durable edit controller](../android/src/durable-controller.mjs), [pending view](../android/src/pending-view.mjs), [confirmed identity reconciliation](../packages/core/src/background-state.mjs) | Check the locally accepted task, its visible dates, the upload receipt and the verified record's actual permissions. Exercise a date-range read that began before the create. |
| A Notes widget stays stale | [Native widget projection](../android/android/app/src/main/java/com/nextspace/app/NativeWidgetProjector.java), [shared Notes preview reader](../packages/nextcloud/src/widget-notes.mjs) | Check the configured account and widget, whether the Notes job was scheduled, and its last successful publication. An account switch or permission revocation must also update the widget. |

## Physical-device evidence and open checks

On the test phone running the 0.6.60 candidate, five manual refreshes of an already-synced account brought all five sources to a new successful check in 4.32–5.47 seconds. Two scheduler-triggered Calendar/Tasks passes with the UI closed reused foreground verification in 1.20–1.25 seconds. Another pass spent 32.3 seconds processing 41.3 MB of local input and took 48.7 seconds overall, even though all nine collection inventories were reused. The phone measurement covers a scheduler-triggered job. A natural six-hour wake and a comparable cold-start and scrolling run on a tablet still need verification. [Detailed measurements](NOTES-AND-PERFORMANCE-PLAN.md) · [Verification ledger](../specs/FEATURE_PARITY.md)

For a repeatable comparison on an authorized device:

- Compare cached first content, usable interaction, access verification and completed sync separately after a cold open.
- In an isolated test account, change a fixture event while NextGlance is closed. Verify background publication, the widget and the next open.
- Repeat with reboot, temporary loss of connectivity, Wi-Fi-only, Doze and battery saver. Check actual attempt/publication timestamps rather than expecting exact intervals.
- Verify force-stop prevents background work and reopening recovers scheduling without resetting Manual or saved intervals.
- Measure unchanged-sync requests, bytes, job duration, CPU and battery before claiming performance gains. Keep private diagnostics outside published documentation.

Use the [Android development checks](../android/README.md#development-checks) for fixture regressions and keep physical results separate in the parity ledger. See the [November sync investigation](ANDROID-SYNC-REVIEW.md) for the earlier design and measurements.

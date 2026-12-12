# Android background sync

NextGlance can open a saved view and accept eligible local edits before a fresh server check finishes. Returning to the app checks enabled sources. With the activity closed, Android's scheduler can run Calendar/Tasks, Deck and, for configured note widgets, Notes. The five green source indicators in a manual refresh and a Calendar/Tasks job receipt measure different workloads. [Storage and synchronization](../android/README.md#saved-views-edits-and-refresh) · [Behavior specification](../specs/BEHAVIOR_SPEC.md)

## Which work runs

| Trigger | Work and limits |
| --- | --- |
| Open, resume or tap **Refresh sources** | The foreground controller opens the account's indexed view or a guarded saved snapshot. It verifies access, adopts newer published results and checks enabled sources. Automatic checks respect Manual only and Wi-Fi policy. Refresh explicitly requests the sources. Planner metadata and Collectives are checked while the app is active. [Foreground controller](../android/src/controller.mjs) |
| Calendar/Tasks periodic job, ID `671201` | On a direct connection a matching verified foreground result can certify the saved display. Otherwise the native engine checks each accessible collection. It can reuse a matching inventory, request changes since a verified sync token, or list the affected collection. Changed bodies are fetched with revision checks. Files sign-in uses listings and ETags. [Native source reader](../android/android/app/src/main/java/com/nextspace/app/NativeSyncEngine.java) |
| Deck periodic job, ID `671202` | The worker checks readable boards and stacks and reuses a saved response when its validator allows. A complete stacks response may omit cards in an empty stack or lack a reusable ETag. Updated records can reach the saved view and its widgets. [Native sync policy](../android/android/app/src/main/java/com/nextspace/app/NativeSyncPolicy.java) |
| Notes periodic job, ID `671208` | A Notes collection or pinned note widget requests this job for its account. Its interval is the shortest enabled Calendar/Tasks or Deck interval. With both groups on Manual only it is unscheduled. The worker reads the note inventory and relevant tag memberships and prepares visible note previews. [Registration and cadence](../android/android/app/src/main/java/com/nextspace/app/NativeSyncRuntime.java) · [Bounded previews](../packages/nextcloud/src/widget-notes.mjs) |
| Locally accepted edits | A separate durable queue and upload worker can continue eligible writes and recover after interruption. An ordinary task and a Deck checklist conversion have different recovery steps. The checklist path verifies task identities and completes planner links. Read-job success alone says nothing about an upload's confirmation. [Durable controller](../android/src/durable-controller.mjs) · [Checklist delivery](../android/src/checklist-upload.mjs) |

**Settings & connection → Background sync** controls Calendar/Tasks and Deck independently. The defaults are six hours and Wi-Fi-only off. Saved choices survive reopening. The OS may defer a persisted job because of connectivity, battery policy or Doze. Home, dismissing from Recents and ordinary process death leave the scheduler responsible for future work. Android Settings **Force stop** requires reopening the app. A foreground return takes priority and can interrupt an active background job. [Scheduler registration](../android/android/app/src/main/java/com/nextspace/app/NativeSyncRuntime.java) · [Service lifecycle](../android/android/app/src/main/java/com/nextspace/app/NativeSourceSyncService.java)

## From download to a usable view

1. **Check the source.** The worker verifies its account, foreground state and network policy. A direct connection uses the app's native transport. **Continue with Nextcloud Files** uses the installed Files service for authorization and HTTP, even with its screen closed. [Native transport](../android/android/app/src/main/java/com/nextspace/app/NativeSourceTransport.java)
2. **Prepare the result.** A verified unchanged result can avoid reading event bodies from the network and disk. When rows need projection, the native runner invokes the shared JavaScript rules in a compatible Android JavaScriptSandbox on API 26+. The Calendar/Tasks read has a 90-second budget. After downloading, that group has up to another 90 seconds to publish, capped at 180 seconds from job start. The worker can request specific missing cached resources while retaining its verified input. [Timing policy](../android/android/app/src/main/java/com/nextspace/app/NativeSyncPolicy.java) · [Native projector](../android/android/app/src/main/java/com/nextspace/app/NativeHeadlessProjector.java) · [Shared projection entry](../android/src/headless-read-store.mjs)
3. **Publish under the current account.** Before committing, the worker checks local revisions, acknowledged edits and access. A usable source generation can publish even if an individual widget cannot be projected. Its last valid matching snapshot can remain visible, subject to denial and account checks. If projection is unavailable, incomplete or interrupted, verified downloads may still be useful on retry. A scoped permission loss removes revoked data and invalidates affected proof. [Publication](../android/src/headless-read-store.mjs) · [Recovery fixtures](../android/tests/headless-read-store.test.mjs)

## Reading the status

| Per-family evidence | What it establishes |
| --- | --- |
| Enabled and scheduled | A saved interval requests automatic work and a matching job is registered. |
| Last attempt | The job started. Look for its outcome or an interrupt. |
| Downloaded | The source read reached the download milestone. |
| Usable read generation | A verified result reached local publication. Check its time against the attempted run. |
| Projection pending, unavailable or incomplete | Processing is outstanding or could not prepare a usable update. Check the stage, provider support and any retry. |
| Widget generation | The particular widget has an accepted snapshot. Check its account, scope and refresh time. |

The compatibility field `lastSuccessAt` uses the latest **download** time. When every enabled family has a usable generation, the aggregate `readGenerationAt` uses the oldest of those family publication times. Read the individual family result when diagnosing Calendar, Deck or Notes. [Status aggregation](../android/android/app/src/main/java/com/nextspace/app/NativeBackgroundStatus.java)

## Where to investigate

| Report | Inspect |
| --- | --- |
| Zero remote bodies but a long pass | Compare `reusedCollections`, `deltaReports`, `fullListings`, `downloadedBodies`, `cacheBodyReads`, `localInputBytes`, `sandboxMs`, `published` and `elapsedMs` in the `NextGlanceSync` job summary. Recovery can still reconcile a large saved archive. Use the same device, connection type and source group for comparisons. [Source service](../android/android/app/src/main/java/com/nextspace/app/NativeSourceSyncService.java) |
| Download finished but content is stale | Follow the usable-generation timestamp and widget snapshot. Look for time limit, missing first view, incomplete projection, unavailable provider, access denial or revision mismatch. If no first view exists, open the app and complete the initial save. [Projector](../android/android/app/src/main/java/com/nextspace/app/NativeHeadlessProjector.java) |
| Calendar disappears during a swipe | Compare returned date coverage with settled appointments. Diagnostics distinguish required `visible-date-read` from bounded `prefetch-date-read`. The latter may cover a smaller interval when it reaches its budget. [Range planner](../packages/ui/src/saved-calendar-reads.mjs) · [Index adapter](../android/src/indexed-source-view.mjs) · [SQLite query](../android/android/app/src/main/java/com/nextspace/app/NativeSourceViewStore.java) |
| Task vanishes after a save or reopen | Trace the pending row, upload request, server acknowledgement and verified record permissions. Include a range read that started before the acknowledgement. [Pending view](../android/src/pending-view.mjs) · [Identity reconciliation](../packages/core/src/background-state.mjs) · [Durable edit tests](../android/tests/durable-edits.test.mjs) |

## Physical-device evidence and open checks

| Version and device | Observation |
| --- | --- |
| 0.6.60 candidate, phone | Five unchanged foreground refreshes verified all five sources in 4.32–5.47 seconds. Two manually dispatched Calendar/Tasks jobs reused foreground verification in 1.20–1.25 seconds. A separate 48.7-second job reused nine inventories yet spent 32.3 seconds on 41.3 MB of local input. [Phone measurements](NOTES-AND-PERFORMANCE-PLAN.md) |
| 0.6.61, tablet | Two manually dispatched Calendar/Tasks jobs with the UI closed published in 47.73 and 5.17 seconds. The first processed 34.97 MB locally with no event-body reads. The repeat skipped local processing. A later recovery attempt on this version timed out at 90.046 seconds with five checkpoints missing. [Parity ledger](../specs/FEATURE_PARITY.md) |
| 0.6.63, tablet | After dismissing the app, recovery published in 104.664 seconds, restored five missing checkpoints, read one remote body and advanced six widget generations. Four unchanged jobs took 5.382, 5.365, 12.133 and 13.959 seconds. All reused nine collections with zero listings, body downloads or local archive input. The last two included a fresh process and dismissal from Recents. [Parity ledger](../specs/FEATURE_PARITY.md) |
| 0.6.64 APK | The packaged frontend and both workers were compared to build outputs and the signer matched the prior APK. The ledger records 303 JVM tests and leaves installation of this APK on a physical device open. [Package verification](RELEASES.md) · [Parity ledger](../specs/FEATURE_PARITY.md) |

A naturally scheduled Calendar/Tasks change with closed-app widget delivery, a comparable cold tablet pan and five consecutive unchanged **tablet** manual refreshes under ten seconds are still open. Record OS trigger, device and version alongside each result. Keep private source content, IDs, account URLs and raw device logs outside published evidence. [Repeat the device checks](VERIFICATION.md#tablet-background-calendar-and-tasks) · [Historical sync investigation](ANDROID-SYNC-REVIEW.md)

# Responsiveness, sync and interaction review

14 December 2026 · Windows and Android 0.7.2 · Shared interface and sync review

## What the delay looked like

A 0.7.1 Android diagnostic covered 349 seconds on List with about 10,000 rows. All eight observed writes returned HTTP 204. The median network time was 336 ms, with a range of 286–1,165 ms. The recorded queue waits were 1–10 ms. The next large view updates followed those responses by roughly 2.3–3.6 seconds. Local publication work reached 1.53 seconds and the longest recorded frame delay approached 950 ms. These intervals can overlap. The export has no per-operation correlation ID, so the gaps cannot be attributed entirely to each save. It contains neither a failed Deck request nor a closed-app job trace.

A separate read-only scheduler inspection on a tablet running 0.7.1 found Calendar/Tasks and Deck registered at the saved four-hour interval. One Calendar/Tasks job took 24.5 seconds to download and another 69.6 seconds to make its result readable. A Deck job took 16.1 seconds to download and another 36.4 seconds to publish. The jobs overlapped. This establishes that some background runs did finish. It leaves the freshness of any individual edit, missed runs and adoption after reopening unverified. Notes runs on a separate schedule when a Notes widget needs it. No such Notes job was registered in that inspection.

**Where to spend engineering time.** Measure local acceptance, server confirmation, saved-view publication and widget paint separately. Reducing the upload from 336 to 200 ms would leave most of the observed delay intact. A successful download can also leave a widget showing stale information while the app processes it.

## What changed in source

- **Android edits.** Eligible creates and changes enter the existing durable upload queue. A second eligible change can follow a pending write to the same item. The next write uses the acknowledged version. Each item can still go to review if its fields changed on the server. An ordinary Calendar widget event can open and save against verified, account-bound local calendar evidence during indexed startup, including offline. Incomplete evidence, revocation and account switches invalidate that route. The worker verifies ordinary pending deletions against the server before removal. Invitations, series and operations requiring a new remote identity have separate safeguards. [Controller](../android/src/controller.mjs) · [Queue](../android/src/durable-controller.mjs) · [Launch test](../android/tests/widget-capture-ui.mjs)
- **Android background work.** A scheduled read interrupted by an upload or foreground entry could be treated as finished. A bounded retry now uses scheduler backoff. Publishing one family could also invalidate the other family's unchanged-result proof. Reuse now requires matching source data, coverage, checkpoints, permissions, edit watermark, input evidence and planner generation. The next reader still checks the remote inventory. Existing background settings and per-account boundaries remain in force. [Job service](../android/android/app/src/main/java/com/nextspace/app/NativeSourceSyncService.java) · [Native projection](../android/android/app/src/main/java/com/nextspace/app/NativeHeadlessProjector.java) · [Scheduling guide](ANDROID-BACKGROUND-SYNC.md)
- **Windows.** The floating worker receives changed records when the baseline matches. A full snapshot is still required when the baseline or account changes. Upload progress alone can skip all five view projections. An unavailable child disappears immediately from a pinned card and the parent refreshes without losing its draft. [Host](../win/electron/floating-host.mjs) · [Worker](../win/electron/floating-worker.mjs) · [Shared widget selection](../packages/core/src/widgets.mjs)
- **All clients.** A save can acknowledge a permanent ID before the view receives the same remap. Follow-up writes now use that target and the latest revision, with one queue per item. A stale dependency response gets a bounded readback of the waiting card. The last read allows for a delayed Deck update. A missing edge remains a failed save with the draft preserved. Windows keeps conflict codes and removes internal invoke wrappers from user-facing errors. [Edit queue](../packages/core/src/record-edits.mjs) · [Deck verification](../packages/core/src/deck-dependencies.mjs) · [IPC feedback](../win/electron/ipc-feedback.cjs)
- **Rendering.** Reuse unchanged rows when identities and ordering match. Remaps, duplicate edges and access changes retain the canonical reconciliation path. Keep relationship and tag indexes lazy. Timeline avoids regrouping on focus changes and carries the earliest date up nested groups in one pass. List reuses date labels. Calendar and List floating renderers reduce work on single-row changes. The installed web client retains its online session and has no private offline queue.

The useful part of the [DAVx⁵ model](https://manual.davx5.com/technical_information.html) is that the local working copy remains usable while a different component synchronizes. NextGlance also coordinates Deck, Notes, planner relationships and Files authorization. The recovery rules for a DAV PUT with a stable resource name differ from those for a Deck create with an uncertain response. A blanket replay of all failed requests could duplicate work. The next expansion of local acceptance should cover one operation at a time with an identity, a reviewed version, a durable intent and a tested recovery path.

## Measurements and limits

These are desktop fixtures with fictional records. Each row has its own measurement boundary. Never add the rows together or treat them as physical phone timings.

| Workload | Earlier | Updated | Boundary |
| --- | ---: | ---: | --- |
| Five floating windows, one event edit | 218 ms | 38.2 ms | Median worker publication |
| Same, one task edit | 212.7 ms | 58.2 ms | Median worker publication |
| Same, one note edit | 31.6 ms | 15.2 ms | Median worker publication |
| Event update to worker | 2,416,335 bytes | 2,026 bytes | Serialized message |
| Upload progress only | 5 projections | 0 | Existing open windows |
| Calendar widget destinations, My overview | 86.4 ms | 0.053 ms | Destination selection only |
| Calendar widget destinations, scoped Space | 87.1 ms | 7.24 ms | Same selector with scope checks |
| One changed row in 10,000 shared rows | 32.2 ms | 3.3 ms | Core reconciliation |
| One changed row in a detached 10,000-row snapshot | 36.5 ms | 6.2 ms | Core reconciliation |
| List title change on a 10,000-row workspace | 97.6 ms | 28–32 ms | Vue receipt through layout, development server |
| Nested Timeline ordering with 4,000 items | 15.2 ms | 4.7 ms | Group ordering only |
| Selecting a row among 350 work items and 140 events | 1,402 | 0 | Date constructions during Timeline selection |

Windows worker comparisons used nine interleaved rounds against the local 0.7.1 worker and core, with 8,000 events, 1,800 tasks, 100 cards and 100 notes. Mean process CPU time per event publication fell from 239 to 57 ms and per task from 245 to 73 ms. A separate development renderer fixture measured a title edit through layout at 8.5 to 1.1 ms for an 80-event Calendar and 3.1 to 1.0 ms for a 400-row List. These figures exclude server time and Windows compositing. Each open window still has an Electron renderer.

The Android controller fixture held the first PUT open. The first task edit was locally accepted in about 1.8 ms and the second in 0.5 ms. Both reached the server fixture in order. A separate 7,000-row test persisted a 1,589-byte change against a 9,243,967-byte archive with zero archive reads. These are isolated Node tests with a storage port. They exclude Android disk and bridge costs. A Web session fixture retained 9,999 of 10,000 rows on one native update and reduced host reconciliation from 111–143 ms to 1.5–3.7 ms.

Reproduce with the [floating worker](../win/tests/floating-performance.mjs), [floating renderer](../win/tests/floating-renderer-performance.mjs), [shared reconciliation](../tests/edit-publication-performance.mjs) and [Android durable queue](../android/tests/durable-edits.test.mjs) fixtures. Run the [large List](../tests/large-list-edit-ui.mjs) and [selection](../tests/view-performance-ui.mjs) checks against the isolated Windows Vite development server on loopback port 5173. The selection check changes real dates as a control. The List and core checks use two warm-ups and nine measured samples.

## Tablet and Windows follow-up

These are separate checks on 14 December 2026. The installed tablet binary was **0.7.1**. The unreleased UI and controller ran in an isolated browser tab on the same tablet using the development server and fictional data. The Windows measurements used development source in Electron with a fictional account.

### Tablet

- One registered Calendar/Tasks job on 0.7.1 downloaded three bodies. The download stage took 10.8 seconds and the next saved generation became readable 50.1 seconds later. The background processor received 33.9 MB of local input and spent 37.4 seconds in its JavaScript sandbox. A separate foreground refresh reached fresh timestamps on all five families after 16.0 seconds. The control was ready again by 33.6 seconds. These stages overlap and the latter observation includes UI polling.
- In the shared Android-mode Board with 10,000 rows, six simulated minute ticks rebuilt the selection six times before this follow-up, taking 23–43 ms per tick through synchronous layout. The revised code reused the selection on all six ticks, each below 1 ms after rounding. Six changes to sync status also reused it. [Selector checks](../tests/sync-actions-app-setup.test.mjs) cover the inclusive expiry instant, clock rollback, midnight and changed source collections. The clock still updates indicators independently.
- The [Calendar widget entry fixture](../android/tests/widget-capture-ui.mjs) opened the real composer, limited the destination to the saved scope and accepted a single event while the fictional host was offline and still restoring. The Android JavaScript controller also accepted a second task edit during a delayed first upload. Two ordered writes reached the test service, and the final text matched the second edit. These exercises bypass the native launcher, Android database, scheduler and real network. They establish no end-to-end startup or upload latency for a new APK.
- Reproduced a separate ordering gap with the same controller. The fictional server applied an event time change but held its response. The inspector's event permission allowed Delete. The controller returned a pending-edit conflict before sending any DELETE. Releasing the response left the event at the changed time. See [the ordered edit fix](#ordered-local-edits-on-android-and-windows).
- In a separate 0.7.1 run, the control was enabled while three sources still displayed **Checking and saving this source**. Only Notes and Collectives reported fresh confirmations within 125 seconds. A second tap produced no new confirmations in the same interval. The observation demonstrates an incomplete refresh. It does not identify which storage or network operation caused the gap.

### Signed 0.7.2 tablet check

The in-place upgrade retained the existing account. On the first launch after installation, the saved items appeared while the controller still reported restore in progress. The WebView recorded first contentful paint at 996 ms. First paint, usable content and fresh server confirmation are separate measurements.

| Manual refresh | All five confirmed | Refresh control available by |
| --- | ---: | ---: |
| 1 | 8.203 s | 8.692 s |
| 2 | 5.154 s | 5.688 s |
| 3 | 5.070 s | 5.547 s |
| 4 | 5.231 s | 5.715 s |
| 5 | 5.428 s | 5.938 s |

In five consecutive checks without deliberate external changes, each family had to publish a new successful timestamp with no cached, revoked, stale or error status. The median time to the last confirmation was 5.231 seconds. These were warm checks on one tablet and network. The older checks included an interrupted refresh and a different entry point. They are unsuitable for a precise speedup ratio.

Leaving the app during another refresh allowed Android to start the Calendar/Tasks and Deck continuations about a minute later. Calendar/Tasks revalidated the saved result in 1.171 seconds with four requests, zero full listings, zero downloaded bodies and zero local projection input. Deck took 32.591 seconds, including 20.343 seconds in the sandbox with about 34 MB of input. The large Deck publication remains a performance issue. These worker durations exclude the scheduler wait.

In a second test we left during a refresh and stopped the app process with `am stop-app`, preserving the scheduled jobs. Android started the sync service in a new process without reopening the activity. Deck published in 26.843 seconds after dispatch, with about 34 MB of local input. After more than five minutes the scheduler still reported Calendar/Tasks as ready and waiting for batching. We then requested the waiting job with `cmd jobscheduler run -s`, which requires the scheduled constraints to be satisfied. Calendar/Tasks then published in 75.221 seconds without reopening the UI. The service reused eight collections, listed one, read 3,427 local metadata entries and downloaded zero bodies. It supplied 33.7 MB of local input and spent 27.450 seconds in the JavaScript sandbox. This timing excludes the scheduler delay.

The worker reported `handoff=missing-index`. The [foreground receipt](../android/android/app/src/main/java/com/nextspace/app/NativeDavForegroundReceipt.java) requires a current [index header](../android/android/app/src/main/java/com/nextspace/app/NativeSourceViewStore.java). A missing header and a mismatch with the saved archive stamp can both produce this result. The log does not distinguish the two. Next, measure both cases separately, especially when Deck publishes first. Keep the stamp check in place so the new process cannot adopt stale data.

These were one-time continuations. A periodic check with an externally modified event and a visible widget update still needs verification.

### Windows drawing cost

Windows process and 3D-engine counters included the main window and renderer processes. CPU here is a fraction of the entire 20-logical-processor machine. The test used the real application and five visible Calendar, Timeline, List, Board and Notes windows, each 570 × 418, with hardware acceleration. Network replies were simulated. The desktop compositor is reported separately because it also processes other applications.

| Workload | App CPU | App 3D GPU | Private working set |
| --- | ---: | ---: | ---: |
| Main alone, 7 seconds | ~0% | ~0% | 329 MiB |
| Main and five glass windows, 66 seconds | 0.056% | 0.01% | 468 MiB |
| Main and five solid windows, 66 seconds | 0.030% | 0.01% | 457 MiB |
| Scrolling a long List with glass, 6 seconds | 1.93% | 7.72% | 597 MiB |
| Same scroll with solid backgrounds, 6 seconds | 1.33% | 6.61% | 563 MiB |

Memory readings are point samples. The main-only and scrolling cases ran separately from the long idle comparison. The five individual renderers held about 209 MiB during the longer glass sample. Minimizing retained their processes. With motion behind the widgets, desktop compositor 3D use reached 5.14% with glass and 2.66% with solid backgrounds in short samples. This is a desktop-wide reading. Static glass showed little ongoing graphics activity. Keep glass as the default. For a busy desktop, set a floating view's transparency to zero to compare the solid version.

The [List renderer](../win/src/FloatingWindow.vue) now reuses unchanged groups across publications. On a 400-task, 100-group List with 12 title changes per second, the List renderer fell from 11.55% to 4.55% of one logical CPU. Main plus List went from 0.70% to 0.30% of total machine CPU. Scrolling alone showed no reliable gain. The [Board target lookup](../tests/status-mapping.test.mjs) also stopped normalizing a full mapping for every option. Forty fictional tiles and 80 assignments required 160 assignment parses instead of 35,200. The isolated lookup fell from 16.61 to 0.16 ms, excluding layout and paint.

## Ordered local edits on Android and Windows

The earlier tablet failure above is reproducible with 0.7.1. In the new path you can move an ordinary personal event and immediately delete it. Confirm the item you want to delete. NextGlance saves the request locally, hides the item, and shows **Pending deletion** in the cloud menu. The upload worker waits for the move to finish. If someone else changed the item or the app cannot prove which version it wrote, review the result before continuing. A lost server reply does not authorize deleting a newer copy.

The same rules apply to eligible tasks. Invitations, repeating series and unconfirmed new items have separate safeguards. Windows keeps its existing download engine. Browser sessions continue to use online writes. [Shared rules](../packages/core/src/ordered-edits.mjs) · [Android upload worker](../android/src/durable-edits.mjs) · [Windows upload worker](../win/electron/dav-edits.cjs)

### What the tests exercised

- In the tablet's isolated browser, the Android controller moved an event while the fictional server withheld its reply. The follow-up delete hid the row locally. After release the server saw one update and one delete, and the queue emptied. This exercises the production JavaScript using simulated storage and transport.
- The Windows Electron test used an isolated profile and a local test server. It exercised an application restart, ordered changes to a task, a delete against the resulting version and recovery after a lost event deletion reply. In a separate run the server held the event update reply. The Windows host accepted the deletion in 8 ms with two entries pending. This is one local receipt timing, excluding display and network confirmation.
- The shared interface test held a second item's save open throughout deletion. The confirmation required a local receipt, survived a failed disk save and ignored a duplicate click.

### Design and remaining verification targets

These targets include further work on the cost of projecting and publishing large source archives.

1. Keep the existing account-scoped SQLite store and ordered upload queue. One coordinator should own each account's reads and retries. Opening the app, returning to it, manual refresh and a scheduled Android job should request work from that coordinator. Coalesce overlapping requests. The current [foreground worker](../android/src/adapter.ts) and [background reader](../android/android/app/src/main/java/com/nextspace/app/NativeSourceSyncService.java) can interrupt each other on an app switch. Keep a single owner of an in-progress batch and allow either host to resume committed work.
2. Read the current saved rows and pending changes in the app and widgets. Commit changed rows and their verified collection checkpoint together. Apply a small change without preparing full archived source data. Keep uploads ahead of history. An edit should wake delivery immediately when permitted. A slower scheduled check catches remote edits when the app is closed, subject to network and Android scheduling. Preserve manual mode and Wi-Fi policy.
3. Begin with existing single events without attendees and ordinary tasks. When deletion is confirmed, atomically store the reviewed item, its account and native identity, the version and the preceding edit ID in the existing queue. Hide the item in the app and widgets only after this commits. Keep a recoverable original and a visible pending status. An unclaimed edit can be superseded only if the queue can prove it was never sent. A sent edit must finish or be verified after a lost reply.
4. Authorize the deletion only against the reviewed version or the verified result of the user's own preceding change. Check that unrelated fields, identity and access still match. Never retry by silently adopting the latest server version. On another person's change, stop and restore the item for review. Respect revocation. After a lost delete response, verify absence before retry. Keep an older refresh from resurrecting a pending or confirmed deletion.
5. Test interruption before send, during the request, after server commit and before local receipt adoption. Repeat with an external edit, account switch, permission loss and cold restart. Require at most one applied deletion and no disappearing draft. Keep invitations, series, multi-step bookings and uncertain creates under their existing explicit checks.

See [Android offline-first writes](https://developer.android.com/topic/architecture/data-layer/offline-first) and [Android job scheduling](https://developer.android.com/reference/android/app/job/JobInfo.Builder).

## Editing and navigation in this source revision

- **Overview.** Change modes in the same toolbar as the date and view menu. Narrow layouts use accessible icons. The urgency window stays in the menu.
- **New item and Schedule.** Type a date or time, open the month grid, use a relative day or choose a duration. Changing a timed event start preserves a valid duration. All-day event end means the first day after the event. The Repeat selector previews the next three starts for supported rules. Timed repeats follow UTC. Check local time around daylight saving.
- **Priority.** New tasks and Deck cards offer High priority. Tasks use the native category and PRIORITY field. Deck creates the card first, then assigns its board label. If the assignment fails, review the existing card before trying the label again.
- **Deck.** Mark done changes the checkmark. The unified Board can show Done while Deck still lists that card in its previous stack. Use **Move to Done** to change the stack separately. One explicit mapping can preselect the destination. Otherwise choose it in the dialog. **Archive card** asks for confirmation before moving it out of active work. It keeps linked items. Comments have a visible **Post comment** button. [Deck API](https://github.com/nextcloud/deck/blob/main/docs/API.md)
- **Notes.** Choose Notes root or a folder, then **New folder**. Empty children are discovered on demand in the configured Notes directory. Quick capture uses the selected folder. **Delete note** checks the live revision and verifies absence after the Notes API delete. Test conditional deletion against each server version. A fresh preflight alone cannot guarantee atomic conflict protection on servers that ignore If-Match. [Notes API](https://github.com/nextcloud/notes/blob/main/docs/api/v1.md#delete-note-delete-notesid)
- **Calendar.** An editable personal series offers **This occurrence** and **Entire series**. Review the date and action label. Deleting a moved occurrence excludes the original slot and removes the corresponding override. Entire series also removes past occurrences and exceptions. Invitations, unsupported ranges and ambiguous resources remain protected. [EXDATE in RFC 5545](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.8.5.1)

## Next UX work, in order

These are proposals for the next iteration. They are separate from the verified source changes above.

| Priority and surface | Problem to address | Proposed interaction and acceptance |
| --- | --- | --- |
| 1 · Startup, widgets and sync | Opening a planner should not require interpreting a generic spinner. A cached row can look current before the remote check. | Open the last usable surface. Show a short per-source age and check stage in the cloud details. Show last successful upload separately. Distinguish no cached data, empty result, manual mode and restricted access. Test locked network, partially restored Space and changed account. |
| 1 · Creation, edit and delete | A network-only step can still hold a form open. Silent dismissal would make a failed destructive action look successful. | Extend the cloud menu’s pending deletion status with item-level review and separate local and server timestamps. Verify on two devices that an intervening edit survives a stale deletion. Keep invitations and destructive series changes online. |
| 1 · Calendar | Users need more repeat controls. Timezone changes and month ends are easy to miss. | Add interval, weekday selection and count or end date with a plain-language schedule and preview. Preserve the original zone and unknown properties. Test a moved exception, leap day, DST gap and fold, multi-day dates, and a single deletion followed by sync. |
| 2 · Overview and Timeline | Changing scope, opening the inspector and closing a group compete for space. | Retain quadrant page, visible day, focus and row anchor across inspection. Put sizing reset with the column controls. Verify keyboard and touch reachability on a narrow phone and a dense tablet. |
| 2 · Board, Dependencies and Comments | Stack and completion can differ. A failed edge is hard to distinguish from an unsaved checklist. | Show the native stack next to the completion indicator when they diverge. Anchor retry to the affected dependency and keep comment text on failure. Verify incoming, outgoing and independent subtasks after a card move. |
| 2 · List and Notes | Long groups and deep folder paths require repeated scrolling. | Keep the active group or folder path visible, offer a parent shortcut, and reveal a newly created note despite active filters with a reversible filter reset. Plan rename and move with confirmed paths and stable note IDs. Never delete directory contents as a side effect. |
| 2 · Floating windows | Five live windows can cost memory and GPU time even when updates are cheap. | Measure visible, occluded and minimized cases. Suspend offscreen rendering only if desktop readings show sustained work. Preserve drafts and refresh before showing an old window. Compare a shared host only if separate renderer overhead remains material. |

## Device and server acceptance still required

1. Use isolated accounts and authorized disposable fixtures. Record release, Android connection method, interval, network policy and OS power restrictions. Keep titles, usernames, URLs, credentials, calendar paths and diagnostics out of tracked files.
2. On the same tablet and network, time a cold launch, a warm resume, a widget launch and five unchanged manual refreshes. Record tap to first useful form, local receipt, first saved row, remote confirmation, five sources current, and widget paint separately. Use the same calendar scope for comparison. An unchanged verified collection should download zero event bodies.
3. Edit one ordinary remote event. Dismiss NextGlance from Recents, wait for an eligible system job, inspect its downloaded and readable stages, then confirm the changed widget and the first view on reopen. Repeat while interrupting a read with foreground entry and with an upload. Check fallback and bounded retry under network loss. An Android force-stop needs a later launch. [Background scheduling constraints](https://developer.android.com/develop/background-work/background-tasks/persistent/getting-started/define-work)
4. Save two changes to the same task during history refresh, then close after local acknowledgement. Verify both acknowledgements, the latest value after restart and no duplicate creates after losing a response. Revoke a source and verify old records and widget destinations are inaccessible.
5. On Windows compare the same account with the main view alone, five visible floating windows, minimized windows, and tray only. Record five-minute idle CPU, memory, GPU usage and wakeups in all four cases, then repeat with the same edits. Include sleep and resume. Confirm removing a subtask leaves the pinned card and any draft usable.
6. On supported Nextcloud versions verify the Notes directory, conditional deletion, Deck archive and label failures, same-card dependency races, series edits and deletion of a moved occurrence. Inspect the other client after refresh. A read-only or conflicting record must remain reviewable. The installed web app must remain online-only.

# NextGlance feature parity and phased implementation

## Ordered local edits and sync continuity

- [x] All three vector harnesses passed 655 cases each plus the harness guard. The shared UI test covered a pending move, independent save, double click and storage failure. Session regression tests keep Web online-only.
- [x] Ordered local edits and reviewed deletions passed through the Android controller and Windows Electron host with fictional accounts. The checks cover delayed writes, restart, lost replies and intervening changes. In a separate Windows run a held PUT still allowed local deletion in 8 ms. The Android JavaScript ran on a physical tablet with fixture storage and transport. One PUT and one DELETE completed and neither item nor upload remained. See [measurements](../docs/RESPONSIVENESS-AND-UX.md#ordered-local-edits-on-android-and-windows).
- [x] Android queue fixtures passed 1,063 checks including the vectors. Windows passed 815 unit checks including the vectors plus isolated IPC and Deck regressions. Independent shared and session checks passed 2,140 tests including the same vectors. These counts overlap.
- [ ] Follow up on physical widget updates with a live external edit, Android SQLite instrumentation, revocation during a real upload, and an unattended periodic run.
- [x] On the updated tablet all five families published fresh successful timestamps on five consecutive warm refreshes in 8.203, 5.154, 5.070, 5.231 and 5.428 seconds. Android scheduled and published both Calendar/Tasks and Deck continuations after leaving mid-refresh. Calendar/Tasks needed no body reads or projection input. Deck took 32.591 seconds once dispatched. In a second run Android restarted the service after process exit. Deck published in 26.843 seconds without opening the activity. Calendar/Tasks stayed ready and batched for over five minutes. Diagnostic dispatch with all constraints enforced published in 75.221 seconds with `handoff=missing-index` and zero downloaded bodies. Windows loopback tests verified source reads, offline cache and reconnect behavior.
- [x] Local builds ran after a 1,053-file source freeze. Windows `pnpm --filter @nextspace/windows package:win` updated Latest. The portable wrapper matched the extracted host and archive, opened the isolated sample profile and passed Priorities, dependency navigation and floating Notes checks. Android `pnpm --filter @nextspace/android apk:debug` passed 319 JVM tests. The APK frontend, foreground worker, headless worker, bridge and prior signer were verified. The signed update was installed over 0.7.1 on the tablet. [Local artifacts](../docs/RELEASES.md) · [Scope and limitations](../docs/RELEASE-NOTES-0.7.2.md)

## Responsive edits and native item actions

Source checks on 2026-12-14, after 0.7.1. [Measurements, reproduction and UX plan](../docs/RESPONSIVENESS-AND-UX.md). These checks preceded 0.7.2 packaging.

- [x] Shared vectors passed on all three hosts. 639 cases per host and one malformed-harness check, 1,918 total. The combined client and widget fixture run passed 2,568 checks including those vectors. A separate shared protocol, performance and interaction run passed 774 checks. Counts overlap. Windows, Android, Web and shared no-emit checks passed.
- [x] Measured five floating windows and 10,000 fictional records. The event edit message to the worker fell from 2,416,335 to 2,026 bytes. Median publication fell from 218 to 38.2 ms. Verified partial acknowledgements, overlapping refreshes, retries, conflicts and account switches in the isolated Windows Deck IPC fixture. Removing a nested item keeps its readable parent visible.
- [x] Android controller tests accepted two same-item edits before releasing the first upload, retained queued work through restart, and covered revoked permissions, sibling publication proof and recovery. The Android-mode browser fixture saved one ordinary event to the scoped calendar while offline and restoring. Native Java compilation and 30 targeted JVM checks passed. The connected tablet was inspected read-only on 0.7.1.
- [x] Host and protocol fixtures cover empty Notes folders, creation, guarded deletion, independent stack movement, Deck archive, creation priority, delayed edge verification and occurrence or series deletion. The recurring deletion fixture covers a moved exception and stale version rejection. High Priority assignment failure retains the created card.
- [x] Browser fixtures verified the combined Overview toolbar at desktop, Web and phone widths, the creation calendar and time controls including touch at 360 px, repeating starts, note and archive confirmation, comment submission, quick edits and both identity acknowledgement orders. After correcting the Board jump timing, six consecutive phone-width checks plus Windows and Web passed. Board drag and 66 focused Board, ordering and Timeline checks passed.
- [x] [Tablet and Windows measurements](../docs/RESPONSIVENESS-AND-UX.md#tablet-and-windows-follow-up) on 2026-12-14. Observed one foreground refresh and a completed scheduled Calendar/Tasks job on installed Android 0.7.1. In a separate tablet browser fixture the updated Board avoided six minute-driven rebuilds and six status-only rebuilds. The widget composer accepted a fictional event during restore. The Android JavaScript controller delivered two ordered task edits through the test transport. In this pre-redesign check an event delete during an unacknowledged date change returned a local conflict. The ordered edit checks above supersede that result.
- [x] Measured physical Windows CPU, private working memory and GPU counters with Electron development source and fictional data. Timed main only, floating views, minimized and hidden windows, long List scrolling and 66-second idle runs with glass and solid backgrounds. At 12 updates per second the 100-group List renderer dropped from 11.55% to 4.55% of one logical CPU. Scroll-only GPU costs remained similar.
- [ ] Repeat Android foreground, dismissed-app and widget timing on the new binary with the same account, schedules and network. Check that the actual remote change arrives on the home screen and in the first reopened view. Verify a queued deletion only after its recovery behavior is agreed and implemented. Complete longer Windows release measurements including sleep and resume.
- [ ] Verify native mutation semantics on supported live servers, including Notes preconditions, delayed Deck readback, actual archive responses, recurrence exceptions and subsequent checks on a second client. Keep offline destructive changes out of the eligible queue until tested recovery exists.

## Inspector dependency actions and Deck confirmation

- [x] Local 0.7.1 packages on 2026-12-12. Verified all 1,033 frozen files before and after packaging and confirmed 0.7.0 checksums. [Packages and checksums](../docs/RELEASES.md)
- [x] The compiled Windows and Android interfaces accepted two additions while the first reply was delayed. A deliberately stale first response produced one targeted read, exactly two ordered writes and three prerequisites after reload, including the original. The Android browser fixture used a simulated worker.
- [x] Windows `pnpm package:win` produced file version 0.7.1.69. Verified the versioned portable matches Latest and checked the packaged IPC path against fictional Deck responses. The isolated portable smoke test verified the extracted executable and app archive, dependency controls, Board navigation and floating Notes.
- [x] Android `pnpm --filter @nextspace/android apk:debug` produced version code 69. All 308 JVM tests passed. Verified the same signing certificate as 0.7.0, all 49 frontend files, both workers and the native widget classes.
- [x] Nextcloud `pnpm --filter @nextspace/nextcloud build` and `node web/scripts/package.mjs` produced 17 files and 580 nested source files. The packaged session fixture tested type filters, clearing hidden selections, reversing direction, preserving a prior dependency and opening the creation form.
- [x] One scoped picker for existing tasks and Deck cards, optional type filters, one creation workflow for either direction, and separate parent, checklist and related item actions.
- [x] Verified successive same-card edits, stale replies, lost responses and retries, identity remapping and failure with a retained draft. No duplicate mutations or silent planner fallback in the fixtures.
- [x] 2026-12-12. The six focused shared test files passed 138 checks. A second run passed 1,968 checks across the three vector harnesses and focused native edit and session tests, including the same 619 vectors per client. Root and host no-emit checks passed.
- [x] The isolated browser fixtures for native dependencies, the relationship picker, task creation and checklist retries, the full creation form, and phone and tablet layouts passed. The large picker rendered 18 rows for 4,000 results. The Windows preload and main-process fixture verified overlapping reads and writes, stale responses, account switching and retry. Android's focused JVM run passed 10 widget tests. The Web session fixture verified both item types and changing direction.
- [ ] Confirm real Deck server behavior with delayed acknowledgements and intermittent connectivity. Repeat on a physical Android device.

## Inspector and dependency navigation

- [x] Local 0.7.0 packages on 2026-12-12. Verified the 1,032 frozen files and the preserved checksums for all three 0.6.65 packages. [Release checksums](../docs/RELEASES.md)
- [x] Windows `pnpm package:win` produced file version 0.7.0.68. Latest and the versioned portable matched. The compiled renderer passed the Priorities interaction fixture. The portable opened an isolated offline workspace, followed a named dependency, revealed that item on the Board and opened floating Notes. The extracted app archive and executable matched the package output.
- [x] Android `pnpm --filter @nextspace/android apk:debug` produced version code 68 with the 0.6.65 signer. All 308 JVM tests passed. The APK contains the verified 49 frontend files, both workers, the updated direction icons and the native widget grid.
- [x] Nextcloud `pnpm --filter @nextspace/nextcloud build` and `node web/scripts/package.mjs` produced the installable app with 17 files and 580 nested source files. The packaged Edge fixture verified both dependency directions, the three relationship labels, a Deck priority change and a Board jump with fictional session data.
- [x] The separate `tests/overview-interactions-ui.mjs` browser check passed native Deck relationships, linked hover behavior, agenda actions, date alignment, zoom and scope navigation.

- [x] On 2026-12-12, `node tests/overview-priorities-ui.mjs` exercised the production Windows, Web and Android entries with fictional data at 1580×920, 1150×760 and 390×820. The Board jumps focused and revealed tasks and Deck cards. The Windows fixture also covered grouped and filtered targets. The phone fixture confirmed that a late workspace scroll leaves the page menu open. The same run checked visible dependency names, direction icons, relationship tooltips, the thinner quadrant grid and Timeline column alignment.
- [x] The shared vector and focused suite passed 1,847 checks including source path deduplication and Board navigation. The shared regression run passed 1,146 of 1,147 tests. The Deck creation fixture timed out opening the page, then passed with the other 15 targeted checks run serially. The root no-emit typecheck passed after the phone menu change.
- [x] Host checks before packaging passed on Windows (632 Node checks and both floating renderer fixtures), Android (739 Node and 87 native widget tests) and Web (716 checks and isolated browser sessions). The shared vectors overlap these totals.
- [ ] Verify a physical Android widget and phone navigation, and test the installed Nextcloud client on a live server.

## Overview priorities

- [x] Local 0.6.65 packages on 2026-12-12. The three vector harnesses passed 1,822 checks including the harness guard. `node --test --test-concurrency=2 tests/*.test.mjs` passed all 1,147 shared tests, including two browser fixtures that timed out under parallel load. No-emit type checks and the repository check passed. The previous 0.6.64 packages retain their checksums. [Local releases](../docs/RELEASES.md)
- [x] Android `pnpm --filter @nextspace/android apk:debug` produced versionCode 67 with the previous signer. All 306 JVM tests passed. All 49 packaged frontend files and both workers matched the build outputs. The APK includes native priority widget rendering.
- [x] Windows `pnpm package:win` produced file version 0.6.65.67. After closing the old launcher, `node win/scripts/update-latest.mjs` refreshed the stable target with the same bytes. The actual portable opened an isolated offline workspace, displayed four quadrants, followed a dependency to the inspector and opened floating Notes. The extracted executable and ASAR matched the package output. The compiled renderer also passed the full Priorities interaction fixture in Edge.
- [x] The Android startup, indexed view, headless publication and vector suites passed 791 checks on serial and parallel reruns. Under load the overlapping Calendar prefetch test counted a second read once. A delayed worker trace reproduced the extra read as a separate speculative window. The two requested windows shared one mandatory read and emitted one update.
- [x] Nextcloud `pnpm --filter @nextspace/nextcloud build` and `node web/scripts/package.mjs` produced an archive with 17 files and 579 matching source files in its nested archive. In Edge the packaged client opened four quadrants, assigned a red High Priority label through a fictional Deck session and moved the card to Important. Board and quadrant backgrounds both measured 38% opacity in that theme.

- [x] On 2026-12-12, `node tests/overview-priorities-ui.mjs` passed in Edge for the Windows, installed Web and Android renderer fixtures. Each opened **Waiting for**, **Unblocks** and **Needed by** through the matching arrow with a named tooltip, then returned to the same quadrant page. The preview also opened an outgoing relationship with a mouse and with emulated touch.
- [x] All three renderer fixtures matched the computed quadrant and Board column backgrounds in their translucent and opaque themes. The cards stayed opaque. The Web fixture supplied the Nextcloud theme color, and the other fixtures switched high contrast on.

- [x] All three client harnesses passed the shared High Priority tag color cases. Edge measured the same red (`#d74a4a`) in task, event and Deck inspectors, the task tag picker, Windows item pop-outs and isolated task, event and note drafts. The Web session fixture verified native red label creation on a blue board. The shared adapter fixture preserved an existing blue label. Android widget settings and presentation passed 35 JVM checks.

- [x] Shared renderer and Windows floating-window checks exercised the passive flag and optional quadrant grid. The Android widget presentation and chart-layout JVM suites passed 57 cases, including label spacing, accessible names and light/dark contrast. Physical launcher appearance remains open.
- [x] Windows, Web and Android renderer fixtures verified the quadrant above the inspector tabs, grouped appearance controls, and the pressed and read-only states of **High priority**. At desktop and phone widths, the preview's visible toggle measured 26 px high and the color picker fit inside the viewport.
- [x] Edge fixtures resized the visible Timeline columns independently with a mouse, keyboard and emulated Android touch. They verified header and row alignment, the lower Calendar date axis, row order and collapse/expand. Windows also restored the widths after reloading.

- [x] Windows, Web and Android renderer fixtures opened the main navigation menu, changed the urgency window from 48 to 24 hours, observed reclassification, and recovered the setting after reload. The Windows fixture also opened the control from List.

- [x] On 2026-12-12 the Windows, Android and Web harnesses passed the shared priority vectors. Targeted pure tests verified the inclusive deadline boundary, a date-only deadline across daylight-saving time, preservation of item order, named dependencies and the independence of bookings from quadrant selection.
- [x] A fictional HTTP server exercised the production source adapter. Task edits conditionally saved both native fields, preserved unrelated values and recovered an acknowledged write with a lost response. Deck reused or created the label on the correct board, verified interrupted writes and cleared the assignment on a single card. The Web session fixture refreshed a stale task before retrying and retained the intervening title edit.
- [x] In Edge, all three production renderer entry points opened the split view on first use and remembered the selected mode per Space. A quadrant with 28 items exposed later pages. Opening the inspector, following a dependency and going back preserved position. The fixture also exercised the saved urgency window, automatic reclassification, read-only controls, marking and clearing a task, and opening the correct Calendar booking from a filtered matrix. The Web host separately fetched an out-of-window linked event by identity and suppressed stale results after a page change.
- [x] Board, Calendar and Timeline component checks and the List renderer exercised passive markers. Windows floating-window checks covered all four cells and deadline updates. Android JavaScript fixtures exercised the saved archive and reopened index; native Java compilation and 98 focused JVM checks passed. All three client typechecks passed. [Matrix renderer fixture](../tests/overview-priorities-ui.mjs) · [Classification and widget coverage](../tests/overview-priorities.test.mjs)
- [ ] Physical Android launcher rendering, TalkBack and delivery of a deadline transition during device sleep. Cross-client round trips against live Nextcloud Tasks and Deck and installed Server 34/35 acceptance also remain open.

## Deck discussion, recurring appointments, floating Notes folders and closed-app sync

- [x] All three 0.6.64 local packages contain the assigned-user display, Deck comment composer, recurring series editor and connection status labels. Android versionCode 66 retains the prior APK signer. Its packaged frontend and both workers match the build outputs, and 303 JVM tests passed. The Nextcloud archive contains the compiled assets and corresponding source. Its JavaScript mounted in Edge with an isolated session and navigated Board and Notes. Physical installation of this APK and deployment on Nextcloud Server 34 and 35 remain unverified.

- [x] The 0.6.64 Windows portable launched in an isolated profile. Its extracted application and executable matched the verified package files. The packaged app read an assigned user's thumbnail and retried a Deck discussion successfully after an actual loopback connection refusal. The versioned portable matched the stable Windows executable byte for byte. Live discussion contents could not be verified during the reported outage.

- [x] A Windows Electron fixture stopped the server after loading the account. All five sources and the planner reported the refusal, retained the cached records and preserved the last successful refresh time. Restarting the listener allowed Tasks and Calendar to refresh. An independent Deck fixture retried the same discussion after recovery and observed only reads. Shared specification cases distinguish a complete network failure from a partial refresh.

- [x] The Deck inspector displayed the avatar beside **You** and initials for an undecodable image. Browser fixtures checked a hidden tab, an offline view and a server refusal while the device stayed online. After a successful Deck refresh the open inspector reloaded its thumbnails. Native host fixtures verified card-scoped reads on a read-only board.

- [x] Windows, Android and installed-session fixtures posted a comment to a readable card. Phone and tablet browser layouts rendered the composer and author thumbnail. Protocol tests covered message limits, wrong-card replies, missing avatars and a lost acknowledgement with one POST. The draft survived until a deliberate retry.
- [x] Calendar protocol and editor tests moved a single occurrence across daylight-saving time, edited it again, updated the series from that exception and preserved the original slot, sibling details, excluded dates and timezone. Edge exercised both scopes and a stale revision. Electron verified successive conditional writes. The Web controller and Android edit service preserved sibling rows.
- [x] The Windows Notes folder picker and quick-create form ran in Edge against more than 400 fictional rows. Nested paths, root, all folders, a restricted destination and restoration of the saved selection passed. Folder filtering ran before truncating the displayed list.
- [x] The 0.6.63 Windows portable launched with an isolated profile. Its floating Notes window switched between a nested folder and Notes root, displayed the matching note, and saved the selection. The extracted app files matched the packaging output. The versioned executable and stable shortcut target had identical hashes and file version 0.6.63.65.
- [x] On the connected tablet with the app dismissed, Android 0.6.61 dispatched the job but timed out after 90.046 seconds with five missing collection checkpoints. On 0.6.63, before opening the activity, a manually dispatched JobScheduler run durably published Calendar and Tasks in 104.664 seconds. It restored the five missing checkpoints, read one remote body, and advanced all six widget generations. The verified local input fell from 69,279,956 to 34,639,978 bytes.
- [x] Four unchanged JobScheduler checks while dismissed completed in 5.382, 5.365, 12.133 and 13.959 seconds. The third used a fresh process on the final signed APK. The fourth ran after swiping the app away in Recents. Each reused all nine collections with zero listings, body downloads or local archive input. Opening the installed app returned its saved Calendar and Tasks data in 4.211 seconds. Reopening after the final check showed 38 rows in 5.300 seconds. The installed APK matched the local package hash and the prior APK signer. A natural periodic wake on this exact package remains a separate observation.

## Notes formatting and floating creation — NOTES-03 / DESKTOP-06

- [x] A fictional note with headings two, four, five and six, an angle-bracket URL, a mail link and a checklist opened in the formatted Note and Deck editors. Both saved a checkbox update through the hosted Nextcloud fixture. In a 360 × 430 Windows sticky renderer, all 13 formatting controls remained reachable while scrolling an 80-paragraph note. Protected Markdown tests retained the original line endings and unsaved draft.
- [x] The full-page Notes fixture verified opaque tiles, a neutral border and selection and removal of an explicit colour. Windows renderer checks covered formatted previews, translucent and solid surfaces, dark and light appearances, and distinct tiles for two explicit Deck subtasks. Android native tests checked excerpt text styles, chosen colours, pinned and collection row alpha and high-contrast rendering. The shared widget tests exercised an older flattened excerpt, a revision mismatch and a single successful repair.
- [x] An isolated native Electron session created from a saved collection and a popped-out item in separate creation windows. The pinned window remained usable, its existing draft survived and the main application window stayed hidden.
- [x] Compared the main Windows Board and the popped-out Deck card using the same two explicit subtasks and a separate approval prerequisite. Both showed the children in the same order, with distinct completed and cancelled icons, due dates, the Space's status labels and matching source, collection and item colours. The floating window opened expanded, restored the stack with the keyboard after collapse and opened the selected child. A one-line Deck description list occupied 26 px, down from 112 px. Multiline paragraphs and indented code retained their line breaks.
- [ ] Check the Android note widget on a physical launcher. USB debugging had no connected device during the 0.6.62 checks.

## December editing, creation and background CalDAV checks

- [x] NOTES-02 and EDIT-31. The Notes page Chromium fixture browses nested folders, creates a tagged note in the selected folder, renders an opaque tile with visible attached work, and changes and clears its saved colour. The editor fixture applies, removes and reopens inline highlights and exercises input-method composition.
- [x] DESKTOP-05. An isolated Electron fixture created a tagged task with an incoming dependency from a floating window while the main window stayed hidden. Item window fixtures cover restored scope after restart, separate Deck child rows, Markdown edits and conflict handling.
- [x] EDIT-32. The shared inspector fixture exercises both directions of dependency creation. The task coordinator covers a lost response during manual subtask creation, retry with the same identity and intentional detachment after confirmation.
- [x] SYNC-38. On the previous tablet build an unchanged scheduled check completed in 1.56 seconds. A forced full local publication with no changed server bodies took 57.52 seconds, including 31.38 seconds of local projection. Native fixtures cover interrupted checkpoint verification, time-limit classification, partial publication and conditional backup reads.
- [x] On the updated tablet a manually dispatched Android Calendar/Tasks job published in 11.61 seconds using zero server or local event bodies. In a matched full-publication diagnostic the old and new builds each made four requests and downloaded zero bodies. Total elapsed time fell from 57.52 to 52.16 seconds. Local input fell from 42.19 to 35.17 MB. Time spent in the local JavaScript worker fell from 31.38 to 29.62 seconds.
- [x] In an isolated physical-tablet WebView fixture, delaying the first movement of a held editable item past 700 ms reproduced the unwanted page pan. The corrected adapter moved the item under the same load. Quick swipes still panned. In the Android entry-point Chromium fixture, timed Calendar and Timeline drags each saved one move and preserved the viewport. Only the early platform long-press notification was injected in that test.
- [x] On the installed final APK, held items showed a drag preview on the Calendar all-day band and the Timeline event band, both idle and with a deliberately busy UI. In the busy runs, the first move was recorded at 552 and 620 ms respectively and delivered at 761 and 731 ms. Cancelling cleared every preview before release. The saving path was exercised separately with fictional events in Chromium.
- [x] With the final APK backgrounded, manually dispatching the registered periodic Calendar/Tasks job published a new saved generation and returned success in 47.73 seconds. Four DAV requests triggered zero full listings, body downloads or local body reads. The foreground discovery result differed, which caused 34.97 MB of saved data to be processed locally. Of the total time, 31.64 seconds were spent in the local JavaScript worker. This run used the ordinary worker without a diagnostic override.
- [x] Repeating the same job with the UI still closed published the next saved generation in 5.17 seconds. The worker made four requests and performed zero full listings, event-body reads or local projection work.
- [x] The 0.6.61 release checks passed all 3,624 JavaScript and 301 Android JVM tests, four TypeScript no-emit checks, the isolated packaged Windows startup and restart checks, and the six-page Web session fixture. Live Nextcloud Server 34 and 35 acceptance remains open.
- [ ] Observe a naturally scheduled Calendar/Tasks change with the UI closed and confirm widget delivery. Record the OS trigger separately from forced scheduler and diagnostic runs.

## Page navigation and item confirmation — PERF-26

- [x] On the final APK, 16 full-width 65 ms swipes after a cold phone open compared visible dates against the phone's settled same-day timed appointments. Empty date samples fell from 55/157 to 9/167 forward-first and from 138/175 to 13/248 backward-first. Across 52–57 days the final 95th-percentile frame intervals were 150 and 233 ms. Some dates were still transiently empty during motion.
- [x] An on-phone diagnostic reproduced three refused optional reads during a backward swipe. The production index and renderer fixtures verified independent visible-week reads and bounded partial coverage after a refused large request. In the 11,000-record fixture one native call returned the nearest 7.75 days and 80 rows of a 77-day reverse request. The final phone comparison above includes this path.
- [x] On the previous phone candidate, 55 of 157 sampled visible dates with saved timed events appeared entirely empty during a cold-start swipe. A shared Chromium reproduction crossed 42 daily positions, with 28 empty before the fix and zero afterward. The corrected run issued six bounded device reads, at most one at a time, and zero network requests during movement.
- [x] A queued-create test delivers a read-only preview and the verified record while an older read is in flight. All three client harnesses adopt the verified permissions and ETag, including on repeated publication. Android additionally exercises both server discovery orders through a single create and conditional delete.
- [x] On the connected phone, a tagged task creation closed the dialog in 366 ms. Its first host publication took 577 ms and its verified upload took 8.21 seconds. The confirmed task deletion closed in 1.08 seconds. After a successful background DAV check and reopening the app, the task was absent and the upload queue was empty.
- [x] In this changed-source background run, the DAV worker reused eight collections, listed one and downloaded zero bodies. It published successfully in about 60 seconds. Local projection took 38 seconds on about 42 MB of input. The unchanged-job measurement below represents a different workload.
- [x] Five consecutive manual refreshes on the synced phone produced five newly successful source results in 4.32–5.47 seconds each. Two Android scheduler runs with the UI closed reused the foreground verification and took 1.20–1.25 seconds each, with zero event bodies and zero local projection bytes. Another closed-UI run with a changed discovery response took 48.7 seconds, even though no event bodies changed.

- [x] In Chromium, the installed Web entry point showed the same 10,000 fictional records across Overview, Timeline, Board, List and Notes. Across three runs per version, median opening times in milliseconds were 411 → 171, 575 → 135, 228 → 65, 186 → 60 and 141 → 43 respectively. Board synchronous row measurements dropped from 532 to zero during the same scroll. Live server timings are a separate measurement.
- [x] In four fresh sessions per version, the packaged Web Calendar opened in 521 ms median on 0.6.59 and 196 ms on the 0.6.60 candidate. Both rendered the same 460 item elements in the 10,000-record fixture.
- [x] The same Android worker and shared renderer delivered one changed row and the updated selected title on each of these five pages in a 10,000-record fixture. A note that had just fetched its tags also received a subsequent remote title change.
- [x] Shared selector cases cover all six pages and preserve saved grouping, hidden collection filters, duplicate ID handling, due dates, scoped context links and permission removal. The confirmation flow keeps a failed local create or rejected deletion open and dismisses a locally queued create before network confirmation.
- [x] In isolated Windows Electron, validating 250 in-session ID aliases across 10,000 records fell from 184 ms to under 1 ms. The caller-owned data and IPC redaction paths retain their existing rights and account checks.

- [x] On the Windows Electron host with 10,000 fictional records and a local CalDAV server, a confirmed task delete returned in 111–164 ms versus 300–401 ms across four runs per version. A queued task create returned in 57–67 ms versus 68–81 ms. Its confirmed publication took 142–167 ms versus 226–254 ms. These timings are host responses, independent of screen rendering.
- [x] With 10,000 Android fixture rows, structural updates for a single task create or delete went from around 391 KB to under 1 KB. Local queue persistence and native delete confirmation are measured separately.

- [x] In the installed Web entry point, nine task creations per version with an unrelated Notes request held open reduced median click-to-dismiss from 301 ms to 145 ms. Task deletion remained comparable at 104 ms and 106 ms. All native test items were removed.
- [x] The three client harnesses passed all 1,729 shared vector checks. Windows Calendar start/end resizing passed in Day, Week, Month and Overview.

## Notes, typed item windows and saved schedule — NOTES-01 / DESKTOP-04 / SYNC-37 / PERF-25

- [x] Shared renderer on Edge opened native Notes detail, filtered by folder, tag and favourite, created a note in a nested category, retried a failed tag assignment with one create, and restored the Notes page on reopen. A second two-client browser fixture round-tripped legacy filter preferences.
- [x] A fictional 2,049-note account needed one ID-only listing for an unchanged refresh and zero automatic per-note Files tag reads. Five concurrent detail requests shared one body read. Widget fixtures fetched eight distinct visible excerpts across two overlapping collections with at most three concurrent reads, then fetched zero on an unchanged pass.
- [x] Isolated Windows Electron verified locally queued creation, confirmed folder and tags, direct sticky editing and tag-filtered previews. The 10,000-record note-edit benchmark fell from 172 ms median to 8–10 ms and produced zero content projections for the four unrelated windows.
- [x] On Windows, desktop captures over a striped background verified the acrylic on the single-note editor and the collection in light and dark mode. The collection showed a solid background with transparency disabled. Opening a preview, quick capture, autosave, pinning and keyboard close were exercised in Electron with a fictional account.
- [x] Packaged Windows 0.6.59 restored four floating windows after restart. Private memory for the main window, one additional card and four additional windows was 288, 339 and 475 MiB respectively. Closing all four released their renderer processes. The previous package measured 285, 334 and 470 MiB in those configurations.
- [x] In Edge with 10,000 fictional records, a Calendar pan across an automatic all-day height transition needed 23 item geometry reads, previously 149. Two pans crossing the date buffer had 95th-percentile frame intervals of 27 ms and 18 ms, previously 46 ms and 55 ms. Wall times are machine-specific.
- [x] With 10,000 mixed records and three visible Calendar controls, the mounted renderer requested tags six times across the three visible records. The previous renderer requested tags for all 10,000. Palette and assignment changes still updated the visible markers.
- [x] In Edge, the standalone Calendar’s hours, all-day band and headings fit a 411 px phone viewport while the date grid remained horizontally scrollable. Two rapid-scroll fixture runs kept the three panes aligned through reversals and returned to their starting date.
- [x] With 8,000 fictional events, inserting one dated task at the front required four new archive pieces and 1,091 UTF-8 bytes in the Android foreground and background writers. The previous writers prepared 16,003 pieces and 6,386,274 bytes. The reconstructed native records and edit bases matched.
- [x] On the connected Galaxy S21 Ultra, a tagged dated task appeared in Calendar while queued, then returned with one confirmed native ID after the app went to the background. The matching Calendar widget contained the task. Two Notes widgets configured through Android's native picker produced 25 titled rows and one pinned row in an isolated widget host. Three cold launches returned to the selected Calendar page.
- [x] On the phone with the UI closed, manually triggered Android scheduler jobs published Deck, Calendar/Tasks and Notes successfully. The first Calendar/Tasks pass after Deck took 62 seconds and read no event bodies. Its next unchanged pass took 8.6 seconds with no listings, body reads or projection sandbox. The same account showed its confirmed dated task after reopening. Natural six-hour wake timing is unverified.
- [x] On the phone, warm Calendar swipes crossed four different all-day band heights. The longest pause during sync fell from 1,033 to 267 ms. On a separate cold, one-way 60-day fling, all 15 destination appointments were visible about one second after the last swipe. [Full phone measurements](../docs/NOTES-AND-PERFORMANCE-PLAN.md)
- [ ] Repeat the startup and all-day band timing comparison on a physical tablet.

## Android opening and return to foreground — SYNC-36

- [x] A native-controller fixture using the production DAV reader restored a saved calendar and picked up an edit on cold open and another after a quick app switch. It downloaded one changed event each time. The saved event stayed visible while the network response was held. An unchanged return checked the collection version, with zero inventory scans or event body reads from the network or resource cache.
- [x] Lifecycle fixtures cover duplicate callbacks, overlap with manual Refresh, a return during the previous session's local commit, planner checks, Manual only groups, Wi-Fi-only deferral and recovery, and a late private Calendar restore during an unrelated source check.
- [x] All 1,139 Android JavaScript fixture and shared vector checks passed, including a manual tap during the final native receipt. The Android UI typecheck also passed.
- [ ] Confirm automatic pickup of a remote event edit and the cloud indicator on a physical tablet running this change.

## Scheduling a Deck card — EDIT-30

- [x] An isolated Windows Electron client reproduced the original failure when only the order and modification time changed on an undated card. After the fix, the same native date save succeeded and preserved the new order. A competing start-date edit returned a typed conflict. Reviewing it fetched the board and card and sent zero further writes.
- [x] Protocol fixtures exercised equivalent date offsets, absent boundaries, a new opposite boundary, a moved card, permission loss, a rejected conditional write and incomplete write responses. Seven shared vectors passed in the Windows, Android and Web harnesses. The date editor fixture rejected a schedule or stack change that arrived while its draft was open.
- [x] Nine browser checks through the Windows interface included scheduling an undated Deck card and clicking Retry edit after a competing date change. Review retained the draft and the server dates without another save attempt. Calendar boundary dragging also passed in Day, Week, Month and Overview.

## Windows Calendar resizing and inspector tab icons — EDIT-29 / VIEW-26

- [x] Edge pointer tests in the Windows renderer exercised start and end handles in Day, Week, Month and Overview. The tests verified the fixed opposite endpoint, timed and all-day edits, native and planner saves, clipped and read-only items, cancellation and concurrent changes. The shared vectors passed in the Windows, Android and Web harnesses.
- [x] At 360, 768 and 1440 pixels, the shared inspector passed checks for five distinct icons, accessible tab and panel names, mouse and touch targets, keyboard focus and horizontal scrolling. The existing inspector test also passed for deferred tab content.

The [release log](../docs/RELEASES.md) records package verification separately from these interaction tests. The [release notes](../docs/RELEASE-NOTES-0.6.56.md) cover the changes since the 0.6.42 source update.

## Incremental Android refresh and bounded projections — SYNC-35 / PERF-24

- [x] On the desktop 10,000-record fixture, the Calendar, Timeline and List produced identical widget output to 0.6.54. Median time over five interleaved runs fell from 560 ms to 161 ms for Android projections and 1,034 ms to 358 ms for Windows projections. These figures exclude network, tablet storage and rendering.
- [x] The new shared vector and existing client vectors passed in all three harnesses. The widget fixture checks that only the 25 visible rows are formatted after folding a 50-row group, with exact counts in both headings.
- [x] The Windows floating List updates independently. Six focused floating-window tests passed. The Web controller released all 21 completed workspace snapshots in the retention fixture and preserved same-item save order across failures. Seventy-five focused Web checks passed.
- [x] Thirteen shared Calendar rendering and edit tests passed, including snapped pointer moves, overlapping bookings, unaffected day layout identity and drop validation.
- [x] The foreground DAV fixture verified a depth-zero change report, targeted body reads and collection-local fallback. The background reader and interrupted read tests passed 34 JVM checks. A headless replay of a changed event preserved the other event and published the new bookmark. Changed headless replay still compares the previously validated archive in memory.
- [x] The 10,000-record reopened index fixture checks that a confirmed unchanged generation skips the record walk. A changed event reused the prior generation's other stored fragments. Fifty-two Android index, segmented archive, scoped denial, headless read and foreground DAV fixture checks passed.
- [x] Android's foreground Notes reader prunes known unmodified bodies within the same client session. Checks cover an unknown pruned ID, pagination, a conditional response, revocation and concurrent edits. A fresh client initially reads the complete list.
- [x] Foreground denial fixtures exercised interruptions between cache generations, retaining unrelated calendars and their checkpoints. The Android foreground suite passed 224 fixture checks and the no-emit UI check. The native background suites passed 34 JVM tests. Startup still hydrates the private archive before a broad foreground read.
- [x] On the physical tablet the initial 0.6.55 candidate opened a saved workspace with five configured widgets. During a source refresh it acknowledged a tagged task locally in 410 ms. After switching away and back, the app showed exactly one matching task with a server ETag. An independent remote edit to a test event caused one event-body download, and both Calendar widgets displayed the revised title.
- [x] Five consecutive unchanged manual refreshes on that candidate reached five verified sources in 21.7, 17.2, 17.2, 16.3 and 16.0 seconds. A warm trace spent over three seconds publishing the saved view after the private cache check. These measurements prompted a second pass on saved-view publication, source verification and Deck and Collectives requests.
- [x] A read-only count on the tablet found zero committed index rows. Its workspace was 3.5 MB, exceeding the index's 768 KiB header limit, and each fallback launch slot occupied 10.9 MB. A separately triggered background Calendar/Tasks check reached the 90-second deadline despite previously verified foreground collections. Background and foreground device results are tracked independently.
- [x] The large-header regression reopens a 10,000-row workspace with a large identity registry and wallpaper intact. A subsequent unchanged refresh uploads one small header to SQLite, rewriting zero projected rows or metadata chunks. Android direct reads overlap two Deck boards or Collectives at a time and preserve inventory order. The background Calendar reader excludes the Deck-generated calendars that the foreground also excludes.
- [x] Android's foreground controller fixture records five-source freshness after the authoritative source save and durable refresh journal. It also checks the foreground-to-background Calendar proof through the native bridge. Incomplete listings, revoked permissions and partial date windows suppress the proof. Native tests cover verifying fresh discovery before using it.
- [x] On the same tablet, hashing a synthetic 1 MiB buffer five times produced equal digests each time. Median SHA-256 time was 37.2 ms in the portable implementation and 1.5 ms with WebCrypto. This measurement excludes serialization and disk I/O.
- [x] The second candidate committed a 9 KiB indexed header with 33 metadata chunks on the tablet. Five isolated Android instrumentation tests passed on the device, including a large Unicode workspace, interrupted commits and foreground Calendar verification across a database reopen.
- [x] The real background job checked Tasks and Calendar in 1.52 seconds after a verified foreground refresh. It issued four discovery requests, downloaded zero event bodies, read zero local event bodies and published the verified result. All five configured widgets retained populated displays.
- [x] Five full foreground refreshes on the second candidate took 19.7, 15.7, 15.0, 15.2 and 15.1 seconds to verify all five sources. A cold-start trace also revealed a separate case in which nine stored Calendar and Tasks checkpoints yielded only two usable checkpoints after the visible dates loaded during the private restore.
- [x] The startup fixture reproduces the race between private restore, visible-date reads and a broad refresh. All nine checkpoints survived an unchanged reopen. A concurrent edit preserved the newer event and invalidated only its collection's obsolete checkpoint.
- [x] A tablet trace showed 150 unchanged Notes and Collectives entries temporarily acquiring different IDs. The controller fixture checks that partial results use the final IDs and preserve collection order, including for a genuine Notes edit. The Vue fixture checks that a current source-status update preserves a dirty draft and that revoked access takes the full update path.
- [x] On the installed final Android build, a fresh check after upgrade restored all nine checkpoints and processed zero changed DAV documents. The saved workspace was observable at 6.5 seconds, including attaching the measurement tool. The first manual check reached five verified sources in 41.7 seconds.
- [x] The first five warm manual checks reached five verified sources in 12.35, 8.15, 8.08, 8.55 and 8.19 seconds. A second set after process restart and a remote edit took 10.54, 8.73, 9.15, 9.58 and 9.12 seconds. The median for all ten was 8.93 seconds. The unchanged native background Calendar and Tasks job took 1.46 seconds with zero event bodies read from the network or local storage.
- [x] The app acknowledged a task edit in 346 ms with one upload pending. The test stopped the process, confirmed its exit and reopened it. A separate read from Nextcloud found exactly one matching tagged task with the intended completion state and a strong ETag. The tablet's upload queue returned to zero.
- [x] Changing one tagged event on Nextcloud triggered a change report for one collection and reused the other eight. One of 5,087 documents was reprojected. The tablet showed the verified server description. This check spent 4.44 seconds writing the changed source cache.
- [ ] Five consecutive unchanged full refreshes under ten seconds remains an open target. Eight of the ten measured warm checks met that threshold. The first manual check after a forced process restart with a pending edit took 25.3 seconds.

## Android widget startup crash — WIDGET-12 / WIDGET-13

- [x] On December 1, Android recorded two widget update crashes on 0.6.52 and five on 0.6.54. The app tried to allocate 144 MiB while serializing widget input in a process with a 256 MiB Java heap. This exception terminated the app while its activity was open.
- [x] A 10,000-event index fixture exhausted a 48 MiB JVM heap on the previous serialization path. The corrected path passed with a 24 MiB heap. A separate two-slot recovery fixture streamed over 56 MiB of escaped JSON through the corrected writer on the same heap budget and verified the resulting bytes. Tests cover accented text and emoji across chunk boundaries, input limits, cancellation and revision checks.
- [x] The Android host compiled and 44 targeted JVM tests and 44 JavaScript tests passed. A separate JavaScript fixture recovered 9,974 fictional records from two saved generations and produced both Calendar and Timeline widgets. The widget and background source readers share the bounded input transport.
- [ ] Reopen the corrected client with configured widgets on the affected tablet and verify that the activity stays open and the launcher widgets populate. The tablet evidence above is from the installed releases.

## List groups, Calendar widgets and Windows item windows — VIEW-25 / WIDGET-13 / DESKTOP-03

- [x] A shared browser fixture with 135 tasks due today exercised the 120-row limit, collapse, flat mode and opening an undated task at phone width. The Web session fixture verified per-Space fold state, the item inspector and session expiry. The isolated Windows floating List restored a folded group after restarting and refilled its rows when expanded. The three vector harnesses and focused shared widget and subtask tests passed 1,733 checks.
- [x] The Windows renderer drew dependencies with one and two undated endpoints. Folding a card removed its child and associated line while keeping a separate milestone. Android passed 111 widget JVM tests covering the chosen Calendar grids at launcher sizes, row actions, List folds and Timeline geometry. The device test sources compiled. Physical launcher rendering is unverified.
- [x] An isolated Windows Electron session opened all five record kinds, displayed a card’s explicit subtasks, focused an existing pop-out and restored open items after orderly restart and forced fixture process exit. The host tests checked aliases, permission changes and account switches. System shutdown callbacks were simulated.
- [x] Windows 0.6.54 passed portable launch, packaged List, native acrylic and item-window restoration checks. Android code 56 passed 263 JVM tests and retained its signer. A fictional session verified the packaged Nextcloud List and expiry handling. All 922 frozen files and 111 earlier packages matched. A physical Android launcher and a live Nextcloud installation were outside this verification run.

## Windows floating view settings and presentation — DESKTOP-02

- [x] The Windows renderer fixture showed Calendar events, task deadlines and Deck work across its grid, agenda and month layouts. An exclusive all-day end stopped at the correct day. Timeline kept a prerequisite separate from an explicit subtask and displayed its dependency, due point and linked booking. An undated row had no date bar. A Board fixture with 81 cards in an earlier native stack kept the item in the later approval stack visible.
- [x] The settings editor opened a specific saved window and round-tripped its filters, destinations, Calendar layout, Timeline options, Board mode, density, theme and transparency. A deliberately empty source selection stayed empty. Host tests exercised legacy definitions, stable identity and bounds, stale actions and revoked sources. All three client harnesses passed the shared vectors.
- [x] An isolated Windows Electron session exercised five pages, tray, pinning and restore after restart. A screen sample inside the configured Calendar changed when the test window behind it switched from red to blue. Renderer and host checks also covered the opaque fallback.
- [x] The packaged 0.6.53 app passed its native acrylic, item navigation, settings, tray, pin and restart checks in an isolated profile. The portable wrapper launched and its stable copy matched. All 49 checked packaged files, 906 frozen source files and 35 earlier Windows executables matched.

## Android refresh, widgets and Windows floating windows — SYNC-34 / WIDGET-12 / DESKTOP-01

- [x] Android passed 184 targeted sync, storage and edit tests. An interrupted direct refresh resumed its four unfinished families after restart and respected Wi-Fi-only settings. Unchanged Notes, Collectives and Deck could finish while Calendar was held open. Changed families and DAV checkpoints are confirmed on durable archive commit. The native compressed staging JVM tests passed and the Android database instrumentation tests compiled.
- [x] A fictional direct reader reopened a private archive after the Android background Deck transaction. Across five unchanged refreshes of its 5,000 DAV documents and 8,000 projected records, it listed zero calendar resources and fetched and reprojected zero document bodies. A subsequent server change downloaded and reprojected one event document. This fixture measured the DAV reader on a desktop with an in-memory server.
- [x] Android passed 92 widget projection, index and publication checks and 109 native widget JVM tests. Fixtures covered a readable fallback for multiday titles, undated Timeline tasks, explicit subtask grouping and directed dependency lines. The portable widget projection prepared a Calendar and a Timeline from 2,000 saved tasks and 8,000 events without making a network request or writing a cache slot. This desktop fixture excluded SQLite and launcher time.
- [x] An isolated Windows Electron session exercised the five floating pages, the hamburger manager, item selection, closing the main window to the tray, pinning and restoring bounds across restart. Windows passed 575 vector, host, refresh and profile checks. A held worker response could not reintroduce a revoked source. Preparing three floating views of 10,000 synthetic items used about 6 ms on the calling thread and about one second in total in a desktop fixture.
- [x] The main menu browser fixture created a named Timeline window for a chosen Space, then reopened and removed its saved definition. The three client vector harnesses passed 1,666 checks, including the floating-window draft and diagnostic allowlists.
- [x] Android 0.6.52/code54 passed 261 JVM tests and retained its signer. Its packaged UI and headless assets matched the build outputs. The packaged Windows application exercised its floating-view worker, bounds, pin and restart behavior. The versioned portable launched in an isolated profile and matched the stable executable. All 900 frozen source files matched after packaging.
- [ ] Time five unchanged manual refreshes from tap to five green sources on a physical tablet. Check widget editing on its launcher during live Calendar sync.

## Edit readiness during Android startup and pending uploads — SYNC-33 / PRESENT-27

- [x] Android startup, indexed-view and durable-edit suites passed 138 checks. With planner restore and Calendar history both held open, edits to an eligible task, card and ordinary event entered the local queue without reading the full archive. A stale card revision was rejected. Older indexes may need a local read to recover an event’s private edit details.
- [x] On a fictional 5,000-resource Calendar with no complete checkpoint, a desktop fixture rebuilt the projections using verified private event bodies with zero disk body rereads or network downloads. The next unchanged pass reprojected zero resources. Android index fixtures verified that a navigation-only save updates the header without visiting the source rows. Native Java compilation and 33 targeted JVM checks passed.
- [x] All three client vector harnesses passed 1,648 checks in total. The browser fixture exercised the cloud count, review message, retry, and disappearance after the last acknowledgement at phone and desktop widths. A renderer test verified edit access can be published while a manual refresh is in progress.
- [x] Verified Android, Windows and Nextcloud 0.6.51 packages against the release record. The Android signer and Windows stable executable were checked. The Windows portable and Nextcloud browser fixtures passed with the packaged UI. All 882 frozen files matched after packaging.
- [ ] Measure tap-to-edit and Calendar recovery time on a physical tablet with the upgraded index and a live account.

## Unscheduled Timeline rows and Calendar sync recovery — VIEW-24 / SYNC-32

- [x] The browser fixture toggled the checkbox on Overview and Timeline in My overview and a named Space, including undated rows delivered by a saved-date request. Legacy tray geometry, explicit preferences across reopen, the Calendar tray and navigation to a row among 2,000 tasks passed.
- [x] The three client vector harnesses passed 1,639 checks. Android startup and storage fixtures verified Calendar window and archive overlap, distinct read and write failures, and freshness-only saves. The DAV suites covered invalid collection checkpoints, changed revisions, calendar boundaries and recurring events.
- [x] In a desktop Node fixture, a direct reader restored 5,000 fictional DAV resources with 8,000 rows across a date change. It read zero bodies from storage or the network and reprojected the 1,000 recurring resources. An unchanged second refresh needed zero body reads or projections.
- [x] Android 0.6.50/code52 passed 256 JVM tests and its signed APK contained the verified UI and worker assets. The packaged Windows and Web interfaces toggled an undated native task in isolated sessions. The Windows stable executable and Nextcloud checksum matched their versioned packages. All 881 frozen files matched after packaging.
- [ ] Physical tablet timing and live Nextcloud acceptance.

## Deck card comments — VIEW-23

- [x] All three clients ran the shared card-only tab and read-access vectors. Phone and tablet browser fixtures opened a read-only card, displayed the author, localized timestamp and reply, and exercised older pages, refresh, access loss and retry. Selecting other tabs made zero discussion requests.
- [x] Windows exercised its Electron preload and IPC against a local OCS fixture. Android exercised its foreground worker and both direct and Files transport configurations. The installed Web client's production session reader exercised cookie-authenticated GET requests on the installation-scoped route. Protocol and lifecycle tests verified empty pages, cross-card results, overlapping pages and late responses after a card or account change.
- [x] RELEASE-49 packaged all three clients at 0.6.49. The Windows and Web packages displayed read-only Deck discussions from isolated servers, and the Android APK contained the verified Comments interface and foreground worker. The Android signer matched 0.6.48, the Windows stable executable matched the portable, and the Nextcloud archive and its checksum matched. All 881 frozen files were verified after packaging.
- [ ] Live Nextcloud and physical-device acceptance.

## Android widget sources, titles and chart controls — WIDGET-11

- [x] All five widget pages passed source-selection fixtures, including a saved selection with the old All flag, cross-source linked items, named rows, month itineraries and item actions. The shared projection suite passed 44 tests. Android publication passed six tests and widget routing passed 13 checks.
- [x] Android JVM fixtures exercised setup palette contrast and selection recovery, compact and tablet chart geometry, named rows, reversible zoom, and the local-time marker. The headless widget-only path populated the account theme catalog from saved data. Android and shared UI type checks passed.
- [x] RELEASE-48 produced Android 0.6.48/versionCode50. The APK signer matches 0.6.47. Package checks verified foreground and headless assets, native widget settings, source checks, clock and zoom. All 256 JVM tests passed. All 46 prior APK hashes and 875 frozen source files were verified after packaging.
- [ ] Verify title readability, touch controls, theme and red-line updates on a physical tablet launcher.

## Timeline subtasks, inspector and Deck confirmation — VIEW-22 / EDIT-28

- [x] Post-0.6.47 source correction verified. Windows, Android and Web vectors exercise an unmarked checklist receipt with incoming and outgoing dependencies, a task deliberately assigned both relationships, and a new checklist subtask. Android worker tests replayed older queued work without assigning a parent. Phone and tablet browser fixtures added and removed a parent while preserving a dependency. The correction first shipped in Android 0.6.48 and is included for all three clients in 0.6.49.
- [x] The shared client vectors exercise local and hosted refresh policy. Timeline component fixtures cover independent dependency arrows, nested rows across sources, filtered parents, expanding and collapsing a card, and the mapped status treatment.
- [x] Production-protocol fixtures cover repeated Deck add/remove readback and canonical ID resolution. Shared and Android delivery fixtures cover parent assignment, detachment, lost responses and pre-existing checklist reservations.
- [x] Touch-browser fixtures exercise all four Deck inspector tabs, retained drafts, parent edits, dependency controls and Back navigation with scroll restoration.
- [x] RELEASE-47 produced all three local packages from the verified source freeze. Android passed 247 JVM tests and package, worker and signer checks. The Windows portable executable launched with an isolated profile and matched the stable shortcut target. The packaged Web session passed tab navigation, draft retention, conditional Deck save and refresh checks.
- [ ] Physical tablet and live-account acceptance of the Deck edit and subtask flows.

## Android checklist recovery and saved Space startup — SYNC-31

- [x] Android controller fixtures open a saved Deck checklist, enqueue three tasks during Calendar history processing, switch pages, and recover the pending rows and saved Timeline order after closing. Headless delivery fixtures confirm the three native tasks and planner links, including recovery after a lost response.
- [x] In a 2,000-task, 8,000-event fixture, a scoped saved Timeline reads one matching task and one event. The first identical publication after restarting the adapter writes zero source rows. A changed task patches one row. A saved Space change can read its work offline.
- [x] Shared App and browser fixtures cover late responses after switching Spaces, provisional checklist rows and the existing foreground retry flow.
- [x] A folder-protocol fixture with 1,550 unrelated property documents retains verified reads across an interrupted sync. After the cache is warm, a new checklist reader downloads zero unrelated bodies. Changing one property fetches its new version. The complete workspace still passes through schema, graph and folder checks.
- [x] In a cold Android headless exchange with 1,550 preexisting property documents, the worker retained 1,280 verified documents at its 1,536-operation limit. A fresh worker completed the three tasks and their links with exactly three conditional native creates across both attempts. The equivalent warm run fetched zero unrelated document bodies.
- [x] RELEASE-46 Android, Windows and Nextcloud packages verified against the frozen application source. The APK includes the matching foreground worker, background worker and native SQLite bridge. Its signer matches 0.6.45, and 246 JVM tests passed. Windows passed unpacked and portable launch checks. The packaged Web assets passed the session, editing and refresh fixture. Prior release hashes and the stable Windows executable were checked.
- [ ] Physical tablet timings and live Nextcloud delivery.

## Indexed startup and bounded source sync — SYNC-30

- [x] Android controller and SQLite query fixtures verify indexed offline startup and date navigation with 10,000 fictional records. A newer changed background publication can use its guarded saved snapshot until the index is refreshed.
- [x] A held history and archive fixture verifies immediate local task publication, restart recovery, one native PUT after losing its response, a single-row index patch and no archive rewrite on acknowledgement. The unchanged headless projection fixture stages no archive writes.
- [x] Shared Calendar protocol fixtures cover bounded first reads, unchanged and single-change body counts, deletion, range movement, interruption and access loss. A validated checkpoint can serve unchanged bodies after reopen.
- [x] Planner fixtures verify concurrent inventory and legacy checks, reuse of accepted file versions and conflict protection. Full inventory remains in use without verified folder-marker coverage.
- [x] Isolated 10,000-record Windows measurements show median create acknowledgement falling from about 510 ms to 331 ms. The Web session fixture verifies a bounded first range, older-date navigation and a collaborator edit that downloads one event body.
- [ ] Physical-device and live Nextcloud timings, folder-marker qualification, and server-side collaboration evidence.
- [x] RELEASE-45 Android, Windows and Nextcloud packages and identities verified. Android passed 244 JVM tests and signer comparison. Windows passed portable and unpacked startup checks. The packaged Nextcloud browser session passed. The stable Windows shortcut and prior artifact hashes were verified.

## Android refresh and Calendar creation recovery — SYNC-29

- [x] Android host and shared view fixtures verify standard source sync without a separate Timeline refresh or probe. Bounded date navigation stays available.
- [x] Shared view fixtures verify detached scoped-read baselines, preservation of drafts and newer edits, and cancellation without an error banner.
- [x] Android host fixtures verify late local recovery, retry on return, and ordinary creation in a verified writable Calendar while the historical archive and planner load. Physical-device and live-server checks remain open.
- [x] RELEASE-44 Android package identity, signer, Worker commands and preservation of 42 prior APKs verified. Gradle reused existing JVM test results. Tablet and live-server behavior remains open.

## Responsive checklist and scoped Timeline — VIEW-21 / SYNC-28

- [x] Checklist recognition and pending receipt projection pass shared fixtures. The 10,000-record desktop fixture completes in about 1 ms median after indexing. Tablet timing remains open.
- [x] Host fixtures detect changed native source revisions and apply a bounded refresh. Shared vectors verify viewport anchoring, and existing arrangement logic retains saved row and group order.
- [x] Windows, Android and Web fixtures verify scoped source/date coverage, stale or denied result fencing, and preservation of unrelated records. Web shell and focused source reads are independent of planner hydration.
- [x] Shared and Android JVM checks verify the six-hour default and saved choices. The themed bottom-left toast is wired in shared presentation.
- [x] RELEASE-43 local packages verified. Both Windows packaged startup checks, Android's 244 JVM tests and signer verification, and the Web browser fixture with saved row order, scoped refresh and themed toast passed.
- [ ] Physical-device timings and different-account live Nextcloud verification.

## Responsive editing and sync — VIEW-20 / SYNC-27

- [x] Expanded Deck and Note editing, pinned formatting controls, and dismissible save feedback. Touch-browser Markdown composition and shared editor tests passed.
- [x] Shared tests verify navigation during independent work, with draft and account gates preserved. All three specification harnesses passed.
- [x] Android fixtures verify local task admission, reservation acknowledgment before blocked cloud sync, and retry using the same request. Controller and JVM tests cover independent source work and ordered publication.
- [x] Windows IPC fixtures verify the local task and Deck description queue, restart-safe recovery, native publication, and overlapping description review.
- [x] RELEASE-42 local packages verified. Windows passed isolated startup in both packaged forms, Android passed 244 JVM tests and retained its signing certificate, and the bundled Nextcloud app passed an isolated browser session with a conditional Deck save.
- [ ] Physical Android and Windows timings and live Nextcloud acceptance.

## Windows Deck description conflicts — EDIT-27

- [x] Shared App tests accept metadata-only changes and retain the draft after an overlapping or queued description change.
- [x] Portable protocol tests and an isolated Windows IPC-to-Deck fixture verify the native target, fresh validator, preservation of other server fields and rejection of overlapping edits.
- [x] RELEASE-41 Windows portable and unpacked startup tests passed. File version, stable shortcut, bundled source and assets, and prior artifact hashes matched.
- [ ] Live Nextcloud Deck description editing.

## CalDAV creation and Android latency — EDIT-26 / SYNC-26

- [x] Form and protocol fixtures verify tagged creation and inheritance in standalone, dependent, checklist, and linked-scheduling flows where supported.
- [x] Native category write/readback, immutable retry, legacy journal compatibility, and Android adoption during a blocked archive pass are covered by fixtures.
- [x] Cold bootstrap fixtures verify two bounded direct reads, collection checkpoint reuse, and continuing status. Android JVM checks cover reserved interactive request capacity.
- [x] RELEASE-40 local packages verified. The Windows shortcut matches the portable EXE, Android retains the existing signer, and prior package hashes match. Isolated Windows startup, Android JVM tests, and the Web session fixture passed.
- [ ] Physical-device first sync, linked scheduling and category edit latency.

## Android first sync and appearance — SYNC-25 / PRESENT-26

- [x] Early account appearance survives incomplete source reads, restores independently on reopen and rejects stale account results in fixtures.
- [x] Android native configuration bridge and shared appearance precedence pass Java compilation and TypeScript checks.
- [x] Cold CalDAV fixtures verify grouped requests, partial source publication, bounded continuation and retention until complete results.
- [x] RELEASE-39 Android 0.6.39/versionCode41 packaged locally and verified for identity, signing and bundled assets. The native unit suite passed.
- [ ] Physical-device DayNight appearance, background image and first-sync timing.

## Android local-first sync — SYNC-24

- [x] Fresh SQLite working copy and account-isolated slot and queue SQL fixtures. Legacy cache imports are excluded.
- [x] Durable save and publication fixtures cover controller close before send, response loss, reopened adoption, exact recovery and unrelated edits.
- [x] Android native policy tests and real portable CalDAV, Deck and Notes protocol fixtures.
- [x] Pending and review presentation and offline creation gating verified in the shared UI fixture.
- [ ] Physical-device cache bootstrap and reopen timing, SQLite tests, Android scheduler lifecycle and actual-server delivery.

Queued operations cover task completion, status, description and dates, Deck completion, move, description and dates, ordinary event details and dates, Notes content and category, and standalone creation for the four source families. Linking and multi-step creation, complex event operations, deletion, tags and attachments retain their interactive flows. Planner metadata retains its conditional folder receipt and shares the new SQLite storage. Durable uploads currently require API 26+ and a compatible JavaScriptSandbox provider. Cached launch uses the compact projection. Per-viewport indexed queries and early edit admission before saved-resource validation require further work.

## Android creation, export and sync reliability — SYNC-22 / SYNC-23 / DIAG-04 / EDIT-25

- [x] Cached composer and exact-source submission gating, including a failed edit on another item and preserved destination selection.
- [x] Bounded cache reads and overlapping independent sync work, with account and permission fixtures.
- [x] Durable planner protocol fixtures cover the receipt, conditional publication, lost acknowledgement and adoption of a newer disk generation.
- [x] Private export authorization and exact stream verification tested, including empty and truncated document streams.
- [x] Targeted task and Deck retry fixtures cover updated revisions, overlapping fields and revocation.
- [ ] Android document chooser recreation and actual storage provider behavior.
- [ ] Physical-device export, creation latency, background delivery and live-server edit recovery.

## Android startup and troubleshooting — SYNC-21 / DIAG-03

- [x] Startup shell, local restore timeout/retry, and lifecycle/account separation fixtures.
- [x] Bounded private capture across process reload, automatic expiry, sanitized report export and clear in worker and native fixtures.
- [x] Snapshot publication and renderer work checked with a representative large fictional planner.
- [ ] Physical Android startup, keyboard and live-server timing.

The real worker fixture restores 7,000 fictional records from a 9.7 MB archive without stopping a presentation heartbeat. A separate 9,950-record benchmark measured median unchanged source projection at 31.25 ms before status-only reuse and under 0.01 ms with reuse in Node. These timings cover isolated operations.

## Description input, event save feedback and creation — EDIT-23 / EDIT-24

- [x] Composition-safe editors and no optimistic self-conflict in event editor.
- [x] Shared scoped creation dependency and native task tag vectors through all client harnesses.
- [x] Browser fixtures cover scoped dependency staging, one native creation, planner save retry and assigning loaded task category names.

The [0.6.36 release record](../docs/RELEASES.md#0636--windows-android-and-nextcloud) tracks local Windows, Android and Nextcloud package verification for these changes.

## Calendar availability, repeat and recurring edits — EDIT-22

- [x] Shared validation, Busy/Free and preset vectors across all three client harnesses.
- [x] Native fixtures cover conditional writes, master identity, exact retry matching and unsupported recurrence safeguards.
- [x] Existing and new event forms verified with fictional data.
- [ ] Live-server verification with recurring resources and different calendar time zones.

## Android foreground, attachments and widgets — SYNC-20 / PERF-23 / WIDGET-10

- [x] Automatic resume coalescing, durable local adoption and long privacy-safe diagnostics in worker and JVM fixtures.
- [x] Event acknowledgement and exact Deck attachment creation across timeouts and picker lifecycle in native/HTTP fixtures.
- [x] Native widget chart/rows selection in JVM fixtures and configured-page taps with ordinary planner selection in the browser fixture.
- [ ] Physical Android launcher, account and network testing.

## Desktop and hosted planner refresh work — PERF-22

- [x] Verify unchanged shared scope counts and time-based filtering with reduced recomputation.
- [x] Verify Windows cache fences and benchmark reconciliation with fictional data.
- [x] Verify hosted initialization, empty state reuse, manual refresh and theme request suppression.
- [ ] Physical laptop and hosted deployment resource measurements.

With fictional records and identical projection output, the shared selector median fell from 22.5 ms to 8.3 ms (8,300 records, 40 scopes). Windows cache reconciliation median fell from 23.9 ms to 9.8 ms (8,000 records, 13.4 MB cache). A Chromium style fixture checks the single wallpaper layer, no filter for an empty wallpaper and high-contrast behavior. Web HTTP fixtures check native theme inheritance and initial, timed and explicit refresh behavior.

## Deck detach latency and inspector availability — PERF-21

- [x] Verify fresh combined card reads and concurrent fallback, elapsed budget and uncertainty handling.
- [x] Verify attachment-scoped pending state, navigation and stale-read fencing.
- [x] Verify Android interactive capacity, card revision adoption and mutation ordering.
- [ ] Physical-device and live-server timing.

Connector and host fixtures confirm three remote calls with complete Deck card responses and preserve safe compatibility paths. Shared App fixtures exercise closing, reopening, requesting completion, and retaining failure feedback. Android JVM fixtures hold low-priority work and expire queued detach requests without dispatch.

The [0.6.34 release record](../docs/RELEASES.md#0634--windows-android-and-nextcloud) records verification for both performance changes and all three packages.

## Android browser authorization completion — SYNC-19

- [x] Verify retrying a transient poll or identity check reuses the same native flow and preserves the previous account on terminal failure.
- [x] Verify switching pauses automatic Files checks, keeps the explicit mutation barrier, and publishes direct authorization before any source refresh finishes.
- [x] Verify Settings keeps a pending attempt, coalesces checks, and checks again on foreground return.
- [ ] Physical Android browser and live-server acceptance.

The native JVM fixtures verify the one-use credential and failure paths. Android controller fixtures block old transport reads and direct refresh while checking the account transition, retained writes and foreground scheduling. A shared App fixture exercises retry and foreground return, and all three clients run the shared retry decision vectors.

The [0.6.33 Android release record](../docs/RELEASES.md#0633--android) records APK verification.

## Android Files transport isolation and direct sign-in — SYNC-18

- [x] Verify single-slot Files execution, released/stalled calls, cooldown, and direct transport isolation.
- [x] Verify foreground discovery coalescing and read-only background handoff.
- [x] Verify guarded same-account browser switch with healthy and expired Files authorization, draft/cache preservation and restored background policy.
- [ ] Physical Android Files and direct-connection acceptance.

Android JVM tests exercise an uninterruptible provider call, queued expiry, cooldown, separate direct capacity and canonical identity checks. Controller and shared UI fixtures exercise lifecycle handoff, retained local edits, account selection guards, and saved background scheduling. Windows, Android and Web run the shared connection and sync notice vectors.

The [0.6.32 Android release record](../docs/RELEASES.md#0632--android) records APK verification.

## Timeline completion, task dependency status and Deck detach — HISTORY-03 / VIEW-19 / EDIT-21

- [x] Verify Timeline's independent 14-day default, cutoff, overrides and linked-item navigation.
- [x] Verify scoped unified task status in both dependency directions.
- [x] Verify typed Deck file-share unlink, unchanged content and unsupported/ambiguous result handling across host policies.
- [ ] Physical-device and live-server acceptance.

The shared vectors and App fixture verify independent age preferences and linked-item navigation. The touch browser fixture verifies the active Space's status label and color in both directions. Native attachment fixtures verify Deck readback, Files content retention and safe rejection across Android transport policies.

See the [release record](../docs/RELEASES.md#0631--windows-android-and-nextcloud) for package verification.

## Local packages and source push — RELEASE-30

See the [local package and verification record](../docs/RELEASES.md#0630--windows-android-and-nextcloud) for artifact checksums, versions and source checks.

## Android checklist task creation — PERF-20

- [x] Verify a series uses durable link save acknowledgements and does not block for a second cloud pass.
- [x] Verify partial completion and retry keep the same IDs and preserve saved links without duplicating tasks.
- [ ] Tablet and live-server timing.

The three-task coordinator fixture uses one explicit cloud sync before creating tasks and preserves all three durable links. A later uncertain task response reuses its saved request. The Android controller fixture blocks the quick-launch cache write and verifies that the task link still acknowledges and reopens from durable metadata.

## Delete a native Task — EDIT-20

- [x] Confirm deletion in the shared Task inspector and protect against a changed task or account.
- [x] Verify conditional native deletion, revised and mixed-resource handling, and cache recovery in each client.
- [ ] Device and live-server acceptance.

The shared vectors and UI fixture verify strong revisions, list permissions and confirmation invalidation. Native protocol and Windows, Android and Nextcloud controller fixtures verify the conditional removal, unchanged links and stale-refresh protection.

## Android planner retry and conflict review — SYNC-17

- [x] Recover lost acknowledgements after complete and partial uploads followed by a second edit and restart. Keep conflict protection for differing cloud contents.
- [x] Distinguish sync consistency failures from reviewable overlaps in diagnostics. Verify both choices, stale reviews and compatible edit preservation.
- [ ] Tablet and live-server acceptance.

Portable folder and Android metadata fixtures cover repeated interrupted uploads, native identity moves and copies, organization conflicts and combined dependency cycles. The Settings action carries the reviewed revision and account. The JavaScript and native diagnostics checks accept the new codes without exporting planner values.

## Timeline rendering with large calendar histories — PERF-19

- [x] Bound Timeline event presentation and repeated grouping work during date navigation.
- [x] Verify the large-history fixture and existing date-window behavior.
- [ ] Tablet performance acceptance.

The Timeline fixture renders a fictional 10,000-event history without formatting out-of-window events. The window index checks date navigation, exclusive ends and stable ordering. A linked booking outside the displayed range remains available to its work item.

## Compact Board tasks and type icons — BOARD-07 / RELEASE-29

- [x] Shared Board shows two-line standalone tasks and source-colored item icons.
- [x] Hover, focus, selection and touch preserve existing details and controls. Drag, linked stacks and navigation retain current behavior.
- [x] Verify Windows, Android and Nextcloud 0.6.29 packages and refresh the stable Windows shortcut.
- [x] Review source and history for publication.
- [ ] Physical-device and live-server acceptance.

The Board browser fixture verified task height, icon types, visible source and due date, metadata disclosure, touch Move controls, and existing drag and retry behavior. Linked-stack and layout unit tests passed. The tablet inspector and Nextcloud session browser checks passed on isolated runs. All 948 shared tests passed on the bounded-concurrency run, and all 1,859 client tests passed. See the [release evidence](../docs/RELEASES.md#0629--windows-android-and-nextcloud) for package verification.

## Calendar deletion revision verification — EDIT-19 / RELEASE-28

- [x] Verify identity encoding and exact-member DAV evidence before accepting a different GET representation ETag.
- [x] Preserve changed-content, changed-revision and linked-record safety across supported hosts.
- [x] Verify Windows and Android 0.6.28 packages.
- [x] Refresh the stable Windows shortcut.
- [ ] Physical-device and live-server acceptance.

The shared and client suites passed 948 and 1,859 tests respectively, including the common Windows, Android and Nextcloud vectors. Linked-event fixtures exercise conditional deletion through the Windows handler and Android controller while retaining the Deck card and planner link. The protocol rejects changed bodies and revisions, unverified DAV member evidence and raced mutations. Windows unpacked and portable launch checks, APK signing and contents checks, and package checksums are recorded in [release evidence](../docs/RELEASES.md#0628--windows-and-android).

## Denser widget work timelines — WIDGET-09 / RELEASE-27

- [x] Denser work rows, headings, and font-aware readable metadata in Overview and Timeline.
- [x] Aligned date-plot dependency connectors, accessible counts, and item navigation.
- [x] Focused tests, verified local release artifacts and refreshed Windows shortcut.
- [x] Source and history privacy review for publication.
- [ ] Physical launcher acceptance.

Native Java and widget resources compiled. All 93 focused widget JVM tests passed, including geometry, row alignment, hit bounds, clipping and compact fallback counts. The illustrated examples use the shared projection and native geometry with fictional data. Windows launch checks, APK signature and contents checks, and Nextcloud archive checks are recorded in [release evidence](../docs/RELEASES.md#0627--windows-android-and-nextcloud).

## In-app work timeline arrangement on Android widgets — WIDGET-08

- [x] Split work list and date grid with responsive compact fallback in Overview and Timeline.
- [x] Row-aligned ranges and aligned Overview panes with preserved dependency and item actions.
- [x] Focused native and fixture checks and an illustrative preview.
- [ ] Physical launcher acceptance.

Native Java and resource compilation and 89 focused widget JVM tests passed. The shared widget regression and vector suites passed 1,366 tests, and Android no-emit type checking passed. The fictional preview used production geometry and verified wide, phone and compact rows, date alignment, dependency placement, and the scrolling Timeline header. The 0.6.26 APK predates this layout change.

## Dependency arrows on Android work timelines — WIDGET-07

- [x] Bounded, filtered dependency projection with correct direction and counts.
- [x] Overview and scrolling Timeline arrow routing, compact fallback and existing item actions.
- [x] Visible-period membership, local-date rollover and time-change rescheduling.
- [x] Focused shared/native verification and fictional preview.
- [ ] Physical launcher acceptance.

Fast checks passed 1,366 shared/widget tests, Android no-emit typecheck, native compilation and 81 focused widget JVM tests. Fixtures checked dependency direction and omitted-link counts, date boundaries, DST scheduling and account eligibility. The fictional browser preview used production geometry and checked arrows and the next local day’s projected membership at wide and compact widths. Job delivery and touch on a physical launcher remain separate checks. The 0.6.26 APK predates these changes.

## Calendar itinerary and Overview timeline — WIDGET-06

- [x] Calendar Today, Week and Overview use the available chart space without a duplicate item strip.
- [x] Month day selection, bounded selected-day itinerary and existing item/day navigation.
- [x] Overview and Timeline show useful work metadata with aligned date ranges at compact and expanded sizes.
- [x] Targeted widget fixture and native checks.
- [ ] Physical launcher acceptance.

Targeted verification passed 1,355 shared/widget tests, the Android no-emit typecheck, native Java compilation and 71 focused widget JVM tests. The fictional browser preview exercised five layouts, two widths, populated and empty Month dates, and chart-only Day, Week and Overview. The 0.6.26 APK predates these source changes.

## Large history, weekend shading and native widgets — RELEASE-26

- [x] HISTORY-02 large Calendar projection, referenced identity promotion and independent native cache publication.
- [x] VIEW-18 quieter shared and native weekend shading.
- [x] WIDGET-05 explicit Board ownership, chart contrast and native layout checks.
- [x] Final Windows, Android and Nextcloud packages.
- [ ] Physical Android launcher and live-account sync acceptance.

Fast checks passed 1,502 shared and session tests, 90 Windows and 235 Android focused tests, and all three no-emit checks. These include large fictional native histories, restart and linked-task receipts, and independent publication after planner metadata failure. The mounted fictional Nextcloud session passed weekend appearance and Calendar navigation checks. Android native compilation and 48 focused tests covered linked Board rows, chart layout and weekend shading.

The 0.6.26 packages passed separate artifact checks. Windows passed unpacked and portable launch checks and the stable shortcut matches the new executable. Android passed 185 JVM tests, signature continuity and asset checks. The Nextcloud archive passed source, asset and privacy checks. [Packages and checksums](../docs/RELEASES.md#0626--windows-android-and-nextcloud)

## Board completion age and Calendar history — HISTORY-01

- [x] Board completion-age controls and native timestamp projection across clients.
- [x] Configurable native Calendar history with persistent reuse and Android foreground/background parity.
- [x] Bounded, navigable session-only history in the Nextcloud client.
- [x] Fast regression checks and RELEASE-25 packages on all three platforms.

Fast checks passed the exact shared vectors on all three clients, the portable DAV history reuse fixture, Windows private cache/restart and edit-fence tests, and Android foreground/headless and revision-fence checks. The mounted Nextcloud fixture verified historic Day, Week, Month grid edges, Overview and Timeline, settled navigation, and Board completion choices. Session-only retention and permission/account fences passed focused tests. Physical Android and live-server timings remain separate acceptance evidence.

RELEASE-25 produced all three 0.6.25 packages. Windows unpacked and portable launch checks passed and the stable shortcut target matches the new Windows executable. The Android APK passed 181 JVM tests and signature and asset checks. The Nextcloud archive passed asset, embedded source, and privacy checks. [Package sizes and checksums](../docs/RELEASES.md#0625--windows-android-and-nextcloud)

## Responsive widget presentation — WIDGET-04

Authorized 2026-11-23. RELEASE-24 targets Android 0.6.24/versionCode26.

- [x] Proportional chart rendering, adaptive viewports and aligned native hit targets.
- [x] Native resources and presentation across Calendar, Overview, Timeline, Board and List.
- [x] Targeted widget checks, shared vectors and final Android package verification.
- [ ] Physical launcher visual and touch acceptance.

Fast verification passed 467 shared and Android tests, including 424 exact behavior vectors, plus Android no-emit and Java compilation. The 44 targeted native tests covered fit, budget, geometry, presentation resources and weekend shading. An independent fixture ran 26,050 invariants across 3,888 production Java fit cases and inspected 18 XML layout rules. Geometry illustrations were reviewed for phone, tablet and rotated sizes. Launcher typography and touch remain separate device checks.

Final packaging passed 180 JVM tests. The verified 0.6.24/versionCode26 APK retains the 0.6.23 signing certificate and includes both proportional launcher layouts and matching UI and headless assets. [Package and checksum](../docs/RELEASES.md#0624--android-build-26)

## Weekend shading and preferences — VIEW-17

Authorized 2026-11-23 with RELEASE-23. Target Windows, Android and Nextcloud 0.6.23, Windows file version 0.6.23.25 and Android versionCode 25.

- [x] Shared weekday rules, Saturday/Sunday default and durable app-wide appearance setting.
- [x] Shared page/date-editor shading and scoped browser verification.
- [x] Native Android widget shading and preference bridge with targeted compilation/tests.
- [x] Final packages and independent artifact checks for all three clients.

Fast verification on 2026-11-23 passed 1,386 targeted tests including 424 exact vectors per client, all three no-emit checks, PHP syntax, Java compilation and 33 targeted native widget tests. The mounted shared planner inside a fictional Nextcloud shell verified all five views, the Calendar modes, persistence, light and dark contrast, Today, and scope containment. Native widget appearance still needs launcher observation.

Final package verification passed 24 Windows checks with an isolated portable launch, 169 Android JVM tests and APK signature and resource checks, and Nextcloud archive metadata, asset, license and source checks. See [release records](../docs/RELEASES.md#0623--windows-android-and-nextcloud).

## Foreground connection recovery — SYNC-16

Authorized 2026-11-23 with final RELEASE-22 Android **0.6.22/versionCode24**. Existing periodic job and background publication contracts carry forward.

- [x] Deferred entry resumes access and metadata on an allowed connection without scanning fresh sources again.
- [x] Duplicate callbacks coalesce and error evidence remains separate from background job status.
- [x] A widget rendering failure cannot prevent an otherwise valid source generation from being saved.
- [x] Interrupted warm adoption leaves the background generation eligible on another entry.
- [x] Final Android APK and frozen-source artifact checks.
- [ ] Physical reopening, background timing and battery evidence.

Fresh 2026-11-23 evidence includes offline and Wi-Fi-only entries with fresh or manual sources, queued connectivity signals, current Wi-Fi policy, reconnect and account boundaries, independent foreground errors, timed-out and retried adoption, real two-slot revision acknowledgements and isolated headless widget failures. The targeted Android regression run passed 293 tests. No device timing was measured.

RELEASE-22 produced Android **0.6.22/versionCode24**. Final packaging passed **162** JVM tests across **19** suites. The APK kept its application and signing identity. The packaged chart classes, native widget resources, UI and headless assets were inspected. All **398** frozen files and six earlier artifacts matched. [Package checksum and evidence](../docs/RELEASES.md#0622--android-build-24)

## Planner-faithful widgets — WIDGET-03

Authorized 2026-11-23 from physical tablet feedback. WIDGET-01 temporary filtered app routing is superseded. Final packaging is authorized with SYNC-16 in RELEASE-22.

- [x] Parent-led Board task context, hard exclusion safety and actual project/planner grouping.
- [x] Day/Week calendar projection, split Overview and grouped Timeline with exact shared vectors.
- [x] Regular planner item navigation. Widget preferences stay in the widget.
- [x] Native chart resources and presenter geometry for dense-item fallback, separators and independent config compatibility.
- [x] Bounded bitmap work and native fast verification.
- [ ] Physical launcher visual/touch acceptance; actual wallpaper blur remains unavailable through the researched public APIs.

Fresh 2026-11-23 evidence includes 1,498 consolidated checks with 416 exact vectors per client, all three no-emit checks, and the mounted planner route fixture across all five pages. The fixture covers exact selection outside the saved page filter, preserved preferences, scoped creation, denial handling and dirty drafts during an asynchronous widget action. Native compile and 47 targeted JVM tests passed. The layout and action checks cover source and geometry. Launcher appearance and touch still require device observation.


## Durable background restore — SYNC-15

Authorized 2026-11-22, included in pending RELEASE-21 Android 0.6.21/versionCode23. The owner stopped the earlier packaging run; no 0.6.21 APK was produced by it. Windows/Web packages remain unchanged.

- [x] Hourly fallback defaults preserve valid saved settings; exact all-client shared vectors.
- [x] Historical cached source provenance and truthful UI without restored write authority; cold/warm and freshness regressions.
- [x] Offline job reconciliation before authorization/network; matching jobs preserve cadence.
- [x] Native per-family download versus usable publication evidence, scheduling and fast compilation/tests.
- [x] Final frozen-source APK and packaged-content verification.
- [ ] Physical-device reboot/Doze/background timing and cold-launch acceptance (not inferred from unit tests).

Fresh 2026-11-22 evidence: **1,236** shared assertions passed, including **402 exact vectors per client** and **27** targeted sync/authority/label checks. All three client no-emit checks passed. Android startup, controller, headless, cache, denial and native-edit regressions passed **227** tests; the **95** startup/controller/foundation subset was rerun after the legacy-cache recovery refinement. Native compile and **56** targeted JVM tests passed (background evidence, publication concurrency, cache, deadlines, read generations and sync). The orchestrator inspected the native XML and build log; independent review and deterministic concurrency assertions found no remaining blocker. Physical timing, battery and launcher evidence is still pending. See [the background-sync reference](../docs/ANDROID-BACKGROUND-SYNC.md).

RELEASE-21 completed 2026-11-22: Android **0.6.21/versionCode23**, **147** final JVM tests across **18** suites passed, same application/signing identity, **387** frozen files and five earlier artifacts unchanged. Packaged UI/headless/icon assets match their sources; no development-server URL. [Artifact checksum and evidence](../docs/RELEASES.md#0621--android-build-23). No device installation or publication.

## Widget visual correction — WIDGET-02

Reported **2026-11-22** from physical One UI Home screenshots: released 0.6.20 has generic rows across pages and does not faithfully implement the approved visual hierarchy. WIDGET-01's compiler/fixture checks did not establish visual fidelity. After the source correction and fast checks, the owner explicitly requested **RELEASE-21: Android 0.6.21/versionCode23**. Windows/Web packages remain unchanged.

- [x] Distinct Calendar time-column, Board card/linked-task, List work-row, Overview summary and Timeline date-grid presentations implemented in native resources/presenter.
- [x] Compact context, inline heading counts, project icons and restrained freshness footer; existing transparency controls retained.
- [x] Shared presentation fields and exact vectors, existing config/filter/action/privacy compatibility.
- [x] Native resource/layout policy checks plus compile, and independent source review against the approved examples.
- [x] RELEASE-21 APK identity/signature, frozen-source and packaged-asset verification; previous APKs preserved.
- [ ] Actual launcher visual/touch acceptance of the corrected build (separate evidence).

Fresh **2026-11-22** evidence: **52** shared widget/planner tests plus **384 exact vectors per client** and the harness check passed (**1,205 assertions**). **89** Android widget/headless/Worker/startup/denial regressions and all three clients' no-emit checks passed. Native `:app:compileDebugJavaWithJavac` and targeted `:app:testDebugUnitTest` passed **32** JVM tests (12 presentation/resource geometry, 12 policy, eight lifecycle). The orchestrator inspected the native test XML and compiler log independently. Resource/source review verifies both Android collection adapters register all five row layouts, narrow titles retain room, minimum widgets retain 44dp actions, month grids suppress partial agenda rows, and resizing restores agenda visibility. Repository hygiene and diff whitespace checks passed. Existing Lucide icon derivatives retain their upstream license/notice.

The source-correction iteration produced no APK. RELEASE-21 subsequently produced Android 0.6.21/versionCode23 with WIDGET-02 and SYNC-15; package evidence is in [Releases](../docs/RELEASES.md#0621--android-build-23). These tests do not establish One UI visual fidelity, enlarged-font behavior or physical readability. The existing 0.6.20 APK predates these corrections.

## Android home widgets — WIDGET-01 / RELEASE-20

Authorized **2026-11-22**, including translucent styling and a final Android **0.6.20/versionCode22** package after verification/source freeze. Windows/Web packages stay unchanged. Existing composer routing is the first working creation path; a separate native fast-capture write runtime remains follow-up scope.

- [x] Shared pure configuration/projection/action rules with exact all-client vectors and deterministic date fixtures.
- [x] Independent local settings, name/page/Space/source/status/project/tag/date/grouping/appearance choices; safe deletion/restore/account fencing in pure/native tests.
- [x] Native Calendar agenda/month, Board, List, Overview and Timeline presentations, resize conditions and bounded collections implemented and compiled; launcher acceptance remains below.
- [x] Foreground/headless snapshot publication reuses reconciled cached data, no per-widget source jobs or WebView rendering.
- [x] Contextual create/open/record routes preserve saved main-app filters and current mutation guards in the mounted shared-UI fixture.
- [x] Transparent surfaces, solid high-contrast fallback and native resource/compile/unit verification; physical readability remains below.
- [x] Final APK identity, signing, asset/checksum verification and previous-artifact preservation.
- [ ] Physical-device launcher placement/resize/touch, cold-start and battery acceptance (separate evidence).

Follow-up: native lightweight capture/direct actions require a guarded shared write runtime. Background planner metadata freshness must remain explicitly distinguished from source freshness where its existing safe protocol is unavailable to the headless host.

Fresh **2026-11-22** fast evidence: the orchestrator independently ran **48** widget/planner tests and **379 exact shared vectors per client** (**1,186 assertions** including the harness check), **89** Android widget/headless/Worker/startup/denial regressions, and all-client no-emit checks. The actual shared-UI browser fixture verifies all five page routes, temporary filters and restoration, unchanged local/cloud FILTER-03 preferences, eligible composer destinations, dirty drafts, exact record/date routes, contextual Calendar membership and excluded Board headings. Native compilation plus **22 targeted JVM tests** passed (12 policy, eight instance lifecycle, two read-generation). Late publication is fenced by account, configuration, denial state and archive/edit revisions; revocation filters are applied by the shared projector and adopted before opening a widget context. Compact files carry an access proof so interrupted invalidation cannot restore an older denied projection. These are fixture/compiler results, not launcher or physical-device measurements.

RELEASE-20 package evidence, **2026-11-22**: Android **0.6.20/code22** built successfully after freezing **366 production/configuration files**. The final native test task executed and **123 tests across 15 suites** passed. Application/version/signing continuity, all 50 UI assets, headless code, seven widget resources, eight compiled widget host classes, manifest components, 15 launcher PNGs and adaptive/themed/splash bindings passed package checks. No development-server URL is present. Frozen files and both prior 0.6.19/0.6.17 APKs retained their hashes. [Artifact and checksum](../docs/RELEASES.md#0620--android-build-22). No emulator, installation, live-account writes, deployment, push or publication occurred.

## Android local launch and source verification — SYNC-14

Authorized **2026-11-22**. RELEASE-19 targets Android **0.6.19/versionCode21** after fast verification and source freeze; physical-device performance remains separate evidence.

- [x] Fresh Tasks/Calendar/Deck access discovery is independent of body synchronization, with current-target mutation guards preserved.
- [x] Recent restored data does not force a bulk refresh for independently verified sources; manual/off/stale/backwards-clock behavior covered by exact shared vectors.
- [x] Launch/source slot reads select the newest valid candidate without reading a valid backup body; corrupt/revision-race fallback and strict edit history preserved.
- [x] Warm resume adopts newer guarded background data without overwriting drafts, metadata or acknowledged edits.
- [x] Native background token reuse proves a complete unchanged inventory; changes/denial/corruption/partial work invalidate reuse.
- [x] Cold background inventory reuse avoids raw prefix/body reads for certified resources; shared headless publication still validates and projects the current pass.
- [x] Relevant fast checks, privacy review and final new Android APK verified; previous artifacts retained.
- [ ] Physical-device cold launch, background timing, thermal behavior and actual-account acceptance.

Audit correction: the earlier PERF-18 entry overstated native token checks. Foreground portable token reuse existed, but the native background engine requested tokens without comparing them and still inventoried every collection. This is a newly confirmed implementation gap, not completed historical evidence. The current milestone addresses it explicitly.

Deferred optimization: skipping the entire unchanged headless projection needs a separately validated freshness handoff. This milestone retains publication on every completed background pass, so saved content timestamps stay truthful; it does not claim zero parsing or zero CPU usage for unchanged sync.

Fresh **2026-11-22** fixture evidence: root independently ran **187** Android startup/cache/Worker/headless/denial/native-edit regressions and **170** protocol/access/cache/delta/Windows-route checks, all passing. All **366 shared vectors per client** pass (**1,099 assertions** including the harness validation), with nine new scheduling cases. Windows/shared, Android and Web no-emit checks pass. Native compilation and **44 targeted JVM tests** pass across source-sync, cache-file/arguments/epoch and read-generation suites. Counts from earlier overlapping runs are not additive.

The actual Android controller plus portable CalDAV protocol creates and durably acknowledges an event while source HTTP inventory remains deliberately unresolved; recent cached content performs zero resource inventory requests. The 4,000-row two-slot fixture reads one full body rather than two; unchanged resume checks read neither full body. A 512-resource native fixture reuses a committed inventory after simulated process restart with zero raw metadata/body opens in the inventory stage and three discovery requests instead of four. Headless publication still reads and validates raw bodies. Tests cover partial work, token/property changes, scoped denial, corruption, account switching, delayed callbacks, cancellation, and a newer user edit racing background adoption. No physical-device launch/thermal/provider measurement or live-account access is implied. **322 production files** were frozen before final packaging.

RELEASE-19 package evidence, **2026-11-22**: Android **0.6.19/code21** built successfully; the final native test task executed and **103 JVM tests across 13 suites** passed. Manifest/application ID and signing continuity match the existing app. All **50 UI assets**, the headless bundle, **15 launcher PNGs**, adaptive/themed vectors, splash bindings and absence of a development-server URL were verified. The 322 frozen production files and previous 0.6.17 APK remain unchanged. [Artifact and checksum](../docs/RELEASES.md#0619--android-build-21). No emulator, device installation, live-account write, deployment or source/binary publication occurred.

## Windows calendar refresh regression — SYNC-13

Reported 2026-11-18 on Windows 0.6.17/build19. The owner subsequently requested RELEASE-18: a corrected Windows 0.6.18/build20 package and source push. Android/Web packages remain unchanged; live-account acceptance is separate.

- [x] REPORT readers without a durable cache keep bounded calendar queries even when discovery returns collection tokens; task queries retain all native tasks.
- [x] Durable-cache and PROPFIND/GET readers retain incremental scanning, cancellation and checkpoint safeguards.
- [x] Windows retains the last successful source timestamp across transient/partial failures without fabricating fresh data or write eligibility.
- [x] Targeted protocol/Windows regressions and relevant shared-vector checks pass.
- [ ] Confirm successful refresh against the affected account using the new Windows build.
- [x] Build and verify the Windows 0.6.18/build20 portable package, retaining the previous release.

Fresh **2026-11-18** fixture evidence: both sync-token and ctag reproduced Tasks/Calendar TIMEOUT through the actual Windows Node wrapper with 512 fictional historical events and a simulated network clock. After the repair, each pass uses two component-filtered REPORT queries, preserves old completed and undated tasks, returns the current booking, and retains exact native raw documents/ETags. **163** targeted protocol checks, **60** Windows/core checks, **27** Android controller/Worker/headless checks, **43** Web session/controller/transport checks and **1,072** shared-vector assertions across all three clients passed. Root independently reran **22** relevant protocol/Windows checks; counts overlap. Delta fixtures now explicitly supply their cache port; a pre-existing projection-limit fixture supplies the identity required by the real projector, with the same expected limits. No account access, full build, new artifact, version increment or live-device acceptance was performed.

Subsequent **RELEASE-18 packaging, 2026-11-18**: Windows **0.6.18/build20**, file version0.6.18.20, built after the explicit owner request. Actual portable extraction and all eight isolated startup checks passed; packaged protocol/security fixes, three legal notice files and all nine approved icon payloads match source. The 0.6.17 executable is unchanged. Android/Web were not rebuilt and no live account was accessed. [Artifact and checksum](../docs/RELEASES.md#0618--windows-build-20).

Authority: [BEHAVIOR_SPEC.md](BEHAVIOR_SPEC.md). Baseline audited 2026-11-11; current all-client release milestone 0.6.17/build 19. Workspace schema 2; folder protocol 1. Web implementation is authorized under WEB-01; historical hold notes below describe earlier milestones.

## Approved application icon — BRAND-01

Authorized **2026-11-17**. The selected stacked Calendar/rear-card, two timeline bars and foreground Tasks tick is the fixed NextGlance symbol. Color treatment follows the environment; see [BRANDING.md](../docs/BRANDING.md). The initial source/asset integration used fast checks only. The owner subsequently requested final rebuilt clients under RELEASE-17 at **0.6.17/build19**.

- [x] Canonical editable artwork, launcher badge, contrast-aware monochrome glyphs and approved alternative treatments recorded.
- [x] Shared product branding uses the approved symbol; functional source/status icons retain their meanings.
- [x] Windows native/window/packaging icon references and browser favicon updated; fast checks recorded.
- [x] Android legacy/adaptive/themed launcher, splash and preview assets updated; fast resource checks recorded.
- [x] Nextcloud white/dark app navigation artwork updated; fast host/asset checks recorded.
- [x] RELEASE-17: final 0.6.17/build19 packages with approved native/shared/host icons verified and prior artifacts preserved.
- [ ] Physical-device installation and real-server icon acceptance (separate evidence).

Fresh **2026-11-17** evidence: root `pnpm typecheck`, `pnpm --filter @nextspace/android typecheck`, and `pnpm --filter @nextspace/nextcloud typecheck` pass. The shared sidebar, product header and welcome mark inherit their existing foreground color. Canonical approval/hash checks cover ten assets; flattened delivery geometry matches the approved badge silhouette at greater than 99.99% overlap, with true transparent tick clearance. The root independently verified host asset equality, native path reuse and icon bindings.

Windows `node --check win/electron/main.cjs` and `node --test win/tests/profile.test.mjs` pass (**4/4**); the ICO contains validated alpha-enabled 16/20/24/32/40/48/64/128/256px frames and its existing package inclusion remains valid. Android isolated `aapt2` resource compilation and native asset validation pass; all fifteen density PNGs and the exact canonical foreground path are verified. Its foreground stays within the 66dp safe circle (maximum radius 30.44dp); legacy, adaptive-circle/squircle and themed previews were inspected. Web `node --test web/tests/php-host.test.mjs` passes (**3/3**), with canonical white/dark path/viewBox validation and 20/32/48px render inspection. The existing native packaging includes both app icon variants.

No planner behavior or shared test vectors changed. The initial BRAND-01 checks did not build, install or publish applications. RELEASE-17 packaging evidence follows separately; physical-device installation and live-server acceptance remain unverified.

RELEASE-17, **2026-11-17**: Windows **0.6.17.19** embeds all nine approved ICO frame payloads in both portable and unpacked executables; packaged window/favicon and visible header/welcome/navigation marks pass checks, as does packaged smoke. Its 41 UI assets match the build. Android **0.6.17/code19** retains its signing identity; all 15 launcher PNGs, compiled adaptive/themed/splash bindings, 47 UI assets and headless bundle match the approved source/build; **93 JVM tests freshly passed** across 13 suites. Nextcloud **0.6.17** packages the exact white and host-foreground icons, plus a self-contained shared SVG mark in its compiled JavaScript; runtime and corresponding source files match. All 374 frozen production/resource files and prior 0.6.16 artifacts remain unchanged. [Artifacts and checksums](../docs/RELEASES.md#0617--build-19). No emulator, device installation, live-account writes, deployment or publication occurred.

## Timeline sidebar correction — VIEW-16

Authorized 2026-11-17 after release 0.6.15. Following the fast checks, the owner requested final rebuilt applications under RELEASE-16: **0.6.16/build18**, preserving prior artifacts.

- [x] Timeline sidebar stays beside the grid on wide layouts and uses a bounded side overlay on narrow layouts.
- [x] Independent sidebar visibility and **Hide unscheduled items in timeline** checkbox preserve local saved placement/width and do not alter Calendar/Overview classification.
- [x] Pure transitions/shared vectors, geometric browser regressions and all-client fast checks; physical-device acceptance remains separate.
- [x] Final 0.6.16/build18 Windows, Android and Nextcloud packages verified after freeze, with prior artifacts preserved.

Fresh **2026-11-17** evidence: all **357 shared vectors** run through each client (nine new VIEW-16 cases); all-client no-emit checks pass. The shared UI fixture checks side-by-side/overlay bounds at 1600×980, 1180×720, 390×844 and 844×390, independent checkbox/sidebar actions, keyboard resize and persistence, plus existing Calendar/Overview/empty-tray behavior. Actual Windows Electron reproduced the old vertical layout from the unchanged package and verifies the corrected horizontal layout from current source. Android launch/account-preference checks and Web session/transport/preferences/scoped-CSS checks pass. The embedded Web fixture also verifies sidebar bounds and independent controls at 1360px, 900px and 430px, preserving session expiry and zero private browser-storage writes. No host-specific production code changes were needed. At completion of development checks, existing 0.6.15 packages were unchanged and the correction was source-only. Subsequent RELEASE-16 package evidence is recorded separately; physical-device acceptance remains unverified.

RELEASE-16 package evidence, **2026-11-17**: Windows portable **0.6.16.18** passed isolated packaged smoke and actual packaged sidebar/checkbox/resize/reload checks. All 40 UI assets, changed host files and 134 portable-core/protocol files match frozen source/output. Android **0.6.16/code18** retains its application/signing identity; 45 UI assets plus the headless projector match, with no development-server URL. Gradle reused the unchanged 93 passing JVM results across 13 suites (not a fresh execution). Nextcloud **0.6.16** includes matching app metadata, compiled assets, license and corresponding source. All 310 frozen production files and previous 0.6.15 artifacts remain unchanged. [Artifacts and checksums](../docs/RELEASES.md#0616--build-18). No emulator, physical-device installation, live-account writes, deployment or publication occurred.

## Responsive sync and planning — PERF-18 / FILTER-03 / VIEW-15 / EDIT-18 / RELEASE-15

Authorized 2026-11-17; target all clients **0.6.15/build17**. Spec section above older local-filter rules is authoritative. Fresh fixture evidence is recorded below; physical-device and live-server acceptance remain separate:

- [x] Indexed/bounded link picker, stable progress publications and large fictional-record performance evidence.
- [x] Safe shorter checklist creation transactions, partial-success recovery and compact touch-capable task editor.
- [x] Actual Windows Electron title/calendar control regression. Both tested creation paths passed; the reported obstruction was not reproduced, so no correction is claimed.
- [ ] Reproduce the reported Windows obstruction in the affected window/display state if it persists.
- [x] Android cached restoration, metadata-only checks, bounded prioritized requests, resumable retry and failure classification. Correction on 2026-11-22: native background token comparison was missing; SYNC-14 records and repairs that gap separately.
- [x] Headless shared projector updates usable account-fenced Android read generations; unsupported runtime fallback is explicit.
- [x] REPORT delta/multiget with expired-token/cancellation/deletion safeguards and SSO fallback.
- [x] Per-account/scope/page synchronized filters, local migration, conflict handling, startup retention and legacy folder compatibility across three hosts.
- [x] Shared Unscheduled semantics and hideable/resizable trays in Overview/Calendar/Timeline, optional undated Timeline rows.
- [x] Shared vectors, targeted protocol/host/UI/native checks and all-client no-emit checks.
- [x] Final 0.6.15/build17 Windows, Android and Nextcloud packages after source freeze; earlier releases preserved.
- [ ] Physical-device startup/thermal/background/provider acceptance and live Nextcloud34/35 acceptance (separate evidence).

Fresh **2026-11-17** evidence: **348 shared vectors** run in each client (**1,045** assertions including harness validation). Root independently passed **62** targeted preference/recovery/folder/dependency tests. Android reports **437** targeted JavaScript tests plus **36** additional Worker/edit/denial checks (overlapping suites), **49** freshly executed native JVM tests and successful Java compilation. All three no-emit checks passed. Shared browser fixtures cover two-device per-page/per-Space filters, partial startup, account isolation, no automatic default publication, Web offline no-replay, task title editing/touch dates/deduplication, and hide/resize/reveal across Calendar modes, Overview and Timeline. Empty trays reserve no space; a far-down jump in 2,000 unscheduled items renders at most 40 rows.

The link picker renders **18** rows for a **4,000-item** fixture, measured at about **128 ms** mount time on the development PC; this is not an Android timing claim. The new protocol tests verify incremental deltas/multiget and real shared headless parsers with cancellation/account/denial safeguards. Eight-row checklist creation uses two explicit cloud synchronizations while persisting all eight receipts durably. Actual Electron tests exercise title typing, visible native calendar popups and range-created events with an inspector open. Runtime evidence and private test profiles are excluded from source control.

Final packaging evidence, **2026-11-17**: Windows portable file version **0.6.15.17**, isolated packaged smoke checks and actual Electron production-asset event controls passed. Android **0.6.15/code17** retains its application and signing identity; all **45 UI files** and the headless projector match the build, no development-server URL is present, and **93 JVM tests across 13 suites freshly executed and passed**. The Nextcloud archive has matching app metadata, compiled assets, license and corresponding source. Prior 0.6.14 artifact hashes are unchanged. [Artifacts and checksums](../docs/RELEASES.md#0615--build-17). No emulator, physical-device installation, live-account writes, deployment or publication occurred.

## Native stack moves and dependency presentation — EDIT-17 / BOARD-06 / RELEASE-14

- [x] Native Deck stack moves verified against supported endpoint semantics; fresh destination acknowledgement and subsequent-edit baselines preserved across hosts.
- [x] Board drag floats with pointer/touch, indicates eligible target, commits once, cancels cleanly and retains scrolling/keyboard/status mapping behavior.
- [x] One incoming/outgoing Dependencies panel includes cards and tasks; task linking/creation/checklist actions and Jump to remain available.
- [x] Targeted protocol, host and shared UI checks; all three no-emit checks and shared vectors.
- [x] Final 0.6.14/build16 Windows, Android and Nextcloud app artifacts verified after source freeze.
- [ ] Physical-device touch/native Deck acceptance and live Nextcloud server acceptance (separate evidence).

Fresh 2026-11-14 evidence so far: **339 shared vectors** pass through Windows, Android and Web. The native move fixture models Nextcloud route-parameter precedence and Deck array/empty acknowledgements, with fresh readback, subsequent edit/move and real conflicts (**5** cases). The actual Web controller/native protocol and Windows preload/IPC/HTTP fixture verify consecutive move/edit operations. Android native-edit services/Worker pass **78** cases, source-write guards **10**, and **22** targeted native JVM cases run freshly; host adoption and restart retain the verified stack and revision. These tests use fictional data and do not establish physical-device or live-account acceptance.

Shared browser fixtures pass for desktop native/mapped Board drops, original grab offset, scoped inert preview, optimistic placement before acknowledgement, one native write, invalid targets, Escape/cancel, rollback/explicit retry and same-column manual order. Actual browser touch events verify tablet early-pan and phone hold/drop/cancel. The unified inspector fixture verifies mixed Task/Deck incoming/outgoing links, task actions, checklist recovery and navigation. **15** targeted gesture/window/keyboard/render cases pass; independent review ran **22** gesture/window/dependency cases. Root inspected fictional drag and inspector screenshots. All client no-emit checks pass. Counts overlap; physical-device and real-server acceptance remain separate.

Final packages: Windows executable **0.6.14.16**, **172** packaged files byte-matched and eight isolated unpacked-app checks passed. Android **0.6.14/code16** retains its application/signing identity; **45** frontend files match and **88 JVM tests freshly executed and passed**. Nextcloud **0.6.14** archive contains the matching app ID, license, **9** runtime files and **430** corresponding source files. All three previous 0.6.13 artifact hashes remain unchanged. [Artifacts and checksums](../docs/RELEASES.md#0614--build-16). No physical-device install or live-server deployment was performed.

## Deck tasks and linked navigation — EDIT-16 / NAV-02 / RELEASE-13

- [x] Explicit scoped task linking and contextual native task creation from Deck; incoming/outgoing Board stack semantics preserved.
- [x] Checklist preview and bulk selection, checked-state creation, duplicate/missing/ambiguous matching, synchronized reservations, same-request recovery and partial-failure handling.
- [x] Windows, Android and Web pass request identity/completion through guarded native VTODO creation; no unrelated native changes or private Web persistence.
- [x] Explicit jump controls reveal events/tasks in current date views, or offer Calendar/Timeline from Board/List; draft/scope/filter/undated safeguards.
- [x] Updated shared vectors, meaningful pure/native/host/UI checks and no-emit checks with fresh evidence.
- [x] Final Windows, Android and Nextcloud app 0.6.13/build15 packages with identity/version/content verification; no deployment/publication.
- [ ] Physical device and real Nextcloud 34/35 acceptance.

Fresh 2026-11-14 evidence: all **337 shared vectors** pass through each client consumer. **20** coordinator/native/recovery cases cover conditional retries, concurrent devices, changed reservations, canonical identity remapping, partial batches, missing targets, deliberate unlinking and empty labels; **3** pure navigation cases pass. Android native-edit/Worker tests pass **76/76**; Web controller/transport/native/PHP/package/CSS checks pass **48/48**. Actual Windows preload→IPC→fixture-DAV tests verify completed native creation, count/identity stability, lost-response recovery and preservation of later native edits. The shared desktop/phone UI fixture verifies scoped linking, dates/Markdown, unsaved-draft guards, canonical remap plus failed-write retry, checklist completion/deduplication, Calendar/Timeline/Overview reveal, preserved filters and actual incoming/outgoing Board placement without settled overlap. Windows native-editing and embedded Web session UI regressions pass. All three no-emit checks and package-boundary checks pass. Source-candidate scan found no known private markers or broken documentation links. These are isolated-fixture results, not live-account or physical-device acceptance; counts overlap with wider suites.

Final packages: Windows file version **0.6.13.15**, **170** packaged files byte-matched, eight isolated unpacked-app startup/persistence/guard checks passed. Android **0.6.13/code15**, retained application/signing identity and **45** matching frontend files; no development-server URL. Gradle reused its **88 passing JVM tests** (UP-TO-DATE, not newly executed). Nextcloud **0.6.13** compiled assets/archive contain the matching app ID, license and corresponding source; **9** runtime files and **426** source files matched. Previous Windows/Android 0.6.12 package hashes remain unchanged. [Artifacts and checksums](../docs/RELEASES.md#0613--build-15). No physical-device installation or live Nextcloud server deployment was performed.

## Nextcloud Web host — WEB-01, 2026-11-14

- [x] Authenticated PHP shell/session controller, internal ID `nextglance`, visible NextGlance; no separate sign-in or credential storage. Native PHP syntax and controller/template fixtures pass; real middleware acceptance is below.
- [x] Same-origin/base-path/request-token transport, expiry/account fences, HTTP304 validators and online-only behavior with no persistent private browser cache/outbox. Failed session verification disables writes even if the browser still reports online.
- [x] Shared five-view presentation, portable native source client and existing folder metadata protocol; no sample-data fallback. Pure source-refresh merge/validation is shared with Android, preserving its public exports.
- [x] Explicit native editing/attachment gates reuse shared validation/concurrency paths. Regressions cover first-note creation/category adoption, invite-specific permissions, late optional reads, targeted permission withdrawal, old-scan fencing and identity persistence during concurrent organization/native creation. Create-and-link booking remains omitted pending durable server recovery.
- [x] Web-only CSS scoping and `sessionHost` preserve host navigation/theme and suppress standalone login/theme controls. Actual desktop/phone fixture checks include contained menus, offline read-only controls, no private browser-storage writes and session-expiry view removal.
- [x] Fast unit/shared-vector/type/PHP syntax/isolated UI checks; results recorded individually below.
- [x] [Manual deployment/update/rollback guide](../web/DEPLOYMENT.md), requirements and missing acceptance stated. Packaging helper validates IDs/versions, includes matching source, excludes generated/private paths and never invokes a build; tested with artificial compiled assets only.
- [ ] Actual Nextcloud 34.x and 35.x installation/session/native-write acceptance. Local fixture success does not check this row.

Owner selected AGPL-3.0-or-later for project-owned code; third-party notices remain. Public source and free server app with optional paid store clients is the intended model. Publication/deployment is not authorized.

Fresh WEB-01 evidence: `node --test web/tests/*.test.mjs` passed **371 tests**, including all 329 shared vectors, PHP 8.3 syntax/controller/template checks, the actual default session/native/folder integration, transport/concurrency cases and fixture archive checks. Root, Android and Web no-emit checks passed. Root independently ran 20 source-refresh/Android foundation/cache cases; the shared owner also ran the broader Android regression sets. `node web/tests/session-ui.mjs` passed desktop/phone five-view, host containment, offline and expiry checks; root inspected both fictional screenshots. `node win/tests/native-editing-ui.mjs` passed the actual Windows entry's native task/note/scheduling and default-option regressions. Source-candidate scan: 632 files, no known private markers, generated candidates or broken documentation links. These counts overlap with separately reported component runs.

Two broader existing UI scripts were attempted but did **not** pass: `tests/ui-smoke.mjs` stopped at a contrast assertion (`link: 1`, `button: 10.48`); `tests/inspector-ui.mjs` stopped at an ambiguous “Search this view” locator after resize/Markdown/cancel/save checks. No renderer errors were reported. The contrast cause is not established; neither failure is counted as passing evidence. Shared styles were not changed by WEB-01. Full Web production assets/archive, real Nextcloud middleware/install/update/native-account acceptance, App Store schema/publication and performance acceptance remain unverified. No Windows/Android packages were rebuilt in this pass.

The earlier Web preparation hold was superseded by the owner's WEB-01 implementation and license decisions above. Historical Windows/Android milestone notes below retain their original scope; they do not put Web back on hold. Neither Server 34 nor 35 has real-server Web acceptance yet.

## Native parity and release preparation — 2026-11-14

EDIT-15 and RELEASE-12 specified before implementation. Both final clients target **0.6.12, build 14** after source freeze; Web plan review only.

- [x] Incoming/outgoing native Deck and planner dependency removal works in actual shared-App touch fixtures at 480×920 and 900×1200; failed writes preserve the relation with inspector-local retry and successful writes update both endpoints. Add dependency in both directions also verified.
- [x] Exact Android operation paths for dependency edits, card/status moves, native colors/tags/label creation, related-resource/page-asset reads and metadata-only export; no blanket mutation capability or custom fallback. Native file export handles cancel/write failure; path, origin, MIME, size and authorization guards cover Collective assets.
- [x] Fresh target/destination permissions, concurrency/readback, durable adoption and stale-refresh fences have focused regression evidence. Unknown permission evidence and stale destination stacks cannot authorize native writes.
- [x] P2-18 actual shared-App acceptance at phone/tablet touch sizes with Android capabilities: personal columns, planner block create/edit/delete and generic related-item add/remove save only metadata, with native records unchanged and no browser errors (`tests/personal-planning-mobile-ui.test.mjs`).
- [x] All 329 vectors through all three client consumers; Android owner 466 Node tests and 24 targeted JVM tests; shared owner 102 protocol/UI and 21 Board/status/readiness cases; root independently 83 Android/touch and 81 protocol/capability cases plus no-emit. Windows actual desktop→IPC→HTTP and native-editing UI fixtures passed. Counts overlap. Android intentionally uses Files/browser auth instead of direct-password `connect`; legacy `setTaskDue` uses the date editor and historical `migrateDeckNoteLinks` is not exposed. New attachments are native. Physical acceptance remains separate below.
- [x] All 27 prior Windows executables moved into `win/release/` with hashes unchanged; Android output stays `android/release/`. Root aliases and smoke paths repaired. Four maintained docs plus three fictional guide images replace public historical reports; original reports remain in ignored local archives. Source-candidate scan found no known personal-content markers, generated binary candidates or broken documentation links.
- [x] Web plan reviewed against current architecture; session lifecycle/CSRF, user-scoped browser persistence, host CSS integration, supported versions/app ID and license-before-installable-metadata decisions recorded in [architecture](../docs/PLATFORM-ARCHITECTURE.md#web-plan-review). No Web implementation or publication.
- [x] Final aligned **0.6.12/build 14** packages independently verified for manifests/file versions, content and retained identities. Windows eight packaged checks plus eight portable-wrapper checks passed; 164 packaged files matched. Android 43 assets matched, signature unchanged; 88 JVM tests passed in the first packaging run and unchanged results reused by the final frontend-only export-timeout correction. Root's final 18 Worker/export boundary tests passed. [Release evidence and hashes](../docs/RELEASES.md#0612--build-14).
- [ ] Physical-device upgrade, native account authorization, live-server edits and sustained performance acceptance.

## Android sync readiness, Deck editing and Board access — 2026-11-14

SYNC-12/EDIT-14/PRESENT-18 specified before implementation. RELEASE-11 authorizes final Android 0.6.11/code13 after checks and source freeze; Windows fast checks only, Web remains on hold.

- [x] Verify collection/board permissions independently of bulk projection; allow guarded native writes during refresh without falsely marking cached data fresh. Fresh denial disables the affected destination, fences older reads and preserves unrelated writable destinations and readable data.
- [x] Measured startup/sync improvements, incremental reuse, cancellation and concurrent-edit regression coverage. A 4,000-resource single-edit fixture uses one inventory, one changed-body download and two projections; unchanged resources are reused. Day rollover reuses certified inventory. Authorization overlaps private restoration; first cached publication precedes both. These are fixture results, not device timings.
- [x] Native Deck creation and Markdown description/checklist editing on Android with acknowledged recovery and explicit capabilities. Restricted native/preview transport guards, current destination checks and no automatic creation replay.
- [x] Scoped Board Create card action, correct tablet inspector layering and responsive controls. Actual 900×1200 touch browser fixture verifies creation during partial refresh, selected board context, Markdown save, inspector hit-testing and Close. Root inspected the fictional screenshot; physical WebView acceptance remains below.
- [x] All 329 shared vectors run through each client consumer. Root vector/helper/preflight run: 999 passed; independent protocol run: 189 passed, then protocol owner final 190 passed after scoped-denial evidence. Root Android startup/fingerprint/native-edit/Worker run: 94 passed; final denial/startup check: 51 passed. UI/transport/service owner: 91 Node, one browser fixture and 21 targeted JVM tests passed. Shared and Android no-emit checks passed. Counts overlap and are not additive unique-test totals.
- [x] Final Android **0.6.11/code13** APK built; all **85 JVM tests** freshly passed. Root independently verified manifest, unchanged signing identity, all **43** packaged frontend files, no development-server URL and unchanged prior Android/Windows artifact hashes. [Build evidence](../docs/RELEASES.md#earlier-milestones).
- [ ] Physical-device startup, sync throughput, concurrent editing, scrolling and portrait panel acceptance.

## Cache interoperability, calendar editing and Overview groups — 2026-11-13

SYNC-11/EDIT-13/ORG-07 specified before implementation. The owner requests final Windows and Android packages after fast checks; Web remains on hold.

- [x] Numeric-value native cache bridge decoding with actual JSON/PluginCall regression; recover intact caches without reset.
- [x] Existing-event details and explicit Edit/Delete availability; successful deletion invalidates resource/checkpoint caches.
- [x] Native ordinary organizer invitations, attendee responses and personal reminders, verified identity/privileges, guarded recurrence/delegation and fresh readback.
- [x] Formatted Markdown task creation/editing with native Android operation paths and durable recovery.
- [x] Independent source/tag groups in My overview, synced organization, protected drafts, Space isolation and unchanged ungrouped behavior.
- [x] Updated shared test vectors, targeted client/protocol/component regressions and no-emit checks. All 313 vectors run through each client consumer. Independent root protocol/group/vector verification passed 992 tests; final protocol/Windows suite passed 181 tests; Android service/cache/Worker/startup suite passed 182 tests plus a final 47-test native-edit rerun. Targeted native compilation and 27 actual JVM bridge/cache/policy tests passed. Shared UI/core suite passed 100 tests plus a compiled-render attendee draft-switch regression. Root independently reran 10 actual form/App/group tests and shared no-emit after source freeze. Suites overlap; these are not additive unique-test counts or physical-device evidence.
- [x] Final Windows **0.6.5** and Android **0.6.10/code12** packages built and independently verified. Windows passed eight isolated packaged smoke checks and 164 file comparisons. Android freshly passed 84 JVM tests; 43 assets, manifest and unchanged signature verified. Prior artifact hashes remain unchanged. [Build evidence](../docs/RELEASES.md#earlier-milestones).
- [ ] Physical-device and live-server acceptance, including cache upgrade and invitation delivery (not implied by automated checks).

## Direct manipulation and public guide — 2026-11-12

PRESENT-13 is specified before implementation. Final Windows/Android 0.6.2 builds are explicitly requested; Web remains on hold.

- [x] Whole-card and Timeline-label/group dragging without visible grips; click/tap preserved through deferred capture, touch pan/hold and keyboard supported. Native status moves retain existing rules and visible-target hit testing; overlays and offscreen columns cannot receive drops.
- [x] Distinct primary solid versus linked dashed Board highlights, including task stacks; primary state takes precedence through shared pure projection.
- [x] Denser aligned Timeline/Overview geometry: 44-pixel desktop and 40-pixel compact rows, with shared header/center values used by bars, dependencies, floating events and hit tests.
- [x] Short public-safe guide with three before/after grouping diagrams, independently inspected. Personal references removed from publishable docs/specs/test examples; legacy generated documentation/output stays local and Git-excluded after deletion was blocked by automatic approval review.
- [x] **511 targeted tests pass**, including all 146 shared vectors through three consumers, actual Board/Timeline SSR, pointer adapter and fixture regressions; shared no-emit and changed fixture syntax checks pass. Android's independent no-emit/input/render/vector run passes 159 cases. These overlap; device acceptance remains separate.
- [x] Final **0.6.2** Windows portable and Android code-4 APK built. Windows packaged isolated smoke passes eight checks; four assets, 51 shared modules and host entries match ASAR. Android signature/manifest and seven fresh assets verified; JVM test task was up-to-date, not newly executed. Both artifact hashes independently confirmed. [Build evidence](../docs/RELEASES.md#earlier-milestones).
- [ ] Physical touch/scroll responsiveness, browser visual comparison and live-account sync acceptance.

## Stable ordering and linked task stacks — 2026-11-12

PRESENT-12 was specified before implementation. The owner then authorized final Windows/Android packages and one gradual patch increment to 0.6.1; Web remains on hold.

- [x] Stable date/link timeline ordering independent of scrolling; no automatic attention buckets. Shared pure grouping is the sole source for sibling ordering.
- [x] Synced per-scope custom row/group/Board order with pure validation, identity remapping, conditional folder round-trip, independent merge and conflicting-order tests. Android path policy/checkpoint supports arrangement files; actual controller save/restart/offline restoration is covered.
- [x] Mouse, keyboard and touch reorder handles; reset; unchanged membership/status/date semantics. Actual Vue hook fixtures cover long press, early pan, no-op release, cancellation, non-primary second touch, permission loss and horizontal/group boundaries. Physical touch remains unverified.
- [x] Board link highlighting, optional directional task stacks, expansion and completion treatment. Actual Vue component SSR verifies one copy per item, incoming/outgoing placement, selected expansion, filtered completion, empty columns and grouping off. This is structural rendering, not browser/device visual acceptance.
- [x] Practical Markdown guide: about 700 words, three existing diagrams, no regenerated HTML/wiki.
- [x] Final shared no-emit check and **433 targeted tests** pass: 135 shared vectors through all three consumers, strict harness, ordering, pointer adapter, empty columns and Board rendering. Core/Windows folder/identity/preference regression run passes **209 tests**; Android controller/transport/native policy runs pass **24/13/18 tests**. Suites overlap; totals are not additive unique-test counts.
- [x] Fresh final **0.6.1** Windows portable and Android code-3 APK produced; prior 0.6.0 artifacts retained. Packaged Windows isolated startup/persistence smoke passed, frontend/shared ASAR files match. Android freshly executed **46 JVM tests**, APK signature/identity and all seven frontend files verified; background service/cache classes are packaged. Both hashes independently confirmed. [Build evidence](../docs/RELEASES.md#earlier-milestones). Includes preceding PRESENT-10/11 and SYNC-03 source changes.
- [ ] Physical-device scrolling/dragging, real-account cross-device order sync, and visual responsive acceptance. No account writes were used for verification.

## Android cache-first startup and incremental background sync — 2026-11-12

SYNC-03 records the owner's cold-start/long-refresh report before implementation. Development source and fast verification only; no APK build requested in this round.

- [x] Cached appearance/planner is returned before authorization, network, or full private hydration; edits stay guarded until durable restore completes. Synthetic launch fixture preserves all 2,274 records with authorization/private hydration blocked. Physical first-frame time is not claimed.
- [x] Persistent per-resource DAV/Deck validators survive process restart; fresh inventories handle changed/new/deleted/revoked resources and partial scans safely. Raw source documents are deduplicated in the private snapshot and charged once per resource in the projection budget.
- [x] Selective native refresh, independent once-per-entry planner download, finite request/pass deadlines and lightweight progress. Timeout/cancellation clears activity, including stalled post-read cache/reconciliation. Same-account reauthorization cannot orphan the restoring lock.
- [x] Device/account-local CalDAV and Deck intervals (manual/15/30/60/240 minutes) plus Wi-Fi option, implemented with persisted native jobs. Browser preview and Android scheduling limitations are explicit. Native scheduling execution on an actual device remains below.
- [x] Board/List reuse the compact top toolbar row with full content width. Calendar Day/Week pinch supports independent horizontal/vertical focal scales; Overview keeps its shared date axis aligned. Pure gesture and no-emit checks pass; rendered/multitouch acceptance remains below.
- [x] FLOW-03 keeps every defined Board column, including zero-count columns, after search/assignment/Show done/source filtering. Native source catalogs follow Space/group/project scope independently of filtered records; empty Deck boards stay selectable. Unified Unmapped and personal-planning Cancelled stay visible. 39 targeted Board/planner/status/selector tests pass; independent review found no scope leak.
- [x] 127 shared vectors through all three consumers plus harness and sync/gesture/date/incremental suites: **411 tests passed**. Android service regression run: **110 passed**, with final independent startup/resource run **18 passed**. Native compile and **45 targeted JVM tests** pass; root/Windows/Android no-emit checks pass. Protocol owner additionally verified **144 targeted tests**. These suites overlap; counts are not additive unique-test totals.
- [ ] Fresh rendered desktop/tablet/phone acceptance, physical multi-touch, measured device cold start/FPS, real-server incremental traffic, and OS background/Files SSO execution. No new APK/EXE or full app build was produced this round. The external Files SDK cannot cancel a pre-response Binder operation; caller deadlines, bounded threads and late-result rejection protect app state, but a wedged provider may retain a capped transport slot.

## Timeline floating context and navigation responsiveness — 2026-11-12

PRESENT-11/PERF-02 specify this follow-up before implementation. Fast verification only; no new full app builds requested.

- [x] Compact Timeline legend/band toggle moved into Page options; footer removed. The earlier Board/List corner-gutter arrangement is superseded by SYNC-03: use the shared compact top toolbar row, with Page options at the right and full-width content below. Shared source implementation; rendered acceptance remains below.
- [x] Fine-pointer desktop Board/List retains inline search and a visible options trigger when the inspector narrows the workspace. One control tree preserves the query, filters and Board settings through layout changes.
- [x] Mobile scroll-away Timeline headings and visible-event floating chips implemented; optional locally remembered desktop mode, native-interval intersection and three-lane cap. Drag/resize ghosts remain visible without removing the captured chip. Scroll measurements are isolated from the work-row projection.
- [x] Local view changes avoid full planner saves; pending saves retain newer view fields. Pure selector/count work is reduced, and Android reuses unchanged identity reconciliation with account/revision/record invalidation and no duplicate automatic-sync notification. [CPU measurements](../docs/RELEASES.md#earlier-milestones) use isolated 2,274-record fixtures; 36 complete selector-output comparisons and Android final-state equivalence pass.
- [x] Final 112 shared vectors pass all three consumers plus harness (**337 tests**). Targeted planner/navigation/background/canvas/gesture/projection run passed 61 tests, then the added floating-preview regression passed with all six projection tests. Android's 84 controller/metadata/native-edit/cache tests passed. Shared/root, Windows and Android no-emit checks pass; changed layout CSS parses. No app builds or account writes. Guide HTML regenerated with six embedded figures and verified internal anchors.
- [ ] Fresh rendered desktop/tablet/phone acceptance, floating-event mouse/long-press feedback, mobile Board toolbar spacing, and physical-device frame rate. Browser-origin restriction remains respected. The development server received HMR updates; existing EXE/APK files remain the preceding milestone.

## Overview cleanup, calendar periods and first-use guide — 2026-11-12

PRESENT-10 records the new owner request before implementation. Shared presentation/core changes apply to Windows and Android; Web remains on hold. This round uses fast checks; the preceding build artifacts do not yet contain these changes.

- [x] Removed Overview's bottom Dates row; its divider is visually 4 pixels with an overlapping pointer target and keyboard resizing. Existing shared date-canvas navigation remains. Updated two old UI fixtures for the removed footer; those fixtures were syntax-checked, not browser-run.
- [x] Board controls respond to the actual workspace width beside an inspector, with the prior column-layout override corrected. Timeline event chips omit subtitles while retaining accessible time/source details and the detailed event picker.
- [x] Calendar Day/Week/Month modes implemented with local per-account/scope preference, pure period arithmetic, month item projection and existing edit/creation/gesture guards. Month retains source stripes at clipped visible edges. This is implementation evidence, not rendered or physical-device acceptance.
- [x] Final root/shared, Windows and Android no-emit checks passed. All 104 shared vectors pass through each of the three consumers, plus one harness check; 23 calendar/preference, 10 canvas/gesture and 25 Android native-edit tests pass: 371 tests in total, zero failures/skips in final runs. Android's scheduling fixture was corrected to return the reconciled metadata revision, matching production; no runtime behavior was changed or assertions weakened. Web remains a test harness only.
- [x] Historically created an illustrated offline guide with 18 sections and six explanatory diagrams; superseded by the [short public Markdown guide](../docs/GETTING-STARTED.md). Old generated documents are local-only and excluded from Git. The historical browser/print rendering was not verified.
- [ ] Fresh rendered desktop/tablet/phone acceptance, Month mouse/long-press interactions, source-stripe clipping and physical-device performance. The saved browser-origin restriction remains respected. Development server received the changes; EXE/APK artifacts remain the preceding milestone.

## Unified controls and requested client builds — 2026-11-12

PRESENT-09 was written before implementation. It supersedes the earlier demo-only limit for this explicitly requested final Windows/Android packaging; fast checks remain the iteration rule and Web stays on hold.

- [x] Implemented one tablet/phone Page options control tree, including Board source/mapping controls; desktop search is left, applicable dates centered and filters right.
- [x] Implemented a phone current-page dropdown and compact global-actions overflow with directly visible cloud status. Board/List Page options use the existing header corner without a reserved toolbar row or content overlay. Same state and handlers are retained across breakpoints.
- [x] Final shared/Windows and Android no-emit checks passed; four layout stylesheets parse. Code review covers mutual menu dismissal, Escape/native Back, focus return, the 320-pixel header budget and bounded date-label overflow. Android's 95 shared-vector cases passed. These are not rendered responsive acceptance.
- [ ] Current desktop/tablet/phone rendered acceptance and physical-device gesture verification. The saved browser-origin restriction remains respected; no current visual pass is claimed.
- [x] Fresh same-version Windows portable package and Android APK produced. Windows packaged disconnected startup/persistence smoke passed; four Windows dist files and seven Android frontend files match bundled assets. Android signature/application identity and both artifact hashes independently verified. Native JVM results were up-to-date, not newly executed. See [current build evidence](../docs/RELEASES.md#earlier-milestones).

## Previous placement preview — 2026-11-12

PRESENT-08 records the owner's desktop/tablet/phone placement feedback before implementation. Development demo only; no APK, installer or production asset build.

- [x] Implemented upper scope/view navigation and contextual sidebar Space/project menus. Explicit editor context is a pure projection; six new shared vectors plus three isolated helper tests cover unrelated selected groups, stale targets and detached drafts.
- [x] Implemented shared Board toolbar and one narrow-layout Page options menu. One control tree/state owner preserves search, filters, range and Board mode across resizing; Escape, Android Back and modal focus return were reviewed in code.
- [x] Implemented shared spacing tokens and one Overview Dates scrollbar; retained vertical scrolling, date axis and gesture adapter. Removed forced phone canvas height and corrected header/inspector offsets and menu stacking.
- [x] Fast verification: 95 shared cases through all three consumers plus harness and three helper tests passed **289 assertions**; ten canvas/gesture tests passed separately. Final Windows/shared and Android no-emit checks pass. Four layout stylesheets parse. No app builds or live-account writes.
- [ ] Current rendered desktop/tablet/phone acceptance and physical-device gesture checks. Demo process is running and receiving updates; its saved browser-origin restriction prevents automated visual review. Historical browser tests are not current placement evidence.

## Previous development preview — compact surfaces, continuous canvas and sync cost, 2026-11-12

Owner feedback and the later phone screenshots supersede week-paging touch behavior and nearly opaque inspector shells. PRESENT-04, PRESENT-06, PRESENT-07 and PERF-01 were revised before implementation. This milestone is a development preview only: **no new APK, installer or production asset build**. The installed APK described below remains the previous milestone.

- [ ] Visual acceptance pending: one shared glass-shell rule, opaque content, compact controls and one actionable sync notice are implemented. Pure helper/merge tests and no-emit checks pass; updated glass browser fixtures have not run because browser origin access was declined.
- [ ] Final touch acceptance pending: continuous pixel panning, bounded shared date buffer, frame-coalesced gestures, bounded inertia and no week snap are implemented. Ten pure/adapter tests pass. The earlier 19-group browser run passed; an expanded phone precision test exposed lost pre-threshold motion, now fixed but not browser-rerun. See the plan for exact evidence boundaries.
- [x] Android public snapshots omit private raw payloads before cloning; metadata-only operations avoid serializing unchanged native source caches; lifecycle cancellation does not become a source failure. Included in the final 102-test Android/protocol run; 2,274-record host microbenchmark improved from roughly 20–21 ms to 4 ms median.
- [x] Correct DAV transfer-reservation accounting for known failed responses; conservative unknown-transfer accounting and the 256 MiB bound remain. Diagnostics include safe failure-code counts and explicitly shared Tasks/Calendar scan totals; targeted regressions pass.
- [x] Fast conformance: 89 shared JSON cases through three consumers plus harness and ten canvas/gesture tests passed 278 assertions. Windows/shared and Android no-emit checks pass. No full app builds were run.
- [ ] Development demo visual review, complete post-fix browser rerun, physical Android performance and live-account resolution. The loopback review server is available; its in-app-browser opening was declined and was not bypassed.

Plan and evidence: [Development preview plan](../docs/RELEASES.md#earlier-milestones).

## Previous correction — Android calendar refresh and touch, 2026-11-12

The physical-tablet report exposed repeat-prefix starvation in the Files SSO fallback: every refresh downloaded the same first 250 files. Section 8.5 now specifies a complete logical scan using bounded cooperative batches and transient strong-ETag reuse, preserving native authorization and truthful completion/deletion semantics. Native source snapshots remain device-private. The two visible Personal tasks are a per-list count, with overdue/out-of-period rows collapsed, not the total source count. The owner withdrew the Notes-formatting issue after confirming it works; Notes formatting is unchanged. PRESENT-06 specifies two-axis touch navigation, focal pinch zoom and deliberate long-press editing before implementation.

- [x] Implement and verify complete Files-SSO calendar/task scans and cancellation without changing REPORT behavior. The 30 targeted shared-reader/Android-controller tests passed, including 303-resource completion, fair dispatch, exact-revision reuse, deletion/revocation, malformed root inventories, genuine limits, and cancellation. Separate Android controller/auth/metadata/native-edit regressions passed 76 tests; native write barriers and local cache formats are preserved.
- [x] Implement and verify two-axis touch panning, anchored pinch zoom and deliberate long-press item dragging in both calendar layouts and timelines. Real browser touch input through the Android entry passed 19 check groups at phone/tablet sizes with zero renderer errors, including icon hits, stationary holds, immediate retaps, third-finger suppression, resize handles and permission/cancellation guards. Existing mouse/trackpad regressions passed 26 checks. Both client no-emit checks passed; 79 shared vectors across three consumers plus harness validation and four gesture unit tests passed 242 assertions.

Evidence and cache/count explanation: [Android touch and sync correction](../docs/RELEASES.md#earlier-milestones). The owner subsequently requested an Android build: fresh production assets, APK assembly, signature/application identity and full bundled-asset verification passed. The Android release APK now contains this correction. Windows was not repackaged; emulator, physical-device and real-account acceptance remain unverified.

## Previous milestone — native Notes tagging, 2026-11-12

The owner requested one native Notes tagging control and new Windows/Android builds. Section 6.4 was updated before implementation: native Files tags are the single classification control; existing-note editors no longer expose an editable category field, title/content/checklist saves omit desired category, and new-note destinations use Folder terminology. Existing native folders and concurrency baselines remain intact. The same mounted native tag selector follows expanded editing, including pending/failed selections. Expanded Notes/conflict windows are opaque to prevent underlying text ghosting. No folder migration or custom-tag fallback was added.

- [x] Shared implementation and no-emit checks for Windows/Android; Web remains on hold.
- [x] 235 targeted native Notes/tag/content and shared-vector tests passed (69 vectors through three consumers, including test-only Web).
- [x] Windows entry and Android phone/tablet UI fixtures passed single-control, native save, failed-draft retry, folder preservation and capability-guard checks; final desktop/phone screenshots independently inspected.
- [x] Fresh authorized Windows portable and Android APK packaging, packaged Windows startup/persistence and final bundled-asset/signature/hash checks passed. Evidence and verification limits are recorded in [the Notes tags build report](../docs/RELEASES.md#earlier-milestones). Version remains 0.6.0; no live-account or physical-device acceptance is claimed.

## Previous material milestone — approved glass treatment

PRESENT-04 was specified before implementation. The owner approved the three glass mockups with a stricter requirement that every side panel remain nearly opaque and readable, and explicitly requested new Windows/Android builds at the existing version. Web remains on hold.

- [x] Shared glass surfaces, dense side panels and solid accessibility fallbacks implemented.
- [x] Desktop dark/light and mobile/tablet fixture presentation verified; existing layout and color identities preserved.
- [x] Fresh Windows portable and Android debug APK built and inspected; artifact details recorded in [the 2026-11-12 glass build report](../docs/RELEASES.md#earlier-milestones).

Evidence: shared no-emit check and four targeted theme/cache tests passed; 66 shared vectors across the three consumers plus harness validation passed 199 tests. Desktop dark/light and Android phone/tablet visual fixtures passed after correcting overlay ghosting and toolbar contrast. Existing Android native-edit UI flows and 29 freshly executed JVM tests passed. Windows production-asset visual checks, packaged desktop persistence/restart and actual portable-wrapper smoke passed. Android signature, identity and seven bundled asset hashes verified. See [visual QA](../docs/RELEASES.md#earlier-milestones). This is isolated fixture/build evidence, not physical-device or live-account acceptance. Web remains on hold; no versions or account/storage identities changed.

## Reading this ledger

Follow-up defect corrected on 2026-11-12: omitted Boolean host options were coerced to false at the shared presentation boundary, disabling native editing/scheduling in Windows despite healthy loaded sources. Pure capability tests and disconnected packaging smoke did not exercise that boundary; the earlier glass visual fixtures also used unavailable-write states and therefore missed it. PRESENT-05 explicitly preserves the intended defaults. The real Windows-entry regression `win/tests/native-editing-ui.mjs` failed before the fix at disabled Task status and passes after explicit prop defaults: task-status write, native-attached note save, Back navigation and create-and-link calendar booking, including version/revision payloads and readonly/unverified-source guards. Shared no-emit checking passed. Android's phone/tablet native-edit regression and runtime/offline/readonly guards also passed with its explicit false flags unchanged; no Android rebuild is needed for this Windows omission defect. The shared default vector now omits the host write flag; the three consumers plus harness and capability unit tests passed 202 tests. Replacement Windows packaging evidence is in the current build report.

- `[x]` means the feature is implemented in that client; evidence and limitations below still apply. `[ ]` means not yet accepted for this milestone, including existing code awaiting audit. Do not infer absence of all code from an unchecked row.
- Windows checks below are based on source and regression-test inspection, not a newly executed test run. Keep source inspection, fixture tests, native compilation and physical-device tests distinct.
- Android starts unchecked deliberately. Prior Android code and historical build success do not prove the new Phase 1 gate. The delegated agent must inspect it, reuse sound foundations, add missing checks and record new results.
- Finish a phase before enabling the next. Shared data integrity, account isolation and conflict protection are Phase 1 requirements, not optional Phase 3 polish. The owner's NO FULL BUILDS policy supersedes the original native-build gate: use targeted unit/type checks now; full app/APK/UI builds wait for an explicit playable-build request at a major milestone.
- Update only the assigned client's rows. Never check a row merely because its type exists, a stub returns success, a browser build passes, or a later-phase screen already exists.

## Phase 1 — Core, authentication and data foundations ONLY

Owner follow-up: the initial Phase 1 evidence below remains historical foundation evidence. BEHAVIOR_SPEC 8.4 now authorizes independent browser sign-in and responsive reference-client presentation. Verify the additional boundaries separately; do not infer full Phase 2/3 completion from a shared screen.

Allowed user-facing surface: a minimal connection/reconnection and read-only source/status shell needed to exercise services. Existing richer editors may remain in source but must not be enabled as part of this milestone. Phase 1 must not create native Tasks, events, cards, notes, dependencies or attachments. Metadata storage/synchronization services may be implemented and verified with isolated fixtures; no new Space/group/planning editor is authorized in this phase.

| ID | Requirement / acceptance boundary | Windows | Android | Web |
|---|---|---|---|---|
| P1-01 | Buildable host with explicit platform adapter, package boundaries, injected capability contract and no imports from another client's implementation | [x] | [x] | [ ] |
| P1-02 | Exact shared models/enums/schema validation; native/runtime/persisted representations distinguished; reject invalid limits/unsafe JSON without new cloud fields | [x] | [x] | [ ] |
| P1-03 | Stable account-qualified identities, canonical username, aliases/remapping, missing-reference retention and duplicate Deck-mirror exclusion | [x] | [x] | [ ] |
| P1-04 | Secure platform-auth lifecycle, cancellation/denial/reconnect/recovery/account isolation; established Android Files SSO foundation (alternative login tracked separately below) | [x] | [x] | [ ] |
| P1-05 | Safe authenticated transport with explicit capabilities/errors/timeouts/limits; Android bounded DAV fallback is declared; no fabricated HTTP/ETag guarantees | [x] | [x] | [ ] |
| P1-06 | Read native Tasks, Calendar, Deck, Notes and Collectives into exact shared records/collections; preserve completion, dates, dependencies, colors/tags and per-source failure/partial status | [x] | [x] | [ ] |
| P1-07 | Private durable per-account cache and metadata baseline, safe restart/recovery, revision validation, transient-failure retention and confirmed-revocation purge | [x] | [x] | N/A: online-only WEB-01; no durable private browser cache |
| P1-08 | Read/write services for schema 2 / folder 1, manifest generations, conditional writes/readback, tombstones and first-sync adoption; a clean client never overwrites cloud metadata | [x] | [x] | [ ] |
| P1-09 | Three-way merge, independent edits, conflicts, identity alignment and in-flight local-edit protection; dirty metadata is preserved on restart/failure | [x] | [x] | [ ] Merge/conflict behavior required; offline/restart persistence excluded by WEB-01 |
| P1-10 | Scope-independent metadata storage and device-local preferences kept separate; retain Spaces/groups/projects/relations/plans/status mappings without lossy normalization | [x] | [x] | [ ] |
| P1-11 | Lifecycle refresh, account barriers, truthful offline/syncing/error/stale/pending/synced projection and background-safe service behavior | [x] | [x] | [ ] |
| P1-12 | Capability gating: cached/unverified/read-only or unsupported operations cannot fake success; disconnected state never inserts sample data; Phase 2/3 write flows remain disabled on the Phase 1 client | [x] | [x] | [ ] |
| P1-13 | Shared JSON vector compliance, relevant targeted foundation/JVM tests and no-emit/native type checks pass; report commands/counts and distinguish deferred full builds/device testing | [x] | [x] | [ ] |

P1-12's phase restriction applies to a newly staged client, not removal of already accepted Windows functionality. A platform adapter may deliberately omit optional native-write capabilities during Phase 1; its implemented reads and persistence must still obey the full spec. Core pure business functions can be reused without exposing later-phase flows.

Required isolated Phase 1 scenarios: account A/B separation and stale replies; unavailable/cancelled auth; offline cached start and permission revocation; malformed/oversized documents; existing-cloud first login with zero writes; no-op synchronization; restart with pending metadata; independent concurrent changes; same-field and delete-versus-edit conflict; identity remapping; unknown source references; source partial failure and truthful freshness; local view/filter changes generating no cloud organization edits.

## Phase 2 — Main user flows

**2026-11-14 audit:** Android P2-01 through P2-18 are implemented with shared-core, native-host and isolated-UI fixture evidence, including the current EDIT-15 closures and focused P2-18 metadata-only interactions at phone/tablet sizes. Earlier milestone results are historical, not newly rerun. These checks do not establish physical-device/live-server acceptance. Original phase-scoping instructions apply to newly staged clients, not a rollback of the current Android client.

Do not implement or enable these while assigned Phase 1 only. The owner has now authorized the planner presentation and alternative login follow-up; native mutation rows still require their own working capability and evidence.

### Current follow-up acceptance

- [x] Android reconnection and native Files-first entry (BEHAVIOR_SPEC 8.7): saved unauthorized startup opens sign-in with the saved server; Reconnect enters sign-in instead of repeating refresh; native Files is primary, browser remains available; cancellation/session expiry preserve data and never claim connection success. Verified with targeted service, shared-vector and isolated phone/tablet UI fixtures below; physical Files handoff remains separate device acceptance.
- [x] Android Notes/date/scheduling parity (BEHAVIOR_SPEC 8.6): native Notes save/conflict review, assigned Files tags and tag creation, expanded shared draft and return navigation; contextual native date editing; durable create-and-link calendar scheduling. Verified with protocol/service fixtures, native compilation/JVM tests and isolated phone/tablet UI checks below; actual device/live-write acceptance remains pending. Unrelated unfinished writes remain gated.

- [x] Owner live-calendar correction: direct/browser authorization advertises REPORT and uses reference server-side queries; Files SSO remains bounded fallback. Same-account transport changes retain cache/planner state; partial/empty refresh warnings are truthful and authorized restored accounts refresh in the background. Targeted protocol/native/isolated-browser evidence recorded below; signed-in post-fix server confirmation remains pending.

- [x] Android alternative Login Flow v2: server authorization, bounded polling, cancel/replace/expiry barriers, canonical account selection, protected native credential persistence and targeted native checks. Fast native compilation/JVM evidence only; actual Keystore and browser-return device checks remain pending.
- [x] Local browser preview sign-in: loopback-only credential-isolated host bridge, no cross-origin credential proxy, source/metadata services and account separation; isolated protocol/browser checks plus anonymous live-server authorization handshake. Full signed-in live-source verification requires the owner to authorize on their server and remains pending.
- [x] Android entry uses the reference shared planner presentation and theme, including five views, Spaces and details; phone/tablet layout checks, explicit unsupported-action gates and truthful disconnected status. Native/device interaction parity remains separately pending.

| ID | Requirement / acceptance boundary | Windows | Android | Web |
|---|---|---|---|---|
| P2-01 | Independent My overview; saved Space source selections and per-Space groups; same source grouped differently in different Spaces | [x] | [x] | [ ] |
| P2-02 | Optional starter groups, atomic drafts, custom group creation, unavailable references, source moves/removal review and safe group/Space deletion | [x] | [x] | [ ] |
| P2-03 | Projects by sources and explicit records, linked context, membership/grouping precedence and stable retry IDs | [x] | [x] | [ ] |
| P2-04 | Assignment/source/search/attention filters, precise counts/order, scope-local preferences and per-layout Show done | [x] | [x] | [ ] |
| P2-05 | Overview shared date axis, Timeline, Calendar, Board and List with correct source and scope membership | [x] | [x] | [ ] |
| P2-06 | Native Tasks/card/event/note creation, explicit destination resolution, all-day/date conversion and partial membership-save retry | [x] | [x] | [ ] |
| P2-07 | Native task status/completion/progress and independent Deck completion/stack movement; exact readonly/unsupported gates | [x] | [x] | [ ] |
| P2-08 | Unified custom status mapping with zero/one/multiple native targets; no guessing; optional metadata-only Personal planning remains separate | [x] | [x] | [ ] |
| P2-09 | Item dates and descriptions editing, optimistic queues, latest-acknowledged versions, protected drafts and retry/discard | [x] | [x] | [ ] |
| P2-10 | Native Deck dependencies, cross-source custom dependencies, directed incoming/outgoing views and cycle prevention | [x] | [x] | [ ] |
| P2-11 | Create-and-link bookings, existing event linking, availability/conflict explanation and durable interrupted-booking recovery | [x] | [x] | [ ] |
| P2-12 | Global reviewed event matching with full ambiguity/scoring rules; only accepted pairs are saved | [x] | [x] | [ ] |
| P2-13 | Read/edit Notes, native category handling, note conflict review, return navigation and shared expanded-editor draft | [x] | [x] | [ ] |
| P2-14 | Safe Markdown rendering/rich-source modes, read-mode checklist toggles and card checklist projections | [x] | [x] | [ ] |
| P2-15 | Attach dialog: multiselect Notes, create-and-select note, Other files last, native Deck sharing/upload/detach and partial retry | [x] | [x] | [ ] |
| P2-16 | Native/source/item/status colors, native Deck labels and Task/Event categories, native Files note tags, inline tag creation and bounded suggestions | [x] | [x] | [ ] |
| P2-17 | Collective page content/authorized assets, open-native actions and related resources correctly separate from saved links | [x] | [x] | [ ] |
| P2-18 | Personal planning assignments/sessions and generic custom relationships without changing native source state | [x] | [x] | [ ] |

## Phase 3 — Interaction parity, polish and edge-case verification

The behavior below already exists to varying verified extents in the reference client; each new platform must adapt input/accessibility while preserving semantics. General integrity checks are required earlier and are expanded here, not first introduced here.

| ID | Requirement / acceptance boundary | Windows | Android | Web |
|---|---|---|---|---|
| P3-01 | Responsive readable layout, resizable details/split/editor where appropriate, keyboard/back navigation and protected drafts | [x] | [ ] | [ ] |
| P3-02 | Pointer/touch input appropriate to host: move/resize/create preview, cancel, snapping, no accidental click-after-drag | [x] | [ ] | [ ] |
| P3-03 | Date zoom and horizontal movement; Calendar hour scaling; preserved pointer/date anchors; Overview and Calendar parity | [x] | [ ] | [ ] |
| P3-04 | Persistent routed end-to-start dependencies, unscheduled anchors, bidirectional linked hover/focus and event-column highlight | [x] | [ ] | [ ] |
| P3-05 | Continuous multi-day boxes, clipped leading source stripe, all-day breathing room, accessible full-day calendar scroll and no duplicate plan interval | [x] | [ ] | [ ] |
| P3-06 | Nextcloud theme/background, explicit theme fallback, color contrast/readable status options, tags and accessible action names | [x] | [ ] | [ ] |
| P3-07 | Measured nonblocking selection/edit/refresh; structural state reuse, bounded note results/asset loads, no-op reads avoid unnecessary persistence | [x] | [ ] | [ ] |
| P3-08 | DATE/DST/millisecond/half-open-boundary regressions, canceled prerequisite behavior, missing endpoints and complex recurrence limitations | [x] | [ ] | [ ] |
| P3-09 | Interrupted native writes, partial attachment/tag success, post-create metadata failure and reviewed note conflict-again paths | [x] | [ ] | [ ] |
| P3-10 | Multi-client fixtures: organization independence, identity convergence, restart/concurrent sync/tombstones and field conflict retention | [x] | [ ] | [ ] |
| P3-11 | Real host/device lifecycle, provider authentication, permissions, keyboard/insets/large fonts and physical cross-device synchronization | [ ] | [ ] | [ ] |

## Known exclusions: do not mark as parity features

No general durable offline native-write outbox; ordinary optimistic native edits remain in memory. No automatic dependency-chain rescheduling or group dragging. No server-wide free/busy guarantee. No comprehensive complex recurrence/invitation editor. No universal atomic Deck write guarantee. No full timeline virtualization. No complete generic planner conflict-resolution editor. Standalone Calendar currently scrolls existing horizontal overflow but does not pan to adjacent weeks at the edge; Timeline/Overview do support accumulated edge date-panning. Web is online-only under WEB-01, with no offline private cache/outbox. Durable create-and-link booking recovery and actual Nextcloud 34/35 acceptance remain outstanding for Web; normal creation followed by explicit linking is a separate supported path.

Existing compatibility import/migration code is documented in BEHAVIOR_SPEC separately. It is not a license to invent legacy formats or new migration UI. Shared readers must preserve supported current wire formats; ask the orchestrator before expanding compatibility scope.

## Evidence ledger

### Specification baseline — 2026-11-11

Read-only inspection of shared contracts/core/protocol, reference host/UI and regression tests. No new test pass is claimed by this baseline. Existing docs/VERIFICATION.md and client verification records are historical evidence; retain their dates and limitations.

### Android Phase 1 — fast foundation gate accepted, 2026-11-11

Android P1-01..P1-13 are implemented and verified at the currently authorized fast-test/type-check level. The entry point mounts only a connection/source-status/read-only item shell; existing Phase 2/3 editor components remain unmounted. Native source mutations and automatic Deck conversions are unavailable. Product display name is NextGlance; existing application/package/account/cache/protocol identifiers and version 0.6.0 are retained.

The commands and results below are historical Phase 1 evidence. The superseded standalone report is archived locally; current instructions are in [Android verification](../android/VERIFICATION.md). Historical helper names below are not current setup commands.

- Targeted controller/cache/metadata/foundation/lifecycle/vector run: **112 passed**, no failures or skips, including all **36** cases loaded directly from `specs/TEST_VECTORS.json`.
- Focused rerun after physical cache-key preservation and display renaming: **54 passed**, including **11** transport tests; overlapping tests are not additional unique coverage. These two runs cover **123 distinct Android Node tests**.
- Shared native-source/mobile-DAV/portable-connector fixtures: **98 passed**. Windows/Android/second-Windows/restart interoperability: **2 passed** after the single sandbox atomic-rename failure was rerun with required approval. Fixtures only; no live account writes.
- `pnpm --filter @nextspace/android typecheck`: **passed**, `vue-tsc --noEmit`, no asset build.
- `powershell -NoProfile -ExecutionPolicy Bypass -File android/scripts/check-native-foundation.ps1`: actual Java bridge/activity/test source compilation **passed** with provisioned JDK 21, SDK 36 and pinned cached dependencies; **6 JVM policy tests passed**. This direct compile does not verify resource/manifest/APK packaging.

The final focused review verified semantic cache fallback survives a subsequent failed write, local timestamps/identifiers are injectable, cached themes are normalized/restored per account, and the established physical cache key is retained. Account barriers, auth recovery, private/native versus public representations, partial failures, first-sync zero writes, durable local baselines/revisions, merge/conflict/restart preservation, 1,200 ms cloud-only debounce and local-only preferences have fixture coverage.

**Deferred by owner policy:** full Vite/UI/Gradle app/APK builds, packaging and emulator runs. No newly built APK is claimed. Physical Files-app SSO, real provider conditional writes, phone/tablet lifecycle/accessibility and actual cross-device synchronization remain unverified. Phase 2/3 Android rows remain unchecked. Provider-normalized HTTP successes and in-flight cancellation limits remain explicit contract limitations; no unresolved Phase 1 specification decision is concealed.

### Web — on hold

Nextcloud-installed application; no UI/server implementation, build or device claims. The owner explicitly authorized a test-only local harness reading TEST_VECTORS.json; a passing harness does not mark Web app functionality implemented.

### Cross-client fast conformance and reference-host safety — 2026-11-11

The orchestrator independently ran `node --test win/tests/spec-vectors.test.mjs android/tests/spec-vectors.test.mjs web/tests/spec-vectors.test.mjs`: **109 passed, zero failed/cancelled/skipped, 226.1748 ms test duration**. This is the same 36 fixed JSON cases executed through each client's local harness, plus one harness-validation test. Expectations are loaded from `TEST_VECTORS.json`; the shared test adapter calls production pure functions. This establishes those core examples, not complete UI/transport/device parity.

Additional focused checks: root no-emit typecheck passed; 41 reference-host account/scheduling/background/page/link-migration tests passed; three package-boundary tests passed after path relocation; six shared theme-cache tests passed; twelve Windows profile/auth-restore tests passed after NextGlance branding. Windows explicitly retains its original account/session data directory despite the visible-name change. Fixture filesystem restrictions required approved reruns where recorded; no live account was used.

All client instruction files enforce the Humble View Pattern and NO FULL BUILDS policy. No full UI/app build, new APK/installer, emulator launch or publication was performed. Existing release artifacts remain historical and are not outputs of this milestone.

### Android authorization and reference presentation follow-up — 2026-11-11

Owner review explicitly superseded the foundation-screen-only and Files-SSO-only restrictions. BEHAVIOR_SPEC 8.4 and agent instructions were updated before implementation. The Android entry now mounts the same shared planner as Windows, with host capability gates, native Files account selection and independent server-browser authorization. Phone Overview dates have a minimum readable width and synchronized horizontal scrolling across timeline, all-day items and timed calendar. Details use the full phone width; tablet retains the aligned split layout. No sample records are inserted into real accounts; screenshot fixtures are isolated tests.

- Independent orchestrator run: `node --test --test-reporter=spec android/tests/controller-login.test.mjs android/tests/controller.test.mjs android/tests/controller-metadata.test.mjs android/tests/browser-host.test.mjs android/tests/preview-bridge.test.mjs android/tests/transport.test.mjs` — **74 passed**, zero failed/cancelled/skipped. Includes pending/single-use/expired/cancelled authorization, canonical account/cache retention, session restart, metadata barriers, origin/header/write bounds and host-only secrets.
- Native agent: `powershell -NoProfile -ExecutionPolicy Bypass -File android/scripts/check-native-foundation.ps1` — actual native sources compiled; **18 JVM tests passed** (request policy, pure authorization state machine and failed selection persistence). No resource/APK build.
- Independent shared regression run: the three client vector consumers plus `tests/package-boundaries.test.mjs` — **112 passed**, zero failed/cancelled/skipped. Existing 36 language-neutral vectors unchanged because record/planner rules did not change.
- UI browser verification: `node android/tests/shared-planner-ui.mjs` — real disconnected surfaces at phone/tablet/wide sizes and isolated sign-in, five-view, detail, host-subscription, native Files option, account-separated browser cache and aligned phone scrolling checks. Unsupported Deck-to-Deck dragging is rejected during preview/drop; supported Task-to-Deck metadata linking remains available. Screenshots under `artifacts/android-reference/`; fixture screenshots are not user account data.
- Final Android and root `vue-tsc --noEmit` checks both passed. Focused browser-host, Deck dependency and background-state regression run: **19 passed** (overlaps the 74-test run above; not 19 additional unique cases). Browser automation needed an approved rerun outside the sandbox to start Edge; no UI asset build ran.
- Final read-only review confirmed the pair-aware dependency gate applies to both Overview and standalone Timeline and found no further high-confidence authentication/cache issue.
- Anonymous live-server handshake through the actual preview host: begin authorization on a private test server (address omitted), verify login origin, poll pending, cancel with no account selected — **passed** after the network-restricted attempt was rerun with approval. No credentials obtained, account login, source edits or planner writes occurred.

The preview bridge is a local development helper, excluded from production configuration. Its credentials/poll tokens are memory-only; browser storage holds validated nonsecret account identity and account-qualified cached data. Native direct credentials use Android Keystore-backed encryption; device verification of that storage and return lifecycle remains pending. Native source creation/editing/dependency/attachment writes remain unavailable on this host. These acceptance checks do not mark all Phase 2/3 rows complete. No full build, APK, installer, emulator run or publication was performed.

### Android calendar transport and refresh feedback correction — 2026-11-11

The owner reported Tasks/Calendar hitting the bounded fallback's 250-file safety limit. An isolated signed-in preview read reproduced the failure before this correction; Notes, Deck and Collectives loaded. The controller had applied the Files SSO fallback to every transport, including direct browser authorization. BEHAVIOR_SPEC 8.5 now makes the capability distinction explicit. Direct native/browser authorization advertises REPORT and uses the reference reader's server-side queries; Files SSO retains its honest bounded fallback. Unknown capabilities never grant REPORT. Same-account transport changes preserve the private cache locator, metadata store, baseline, checkpoint and pending changes.

- Android/shared protocol agent: `node --test --test-reporter=spec tests/dav-query-policy.test.mjs android/tests/controller-dav.test.mjs android/tests/controller-metadata.test.mjs android/tests/transport.test.mjs android/tests/preview-bridge.test.mjs android/tests/controller-login.test.mjs android/tests/controller.test.mjs android/tests/browser-host.test.mjs` — **85 passed**, zero failures/skips. The actual preview-host/controller/shared-reader fixture with 300 historical files performs two REPORTs and zero individual file GETs; its SSO counterpart still stops at the documented cap and reports partial results. No live source or planner writes.
- Native agent: `powershell -NoProfile -ExecutionPolicy Bypass -File android/scripts/check-native-foundation.ps1` — actual native sources compiled; **24 JVM tests passed**, including six added capability/query-policy cases. No APK/resource build or device claim.
- Orchestrator: `node --test --test-reporter=spec tests/source-refresh.test.mjs win/tests/spec-vectors.test.mjs android/tests/spec-vectors.test.mjs web/tests/spec-vectors.test.mjs` — **147 passed**, zero failures/cancellations/skips: 46 shared JSON cases through each client's consumer, one harness-validation case and eight source-feedback/eligibility cases. The Web consumer remains test-only.
- Shared presentation agent: eight source-feedback tests plus eleven existing background/draft regressions — **19 passed** (overlaps the run above). Root and Android no-emit type checks both passed. `node android/tests/shared-planner-ui.mjs --refresh-only` passed isolated browser scenarios for authorized cached/cold startup, failed/partial sources, reconnect/recovery/offline guards and unsupported Notes editing. The approved browser run took 6.23 seconds; no live-account requests or asset build. Cold/partial/empty phone screenshots under `artifacts/android-reference/` were inspected by the agent; the orchestrator also inspected partial/empty results.
- Independent read-only cross-layer review found no high-confidence regression in production query acceptance, native/preview boundaries, same-account method switching or pending metadata preservation.

Authorized restored accounts now start background refresh despite an initially unverified source snapshot. Empty failures show a retry panel; available-source counts determine partial warnings; no cache is claimed when no records are present. Authorization, source freshness and actual network-offline states are presented separately. Notes remains read-only because native source mutation support has not yet been implemented on Android; this fix does not expand that capability.

The final live check found the running preview without an active authorization. The owner must sign in again before post-fix live-source success can be confirmed. The 300-history-file regression is fixture evidence, not a claim that the owner's corrected signed-in refresh or a physical Android device was tested. No full build, APK, installer, emulator, publication or account-data reset was performed.

### Android Notes, dates and linked bookings — 2026-11-11

The owner authorized native editing for the previously disabled Notes, date and scheduling controls. BEHAVIOR_SPEC 8.6 and root/Android agent instructions were updated before implementation. The Android controller now implements native Notes create/read/update, assigned Files tag read/save, native task/card/event date updates and durable create-and-link bookings. Shared UI uses per-operation host/runtime/API checks; unknown or revoked native-edit capability does not enable writes. Other unfinished native operations remain disabled.

The shared Notes interface now provides formatted/source Markdown editing, read-mode checklist saves, assigned/contextual tags with inline creation, safe native category data, the expanded editor and protected Back navigation. Dates use the existing contextual mini timeline; booking uses the existing week calendar and source-aware destination/conflict rules. No Android-only replacement editor was introduced. Note titles in the shared expanded editor/picker now respect the specified 500-character limit.

Native edits adopt their acknowledged result without refreshing every source. Separate record and tag-metadata clocks preserve acknowledged changes while allowing a newer note body/category/version to arrive during tag reads. Identical assigned-tag reads do not rewrite source cache or organization. Scheduling keeps its own account-local journal, persists intent before creating the native event, and preserves request fingerprints across identity aliases. Lost responses, failed custom links, restart, changed-payload retries and deletion of a known-created event cannot silently create a second booking. Confirmed mutation authorization revocation clears cached source data and requires reconnection.

Evidence (overlapping runs are not additive unique-test counts):

- Service agent: `node --test --test-reporter=spec android/tests/native-edit-services.test.mjs android/tests/controller.test.mjs android/tests/controller-login.test.mjs android/tests/controller-metadata.test.mjs android/tests/controller-dav.test.mjs android/tests/foundation.test.mjs` — **73 passed**. A final targeted native-edit service run after adding concrete HTTP 401/revocation coverage passed **20/20**. The orchestrator independently ran the earlier **19/19** version and reviewed the final auth-cleanup change/test. Fixtures exercise the actual controller → transport → preview host → shared Nextcloud client with a fake server and metadata port; they do not merely assert UI payloads.
- Transport agent: scoped native-write/transport/preview/DAV checks **41 passed**; actual native source compilation and **29 JVM tests passed** using `powershell -NoProfile -ExecutionPolicy Bypass -File android/scripts/check-native-foundation.ps1`. An independent read-only cross-layer review found no additional high-confidence issue.
- Orchestrator: `node --test --test-reporter=spec android/tests/source-write-policy.test.mjs tests/package-boundaries.test.mjs` — **10 passed**. Shared-vector consumers plus `tests/native-operations.test.mjs` — **166 passed**: 54 JSON cases through three consumers, one harness validation and three capability-helper tests. Existing reference Notes-save/native-tags/date-editor/calendar-scheduler regressions — **38 passed**.
- UI agent: `node android/tests/native-edit-ui.mjs` — passed full phone (384 px) and tablet (900 px) linked-note/tag/checklist/editor/Back/date/scheduling/create-note flows plus six permission/runtime/offline scenarios, including dynamic capability revocation. `node android/tests/shared-planner-ui.mjs --refresh-only` — passed in 6.71 seconds. Both use isolated fixtures and no live-account requests. Screenshots `fixture-{note,date,schedule}-editor-{384,900}.png` under `artifacts/android-reference/` were inspected; the orchestrator independently inspected phone/tablet notes, phone dates and tablet scheduling.
- Final `pnpm typecheck` and `pnpm --filter @nextspace/android typecheck` both passed (no emit, no asset build).

P2-11/P2-13 are checked at the fast-test/isolated-browser/native-compile evidence level. Broader rows covering status editing, ordinary descriptions, Deck attachment mutations, other sources' tag editing and general creation remain unchecked. No full UI/APK/installer build, emulator, publication or real-account mutation was performed. Physical Android keyboard/touch/lifecycle and real Notes/Files/Deck/CalDAV writes remain separate device acceptance. Restart the development preview and sign in again to load the new host capabilities if using an existing preview process.

### Android reconnection and Files-first authorization correction — 2026-11-11

BEHAVIOR_SPEC 8.7 was recorded before implementation. A saved unauthorized mobile/preview startup now opens the connection dialog with the saved server; Reconnect opens that dialog rather than looping through refresh. Native Android presents Continue with Nextcloud Files first and keeps browser sign-in as an alternative. The preview uses browser sign-in. No external authorization is launched automatically, dismissed prompts stay closed during background updates, and runtime authorization loss leaves editors/drafts intact. Existing failed-edit/account-change safeguards remain; reconnection does not bypass or silently discard pending work.

The controller distinguishes preview session expiry/missing authorization from confirmed server authorization revocation. Expiry preserves caches, pending planner metadata and retry content, immediately gates writes, and invalidates late state adoption. Actual HTTP 401 is observed before source readers can turn it into ordinary partial-source status. Native picker cancellation preserves the previous account without refreshing or claiming success. Same-account reauthorization remains valid even if subsequent sources cannot all refresh.

Evidence (overlapping runs are not additive unique-test counts):

- Service agent: `node --test --test-reporter=spec android/tests/controller-login.test.mjs android/tests/browser-host.test.mjs android/tests/native-edit-services.test.mjs android/tests/controller-metadata.test.mjs` — **64 passed**. Existing controller and DAV regression files — **22 passed**. Android no-emit typecheck passed.
- Orchestrator independently reran the controller-login/browser-host files — **23 passed**; targeted actual-reader/session-expiry/HTTP-401/interrupted-note/metadata cases in native-edit-services — **6 passed**. These include the real shared client through fixture transport, not just mocked UI success.
- Shared `TEST_VECTORS.json` now contains **63 cases**, including nine fixed authorization-entry/confirmation cases. `node --test --test-reporter=dot win/tests/spec-vectors.test.mjs android/tests/spec-vectors.test.mjs web/tests/spec-vectors.test.mjs` passed **190 tests** (three consumers plus harness validation). The production auth-entry helper's four targeted unit tests also passed.
- `node android/tests/reconnect-ui.mjs` — **passed**, six isolated browser contexts covering native phone/tablet Files-first entry, preview sign-in, cancellation/unavailable/disconnected replies, partial-source authorization, startup/dismissal, saved retry versus Reconnect, and runtime draft preservation. Screenshots `fixture-native-reconnect-{384,900}.png` and `fixture-preview-reconnect-384.png` under `artifacts/android-reference/`. The orchestrator inspected phone/tablet layout; the UI agent inspected the final corrected source-status fixture.
- Final orchestrator `pnpm typecheck` passed (`vue-tsc --noEmit`). Independent read-only native wiring and final cross-layer review found no remaining high-confidence issue.

No full build, APK, emulator, live-account mutation or publication. Actual Files-app consent/lifecycle and native phone/tablet acceptance remain device checks. Reload the existing preview tab to receive the repaired sign-in entry; no cache reset or credential copying is required.

### Explicitly authorized playable-build milestone — 2026-11-11

The owner then requested full Windows and Android builds. This authorizes this milestone's packaging; the fast-verification policy remains unchanged for later ordinary iterations. Both artifacts were produced at **0.6.0**, with existing application/account/cloud identifiers preserved. See [build report and checksums](../docs/RELEASES.md#earlier-milestones).

- Windows: `release/NextGlance-0.6.0-Windows.exe`, **101,112,460 bytes**. Frontend/type checks and Electron portable packaging passed; ASAR runtime dependencies/current assets inspected. Packaged desktop smoke passed with isolated metadata persistence/restart, followed by actual portable-wrapper startup/navigation/sandbox smoke with exit code 0. The wrapper test was added at `win/tests/portable-smoke.mjs`; no app source/configuration repairs were needed.
- Android: `android/release/NextGlance-0.6.0-Android-debug.apk`, **11,348,176 bytes**. Production frontend, Capacitor sync, `:app:assembleDebug` and `:app:testDebugUnitTest` completed; **29 native JVM tests passed**. Debug APK v2 signature, `com.nextspace.app`, version 0.6.0/code 2, label NextGlance, min API 24/target 36 and seven bundled asset hashes verified. No development-server URL or preview Node host is packaged; no source/configuration repair was needed.
- The orchestrator independently verified both artifact hashes. Build dependency network access and Gradle's daemon connection required approved sandbox escalation. The nonblocking bundle-size/tooling/resource warnings are recorded in the build report.

These builds supersede historical statements that no current APK/executable exists; they do not mark unfinished features or physical-device/live-server acceptance complete. No emulator, physical installation, owner-profile mutation, version bump, publication or Web-client implementation occurred.

## Android startup/sync and compact timeline context — 2026-11-12

SYNC-04/PRESENT-14 specified before implementation. Final Android 0.6.3/code5 APK authorized; no Windows packaging, Web stays on hold.

- [x] Cache-first first paint independent of full hydration/authorization; bounded provider/auth/planner work with accurate independent completion/error states. Implemented; injected-clock/queue/cache tests, not phone timing evidence.
- [x] Planner data has a peer source-status row with folder, last success and actionable status/error. Independent successful planner passes remain distinguishable from native-source failures; restart cannot restore a live verification proof.
- [x] All-day touch pan/pinch and visible-cutoff labels implemented in both calendar surfaces. Actual input-adapter and component tests pass; physical gesture acceptance remains below.
- [x] Local left-list collapse, bar titles and filtered collapsed-group schedule previews preserve aligned dates and stable order in pure/component tests.
- [x] Targeted pure/vector/component/native tests and no-emit checks: 521 shared checks including 169 vectors through three client consumers; 274 Android host checks (overlapping vectors); 139 protocol/projection/native-edit tests; 57 native JVM tests. Root, Windows and Android no-emit checks pass. These overlapping totals are not a unique-test sum.
- [x] Android 0.6.3/code5 packaged and independently verified after source freeze. Build helper succeeded (154 Gradle tasks, 30 executed), 57 JVM tests reran with zero failures. Manifest, unchanged signature and all eight frontend asset hashes verified. See [artifact, checksum and limits](../docs/RELEASES.md#earlier-milestones).
- [ ] Physical phone/tablet cold startup, Files SSO, incremental large-calendar sync and gestures verified by device testing (separate from builds).


## Android diagnostics, Space organization and compact calendar — 2026-11-12

DIAG-01/SYNC-05/ORG-05/PRESENT-15 specified before implementation. Android0.6.4/code6 final packaging authorized.

- [x] Opt-in bounded sanitized diagnostic recording, shared controls, native copy/document export and UI/network/cache instrumentation implemented. Recorder privacy/session and actual control/fallback tests pass; native export on a phone remains separate below.
- [x] Large-source cache/retry work improved; independently completed sources survive another source timing out. The 4,962-resource fixture uses 159 batched cache reads and zero unchanged downloads; this measures bridge-call reduction, not phone latency.
- [x] Per-Space status map inheritance/override and unified status filtering in every layout, with synced maps and local filters. Core/editor/Board rendering, merge/folder and preference checks pass.
- [x] Tag-based Space project/group membership, source constraints, deterministic placement and editor match feedback. Candidate tags include all loaded native sources while membership stays source-constrained.
- [x] Visible-day all-day sizing/resizing, denser date headers and themed accessible phone page dropdown. Pure geometry, real input adapters and rendered-component fixtures pass; Android Back is wired into the shared modal priority.
- [x] Root/Android no-emit checks pass; all 183 vectors pass through three consumers. The final Android diagnostics/cache/DAV/controller/native-edit/vector subset passes 355 tests; native compile and 22 targeted JVM checks pass. Independent review reran 100 host and 53 protocol/cache/projection tests. Eight two-slot cache regressions cover partial revocation followed by timeout/background. Counts overlap and are not a unique-test sum.
- [x] Android0.6.4/code6 built after source freeze: 154 Gradle tasks, 25 executed; 63 JVM tests reran with zero failures. APK hash, manifest, unchanged signature and all eight frontend assets independently verified. See [build evidence and compatibility](../docs/RELEASES.md#earlier-milestones). Installed Windows0.6.2 safely rejects the new organization fields until updated; no Windows package was produced.
- [ ] Physical-device diagnostic export, long calendar sync and touch/performance acceptance (requires device evidence).

## Diagnostic-led sync and rendering repair — 2026-11-13

SYNC-06/DIAG-02/PRESENT-16 specified before implementation. Fast checks only; no new package/version requested.

- [x] Native cache maintenance cannot cancel sibling source reads; real account/mutation invalidation remains protected. Native compilation and 22 targeted JVM checks passed, including the runtime entry used by the bridge; orchestrator independently reran the four epoch/cache cases.
- [x] Source pass terminal diagnostics and complete cache-persistence timing; less redundant serialization with unchanged recovery behavior. Source/controller/auth tests cover exact-once cancellation, reconnect and late completions. Independent cache/DAV/startup run: 60 tests passed. Fresh-disk semantic checks, cancelled-write cleanup and raw-document fidelity remain tested.
- [x] Bounded calendar event rendering, cached date/tag projections and vertical-scroll geometry reuse. Calendar/layout/gesture/scheduling subset: 53 tests passed. Independent render/layout/touch subset: 14 passed. A 2,210-item fixture mounts 8 of 2,000 all-day controls and 90 of 210 timed controls while preserving full geometry; focused/editing controls survive window changes.
- [x] Immediate inspector shell, cancellable deferred auxiliary work and lazy closed organization content. Actual compiled setup/lifecycle fixtures verify obsolete selection/account responses, no-op tag updates, disposal and interrupted resource loading. Independent inspector/presentation/diagnostic subset: 9 tests passed.
- [x] Wallpaper-only glass treatment and safe compact landscape spacing implemented. Six imported CSS files parsed and rules independently reviewed; no active live backdrop blur remains. Landscape appearance and safe-area behavior on a physical phone remain unverified below.
- [x] Root, Windows and Android no-emit checks passed. All 189 shared vector cases pass through all three client harnesses. Cache and UI code independently reviewed; fixture measurements summarized in this ledger. Test subsets overlap and are not a unique-test sum. Existing Android0.6.4 APK SHA-256 is unchanged; no full build/version increment this round.
- [ ] Physical phone sync completion, thermal/battery and interaction acceptance on updated app (pending later build/device test).

### Android 0.6.5 packaging — 2026-11-13

Owner explicitly requested the final APK after the source fixes above.

- [x] Android incremented once to 0.6.5/versionCode7; application/signing/storage identities preserved.
- [x] Final frontend/native package succeeded: 154 Gradle tasks, 30 executed; all 67 JVM tests reran with zero failures/errors/skips. Manifest, unchanged signature, eight bundled asset hashes, no development server and APK checksum independently verified. See [build evidence](../docs/RELEASES.md#earlier-milestones).
- [ ] Physical-device sync completion, thermal behavior and gestures verified (not established by packaging).

## Tablet-led execution and incremental-sync redesign — 2026-11-13

SYNC-07/SYNC-08/DIAG-03/PRESENT-17 specified before implementation. Final Android0.6.6/code8 is authorized after source freeze; no Windows package or Web implementation.

- [x] Android controller/parsing/cache work isolated from presentation; bounded allowlisted platform RPC, account/sequence guards, explicit crash recovery and no main-thread fallback. Issued journal writes survive worker replacement; uncertain edits are never replayed automatically.
- [x] Cache restoration starts before full interface imports; launch checkpoint appears independently of private hydration/authorization, with native writes still gated. Actual worker tests cover background entry during blocked cold hydration with zero authorization calls.
- [x] Durable verified DAV checkpoints and missing-resource-first resumption avoid repeated complete scans/projection. Fresh permission/token checks and native write invalidation remain mandatory. Actual discovery XML, parser spies and host-recreation fixtures verify reuse.
- [x] Native batch cache guards/conversions reduced without weakening revocation, corruption, account isolation or byte bounds. Native compilation and 28 targeted JVM checks pass.
- [x] Latest-only supplied-snapshot adoption, bounded Board rendering and lazy editor loading retain drafts, selection, linking, ordering and gestures. Native acknowledgement baselines prevent stale remote adoption and avoid incorrectly protecting already-saved content as a draft.
- [x] Real worker-thread, cache/checkpoint, controller/native edit, UI adoption/window, shared-vector and no-emit tests pass; fixture measurements recorded separately from device results. See evidence below.
- [x] Final Android0.6.6/code8 APK built and independently verified: 154 Gradle tasks, 31 executed; all 69 native JVM tests reran with zero failures/errors/skips. Manifest, unchanged certificate, all 39 frontend asset hashes, dedicated worker, no development-server URL and APK checksum verified. The generated worker also booted in a Node Worker fixture. See [build evidence](../docs/RELEASES.md#earlier-milestones).
- [ ] Physical tablet/phone cold-start, large-calendar sync completion, interaction/temperature and repeated reopen acceptance.

Fast evidence before packaging (overlapping runs, not a unique-test total):

- Android owner: 277 Node tests across worker/cache/DAV/native edits/browser host/vectors; 28 targeted native JVM tests and Java compile; Android no-emit check. The worker file contains 11 tests against the actual worker runtime/controller, not a second implementation.
- Shared UI owner: 58 targeted queue/App/Board/lazy-editor/inspector/diagnostic/editing tests; root no-emit check.
- Orchestrator: all 206 shared vectors through all three client consumers plus six recorder tests (625 tests including harness validation); 75 DAV/cache/projection cases; 43 startup/DAV/actual-App cases; 11 final worker cases; seven UI/Board/diagnostic cases. Root no-emit passed independently.
- Independent read-only integration review: worker/account/publication/crash recovery and 34 focused controller regressions; no remaining concrete blocker.
- Worker fixture restores 7,000 records / 9.7 MB while the presentation heartbeat continues. A 1,000-resource unchanged collection performs zero resource body reads and zero repeated calendar parsing after fresh discovery. A 2,000-card Board mounts seven complete stacks; 100 supplied state notifications produce one adoption without extra state fetches. These are desktop fixtures, not physical-device performance measurements. See [performance notes](../docs/RELEASES.md#earlier-milestones).

## 0.6.6 device follow-up: completion, booking touch and sync tails — 2026-11-13

EDIT-09/SYNC-09 specified before implementation. Fast verification only; no new APK requested this iteration.

- [x] Android native task/Deck completion/reopen, exact native semantics and operation-specific UI gates; stale/read-only/account/retry guards tested.
- [x] Scheduling preview touch body/start/end manipulation, early swipe scroll and cancellation without writes; mouse/keyboard parity retained. Actual component fixtures cover cancellation, immutable submitted payloads, stale-source draft editing and DST gap rejection.
- [x] Repeated large planner document reads and redundant source-cache persistence reduced with fresh validators and durable edit/journal recovery intact. Regressions include damaged archive/overlay recovery, both-generation retirement, missing archive followed by newer server data, and freshness-only restart.
- [x] Planner diagnostics and indicators reflect returned error/conflict/offline/pending outcomes accurately; provider failures preserve cache and do not replay uncertain edits. Individual native deadlines cancel only owned request resources.
- [x] Targeted protocol, native/controller, actual input-adapter, shared-vector and no-emit checks pass; evidence recorded without claiming physical acceptance.
- [ ] Physical phone/tablet scheduling duration, completion controls, preview touch and sync stability verified on a later packaged build.

Fresh evidence (overlapping runs, not a unique-test total): orchestrator reran 207 Android controller/cache/native-edit/worker/startup tests, 194 shared protocol and metadata tests, and 671 shared-vector/preview/actual-touch tests. All 219 language-neutral vectors ran through Windows, Android and the reserved Web test harness. Actual App/completion/touch adapter regression set passed 19 tests before the additional DST regressions. Root and Android no-emit checks passed after changes. Targeted Java compilation and 13 local JVM cancellation/deadline tests passed with zero failures/errors/skips. No APK/assets/installer build or version change occurred.

Independent review found and closed a DST preview interval bug and two acknowledged-edit recovery bugs. Final frozen Android edit/recovery subset independently reran 44/44 tests. Synthetic I/O fixture: a single edit in a 7,000-record / 9,243,967-byte archive wrote a 1,589-byte overlay without archive reads. Warm unchanged planner fixture: zero document GETs and five PROPFINDs. These establish reduced work, not device saving latency or the cause of the reported external Files crash.

## Android 0.6.7 package — 2026-11-13

The owner explicitly requested the APK after the EDIT-09/SYNC-09 fast checks and source freeze. RELEASE-07 permits the final Android asset/native package, version 0.6.7/code9; previous packages and identities remain intact.

- [x] Final asset build, native sync, APK assembly and local JVM tests completed. Gradle: 154 tasks, 30 executed; all 73 JVM tests freshly passed with zero failures/errors/skips.
- [x] APK version/signature/checksum and all 39 fresh frontend asset hashes independently verified; prior 0.6.6 APK checksum unchanged. See [0.6.7 build evidence](../docs/RELEASES.md#earlier-milestones).
- [ ] Physical phone/tablet completion, booking touch, save latency and repeated-sync acceptance.
## 0.6.7 follow-up: native attachments, deletion and cache transfer — 2026-11-13

EDIT-10/SYNC-10 specified before implementation. RELEASE-08 authorizes final Android 0.6.8/code10 and Windows 0.6.3 after fast checks.

- [x] Recoverable sync failures use accessible cloud indicator; actionable recovery/conflict/save failures remain prominent; details/retry remain available while syncing. Production-helper vectors and actual App setup fixtures pass.
- [x] Android Notes/Files attachment selection, immutable note lookup, native share/readback, detach and explicit bounded upload support both authorization transports with exact operation gates. Protocol/controller/bridge fixtures and native compile pass; physical Files picker/provider acceptance remains below.
- [x] Confirmed ordinary calendar event deletion in Windows and Android, conditional writes, complex-event rejection, safe cache removal and stale-refresh resistance. Recovery fixtures include deleted events with both source archives unreadable and an older launch checkpoint.
- [x] Bounded native cache transfer preserves slot validation/account/cancellation/recovery rules without multi-megabyte presentation bridge strings. Actual worker, chunk adapter and native cache tests cover stale worker ownership, staged-write cleanup, stable read generations and atomic replacement.
- [x] Settings/selector idle work reduced; targeted production-helper, protocol, controller/native and no-emit checks recorded. Refresh-only connection changes do not rebuild planner selectors; stopped diagnostics has no polling clock and closed calendar-color sections do not mount their controls.
- [x] Both final packages independently verified with previous artifacts preserved: Android 0.6.8/code10, 80 freshly passing JVM tests, all 38 frontend asset hashes, manifest/signature/checksum; Windows 0.6.3, eight packaged smoke checks, all 150 packaged-file comparisons and version/checksum. See [build evidence](../docs/RELEASES.md#earlier-milestones).
- [ ] Physical phone/tablet attachments/deletion, sync responsiveness, warm/cold latency and thermal acceptance.

Fresh fast evidence (overlapping runs, not a unique-test total): all 246 shared vectors run through Windows, Android and the reserved Web test harness; 56 targeted protocol/Windows deletion/native-operation tests; 20 targeted actual-App/after-paint/diagnostic/publication tests; 142 Android cache/edit/worker/startup tests; final 28 preview-bridge/source-policy tests. Root and Android no-emit checks pass. Android Java compile plus 25 targeted JVM tests pass: NativeCacheFile (4), NativeMultipart (2), NextcloudSsoPolicy (19). No live-account writes, emulator, or physical-device performance measurements were performed.

## Space controls, per-page filters and event details — 2026-11-13

ORG-06/FILTER-02/EDIT-11/EDIT-12 specified before implementation; fast checks only.

- [x] Delete Space directly from its navigation menu, protected drafts, confirmation and safe synced organization removal.
- [x] Dependency choices limited to the current owning Space's sources, with complete-graph validation and submit-time recheck.
- [x] Per-page/account/scope filter persistence, bounded v1 migration and Android marker round-trip, without cloud leakage.
- [x] Board retains done Deck cards and directly linked completed tasks while hiding unrelated completed tasks; explicit filters and other layouts retain their rules.
- [x] Event deletion accepts unchanged REPORT/GET line-ending/folding differences and rejects real content/ETag changes.
- [x] Editable event title/location/description/reminders, linked-work defaults and durable scheduling retry payload parity. Android supports linked scheduling and editing ordinary events; its separate generic New event operation remains capability-gated.
- [x] Updated shared vectors and targeted client/protocol/UI tests; no-emit verification.
- [ ] Physical-device and live-server acceptance (not claimed by fixture tests).

Fresh orchestrator verification: 1,010 protocol/Windows/shared-vector checks passed (283 vectors on each client harness, including the reserved Web harness), 162 Android service/cache/worker/startup checks passed, and 45 core/actual-component/setup checks passed. Root and Android no-emit checks both passed. Actual input-adapter tests cover filter switching/reset, retained inspector drafts, stale dependency selection, event edit failure/success, native reminder preservation and frozen booking retries. Protocol tests reproduce REPORT LF versus GET CRLF using the same strong ETag; unsupported alarms and legacy pending-request digests remain preserved. No live-account writes, visual/device acceptance, APK, installer or version increment occurred. The previously packaged Windows 0.6.3 and Android 0.6.8 artifacts do not contain these development changes.

## Windows 0.6.4 and Android 0.6.9 packages — 2026-11-13

RELEASE-09 records the owner's explicit request for both final apps after the fixes above.

- [x] Windows portable 0.6.4, version check, 162 packaged-file comparisons and eight isolated smoke checks passed.
- [x] Android APK 0.6.9/code11, unchanged signing certificate, 44 packaged assets and 80 freshly rerun local JVM tests verified.
- [x] Independent artifact hashes and preserved previous packages documented in [build evidence](../docs/RELEASES.md#earlier-milestones).
- [ ] Physical-device/live-server acceptance (separate from packaging).

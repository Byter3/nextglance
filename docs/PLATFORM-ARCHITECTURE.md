# Architecture

Windows, Android and the installed Nextcloud Web app share a Vue interface, portable planner rules and native Nextcloud protocol. Their hosts provide different storage, authorization and lifecycle guarantees.

| Directory | Responsibility |
| --- | --- |
| `specs/` | Authoritative behavior, parity ledger and language-neutral test vectors |
| `win/` | Electron host, encrypted credentials, desktop persistence and `release/` output |
| `android/` | Capacitor host, Nextcloud Files SSO/browser authorization, Java services, data worker and `release/` output |
| `web/` | Authenticated Nextcloud PHP host, online-only browser adapter, scoped UI and manual packaging |
| `packages/contracts/` | Shared entities and `WorkspaceApi` boundary |
| `packages/core/` | Pure validation, projection, identity, organization and merge rules |
| `packages/ui/` | Shared Vue presentation; injected platform API |
| `packages/nextcloud/` | Portable native-source protocol |
| `packages/nextcloud-node/` | Node transport and durable persistence used by Windows |
| `tests/` | Protocol, component and isolated integration fixtures |

Dependencies point from clients to shared packages. Core/contracts never import UI or platform hosts. The shared UI receives a `WorkspaceApi`; it does not receive credentials or unrestricted native access. Platform adapters own network/storage effects, authorization, lifecycle and file selection. See [the behavior specification](../specs/BEHAVIOR_SPEC.md) for exact contracts and [verification](VERIFICATION.md) for checks.

## Data and synchronization

Tasks and events stay in CalDAV; cards, stacks, labels and card dependencies stay in Deck; Notes content and file tags/attachments use their native services. Custom organization and cross-app relationships use workspace schema **2**, folder protocol **1**, under `/Workspace/Nextspace/`. Native bodies and credentials are excluded from those planner files. Windows/Android caches provide account-specific acceleration and offline data. Web has memory acceleration for an open page only, without persistent private browser data or an offline write queue.

Android restores a saved view from its local index and checks for changes when the app returns to the foreground. Native reads use collection revisions, bounded transfers and a fallback for the Nextcloud Files connection. Queued local edits are included when composing the saved view. The Calendar can read adjacent saved date ranges as the user swipes during startup. The physical phone runs cover cold swipes, manual refreshes, background work and a live task create/delete. Rapid continuous swiping into older history could still outrun the saved read. Device results and fixture results are recorded separately in the [performance report](NOTES-AND-PERFORMANCE-PLAN.md).

## Code paths for the 0.6.60 handoff

| Investigating | Start here |
| --- | --- |
| An empty Calendar range after cold open | The [shared saved-range coordinator](../packages/ui/src/saved-calendar-reads.mjs) schedules reads. The [Android index adapter](../android/src/indexed-source-view.mjs) and [native SQLite store](../android/android/app/src/main/java/com/nextspace/app/NativeSourceViewStore.java) load the saved rows. |
| A slow page switch or long Board column | The shared [Board](../packages/ui/src/PlannerBoard.vue) renders the visible slice of each column. Compare phone, Windows and Web results in the [performance report](NOTES-AND-PERFORMANCE-PLAN.md). |
| Notes reads or a missing folder or tag | The [Notes page model](../packages/core/src/notes-view.mjs) projects folders and filters. The [Notes content cache](../packages/nextcloud/src/note-content-cache.mjs) reuses verified text. Native Notes owns the note and category, and Files owns its tags. |
| A Windows floating window updating unexpectedly | The [floating host](../win/electron/floating-host.mjs) publishes window content. [Change selection](../win/electron/floating-changes.mjs) identifies affected windows. [Quick note capture](../win/electron/note-capture.cjs) tracks the native create and tag steps. |
| Web session expiry or write latency | The [session controller](../web/src/session-controller.mjs) handles current-account requests and updates in-memory state. The [Web guide](../web/README.md) lists its fast checks and current operation limits. |

## Web plan review

Owner decisions are recorded in WEB-01. The [Web host](../web/README.md) uses app ID `nextglance`, namespace `OCA\Nextglance`, the current Nextcloud session and same-origin installation-qualified API calls. PHP supplies authenticated identity and app routes; the browser adapter reuses portable native protocols and conditional folder writes. No credential proxy or additional authoritative database is introduced.

The shared `sessionHost` presentation option suppresses standalone login/theme controls and document-wide theme changes. Web-only CSS scoping contains shared styles and menus within Nextcloud's app content. An expired or changed account fences requests and hides private content. Ordinary connectivity loss disables writes; already-rendered memory is explicitly stale. No service worker, offline launch or private browser persistence is provided.

Targets are Server 34.x (PHP 8.2–8.5) and 35.x (PHP 8.3–8.5), verified against their official version guards. Actual installation, middleware authentication/CSRF, native edits and source-download acceptance are pending on both majors. Optional applications and unsupported writes remain capability-gated. Atomic create-and-link booking stays disabled until a durable server recovery path exists; normal event creation and subsequent linking remain separate supported operations.

The [manual deployment guide](../web/DEPLOYMENT.md) covers local packaging, installation, updates and rollback. GitHub hosts the source and the 0.6.56 release downloads. The 0.6.60 packages are local. App Store signing and submission remain future milestones.

Project-owned code is licensed under AGPL-3.0-or-later. The manual Web package includes matching source. The source and server app are intended to be free, and store clients may be paid. Dependencies retain their own licenses. [Project license](../LICENSE) · [Third-party notices](../NOTICE.md)

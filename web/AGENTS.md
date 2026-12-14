# NextGlance Nextcloud Web client instructions

## Current authorization — WEB-01 (2026-11-14)

RELEASE-71 packages **0.7.1** with unified dependency controls, confirmed Deck edits during refresh and targeted dependency review. Keep earlier archives. Test the packaged interface against a fictional session and record live Server 34 and 35 acceptance separately.

RELEASE-70 packages the installed session client at **0.7.0**. Verify inspector navigation to Board, priorities and dependency directions with a fictional session. Keep the 0.6.65 archive and its checksum. Installation on Nextcloud Server 34 and 35 remains a separate check.

RELEASE-65 packages the installed session client at **0.6.65** with Overview priorities, the updated inspector and resizable Timeline columns. Preserve the earlier local archives and verify the included source and compiled assets. Record fixture evidence separately from testing on Nextcloud Server 34 and 35.

RELEASE-64 packages the installed session client at **0.6.64** with recurring appointment edits, Deck discussion retry, assigned-user avatars and connection reporting. Retain the previous local archives. Record fixture results separately from installation on Nextcloud Server 34 and 35.

RELEASE-62 packages the shared Markdown, Notes appearance and preview corrections at **0.6.62**. Keep the installation workflow and online source permissions intact.

RELEASE-61 targets **0.6.61/build63**. Use the shared Notes and dependency flows through the hosted online session. Record browser fixture results separately from live server acceptance. The owner requested a source push and maintainer handoff.

RELEASE-60 packages page and Board performance improvements for the session client at **0.6.60**. The GitHub handoff covers source and documentation. The versioned 0.6.60 and 0.6.59 server archives are local. For the package hash and verification status see [the release record](../docs/RELEASES.md).

RELEASE-59 packages Notes, tagged creation and shared calendar performance improvements for the session client at **0.6.59** after focused checks and source freeze. Keep the archive local.

RELEASE-56 packages the shared labeled inspector icons for the session client at **0.6.56**. Publish the release archive and matching source on GitHub after verification. Installation on a Nextcloud server remains a separate action.

RELEASE-54 packages the shared List date groups in the session client at **0.6.54** after checks and source freeze.

RELEASE-51 packages the shared pending upload indicator in the session client at **0.6.51** after verification and source freeze.

RELEASE-50 packages the session client at **0.6.50** with the shared Timeline correction after verification and source freeze.

RELEASE-49 packages the session client at **0.6.49** with the VIEW-23 Deck card Comments tab after verification and source freeze.

RELEASE-47 packages the session client at **0.6.47** with VIEW-22 and EDIT-28 after focused checks and source freeze.

RELEASE-46 packages the shared checklist interface at **0.6.46** after focused session and protocol checks.

RELEASE-45 authorizes final local 0.6.45 assets and archive after SYNC-30 checks and source freeze. Preserve the session-only client, native permissions and prior archives.

RELEASE-43 authorizes final local 0.6.43 assets and archive after VIEW-21 and SYNC-28 checks and source freeze. Preserve session-only reads, the established native permissions and prior archives.

RELEASE-42 authorizes final local 0.6.42 assets and archive after VIEW-20 and SYNC-27 shared presentation checks and source freeze. Preserve online session behavior, app identity and prior archives.

RELEASE-40 authorizes final local 0.6.40 assets and archive after EDIT-26 verification and source freeze. Preserve Nextcloud session behavior, app identity and prior archives. Keep the archive local.

RELEASE-36 authorizes final local 0.6.36 assets and archive after EDIT-23 and EDIT-24 verification and source freeze. Preserve Nextcloud session behavior, app identity and prior archives. Keep the archive local.

RELEASE-35 authorizes final local 0.6.35 assets and archive after EDIT-22 verification and source freeze. Preserve Nextcloud session behavior, app identity and prior archives. Keep the archive local.

RELEASE-34 authorizes final local 0.6.34 assets and archive after PERF-21 and PERF-22 verification and source freeze. Preserve Nextcloud session behavior, app identity and prior archives. Keep the archive local.

RELEASE-31 authorizes final local 0.6.31 assets and archive after HISTORY-03, VIEW-19 and EDIT-21 verification and source freeze. Preserve Nextcloud session behavior, app identity and prior archives.

RELEASE-30 authorizes final local 0.6.30 assets and archive after EDIT-20 and PERF-19 verification and source freeze. Preserve the Nextcloud session, app identity and prior archives. Reviewed source may be pushed to the existing repository. Package uploads and server deployment remain outside this release.

RELEASE-29 authorizes final local 0.6.29 assets and archive after BOARD-07 fast checks and source freeze. Preserve the Nextcloud session, app identity and prior archives. Reviewed source may be pushed to the existing GitHub repository. Package uploads and server deployment remain outside this release.

RELEASE-27 authorizes final local 0.6.27 assets and archive after fast checks and source freeze, followed by a privacy-reviewed source push to the existing GitHub repository. Preserve the session-only HISTORY-02 behavior and native identifiers. Server installation, binary uploads and deployment remain outside this release.

RELEASE-26 adds HISTORY-02 native identity isolation and VIEW-18 quieter weekend shades to the Nextcloud app at 0.6.26. Verify session-only history and customization saves before final packaging.

RELEASE-25 authorizes final local 0.6.25 assets/archive after HISTORY-01 fast checks and orchestrator source freeze/GO. The Web host initially reads the recent Calendar period, then fetches bounded Calendar-only windows as the displayed dates change. Retain the recent projection and at most one additional range in session memory; no private browser persistence. Preserve native edit, denial and session fences and independently load Tasks/Deck. Board completion age and weekend-day appearance are local presentation preferences, not synchronized filters. Preserve the approved BRAND-01 icon, app identity and prior artifacts; no deployment/publication. Native Deck moves use the target stack locator and verified readback; shared dependency and floating Board drag behavior applies to the embedded planner as well. RELEASE-23 at0.6.23 is historical evidence.

The Web host is enabled under WEB-01. App ID is `nextglance`, display name NextGlance, namespace `OCA\Nextglance`. Target Server 34.x and 35.x and verify each before claiming compatibility. Project-owned code is AGPL-3.0-or-later. Preserve dependency licenses.

Read WEB-01 in the behavior spec first. Use the current Nextcloud session, same-origin installation-qualified requests and request-token protections. No standalone login, credential vault or generic authenticated proxy. Online-only: no service worker, offline launch, persistent private browser cache or write outbox. In-memory incremental acceleration is allowed. Expiry/account changes fence requests and hide private state. Scope shared UI/styles to the app content region; preserve Nextcloud navigation/theme. Include a concise manual deployment/update/rollback guide. Full builds during coding remain forbidden; use targeted unit, type and PHP syntax checks.

Read root `AGENTS.md`, `specs/BEHAVIOR_SPEC.md` and `specs/FEATURE_PARITY.md` before client changes. Implement phase by phase and never invent fields, statuses, date semantics, identity, persistence, validation or conflict handling. Preserve existing technical package and wire-format identifiers.

## NO FULL BUILDS POLICY — Fast Verification

NEVER run `npm run build`, `pnpm build`, Vite/production builds or packaging during regular coding/sub-agent iterations. Full UI builds are allowed only at the end of a major milestone when the owner explicitly requests a playable build. Never trigger a full build through another script or test hook.

State machines, parsing, validation and business rules live in pure framework-independent modules with zero UI dependencies. Views render state and forward intent. Inject effects; reuse shared core. A fast local test must load `specs/TEST_VECTORS.json` and run the exact expectations against production pure logic.

The online session is coordinated by [session-controller.mjs](src/session-controller.mjs). Exercise session fencing, source reads and changes with `node --test web/tests/session-controller.test.mjs web/tests/native-session.test.mjs` from the repository root. Use the locked local no-emit checks, shared vectors and PHP syntax/targeted tests for the relevant changes. Record browser fixtures and actual Nextcloud installation/session checks separately.

Scope implementation to `/web`; shared changes require orchestrator ownership and spec-first updates. Use authenticated Nextcloud identity and native permission checks; never ask an already signed-in user for another password. Keep all user data isolated and native permissions enforced server-side.

Use shared contracts/core and portable native protocol where suitable. Implement host APIs explicitly; do not copy Electron/preload, Node account storage or Android SSO into the web client. Adapt styles to Nextcloud's host UI without overriding its global navigation. Match behavior, not host-specific gestures or framework internals.

Document actual commands and evidence. Do not invent a public URL or GitHub repository. Complete parity gates using real evidence; a browser preview is not an installable Nextcloud app. Require an explicit user request before live server installation, publication or store submission.

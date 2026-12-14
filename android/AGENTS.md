# NextGlance Android client instructions

Read `/AGENTS.md`, `/specs/BEHAVIOR_SPEC.md` and `/specs/FEATURE_PARITY.md` FIRST. These paths are repository-relative. BEHAVIOR_SPEC is the single source of truth. Follow FEATURE_PARITY phase by phase; do not invent or simplify any model, enum, validation, source ownership, date rule, state transition or sync behavior. Raise ambiguities to the orchestrator before changing the contract.

The visible product name is **NextGlance**. Preserve the existing Android application ID, native credential/account-selection keys, package imports and cloud metadata path. Renaming the label must not create a separate installed identity or reset SSO/cache data.

RELEASE-72 targets Android **0.7.2/versionCode 70**. Check ordered Calendar and task edits, locally confirmed deletion, interruption and review, widget visibility, and foreground and closed-app sync. Verify the frontend and both workers in the signed APK and compare its signer with 0.7.1. Retain earlier APKs.

RELEASE-71 packages Android **0.7.1/versionCode 69**. Check the dependency picker, ordered Deck changes, stale acknowledgements and targeted card refresh. Verify the frontend and both workers in the signed APK and compare its signer with 0.7.0. Retain earlier APKs.

RELEASE-70 packages Android **0.7.0/versionCode 68**. Check Board navigation, dependency directions and compact quadrant markers. Verify the frontend and both workers in the signed APK and compare its signer with 0.6.65. Retain earlier APKs.

RELEASE-65 packages Android **0.6.65/versionCode 67**. Check Overview priorities, the Timeline column controls and native widget markers. Verify the frontend and both workers in the signed APK and compare its signer with 0.6.64. Retain earlier APKs.

RELEASE-64 packages Android **0.6.64/versionCode 66**. Check assigned-user avatars, Deck discussion retry and recurring event edits. Verify the packaged frontend and headless worker and match the signer to the 0.6.63 APK.

RELEASE-63 targets **0.6.63/build65**. Verify closed-UI Calendar/Tasks publication independently of network completion. Match the APK and installed signing identity, preserve earlier APKs, and identify whether each device observation used a scheduled or manually dispatched job.

RELEASE-62 targets **0.6.62/build64**. Verify NOTES-03 with both a pinned note and a category widget, including bounded formatted excerpts, opaque accessibility settings and the default translucent shell. Preserve existing widget configurations and previous APKs.

RELEASE-61 targets **0.6.61/build63**. Verify the native scheduler, DAV verification and local publication separately. Record the installed version and whether the job was forced or naturally scheduled. The owner requested a source push and maintainer handoff.

RELEASE-60 packages the Android page performance changes at **0.6.60/versionCode62**. Keep the 0.6.59 APK as the comparison baseline and preserve its signing identity.

For work on saved Calendar windows, start with the shared pan request planner, Android index adapter and native SQLite query listed in the [Android sync guide](../docs/ANDROID-BACKGROUND-SYNC.md#where-to-investigate). The [measurement log](../docs/NOTES-AND-PERFORMANCE-PLAN.md) and [parity ledger](../specs/FEATURE_PARITY.md) distinguish completed phone checks from remaining tablet and scheduler checks.

RELEASE-59 packages Notes, saved schedule and background publication improvements at **0.6.59/versionCode61**. Preserve all earlier APKs and signing identity.

RELEASE-58 packages SYNC-36 as a local Android APK at **0.6.58/versionCode60**. Verify the packaged foreground worker against the tested bundle and match the signer to the previous APK.

RELEASE-56 targets **0.6.56/versionCode58**. Android uses the shared VIEW-26 inspector. Verify the icon, accessible name and reachability of each available tab on a narrow screen. Publish the verified signed APK with this release. Preserve the existing application and signing identities.

RELEASE-54 targets **0.6.54/versionCode56** for VIEW-25 and WIDGET-13. Verify configured Calendar surfaces, actionable row disclosures and Timeline connections before packaging. Preserve all prior packages and identities.

RELEASE-52 targets **0.6.52/versionCode54** for SYNC-34 and WIDGET-12. Verify the packaged indexed widget projection, Timeline grouping and background sync paths against the frozen source.

## Scope and current milestone

SYNC-36 updates the native entry trigger. On launch and each actual return from the background, check enabled source groups and planner files using their existing incremental readers. Keep periodic intervals, Manual only choices, Wi-Fi policy and access checks. Verify cold open, quick return and unchanged data with the Android startup and DAV tests.

RELEASE-51 targets Android **0.6.51/versionCode53**. Verify existing item edit readiness while Calendar refreshes and the pending upload count on the cloud button. Retain earlier APKs and the signing and account identities.

RELEASE-50 targets **0.6.50/versionCode52** for VIEW-24 and SYNC-32. Verify the Android package and bundled worker after source freeze. Preserve previous APKs, signing and application identity.

RELEASE-48 targets **0.6.48/versionCode50** for WIDGET-11 and the VIEW-22 relationship correction. Verify exact source selection, themed setup, title and chart actions and time markers using the frozen foreground, background and native presentation sources. Retain previous APKs, signing and application identity.

RELEASE-47 targets **0.6.47/versionCode49**. New checklist selections publish subtask receipts through the existing account-bound worker. Recover older queued dependency requests under their original intent. Verify the shared inspector, Timeline and native dependency confirmation using the frozen shared source and retain prior APKs and signing identity.

RELEASE-46 targets **0.6.46/versionCode48**. Verify direct-account checklist replay after process exit and scoped startup after restart. Compare the packaged worker and native bridge with the frozen source and check the signer against 0.6.45.

RELEASE-45 targets Android **0.6.45/versionCode47** for SYNC-30. Verify indexed saved startup, bounded Calendar navigation, durable ordinary task creation during independent history refresh, offline/restart recovery and source revocation. Preserve the existing account, pending edits, planner settings, storage identity, signing and prior APKs. Package after focused checks and source freeze.

RELEASE-44 targets Android **0.6.44/versionCode46** for SYNC-29. Verify normal source refresh, bounded Calendar navigation, independent native edit recovery and destination-verified Calendar creation before final packaging. Preserve the application ID, signing, current account and database, saved interval choices and prior APKs.

RELEASE-42 targets Android **0.6.42/versionCode44** for VIEW-20 and SYNC-27. Verify local admission, independent sync families and shared editing before final packaging. Preserve the application ID, signing, current account and database, and prior APKs.

RELEASE-40 targets Android **0.6.40/versionCode42** with EDIT-26 tagged CalDAV creation and SYNC-26 sync and edit latency. Package only after focused checks and source freeze. Preserve existing storage, account, signing and application identities and prior APKs.

RELEASE-39 packages Android **0.6.39/versionCode41** for SYNC-25 and PRESENT-26 after focused checks and source freeze. Preserve the application ID, signing, account and SQLite data, and earlier APKs. Keep the build local and record physical-device appearance and sync checks separately.

RELEASE-38 packages Android **0.6.38/versionCode40** after focused checks, source freeze and orchestrator approval. SYNC-24 starts a fresh SQLite store and source cache with the existing authorized account. It does not import pre-local-first cache records, pending operations or preferences. Keep the account and credential store, native app ID, signing and prior APKs. SQLite stores local slots and durable edits. Nextcloud retains the existing planner JSON folder and native sources. Keep the APK local.

RELEASE-37 packages Android **0.6.37/versionCode39** after focused checks, source freeze and orchestrator approval. Verify SYNC-22 draft-first creation and bounded restore, SYNC-23 background planner metadata sync, DIAG-04 verified diagnostics export and EDIT-25 targeted conflict recovery. Preserve application, account, storage and signing identities and prior APKs. Keep the APK local.

RELEASE-36 packaged Android **0.6.36/versionCode38** with SYNC-21 startup recovery, DIAG-03 troubleshooting, EDIT-23 mobile editing and EDIT-24 creation dependencies and task tag suggestions. Retain this package and its signing identity.

RELEASE-35 packages Android **0.6.35/versionCode37** after focused checks, source freeze and orchestrator approval. Verify SYNC-20 foreground resumption and bounded diagnostics, PERF-23 stage-separated attachment creation, WIDGET-10 chart and scrollable presentations and EDIT-22 native calendar rules. Preserve application, account, storage and signing identities and prior APKs. Keep the APK local.

RELEASE-34 packages Android **0.6.34/versionCode36** after focused checks and source freeze. Verify PERF-21 attachment removal and the direct HTTPS request capacity. Preserve the existing app, account, storage and signing identities and prior APKs. Keep the APK local.

RELEASE-33 packages Android **0.6.33/versionCode35** with SYNC-19 after focused checks and source freeze. Preserve the existing app, account, storage and signing identities and prior APKs. Keep the APK local.

RELEASE-32 packages Android **0.6.32/versionCode34** with SYNC-18 after focused checks and source freeze. Preserve the existing app, account, storage and signing identities and prior APKs. Keep the APK local.

RELEASE-31 packages **0.6.31/versionCode33** after HISTORY-03, VIEW-19 and EDIT-21 verification and source freeze. Preserve existing app, account, storage and signing identities and prior APKs. Keep packages local.

RELEASE-28 at **0.6.28/versionCode30** packaged EDIT-19 exact-member Calendar revision verification. Preserve that APK and the shared Calendar fix.

RELEASE-27 at **0.6.27/versionCode29** packaged the WIDGET-09 work timelines and dependency arrows. Preserve its APK and signing identity.

RELEASE-26 at **0.6.26/versionCode28** included HISTORY-02, VIEW-18 and WIDGET-05. Project ordinary native history without expanding planner metadata. Promote identities only with actual planner customizations. Valid source data remains independently durable when planner validation or publication fails, with the planner failure reported separately. Preserve source access, acknowledged edits, account and revision fences.

RELEASE-25 at **0.6.25/versionCode27** introduced HISTORY-01. Calendar history uses the existing account-private sync-settings cache, default All history (`null`) or 0–36,500 whole past days. Foreground and headless projection consume the same saved value. Both preference slots are read-only, revision-fenced headless inputs; completed source archives record only successfully projected coverage. Preserve durable raw resources, recurrence/byte limits, pending edits, manual sync settings and account isolation.

RELEASE-24 at **0.6.24/versionCode26** is the prior Android package with WIDGET-04. Charts use uniform raster and display scaling with a common image/touch viewport. Retain the 2MiB bitmap limit, accessible item strips, transparent appearance and previous artifacts/signing identities. Physical launcher rendering remains separate acceptance.

RELEASE-23 at **0.6.23/versionCode25** is the prior package with VIEW-17. Weekend days are an installation-wide appearance mask, Sunday bit0 through Saturday bit6, default65 and valid empty0. Native private appearance preferences feed both shared UI and widget repainting; they never enter account archives or cloud metadata. Widgets shade projected civil dates behind their existing content and preserve Today, source colors and actions.

RELEASE-22 at **0.6.22/versionCode24** is the prior package with WIDGET-03 and SYNC-16. Native charts consume pure shared calendar geometry, remain bounded to 2MiB across at most four size variants, and keep accessible individual item strips for dense or legacy layouts. Transparent surfaces must not be claimed as wallpaper blur. Foreground connectivity recovery and native publication/scheduling fences remain unchanged. Include the existing Lucide notices.

SYNC-14 separates current source access from content refresh: Tasks/Calendar/Deck permission discovery must not read item bodies or mark cached content freshly synchronized. Their automatic reads follow timestamps and configured intervals; foreground access checks still run when automatic content sync is off. Retain target preflight and durable-edit gates. Warm resume may adopt a newer validated private background read generation with account, revision, acknowledged-edit and denial fences, preserving the live workspace and pending work. Native file prefixes only order candidate cache generations; full validation/fallback and strict acknowledged-history checks remain mandatory. Background token/inventory acceleration is disposable and needs exact resource revision proofs and a complete shared projection before reuse. Run the touched cache, startup, Worker, native-edit, shared-vector and native background regression checks before packaging.

Historical RELEASE-17 used 0.6.17/versionCode19 for the approved BRAND-01 icon integration. Preserve its artifact and signing identity.

Historical RELEASE-16 used 0.6.16/versionCode18 for the shared VIEW-16 Timeline sidebar/checkbox correction.

Historical RELEASE-15 used 0.6.15/versionCode17. PERF-18 keeps the native JobScheduler host and installed Files SSO. Native background checks conservatively use PROPFIND/GET plus ETag body reuse on both transports; foreground direct authorization also supports bounded sync-collection/calendar-multiget REPORT. Do not claim SSO REPORT support. On API26+ with a capable JavaScriptSandbox provider, the isolated headless bundle runs the existing shared parser/reconciliation rules and publishes guarded private read/launch generations without an Activity or WebView. API24/25 and unsupported providers retain resource downloads with an explicit projection-unavailable status. Persist known denial scope before invalidation and apply it before restoration/publication, even on unsupported providers; clear it only after a complete fresh read is durably saved. Preserve acknowledged edits, draft/organization stores, account and file-revision fences. FILTER-03 adds the separate conditional view-preferences document; it does not change workspace schema or folder protocol. Fast checks include headless-read-store, read-denials, startup-sync, cache/transport, shared vectors, and NativeReadGeneration/NativeRequestQueue JVM tests. Physical-device/provider behavior remains separate evidence.

Historical milestone RELEASE-14 targeted 0.6.14/versionCode16 after EDIT-17/BOARD-06 checks and orchestrator GO, superseding historical version references below. Deck moves use the destination stack in both native reorder path and payload; adopt the verified readback snapshot/revision without manufacturing a destination. Keep current-account readiness, genuine conflict checks and durable acknowledged edits. Run native-edit services, source-write policy, Worker and targeted NextcloudSsoPolicyTest JVM checks. Task creation preserves validated requestId/completed through Worker/native adoption; shared core/UI owns cloud-confirmed task reservations and links.

RELEASE-12 supersedes the historical release scope below: final Windows and Android packages share **0.6.12 / build 14** after source freeze and orchestrator GO. Android uses versionCode 14. EDIT-15 enables exact native dependency add/remove, stack moves, all four task statuses, native colors/tags/Deck label creation, related-resource and Collective-image reads, and metadata-only file export. Preserve per-operation capability gates, fresh native target checks and durable acknowledgements. Export validates the shared workspace schema before the user chooses a file; cancellation is not success. Run the native-edit services, source policy, export and Worker tests plus targeted native policy/export JVM tests when touching these operations. No iterative full builds, publication, emulator or personal-device writes are authorized.

Implementation is scoped to `/android`. The orchestrator owns shared packages, root configuration and global specs and may explicitly assign a shared-package owner. Never edit Windows or Web client code. Phase 1 foundations are established. The latest owner request authorizes independent browser authorization and the Windows-equivalent responsive planner presentation (BEHAVIOR_SPEC 8.4), replacing the foundation-only entry. Keep unimplemented native mutations capability-gated; do not claim all Phase 2/3 flows complete merely by mounting shared views.

The maintained entry is `src/main.ts`, which mounts shared UI. Retired private host screens, their unused session wrapper and one-off historical compile helper are no longer source candidates. Use `README.md` and `VERIFICATION.md` for current setup/checks. On a clean checkout, `pnpm --filter @nextspace/android native:prepare` regenerates ignored Capacitor Gradle/plugin configuration without a UI or APK build; do not commit generated package-store paths.

Audit existing code and retain reusable working foundations. Existing organization editors and richer views are not evidence of Phase 1 completion; keep later-phase capabilities gated rather than deleting useful work wholesale. No fake records, fake successful saves, or speculative API methods.

The latest owner request additionally authorizes native Notes editing/tags/expanded draft, contextual native date editing and create-and-link calendar scheduling (BEHAVIOR_SPEC 8.6). Complete the reference protocols and retry/concurrency states before enabling each operation. Replace blanket read-only presentation with operation-specific gates; unrelated unfinished mutations remain unavailable. Native request guards may admit the required bounded source endpoints while retaining account/origin/conditional-write safety. The no-full-build policy is unchanged.

EDIT-09 additionally enables native `setTaskCompleted` and `setCardCompleted` through the existing bounded protocol; arbitrary status changes remain separately gated. SYNC-09 keeps acknowledged one-item edits in a bounded account-specific two-slot overlay, separate from cloud planner metadata. Preserve its exact native baselines, monotonic watermark, independent archive-failure recovery and two-generation coverage before retirement. Never silently fall back past a corrupt acknowledged edit. Individual native request cancellation owns only that request's HTTP call/response pipe, not a shared provider connection. Run the source-edits, native-edit-services and targeted native cancellation regressions when changing these boundaries. These development changes do not authorize an APK build or version increment.

RELEASE-11 (0.6.11/versionCode 13) is historical evidence. The current RELEASE-12 scope above controls packaging. Preserve application/signing identities and previous APKs; no emulator or publication is authorized. Full builds remain prohibited during iterations; wait for the orchestrator's final packaging GO.

SYNC-12 separates ephemeral `nativeWriteSources` from full source freshness: verified current-account collection/board discovery can enable target-preflighted writes while resource projection continues. Never restore readiness from caches, mark an incomplete source connected, or skip per-target native permission/version checks. Clear readiness on account/authorization/revocation changes. Foreground authorization may overlap private archive restoration after reading the small Wi-Fi policy, but mutations require completed durable restoration. Compact archive fingerprints may be reused only after the selected candidate validates and hydrates; preserve acknowledged-edit watermarks and corrupt-newest fallback safety. EDIT-14 adds native Deck card creation and Markdown description updates with fresh board/stack/card checks. Run startup-sync, source-cache-fingerprint, native-edit services, source policy and shared protocol regressions for these boundaries.

EDIT-10 adds exact native Deck attachment capabilities and guarded ordinary-event deletion. Primary Files authorization resolves Notes by immutable file ID within the configured Notes folder; direct transports retain SEARCH. Upload bytes and content URIs stay native behind a single-use account-bound picker token. Cancellation preserves existing attachments. Deletion retains linked work and durably records the acknowledged removal without resurrecting it from older caches.

SYNC-10 transfers private slot bytes through `cacheFile` in at most 256-KiB raw chunks, with a 50-MiB file ceiling. JSON parsing/encoding remains in the worker. Preserve sequential offsets, stable read revisions, monotonic main-injected worker owners, native-held stages, account guards and atomic commit. Use API-24-compatible file operations (production atomic replacement uses API-21 `Os.rename`); do not remove the destination before replacement. Run chunk-cache, worker, native-edit/source-edits, request-policy and native cache/multipart regressions when touching this boundary.

The ORG-06/FILTER-02/EDIT-11/EDIT-12 development iteration used fast checks; RELEASE-09 subsequently authorizes its final package only. Page preferences use the shared local store version 2 with Android `scopePreferencesVersion:2`; absent markers mean legacy version 1. Preserve page isolation through metadata and launch checkpoints without cloud writes. Event details use the shared normalizer and exact `updateEvent` operation, including captured editor ETag. New-draft reminder defaults belong to the shared form: never inject them into old scheduling journals or change their fingerprints. Native event location/reminders and unsupported-reminder count must survive private/public caches. The DAV projection checkpoint version changes independently of cache/cloud schemas; use the shared protocol validator.

SYNC-11 validates native cache bridge numbers by integral value, regardless of JSON's Integer/Long/decimal representation. Keep existing chunk/file/owner bounds, reject nonnumeric or fractional inputs, and preserve existing cache files; this repair does not authorize a reset. Run the real `NativeCacheArgumentsTest` PluginCall/JSON regression as well as slot/chunk-cache tests.

EDIT-13 adds native task creation and task-only `updateDescription`, standalone event creation and explicit invitation operations. Preserve event participants, `eventAccess` and calendar scheduling evidence through public/private state, but never treat a launch checkpoint as current authorization. Generic invitation dragging remains read-only; explicit edit/delete/respond operations use shared eligibility and fresh native identity/permission/revision checks. Only the native CalDAV server delivers scheduling messages. Optional attendee fields in booking journals stay omitted for old requests so their fingerprints remain stable. Run native-edit services, foundation, Worker RPC and request-policy regressions for these changes. Final packaging still waits for the orchestrator's release freeze/GO.

## Existing architecture to retain and repair

The current package is `@nextspace/android`: Capacitor 8, Vue 3.5, TypeScript, Vite, Java native bridge, Gradle 8.14.3, Android Gradle Plugin 8.13, JDK 21, minimum API 24 and target API 36. This is an existing native Android host, not a request to replace it with an unrelated stack. Use the locked toolchain unless a concrete build incompatibility requires a documented change.

Reuse shared package exports for contracts, core, protocol and safe presentation primitives. Do not import the Node connector/filesystem implementation or any Windows source into the WebView. Native transport, secrets, private account storage and lifecycle handling are Android responsibilities.

SYNC-07 runs `controller.mjs`, native parsing, metadata reconciliation and private cache serialization inside the dedicated module worker (`controller.worker.ts`, `worker/runtime.mjs`). The presentation adapter owns allowlisted Capacitor/file effects and detached public-state reconstruction, not another business engine. Keep worker session/call bounds, account/sequence guards, crash retry without mutation replay and synchronous privacy-filtered diagnostics. Start restoration before importing the complete UI. SYNC-08 private DAV checkpoints are disposable acceleration metadata committed with exact source baselines; never seed them from the public launch checkpoint or publish them to cloud organization. Run `node --test android/tests/worker.test.mjs android/tests/controller-dav.test.mjs` for this boundary, in addition to touched-service regressions.


Authentication presents **Continue with Nextcloud Files** as the primary native action, using the installed Files account/consent flow. Independent Login Flow v2 browser authorization remains an accessible alternative; the browser preview uses browser sign-in as its primary option. Saved unauthorized startup must show the connection dialog; Reconnect must enter sign-in, not loop through refresh (BEHAVIOR_SPEC 8.7). Do not launch external authorization without a user action or interrupt drafts after runtime authorization loss. Do not add main-password entry. Tokens remain protected in the native host; the loopback development-preview bridge retains them only in host memory. No credentials in browser/WebView JavaScript or planner files. Missing Files app/account, cancellation, permission denial and revoked access are explicit states; Files installation is not a prerequisite for the alternative method. The dev bridge is not the postponed Web client.

The existing Files SSO provider does not expose REPORT and does not preserve every successful HTTP status. Keep its bounded PROPFIND/GET fallback and validated conditional metadata write/readback boundary; never fabricate protocol guarantees. Direct browser-authorized native transport and the loopback preview DO support REPORT and must advertise that capability (BEHAVIOR_SPEC 8.5). Where the persistent resource-cache port is present, SYNC-03 authorizes a fresh-inventory/ETag incremental path for either transport; otherwise use the reference server-side REPORT queries rather than inheriting the old SSO file-scan limit. This read capability does not authorize source mutations. Shared source data/organization must load without overwriting cloud content on first connection.

Schema 2, folder protocol 1, `/Workspace/Nextspace/`, native identity reconciliation, conditional writes, durable per-account baselines, tombstones and scoped view preferences are mandatory. FILTER-03 supersedes the historical local-only semantic-filter rule: sync semantic page/Space filters in the separate conditional view-preferences document; keep device geometry, navigation, and cache state local. Preserve unknown/unavailable references allowed by the shared schema. Existing metadata must survive restart, partial failures and concurrent updates.

## NO FULL BUILDS POLICY — Fast Verification

NEVER run `assembleDebug`, full assemble/bundle/release tasks, launch an emulator, or invoke `pnpm build`, `pnpm sync`, `apk:debug`, `cap sync` via a build wrapper or the current build-debug helper during regular coding/sub-agent iterations. Full UI/app builds require the owner's explicit request for a playable build at the end of a major milestone. This supersedes the earlier Phase 1 assembleDebug requirement. Do not hide a full UI build inside a unit-test task.

All state machines, parsing, validation and business rules MUST be in pure framework-independent core modules/classes or ViewModels with zero UI dependencies. Views only render state and emit intent. Inject platform effects and reuse shared core. A targeted local test MUST load `specs/TEST_VECTORS.json` and exercise actual production logic against those exact expectations.

Allowed native checks from `android/android/` (use `gradlew.bat` on Windows):

```text
./gradlew compileDebugKotlin
./gradlew testDebugUnitTest --tests "SpecificTestName"
```

The current native bridge is Java, not Kotlin: use `:app:compileDebugJavaWithJavac` as the native type/compile equivalent and `:app:testDebugUnitTest --tests "<fully-qualified-specific-test>"` for targeted local JVM tests; do not add Kotlin merely to manufacture that task. Android business services are currently portable JavaScript/TypeScript: targeted `node --test tests/<specific-test>.test.mjs` (including `tests/spec-vectors.test.mjs`) and `pnpm exec vue-tsc --noEmit -p tsconfig.json` are their fast logic/type checks, with no Vite/asset build. These are actual-stack equivalents of the owner's fast-verification policy, not permission for full app builds.

Use the already provisioned JDK/SDK and workspace Gradle cache. Native unit-test dependency compilation is allowed; APK/assets packaging is not. Do not run broad test suites repeatedly when a targeted test verifies the change.

Run meaningful tests for touched native operations, account isolation, SSO/transport capabilities, models/identity, cache restoration/revocation, first-sync adoption, revisions/merge/conflicts and lifecycle status. Use fixtures only; never reuse Windows credentials or mutate the owner's cloud. Existing fixture success is not physical SSO or cross-device verification.

When phone/tablet testing is separately authorized, record actual OS versions, app/provider versions and results in private evidence. No device verification claim without that test.

Report exact commands, passed/failed counts, changes and ambiguities for the current milestone. The orchestrator owns the shared parity ledger; provide evidence only for completed checks. During iterations explicitly distinguish fast checks from APK packaging. After an authorized final build, report the actual new artifact, manifest/version, signature, hash and packaged-asset verification; never present an old APK as newly verified. Physical-device evidence stays pending until that testing is authorized and performed.

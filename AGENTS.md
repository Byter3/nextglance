# NextGlance orchestration and global rules

## Authority

`specs/BEHAVIOR_SPEC.md` is the single source of truth for shared application behavior. `specs/FEATURE_PARITY.md` is the phased implementation and verification ledger. Read both before changing any client. Existing historical documentation and reference-client code are evidence, not authority over the specification. Report discrepancies rather than silently choosing a convenient behavior.

Any global behavior change MUST be written into `specs/BEHAVIOR_SPEC.md` FIRST, before client implementation. Record changed acceptance criteria in FEATURE_PARITY. Never invent fields, enums, completion semantics, identities, storage formats, defaults or failure handling in a client. A compile success is not behavioral parity.

## Monorepo boundaries

The canonical layout is:

```
specs/       Platform-neutral behavior and parity contract
win/         Windows host and packaging; current reference client
android/     Android host, native SSO, platform services and tests
web/         Nextcloud-installed session host; implementation authorized by WEB-01
packages/    Shared contracts, portable core, UI and native-source protocol
tests/       Shared and Windows integration/regression evidence
docs/        Supporting and historical documentation
```

The previous paths `apps/windows`, `apps/android`, `apps/nextcloud` are migration inputs, not additional clients. Repository path relocation is mechanical: preserve source, repair workspace/build/test references, and verify with fast targeted checks. Do not maintain duplicate live codebases. Existing shared packages remain in place. Do not rewrite a working portable contract just to move a host directory.

## NO FULL BUILDS POLICY — Fast Verification Policy

This owner policy supersedes earlier instructions asking agents to run full builds after changes. During regular coding and sub-agent iterations, full app/UI builds are strictly FORBIDDEN: `assembleDebug`, other assemble/bundle/release tasks, installer/portable packaging, `npm run build`, `pnpm build`, Vite builds and helper commands which invoke them (including the current Android sync/APK helpers). Do not launch an emulator unless the owner explicitly asks. Do not hide a full build inside another task name, script, test or lifecycle hook.

Full UI/app builds are permitted ONLY at the end of a major milestone when the owner explicitly requests a playable build. Earlier generic verification requests do not override this newer restriction. Stop planned builds when a task changes to this policy. Record fast-check success honestly; do not claim an APK, installer or playable build was produced.

**Humble View Pattern:** all state machines, validation, data parsing and business rules from BEHAVIOR_SPEC MUST live in pure, framework-independent core modules/classes or ViewModels with zero UI dependencies. Views render state and forward intent; they do not own business decisions. Inject clocks, ID generation, storage/network ports and platform effects so logic tests use deterministic data and fakes without mounting UI or building assets. Preserve tested shared rules rather than copying them into another framework. When touching existing UI-owned business logic, extract it into the pure layer before extending it; do not expand unrelated phase scope for a broad rewrite.

**Shared test vectors:** `specs/TEST_VECTORS.json` contains language-agnostic initial-state → input/event → expected-output/state cases derived from BEHAVIOR_SPEC. Every client MUST have a fast local unit test which loads that exact file and runs its actual pure core against it. Do not copy expectations into client files, skip unknown vector operations, recalculate expected values from production code or implement a second fake business engine inside tests. A changed global behavior updates the spec first, then the vectors, then client implementations. Test adapters may translate fixture shape into production calls, never decide the expected business outcome.

Use targeted unit tests and no-emit/syntax checks only during iterations. Examples such as `dotnet test --no-restore --filter ...`, `compileDebugKotlin`, `tsc --noEmit` and targeted Vitest apply when that stack is actually present. This repository currently uses TypeScript/JavaScript plus a Java Android bridge, not a .NET Windows client or Kotlin Android core; use the equivalent targeted checks documented per client. Do not add a new framework or download a runner merely to imitate an inapplicable example command.

## Orchestrator responsibilities

1. Read the request, current spec, parity ledger and applicable client instructions.
2. Resolve shared behavior or contract changes in the spec first. If an actual decision is missing, ask the owner; continue independent work without guessing.
3. For an authorized global implementation, spawn isolated sub-agents scoped to `win/`, `android/`, and `web/` to implement/test in parallel. Explicit owner limits override this default: a client on hold receives no implementation work, and a Phase 1-only request cannot enable later phases.
4. Assign shared-package, root configuration and spec edits to a separately named owner. Client agents must report shared fixes to the orchestrator instead of racing edits in shared files.
5. Require each client agent to report changed paths, exact verification commands/results, artifacts and outstanding ambiguities. Independently inspect the results before claiming completion.
6. Update parity only for evidence actually obtained. Tests using fixtures, native compilation, emulator checks and physical-device checks are different evidence levels.

For the 0.7.2 Windows and Android baseline and 0.7.1 installed Nextcloud package, start with the [maintainer handoff](docs/MAINTAINER-HANDOFF.md). It maps the remaining phone, tablet and server checks to the production code and documented evidence. The [documentation index](docs/README.md) links the current user guides, screenshot demos and historical investigations.

## Current owner decisions

- RELEASE-72 covers the ordered local edit and sync continuity milestone on Android and Windows, 0.7.2/build70. Test both clients, preserve previous packages and signing identities, and refresh the stable Windows portable. The owner requested a source and documentation update on GitHub after package checks. Keep packages local.

- RELEASE-71 packages the simplified dependency controls and Deck confirmation fixes for Windows, Android and the installed Nextcloud app at 0.7.1/build69. Keep packages local, preserve the previous packages and Android signer, and refresh Windows Latest.

- RELEASE-70 packages Overview priorities, inspector and dependency navigation with compact quadrant markers for all three clients at 0.7.0/build68. Keep packages local, preserve earlier versions and Android signing, and update the verified Windows Latest target.

- RELEASE-65 packages Overview priorities, the inspector and Timeline column controls for all three clients at 0.6.65/build67. Preserve earlier packages, the Android signer and the stable Windows shortcut. Verify the versioned Windows portable and refresh `win/release/NextGlance-Latest.exe`. Keep the packages local.

- RELEASE-64 covers all three local packages at 0.6.64 with connection failure reporting, Deck discussion retry and assigned-user avatars. Use Android versionCode 66 and Windows file version 0.6.64.66. Preserve earlier packages, the Android signer and the verified stable Windows target.

- RELEASE-63 covers the signed Android 0.6.63/versionCode 65 update and the Windows 0.6.63/build65 portable. Verify closed-app sync on the connected tablet and the Windows Deck discussion, recurring-event and floating Notes folder changes. Preserve earlier packages and the installed account, and refresh the stable Windows portable.

- RELEASE-62 packages the formatted Markdown, note widget and separate Windows creation window corrections at 0.6.62/build64. Preserve versioned 0.6.61 packages and refresh the stable Windows portable.

- RELEASE-61 covers shared formatted editing, note organization and appearance, independent subtask and dependency creation, Windows floating editors and tablet background CalDAV. The owner requested all three 0.6.61/build63 packages after verification and a source push with detailed release and handoff notes. Preserve older packages and refresh the stable Windows portable.

- RELEASE-60 packages the measured page performance improvements for Android, Windows and the installed Nextcloud app at 0.6.60/build62. Preserve the 0.6.59 packages for comparison and refresh the stable Windows portable. On 4 December 2026 the owner requested a GitHub source update with the changes since v0.6.56 and documentation for the next maintainer. The 0.6.60 packages are local.

- RELEASE-59 packages Android, Windows and the installed Nextcloud client at 0.6.59/build61 for NOTES-01, DESKTOP-04, SYNC-37 and PERF-25. Preserve earlier packages and signing identities. The owner authorized a signed update and physical testing on the connected phone.

- RELEASE-58 packages the Android foreground change check at 0.6.58/build60. Preserve the APK signing identity and earlier versioned builds.

- RELEASE-57 packages EDIT-30 for Windows at 0.6.57/build59 after the focused checks. Preserve prior packages and refresh the stable Windows portable.

- RELEASE-56 packages Windows, Android and the installed Nextcloud app at 0.6.56/build58 for EDIT-29 and VIEW-26. The owner requested a GitHub release containing the reviewed source, release notes since 0.6.42 and all three downloads. Retain the previous local packages and update the stable Windows portable.

- RELEASE-54 packages VIEW-25, WIDGET-13 and DESKTOP-03 across Windows, Android and the installed Nextcloud app at 0.6.54/build56 after checks and source freeze. Preserve prior packages, identities and the stable Windows shortcut.

- RELEASE-53 packages the corrected floating windows for Windows at 0.6.53/build55 after fast checks and source freeze. Retain the previous executables and refresh the stable Windows shortcut target.

- RELEASE-52 covers Android refresh continuity, Android widget fixes and the Windows tray and floating windows at 0.6.52/build54. Package Android and Windows locally after focused verification, preserve earlier releases and refresh the stable Windows executable.

- RELEASE-51 packages the shared pending upload indicator and Android startup corrections at 0.6.51/build53 after focused checks and source freeze. Preserve prior packages and update the stable Windows executable.

- RELEASE-50 packages Windows, Android and Nextcloud 0.6.50/build52 for VIEW-24 and SYNC-32 after fast checks and source freeze. Preserve prior packages and installation identities, and refresh the stable Windows executable.

- RELEASE-49 packages Windows, Android and the Nextcloud app at 0.6.49/build51 for VIEW-23. Preserve prior artifacts and signing and installation identities, and update the stable Windows executable.

- RELEASE-48 covers WIDGET-11 and the corrected VIEW-22 hierarchy in Android 0.6.48/versionCode50. Package the requested local APK after fast checks and source freeze. Preserve existing widget configuration, identity, signing and earlier packages.

- RELEASE-47 packages VIEW-22 and EDIT-28 for Windows, Android and the installed Nextcloud app at 0.6.47/build49. Preserve prior packages, signing and storage identities, and refresh the stable Windows executable after packaging.

- RELEASE-46 covers Android checklist recovery and scoped saved views at 0.6.46/versionCode48. Rebuild the clients shipping the shared interface at 0.6.46. Use Windows file version 0.6.46.48 and refresh the stable Windows executable after packaging.

- RELEASE-45 authorizes final local Android **0.6.45/versionCode47** after SYNC-30 verification and source freeze, as well as Windows and Nextcloud **0.6.45/build47** when their shipped runtime changes. Windows file version is **0.6.45.47**. Preserve identities and prior packages, and refresh the stable Windows shortcut when Windows is rebuilt.

- RELEASE-44 authorizes the final local Android APK at **0.6.44/versionCode46** for SYNC-29 after fast checks and source freeze. Preserve existing app, signing, account and storage identities and prior APKs. Windows and Nextcloud remain at 0.6.43.

- RELEASE-43 authorizes final local Windows, Android and Nextcloud packages at **0.6.43/build45** for VIEW-21 and SYNC-28 after fast checks and source freeze. Use Windows file version **0.6.43.45** and Android versionCode **45**. Preserve prior packages and identities and refresh `win/release/NextGlance-Latest.exe`. The privacy-reviewed 0.6.42 baseline was pushed before implementing this release.

- RELEASE-42 authorizes the final local Windows, Android and Nextcloud packages at **0.6.42/build44** for VIEW-20 and SYNC-27 after fast checks and source freeze. Use Windows file version **0.6.42.44** and Android versionCode **44**. Preserve prior packages and identities, and refresh `win/release/NextGlance-Latest.exe`.

- RELEASE-41 authorizes the final local Windows portable package at **0.6.41/build43** for EDIT-27 after focused checks and source freeze. Use Windows file version **0.6.41.43**, preserve prior packages and existing identities, and refresh `win/release/NextGlance-Latest.exe`.

- RELEASE-40 authorizes final local Windows, Android and Nextcloud packages at **0.6.40/build42** for EDIT-26 and SYNC-26 after focused checks and source freeze. Use Windows file version **0.6.40.42** and Android versionCode **42**. Preserve prior packages and existing identities, refresh `win/release/NextGlance-Latest.exe`, and keep packages local.

- RELEASE-39 authorizes the final local Android APK at **0.6.39/versionCode41** for SYNC-25 and PRESENT-26 after fast checks and source freeze. Preserve prior APKs and the existing app, signing, account and storage identities. Keep the APK local.

- RELEASE-38 authorizes the final local Android APK at **0.6.38/versionCode40** for SYNC-24 after fast checks and source freeze. Start the Android SQLite working copy from a fresh Nextcloud sync without importing legacy local data. Preserve the existing account, signing, application identity and cloud JSON protocol.

- RELEASE-37 authorizes the final local Android APK at **0.6.37/versionCode39** for SYNC-22, SYNC-23, DIAG-04 and EDIT-25 after fast checks and source freeze. Preserve previous APKs and signing, application, account and storage identities. Windows and Nextcloud packages remain at 0.6.36.

- RELEASE-36 authorizes final local Windows, Android and Nextcloud packages at **0.6.36/build38** for SYNC-21, DIAG-03, EDIT-23 and EDIT-24 after focused checks and source freeze. Use Windows file version **0.6.36.38** and Android versionCode **38**. Preserve previous versioned artifacts, signing and technical identities, and refresh `win/release/NextGlance-Latest.exe`.

- RELEASE-35 authorizes final local Windows, Android and Nextcloud packages at **0.6.35/build37** for SYNC-20, PERF-23, WIDGET-10 and EDIT-22 after fast checks and source freeze. Use Windows file version **0.6.35.37** and Android versionCode **37**. Preserve prior versioned packages, signing, application, account and storage identities. Refresh `win/release/NextGlance-Latest.exe` and keep packages local.

- RELEASE-34 authorizes final local Windows, Android and Nextcloud packages at **0.6.34/build36** for PERF-21 and PERF-22 after fast checks and source freeze. Use Windows file version **0.6.34.36** and Android versionCode **36**. Preserve versioned packages and signing, application, account and storage identities. Refresh `win/release/NextGlance-Latest.exe` and keep packages local.

- RELEASE-33 authorizes the final local Android APK at **0.6.33/versionCode35** for SYNC-19 after fast checks and source freeze. Preserve prior packages and signing, application, account and storage identities. Keep the APK local. Windows and Nextcloud remain at 0.6.31.

- RELEASE-32 authorizes the final local Android APK at **0.6.32/versionCode34** for SYNC-18 after fast checks and source freeze. Preserve prior APKs and signing, application, account and storage identities. Push the privacy-reviewed 0.6.31 and 0.6.32 source to the existing GitHub repository. Keep packages local. Windows and Nextcloud stay at 0.6.31.

- RELEASE-31 authorizes final local Windows, Android and Nextcloud packages at **0.6.31/build33** for HISTORY-03, VIEW-19 and EDIT-21. Use Windows file version **0.6.31.33** and Android versionCode **33**. Preserve previous versioned artifacts, signing and technical identities. Refresh the stable Windows shortcut after packaging.

- RELEASE-30 authorizes final local Windows, Android and Nextcloud packages at **0.6.30/build32** for SYNC-17, PERF-19, PERF-20 and EDIT-20. Use Windows file version **0.6.30.32** and Android versionCode **32**. Preserve previous packages and identities, refresh the stable Windows shortcut, and push privacy-reviewed source to the existing GitHub repository after package checks. Keep binary packages local.

- RELEASE-29 authorizes BOARD-07 and final local Windows, Android and Nextcloud packages at **0.6.29/build31** after focused checks and source freeze. Use Windows file version **0.6.29.31** and Android versionCode **31**. Preserve prior packages, technical identities and the permanent Windows shortcut. After privacy review, push source to the existing GitHub repository. Don't upload packages, deploy or install on user devices.

- RELEASE-28 authorizes EDIT-19 and final Windows and Android packages at **0.6.28/build30** after focused verification and source freeze. Preserve previous packages and technical identities and update `NextGlance-Latest.exe`. Run the shared protocol checks across all client harnesses. No push, deployment or device install is authorized for this milestone.

- RELEASE-27 authorizes WIDGET-09 and final local Windows, Android and Nextcloud packages at **0.6.27/build29**, with Windows file version **0.6.27.29** and Android versionCode **29**. Freeze after fast checks, preserve existing identities and prior builds, refresh `NextGlance-Latest.exe`, then push reviewed source to the existing GitHub repository. Do not install, deploy, or upload binaries.

- RELEASE-26 authorizes HISTORY-02, VIEW-18 and WIDGET-05 and final local Windows, Android and Nextcloud packages at **0.6.26/build28** after fast checks and source freeze. Preserve prior artifacts, storage/signing identities and the stable Windows shortcut target. No deployment, push or real-account writes.

- RELEASE-25 authorizes HISTORY-01 and final local Windows, Android and Nextcloud packages at **0.6.25/build27** after fast checks and source freeze. Windows file version is 0.6.25.27 and Android versionCode is 27. Preserve prior packages, identities and the stable Windows shortcut target. No push, deployment or live account writes.

- Windows portable packaging must update `win/release/NextGlance-Latest.exe` after every successful build. Use this stable shortcut target and retain all versioned release executables. If the target is in use, close the running copy and retry the update from the built versioned executable.

- RELEASE-24 (2026-11-23) authorizes the WIDGET-04 native presentation correction and a final local Android APK at **0.6.24/versionCode26** after fast verification and source freeze. Preserve prior artifacts and technical/signing/storage identities. No emulator, installation, deployment or push.

- RELEASE-23 (2026-11-23) packages VIEW-17 weekend appearance for all three clients at **0.6.23/build25** after fast checks and source freeze. Windows file version 0.6.23.25, Android versionCode 25, Nextcloud app 0.6.23. Preserve prior packages and technical/signing/storage identities. No deployment or push.

- RELEASE-22 (2026-11-23) packages Android **0.6.22/versionCode24** with WIDGET-03 grouping, time grids, readability and navigation plus SYNC-16 foreground connectivity recovery. Complete fast checks and freeze the source before packaging. Preserve earlier APKs and current Windows/Web packages. No installation, emulator, deployment or push.

- SYNC-15 (2026-11-22): audit/fix Android background restore, preserve historical cached source outcomes without write authority, reconcile jobs offline, expose per-family publication evidence and use hourly fallback defaults while retaining saved choices. Include with WIDGET-02 in the pending RELEASE-21 Android 0.6.21/versionCode23 after fast checks and a fresh source freeze. Earlier packaging was stopped before producing an APK. Windows/Web packages unchanged; no installation, emulator, publication or push.

- RELEASE-21 / WIDGET-02 (2026-11-22): the owner explicitly requested the corrected widget APK. Package Android **0.6.21/versionCode23** after the completed fast checks and source freeze. Preserve prior APKs, signing/application/account/storage identities and Windows/Web packages. Verify the distinct native widget layouts, packaged shared projection, icon notices and existing assets. No installation, emulator, publication, deployment or push is authorized.

- RELEASE-20 / WIDGET-01 (2026-11-22): implement independently configurable Android home widgets from the approved research/design, with transparent surfaces, cached native rendering and contextual creation. Package Android **0.6.20/versionCode22** only after fast verification/source freeze. Preserve prior APKs and Windows/Web versions/packages. No installation, emulator, publication, deployment or push. The existing shared composer is the initial safe creation path; a separate native capture write runtime remains follow-up work.

- RELEASE-19 (2026-11-22): after SYNC-14 investigation, implementation, fast checks and source freeze, package Android **0.6.19/versionCode21**. Preserve the prior APK, technical/signing/account/storage identities and current Windows/Web packages. This authorizes the requested final local APK, not device installation, publication, deployment or a new GitHub push.

- RELEASE-18 (2026-11-18): after SYNC-13 fast checks, the owner explicitly requested a corrected Windows build and GitHub push. Package Windows **0.6.18/build20** (file version0.6.18.20), preserve prior artifacts and technical identities, then push the reviewed source to `Byter3/nextglance`. Android and Web packages remain 0.6.17/build19. This authorizes the final Windows package and source push, not store submission, server deployment or publishing binary release assets.

- RELEASE-17 (2026-11-17): rebuild all clients with the approved BRAND-01 project icon at 0.6.17/build19 after source freeze. Windows file version0.6.17.19, Android versionCode19, Web app0.6.17. Preserve prior artifacts and technical/signing/storage identities. No deployment/publication.

- BRAND-01 (2026-11-17): the owner approved the stacked Calendar/rear-card, two timeline bars and foreground Tasks tick as the app icon. Canonical assets are in `packages/ui/src/branding/`; use the solid blue/white badge for launchers and appropriate monochrome glyphs for host/in-app surfaces. Gradient badges are approved alternatives. See `docs/BRANDING.md`. This authorizes source integration and fast checks, not a new release build or identity/version change.

- RELEASE-16 (2026-11-17): package the verified VIEW-16 sidebar correction across all clients at 0.6.16/build18 after source freeze. Windows file version0.6.16.18, Android versionCode18, Web app0.6.16. Preserve previous artifacts and identities. No publication/deployment is authorized.

- RELEASE-15 (2026-11-17): implement PERF-18/FILTER-03/VIEW-15/EDIT-18, then package all clients at0.6.15/build17 after fast verification and source freeze. Saved semantic filters now synchronize under FILTER-03; older device-local-only filter rules are superseded. Navigation/geometry remain local. No publication/deployment is authorized.

- RELEASE-14 supersedes older packaging targets: all clients use 0.6.14/build16 after EDIT-17/BOARD-06 fast checks and source freeze (Android versionCode16; Windows file version0.6.14.16; Nextcloud app0.6.14). Final packaging is requested; deployment/publication is not.

- The product's visible name is **NextGlance**. Preserve existing technical package/application/account/storage/protocol identifiers (including `/Workspace/Nextspace/`) so display renaming cannot lose profiles or break interoperability. See BEHAVIOR_SPEC Product identity before changing branding.
- The application remains an early private product. The owner authorized gradual patch increments. RELEASE-12 requests both Windows and Android 0.6.12, build 14 after EDIT-15, repository organization, parity checks and source freeze. Windows executable file version is 0.6.12.14; Android versionCode is 14. Prior packaged versions remain available. Increment once per requested release milestone, not during agent iterations. Do not publish, push to GitHub, deploy, or pick a license without an explicit request.
- Android implementation is delegated. The main orchestration context does not write Android application code.
- Native Android's primary connection method is the installed Nextcloud Files account/authorization flow; independent browser sign-in remains available. The browser preview uses browser sign-in. Saved account identity without authorization must expose working reconnection, preserving cached planner data and drafts (BEHAVIOR_SPEC 8.7).
- Following Phase 1, the owner authorized alternative browser sign-in and the Windows-equivalent Android planner presentation (BEHAVIOR_SPEC 8.4). The old SSO-only and foundation-screen-only constraints are superseded for this work; unimplemented native operations remain capability-gated and the no-full-build policy remains in force.
- The owner subsequently authorized native Notes content/tags, contextual date editing and linked calendar scheduling on Android/its browser preview (BEHAVIOR_SPEC 8.6). Implement these reference flows with per-operation gates and native concurrency safeguards; the old blanket mobile read-only restriction does not apply to these completed operations.
- The Web client is a Nextcloud-installed app, ID `nextglance`, visible NextGlance. The owner authorized implementation under WEB-01 on 2026-11-14, superseding prior hold instructions. Use existing session, native sources/shared planner metadata, online-only operation and scoped native theming. No private offline browser cache/outbox. Initial targets are Server 34.x and 35.x, each requiring real-server acceptance. Include a manual deployment guide; no production deployment or publication is authorized.
- The owner selected AGPL-3.0-or-later for project-owned code on 2026-11-14. Preserve dependency licenses/notices. Intended public source/server app are free of charge; paid Google Play/Microsoft Store distribution may follow. Do not publish or submit to stores without a separate request.
- Preserve native interoperability: use native Tasks/Calendar/Deck/Notes/Files operations where supported; custom metadata fills actual native gaps. No silent custom fallback after a native write fails.
- No real-account writes are needed for automated tests. Use isolated fixtures/profiles; never expose credentials, copy a Windows account into Android, reset account data, or replace missing source data with samples.

## Working safely and honestly

Treat publishable documentation, fixtures and examples as public GitHub content: use fictional names/items and reserved example domains, never personal account URLs, real work titles, machine paths, credentials or private screenshots. Keep runtime evidence, caches and historical private generated documents in Git-excluded paths. Do not copy account data into tests or guides.

Preserve unrelated user work. Clean only verified broken/generated boilerplate within the delegated scope; do not wipe working features or account data. Before recursive filesystem moves/deletes, resolve absolute paths and confirm they stay inside this workspace. Do not chain deletion through a second shell.

Keep schemas and protocols separate: workspace schema 2, folder protocol 1, local envelopes/platform caches have their own versions. Client-specific storage may differ physically while preserving contract semantics and security. FILTER-03 semantic preferences synchronize in their independent document; device-local navigation/geometry must not enter cloud organization.

Run relevant checks after changes. A web asset build is not an Android APK build; an APK build is not a successful device SSO test. Historical results must be dated and never reported as newly run. Do not mark an entire phase complete when required rows remain unverified.

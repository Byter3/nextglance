# NextGlance Windows client instructions

Read root `AGENTS.md`, `specs/BEHAVIOR_SPEC.md`, and `specs/FEATURE_PARITY.md` first. Shared behavior belongs in the spec before implementation. This client is the behavior reference, not permission to perpetuate an undocumented defect. Report divergence.

Visible branding is **NextGlance**. A display-name change must preserve the existing account profile and credential storage location, native app ID and cloud protocol paths; do not let a host's default user-data path change implicitly with productName.

## Stack and boundaries

RELEASE-72 packages ordered local edits at **0.7.2/build70**. Run `node win/tests/task-creation-ipc.mjs` to check conditional updates, recovery after restart and reviewed deletions in an isolated profile. Retain the Windows refresh engine, versioned executables and stable Latest target.

RELEASE-71 packages the dependency picker and guarded Deck edits at **0.7.1/build69**. Run `node win/tests/deck-dependency-ipc.mjs` to check rapid edits and overlapping refreshes against a fictional local account. Verify Latest and keep the previous versioned portable.

RELEASE-70 packages the inspector, dependency navigation and compact priority quadrants at **0.7.0/build68**. Check separate incoming and outgoing counts in Timeline windows and named links in Deck pop-outs. Verify the stable shortcut keeps pointing to the current portable.

RELEASE-65 packages Overview priorities, the updated inspector, resizable Timeline columns and priority markers in floating windows at **0.6.65/build67**. Check the versioned portable and refresh the stable shortcut target.

RELEASE-64 packages the Windows connection reporting and Deck inspector changes at **0.6.64/build66**. Verify the versioned portable and the stable shortcut target.

RELEASE-63 packages Deck comments and avatars, recurring event editing and folder selection in floating Notes collections at **0.6.63/build65**. Preserve earlier portables and verify the stable executable.

RELEASE-62 packages the separate creation window, individual Deck subtask tiles and corrected sticky editing surfaces at **0.6.62/build64**.

RELEASE-61 targets **0.6.61/build63**. Verify creation with the main window hidden, Markdown editing, item colours and individually rendered Deck subtasks. The owner requested a source push and maintainer handoff.

RELEASE-60 packages the planner page performance improvements at **0.6.60/build62**. Preserve the 0.6.59 portable and refresh the stable executable after verification and source freeze.

RELEASE-59 packages Notes capture, typed item windows and selective floating-window updates at **0.6.59/build61**. Verify the source and freeze it before packaging. Preserve prior executables and update the stable portable.

RELEASE-57 packages the Windows Deck scheduling correction at **0.6.57/build59**. Verify the date-save and targeted retry paths before packaging and refresh the stable portable.

RELEASE-56 targets Windows **0.6.56/build58** (file version **0.6.56.58**). Verify Calendar boundary dragging and inspector tab icons before packaging and refresh the stable portable.

RELEASE-54 packages the updated floating views, List and item windows at **0.6.54/build56** (file version **0.6.54.56**).

RELEASE-53 packages DESKTOP-02 at **0.6.53/build55** with Windows file version **0.6.53.55**.

RELEASE-52 packages DESKTOP-01 at **0.6.52/build54** with Windows file version **0.6.52.54**. Retain prior executables and refresh the stable shortcut after packaging.

RELEASE-51 packages the pending-upload indicator at **0.6.51/build53** with Windows file version **0.6.51.53**. Preserve versioned packages and refresh the stable executable.

RELEASE-50 packages the Timeline and calendar sync fixes at **0.6.50/build52** with Windows file version **0.6.50.52**. Preserve versioned packages and refresh the stable executable.

RELEASE-49 packages the Deck card Comments tab at **0.6.49/build51** with Windows file version **0.6.49.51**. Preserve versioned packages and refresh the stable executable.

RELEASE-47 packages Timeline subtasks, status accents, item inspector tabs and verified Deck dependencies at **0.6.47/build49**. Use file version **0.6.47.49**, preserve versioned packages and refresh the stable executable.

RELEASE-46 packages the shared checklist interface for Windows at **0.6.46/build48**. Verify the existing Windows workflow and refresh the stable executable.

RELEASE-45 targets Windows **0.6.45/build47** after fast checks and source freeze. Use file version **0.6.45.47**. Verify SYNC-30, preserve native and package identities, the app icon and earlier releases, and update the permanent Windows shortcut EXE.

The private workspace package is `@nextspace/windows`. Read `package.json` in this directory for the portable version, Windows file version and framework versions. Install the dependencies locked at the workspace root.

`electron/main.cjs` owns host operations; the preload exposes the typed WorkspaceApi. The sandboxed renderer must not receive Node access, credentials or unrestricted IPC. The host owns secure credential storage, networking, account-local durable storage and scheduling recovery. Operation lanes coordinate background reads, native mutations and account changes.

Use `packages/contracts` for interfaces, `packages/core` for portable projections/validation/merge, `packages/nextcloud` for native protocol, `packages/nextcloud-node` for the Node persistence adapter and `packages/ui` for shared presentation. Mount the interface through its exported injected WorkspaceApi entry. Do not import Android/Web host code or duplicate business rules inside components.

## NO FULL BUILDS POLICY — Fast Verification

Never run full application builds, installer/portable packaging, `pnpm build`, `pnpm start` (it builds), or packaging helpers during coding/sub-agent iterations. Full UI builds require an explicit owner request for a playable build at the end of a major milestone. Do not satisfy a check by running an existing full-build helper indirectly.

Overview groups use category owner `all`, independent of real Spaces. Native invitation controls use fresh principal/owner/outbox evidence and explicit event operations; generic invitation date/content writes remain protected. Preserve acknowledged creation identities and warnings if readback fails. Follow the exact shared spec and tests when changing these paths.

Keep state machines, validation, parsing and all business rules in pure framework-independent core modules/classes or ViewModels with zero UI dependencies. Views render state/forward actions; inject effects. Reuse shared core logic and load `specs/TEST_VECTORS.json` in a targeted local compliance test. Never duplicate or simplify the expectations.

Allowed fast checks from repository root for the actual Electron/TypeScript stack:

```powershell
node --test win/tests/spec-vectors.test.mjs
node --test tests/<specific-test>.test.mjs
node --check win/electron/<changed-file>.cjs
pnpm typecheck
```

`dotnet test --no-restore --filter "..."` is the owner's example for a .NET client; this client is not .NET. Use the targeted Node tests above rather than introducing .NET. Keep fixture profiles isolated; never use the owner's live account. Both root aliases and client packaging commands target `win/release/`; final portable executables and unpacked verification output stay there. Knowing that path is not authorization to run a build.

After every successful portable package, update the permanent shortcut target `win/release/NextGlance-Latest.exe` with that versioned EXE. The `package:win` script performs the update. Keep versioned artifacts. If Windows locks the shortcut target, close the running copy and run `node win/scripts/update-latest.mjs` from the repository root to finish the update without rebuilding.

## UI conventions

For item pop-outs start with `electron/floating-items.mjs` and `src/ItemWindow.vue`. For saved page windows start with `electron/floating-host.mjs` and `src/FloatingWindow.vue`. `electron/floating-changes.mjs` selects which open windows need a content update. `electron/note-capture.cjs` handles pending Notes creates and tags. Run these focused checks from the repository root when changing those paths:

```powershell
node --test win/tests/floating-changes.test.mjs win/tests/note-previews.test.mjs win/tests/native-edit-queue.test.mjs
```

Follow the connected user's Nextcloud palette/background and the shared accessible styles. Keep source color distinct from item fill, tag color and mapped-status color. Favor clear labels and readable controls; tooltips supplement accessible names.

Maintain one aligned Overview date axis, persistent routed dependencies, equivalent Calendar/Overview behavior, resizable detail panel and protected editor drafts. Native status and optional personal planning are different concepts. Preserve optimistic per-item edits, nonblocking background work and truthful freshness indicators.

Do not rewrite shared selectors to simplify a screen. FILTER-03 synchronizes semantic page filters; page/date navigation and panel geometry remain device-local. Touch only this host unless the orchestrator explicitly delegates shared changes. Keep exact platform-neutral behavior in the spec; host/framework details belong here.

# NextGlance Windows client

This is the working Electron client. `electron/` contains the main process, preload and operating-system integration. `src/main.ts` supplies the desktop or browser-preview adapter to the shared Vue UI. `dist/` is generated frontend output; `release/` is generated packaging output when packaging directly from this client.

The client consumes `@nextspace/contracts`, `@nextspace/core`, `@nextspace/ui` and `@nextspace/nextcloud-node` through package exports. UI dependencies are bundled during the frontend build. The Node connector and core runtime dependencies are included by Electron packaging.

## Tray and floating windows

Closing the main window keeps NextGlance in the Windows notification area. Click its tray icon to bring the planner forward. Right-click for saved floating windows or **Quit NextGlance**.

Open **Floating windows** from the navigation menu. Pick a Space and page, give the window a name, choose its sources and filters, then select **Create window**. Drag the heading to move it, resize its edges or use the pin for always-on-top. Closing a saved window keeps it available from the menu and tray. Windows left open reappear on launch with their saved bounds and pin setting.

For a folder of notes, choose the **Notes** page and select the folder under Sources. Each preview opens an editable sticky. **Quick note** captures a native Nextcloud note with a category and optional Files tags. The single-note editor and collection follow the window’s theme and transparency setting.

To keep one item on the desktop, open its inspector and choose **Pop out item**. Tasks show completion and due information, events show their booking, and Deck cards show their Board stack, labels and explicit subtasks. Item windows left open also return on launch. Closing a window keeps the underlying Nextcloud item. Use **New item** inside a floating window to open the full creation form there. Its destinations follow the window’s saved Space. Edit Markdown in place on an editable note, task, card or event.

## Adjust dates in Calendar

In the Windows Calendar, drag the top or bottom of a timed item to adjust its start or finish. In an all-day row or Month view, drag the left or right edge by whole days. Drag the middle to move the entire interval. Check the preview and release to save, or press Escape to cancel. A deadline with only one date opens in the date editor if you need to give it a range.

The item side panel pairs icons with its Details, Schedule, Dependencies and Attachments labels. Deck cards also offer Comments.

## Work from the repository root

Install the workspace once with `pnpm install` at the repository root. The established commands remain aliases for this client. Build, start and packaging commands below are reference instructions for an explicitly authorized playable-build milestone; regular coding uses targeted tests and no-emit type checks under [AGENTS.md](AGENTS.md).

| Root command | Result |
| --- | --- |
| `pnpm dev` | Starts the Windows frontend's browser development server on `127.0.0.1:5173`. |
| `pnpm build` | Checks and builds the Windows frontend into `win/dist`. |
| `pnpm desktop` | Opens Electron using the existing frontend build. |
| `pnpm start` | Builds the frontend, then opens Electron. |
| `pnpm package:win` | Builds the versioned portable EXE into `win/release` and updates `NextGlance-Latest.exe`. |
| `pnpm package:win:dir` | Builds an unpacked app into `win/release/win-unpacked` for verification. |
| `pnpm test` | Runs the root test files under `tests/`. Client-specific tests run separately. |
| `pnpm typecheck` | Checks the workspace TypeScript/Vue sources. |

`Start-Nextspace.cmd` at the root still runs `pnpm start`. The browser preview contains no native account data and does not sign in to Nextcloud; use the Electron application for connected work.

## Work with the client package

From the root, use `pnpm --filter @nextspace/windows <script>`, or enter this directory and run its scripts directly. For example:

```powershell
pnpm --filter @nextspace/windows dev
pnpm --filter @nextspace/windows build
pnpm --filter @nextspace/windows start
pnpm --filter @nextspace/windows package:win
pnpm --filter @nextspace/windows package:dir
```

Both filtered packaging commands and root aliases use `win/release`. After an authorized package build, run `node tests/desktop-smoke.mjs --packaged`; the smoke test uses `win/release/win-unpacked`. Generated output is Git-excluded and is not part of source publication.

Point your Windows shortcut at `win/release/NextGlance-Latest.exe`. Each successful portable package refreshes this file and keeps the versioned EXE. If Windows locks the shortcut target, close the running copy and run `node win/scripts/update-latest.mjs` from the repository root to update it from the existing package.

The relevant integration commands run from the root:

```powershell
pnpm test:desktop
pnpm test:connected
pnpm test:ui
```

UI fixture tests need the development server running. The connected desktop test uses an isolated HTTP fixture and a separate app profile. See the root [verification notes](../docs/VERIFICATION.md) for recorded results; the commands here are instructions, not a claim that a newly changed checkout has already passed.

## Profile and identity

The host uses `%APPDATA%/Nextspace` for account files, Windows-encrypted credentials and Chromium preferences. Set `NEXTSPACE_DATA_DIR` to a separate directory for fixture testing. The app ID is `local.nextspace.workspace`. These identities preserve existing profiles across portable updates.

The local executable is `win/release/NextGlance-0.6.61-Windows.exe`, file version `0.6.61.63`. **Quit NextGlance** from the tray before replacing a running copy. For the package hash and tests of the portable and its floating windows, see the [release record](../docs/RELEASES.md) and [parity ledger](../specs/FEATURE_PARITY.md).

In Settings & connection → Appearance, choose which weekdays receive weekend shading. Saturday and Sunday are selected initially; selecting no days is supported. The choice applies across this installation's pages and Spaces and stays local to this Windows profile.

Calendar history in Settings & connection defaults to All history. Choose a number of days to limit past events on this device and account. The first complete history read may take longer; subsequent refreshes reuse private saved resources and collection revisions, downloading changes. A failed or limited read keeps prior usable records and reports the failure. Changing the setting refreshes Calendar independently of Tasks, Deck and planner metadata. Board options separately control the age of visible completed Tasks and Deck cards, initially 14 days.

Loading native Calendar history does not expand synchronized planner metadata. Existing linked item IDs remain stable; new native items enter the planner identity registry when referenced by a customization. Native refresh results and planner metadata errors are reported independently, so a planner metadata limit does not discard a completed source read.

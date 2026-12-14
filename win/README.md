# NextGlance for Windows

Run the portable `NextGlance-0.7.2-Windows.exe` (file version `0.7.2.70`). In a local release checkout, point your shortcut at `win/release/NextGlance-Latest.exe`. To switch versions, right-click the notification-area icon, choose **Quit NextGlance**, then start the new executable. The portable uses the same Windows account profile across upgrades. [Release packages and SHA-256 checksums](../docs/RELEASES.md) · [Published downloads](https://github.com/Byter3/nextglance/releases)

In **Overview**, select **Priorities** to group open tasks and Deck cards by urgency and importance. Toggle **High priority** in **Details**. The main menu lets you change the 48-hour urgency window. Windows remembers the chosen Overview mode for each Space on this device.

Select a dependency name in Priorities or a Deck card pop-out to open that item. An arrow pointing into a vertical bar (→|) marks a prerequisite. An arrow leaving the bar (|→) marks a dependent. Hover for the full relationship. Floating Timelines show the count for each direction separately.

In the **Dependencies** tab, choose **Link existing** to search tasks and Deck cards together or **Create new** to add work. Check which item waits for the other before saving. To group a task under a card, use **Subtasks**.

## Connect and refresh

Open **Settings & connection**, enter your Nextcloud server address and complete sign-in in your browser. **Use an app password instead** accepts a Nextcloud username and app password. Windows protects saved credentials in the local profile at `%APPDATA%\Nextspace`. The client connects to Nextcloud directly. The server-side NextGlance app is optional for Windows and Android.

Choose a Space or **My overview** to open Overview, Calendar, Timeline, Board, List or Notes. **Refresh sources** checks Calendar, Tasks, Deck, Notes and Collectives. Settings shows the last successful check for each source and a separate status for planner files. **Nextcloud unreachable** means every reporting source encountered a network failure. **Source refresh incomplete** means only part of the refresh succeeded. Saved items remain available during a connection failure. [Illustrated guide to Spaces, pages and editing](../docs/GETTING-STARTED.md)

**Calendar history** defaults to **All history**. You can limit past days for this account on this PC. Subsequent refreshes reuse verified calendar revisions and downloaded documents. Board and Timeline each have their own age filter for completed work, initially 14 days. Choose **Settings & connection → Appearance → Weekend days** to change the default Saturday/Sunday shading on this installation.

## Saving changes

You can keep working after Windows saves an eligible change locally. This includes ordinary task and personal event edits, consecutive Deck description edits and confirmed requests to delete an existing task or a non-recurring personal event. Pending deletions hide the item from the planner and floating windows. NextGlance keeps changes in order for each item and resumes unfinished uploads when you reopen the same account.

Open the **cloud** icon to check pending uploads. If another client changed the same field or the server cannot confirm which version you reviewed for deletion, inspect the item before trying again. When discarding multiple pending edits to one item, discard the newest first. Invitations and recurring event changes still require a live connection. For a supported recurring event, choose whether to remove one occurrence or the whole series.

In **Notes**, you can create folders and delete individual notes. Use **Archive** on a Deck card to archive it in Nextcloud.

## Tray and floating windows

Closing the main planner leaves NextGlance in the notification area. Click the tray icon to bring it back. Right-click to reopen a saved floating window or quit the app.

- **Keep a page on the desktop.** In navigation, choose **Floating windows**, pick a Space and page, select sources and filters, name the window and choose **Create window**. Drag its heading to move it, resize its edges or pin it on top. Windows left open reappear on launch at their saved positions.
- **Browse a Notes folder.** In a floating Notes collection, use **Notes folder** to choose **All notes**, **Notes root** or an accessible nested category. The window remembers the selection. Open a preview as a sticky or use **Quick note** to create in the selected writable folder with optional Files tags.
- **Keep one item open.** Use **Pop out item** in its inspector. A task shows completion and due information, an event shows its booking, and a Deck card shows its stack, labels and explicit subtasks. Editable items support formatted text. **New item** opens a separate creation form using destinations available in the originating Space. The open item's draft stays available.

## Adjust dates in Calendar

Drag the top or bottom of a timed item to resize it. For an all-day row or Month view, drag the left or right edge by whole days. Drag the middle to move the interval. Release to save or press Escape to cancel. Use the date editor to give a single-date deadline a range. For an editable recurring appointment without participants, open its editor and choose **This occurrence** or **Entire series** before changing the dates.

## Develop and verify

Install the locked workspace dependencies from the repository root. The Electron main process handles credentials, networking and local storage. Its preload exposes permitted operations to the shared Vue renderer. Set `NEXTSPACE_DATA_DIR` to an isolated directory for a fixture profile. The established application ID is `local.nextspace.workspace`. [Workspace setup](../README.md) · [Windows development instructions](AGENTS.md)

| From the repository root | Use |
| --- | --- |
| `pnpm dev` | Open the presentation preview at `http://127.0.0.1:5173`. It can save preview planner settings locally. Connected account work requires Electron. |
| `pnpm desktop` | Start Electron with an existing `win/dist/` frontend. |
| `pnpm typecheck` | Run the root no-emit check for Windows and shared UI/contracts. |
| `node --test win/tests/spec-vectors.test.mjs win/tests/deck-comments.test.mjs` | Exercise the shared contract and Windows Deck discussion handling. |
| `node --test win/tests/floating-host.test.mjs win/tests/native-edit-queue.test.mjs` | Exercise saved window management and local edit delivery. |
| `node win/tests/task-creation-ipc.mjs` | Exercise the Electron bridge with an isolated account and a loopback DAV server. Includes ordered changes across restart, a lost delete response and recurring-event deletion. |
| `pnpm test:desktop` / `pnpm test:connected` | With the built frontend available, run Electron against an isolated profile or a loopback Nextcloud fixture. |
| `pnpm test:ui` | Exercise the browser fixture in installed Edge with the development server running. |

**Release packaging.** At an explicitly requested playable milestone, `pnpm package:win` builds the frontend, writes the versioned portable under `win/release/` and refreshes the stable executable. If Windows locks the target, quit the running copy from the tray, then run `node win/scripts/update-latest.mjs` from the repository root. Earlier versioned executables are retained. For an unpacked milestone build, `pnpm package:win:dir` writes `win/release/win-unpacked/`. Run `node tests/desktop-smoke.mjs --packaged` to exercise that directory. The root `pnpm start` and `Start-Nextspace.cmd` both trigger a full frontend build. [Verification procedures](../docs/VERIFICATION.md) · [Recorded results](../specs/FEATURE_PARITY.md)

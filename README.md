# NextGlance

NextGlance brings Nextcloud calendars, tasks, Deck cards, notes and Collectives into one planner on Windows, Android and the web. Use a Space to bring a project's sources together, place a task under its parent card, or book time on a calendar to do the work. The original items stay in their Nextcloud apps.

![A Work Space with a timeline of tasks and Deck cards above its calendar bookings.](docs/images/guide/04-overview.png)

[Illustrated user guide](docs/GETTING-STARTED.md) · [Android widgets and Windows floating windows](docs/WIDGET-EXAMPLES.md) · [Documentation index](docs/README.md)

## Choose a client

| Client | Getting started | Where it runs |
| --- | --- | --- |
| [Windows portable](win/README.md) | Open NextGlance and connect your account. Pop out a page, a note folder or an individual item from your planner. | On your PC, with a saved view and a system tray menu. |
| [Android](android/README.md) | Connect with Nextcloud Files or sign in through the browser. Add home-screen widgets from your launcher. | On your device, with saved views and background jobs for eligible reads and uploads. |
| [Nextcloud app](web/DEPLOYMENT.md) | A server administrator installs the app. Open **NextGlance** from the Nextcloud app menu. | In your existing session, while connected to Nextcloud. |

**Windows and Android 0.7.2** save eligible task and event changes on the device. If you move an ordinary event and then delete it, the upload queue keeps those actions in order. Check the cloud menu for pending changes or conflicts. Android can continue eligible interrupted checks while the app is closed. [Sync behavior and evidence](docs/RESPONSIVENESS-AND-UX.md#ordered-local-edits-on-android-and-windows)

**Nextcloud app 0.7.1.** The Dependencies tab has one search for tasks and Deck cards and a full creation form for either direction. A delayed Deck reply triggers a targeted check before the app asks you to retry. Overview now offers a Priorities matrix alongside Timeline / Calendar. Set the urgency window in the main menu, mark important tasks and cards in Details, resize the Timeline columns, and jump to a task or card on the Board. The downloadable GitHub release is **0.6.56**. The release log identifies the locally packaged versions and their checksums. [Changes since 0.6.64](docs/RELEASE-NOTES-0.7.2.md) · [Published downloads](https://github.com/Byter3/nextglance/releases/tag/v0.6.56) · [Package history](docs/RELEASES.md)

## Work on NextGlance

Use Node.js 24 and the pnpm version pinned in `package.json` to reproduce the documented development environment. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

This starts the Windows renderer preview. The Windows host supplies native account operations. Android has a separate preview and native host, and the installed web client uses a Nextcloud session. Each client guide documents its own setup. [Windows](win/README.md) · [Android](android/README.md) · [Installed web app](web/README.md)

| Where | What belongs there |
| --- | --- |
| `specs/` | Shared behavior, acceptance criteria, platform evidence and common test cases. |
| `packages/` | Portable planner logic, data contracts, Nextcloud protocols and shared UI. |
| `win/`, `android/`, `web/` | Platform integrations and their checks. |
| `tests/`, `scripts/` | Shared regression checks, development tools and the fictional guide demos. |

Start maintenance with the handoff and repository instructions. Consult the behavior specification before changing a shared rule and use the parity ledger to see what has been verified on each client. During development, run focused tests and no-emit checks. Keep release packages, profiles, credentials and private diagnostics outside Git. [Maintainer handoff](docs/MAINTAINER-HANDOFF.md) · [Repository instructions](AGENTS.md) · [Behavior specification](specs/BEHAVIOR_SPEC.md) · [Parity ledger](specs/FEATURE_PARITY.md) · [Verification](docs/VERIFICATION.md)

NextGlance stores shared planner organization in `/Workspace/Nextspace/`. The existing `nextspace` identifiers preserve compatibility with earlier installations. Project-owned code is licensed under AGPL-3.0-or-later. [Architecture and data ownership](docs/PLATFORM-ARCHITECTURE.md) · [License](LICENSE) · [Third-party notices](NOTICE.md)

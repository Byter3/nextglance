# NextGlance documentation

The [release notes for 0.7.2](RELEASE-NOTES-0.7.2.md) cover Priorities, the dependency picker and ordered local saves. The latest local packages are Windows and Android 0.7.2 and Nextcloud 0.7.1.

## Use the planner

| To do this | Open |
| --- | --- |
| Connect an account, choose sources, schedule work, use Notes or post a Deck comment | [Illustrated user guide](GETTING-STARTED.md) |
| Keep a calendar, task list, card or note visible outside the planner | [Android widgets and Windows floating windows](WIDGET-EXAMPLES.md) |
| Set up a specific client | [Windows](../win/README.md) · [Android](../android/README.md) · [Nextcloud web app](../web/README.md) |
| Install or upgrade the web app as a server administrator | [Nextcloud deployment](../web/DEPLOYMENT.md) |
| Understand what Android saves, when background sync runs and where to look for delays | [Android background sync](ANDROID-BACKGROUND-SYNC.md) |

## Maintain the project

Read the [responsiveness and UX review](RESPONSIVENESS-AND-UX.md) for measurements and the proposed next steps. Start with the [maintainer handoff](MAINTAINER-HANDOFF.md) for recent changes, known limits and the next checks. The [architecture guide](PLATFORM-ARCHITECTURE.md) maps data ownership and host boundaries. The [verification guide](VERIFICATION.md) lists focused commands and describes what each check establishes.

The [behavior specification](../specs/BEHAVIOR_SPEC.md) defines shared rules. Use the [parity ledger](../specs/FEATURE_PARITY.md) for the evidence behind each client capability, including open device and server checks. [Shared test vectors](../specs/TEST_VECTORS.json), [Android verification](../android/VERIFICATION.md), [Android Files sign-in](../android/android/SSO.md), [branding assets](BRANDING.md) and [repository instructions](../AGENTS.md) cover narrower topics.

## Reproduce the guide screenshots

From a Windows checkout with Node.js 24, the pinned pnpm, Microsoft Edge and Electron available, run:

```powershell
pnpm install --frozen-lockfile
node tests/guide-screenshots.mjs
node tests/guide-windows-screenshots.mjs
```

The [page demo](../tests/guide-screenshots.mjs) opens the production Windows renderer on loopback with fictional in-memory records, a fixed date and isolated browser storage. It drives the actual controls and checks what is visible before saving eight PNGs in `docs/images/guide/`. Append a scene number from 1 to 8 to repeat one capture.

The [floating-window demo](../tests/guide-windows-screenshots.mjs) starts the Electron application with its own local profile, opens a Deck card and a Notes collection through the host, and saves two PNGs in `docs/images/windows/`. Both demos run against local fictional data. They exercise presentation. Signed APK installation, Android launcher rendering and live Nextcloud acceptance have separate checks.

## Releases and historical material

- [Changes from 0.6.61 to 0.6.64](RELEASE-NOTES-0.6.64.md) cover earlier releases. [Release history and checksums](RELEASES.md) identify local packages. [GitHub downloads](https://github.com/Byter3/nextglance/releases) lists published binaries.
- [Android sync review](ANDROID-SYNC-REVIEW.md), [original widget plan](ANDROID-WIDGET-PLAN.md) and [Notes and performance plan](NOTES-AND-PERFORMANCE-PLAN.md) document investigations at the versions named in each file. The [maintainer handoff](MAINTAINER-HANDOFF.md) tracks the outstanding work.
- The [original widget gallery](images/widgets/widget-gallery.png) and [early widget timelines](images/widgets/work-timelines.png) are historical layout illustrations. The user guides above use captures from the running 0.6.64 interface.

# NextGlance releases and package checksums

Versioned builds are kept locally in `win/release/`, `android/release/` and `web/release/`. Each entry records the package checksums and evidence for that version. See the [0.7.2 source update](RELEASE-NOTES-0.7.2.md) for changes since 0.6.64, the [documentation index](README.md) for current instructions and [GitHub releases](https://github.com/Byter3/nextglance/releases) for published downloads.

## 0.7.2 — Ordered edits and background refresh

14 December 2026. Windows and Android now preserve the order of ordinary task and event changes while uploads continue. **Pending deletion** marks a locally accepted removal. Delivery verifies the exact reviewed version and stops for review if the server changed independently. [Release notes](RELEASE-NOTES-0.7.2.md) · [Device measurements](RESPONSIVENESS-AND-UX.md#tablet-and-windows-follow-up)

| Local package | Version | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| Windows portable and Latest | 0.7.2.70 | 101,444,377 | `134dff1490ef570fa54fa06b20ae8b7a2f646a37008be26d6384670f3c399e62` |
| Android debug APK | 0.7.2 (70) | 13,685,420 | `6167a71c26ee212dc0925b1dc83fc872fe3685cacb6aa5ea8d1988288633bbc1` |

The Windows portable is unsigned. Its extracted application and renderer files matched the inspected package. The APK signature matched 0.7.1. The frontend and workers matched the build outputs, and 319 JVM tests passed. Both earlier 0.7.1 packages retained their recorded checksums. The Nextcloud package stays at 0.7.1. GitHub receives the reviewed source and documentation. These packages remain local.

## 0.7.1 — Linking tasks and Deck cards

Open a task or card and choose **Dependencies → Link existing**. Search tasks and Deck cards together, or choose **Tasks** or **Deck cards** to narrow the results. **Create new** opens the full form with the current item selected. Switch between a task and card without losing the chosen direction. Use the separate **Subtasks** section to group work under a card.

The app queues changes to the same waiting card and checks the exact dependency when Deck returns a partial or outdated response. If the change is already present, retrying skips the duplicate write. When the change still cannot be confirmed, the app keeps the draft for review. A failed addition no longer puts a retry warning on another prerequisite.

The Android signing certificate matches 0.7.0. All three earlier 0.7.0 packages retain their original checksums. [Verification ledger](../specs/FEATURE_PARITY.md#inspector-dependency-actions-and-deck-confirmation)

| Local package | Version | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| Windows portable and Latest | 0.7.1.69 | 101,423,495 | `e2350c6692d989040a263e14855444f2f55009ce72507cede02579518965e3f4` |
| Android debug APK | 0.7.1 (69) | 13,646,560 | `966910fab96aebba4a1938f09eea76df44270e4726ef919c8333fe1b088cf7ba` |
| Installable Nextcloud app | 0.7.1 | 2,433,635 | `d55fdf451b8f6aff9fa31a22ce26cd6e40e74784e13c5eeb655f9fb9865e2895` |

## 0.7.0 — Priorities and Board navigation

**Overview → Priorities** shows open tasks and Deck cards in four quadrants. Each dependency now shows its clickable title beside the direction icon. An arrow arriving at the bar identifies a prerequisite. An arrow leaving the bar identifies work that depends on the selected item. Hover for the full relationship. The smaller quadrant markers use a thin shared outline.

Open **Details → Jump to Board** on a task or Deck card to reveal it in the current Space, including tasks grouped under a card. If a filter hides the item, the app explains why and keeps the current page. Details omits a path that repeats the source name. On phones the header page menu stays usable while the Board finishes scrolling.

Android’s version code advances from 67 to 68. The signing key is unchanged. Earlier 0.6.65 packages retain their original checksums. [Verification ledger](../specs/FEATURE_PARITY.md#inspector-and-dependency-navigation)

| Local package | Version | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| Windows portable and Latest | 0.7.0.68 | 101,420,621 | `cd96735c7ab1c186ccff2dd6b922f4573333cb59295669a298d9f09a4c35d462` |
| Android debug APK | 0.7.0 (68) | 13,644,620 | `e12daa658d0a1c522ea41d79d262531311d96a670bba39a581cb06f2b22b56d6` |
| Installable Nextcloud app | 0.7.0 | 2,423,304 | `4311a02d43bdd0c64ce36e6f69bc77dbf3dc22a39d11aa120210ae7be5fded5b` |

## 0.6.65 — Overview priorities and resizable Timeline columns

Open **Overview → Priorities** to sort open tasks and Deck cards into four quadrants. The quadrants use the Board’s translucent background and keep the cards opaque. Each arrow opens a dependency and shows the direction and item name on hover. The inspector shows the full quadrant name and lets you change **High priority** in Details.

The main menu sets the urgency window, initially 48 hours. Each Space remembers its Overview mode on this device. Board, Timeline, Calendar and List can show either red flags for important work or the quadrant grid. Timeline’s **Tasks & cards**, **Status** and **Due** columns can be resized. [Guide](GETTING-STARTED.md) · [Verification ledger](../specs/FEATURE_PARITY.md#overview-priorities)

| Local package | Version | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| Windows portable and Latest | 0.6.65.67 | 101,418,676 | `f6c99049c0c9d54578291d509bfbe1fa0e34049ada31def6ed7087bc5f50bf1c` |
| Android debug APK | 0.6.65 (67) | 13,642,300 | `58e6307eb375fb92c027a264ba38f91b0c1e274b664b5908fdc4acba2c0b4548` |
| Installable Nextcloud app | 0.6.65 | 2,417,565 | `70f90f47a59401069775943fe30d3c88bb3a6e7eaf70daff3ed581de8785588b` |

## 0.6.64 — Connection reporting and assigned avatars on all three clients

Settings reports when Nextcloud is unreachable or only some sources have refreshed. Source discovery, planner sync and Deck discussion reads explain a recognized connection refusal. The Comments tab can retry the same card after the server returns. Assigned users appear with their avatars in Deck card Details, with initials available offline. The Windows portable was exercised with an isolated account and a loopback server that stopped and restarted during a discussion read. [Verification ledger](../specs/FEATURE_PARITY.md)

The Android APK uses versionCode 66 and the same signer as 0.6.63. The installed Web app now also includes Deck comment posting and recurring event edits. Its packaged JavaScript opened all six pages in a browser using an isolated Nextcloud session fixture.

The fresh Windows build reproduced the entire compressed application payload, including all 77 extracted files. The portable wrappers differed outside that payload. The stable Windows shortcut uses the original verified 0.6.64 executable and preserves its checksum.

| Local package | Version | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| Windows portable and Latest | 0.6.64.66 | 101,405,168 | `270eb4dd78dd4b1a4453b854fae8fa97eb1eb360380d4468072604fa6b70f1f5` |
| Android debug APK | 0.6.64 (66) | 13,621,236 | `8a2ca7091e8ab42ccf1d6fbaf4666b77c2fc816145490f724f0cd250625c5ade` |
| Installable Nextcloud app | 0.6.64 | 2,372,327 | `88a95df8efd96ccdd8a90189dc3606853821a606abd7bdc51765852c33336b2f` |

## 0.6.63 — Android background sync and Windows planner updates

The local Android package uses versionCode 65. A Calendar/Tasks job that finishes downloading now gets a separate budget to save its results. Recovery can reuse its verified local data when it needs additional cached documents. After recovery, four unchanged checks on the connected tablet took 5.4 to 14.0 seconds, including a fresh process and a swipe away in Recents. All four reused nine collection checkpoints and downloaded zero event bodies.

Deck card discussions support posting and author avatars. Recurring appointments offer individual occurrence and series-detail edits. The Windows portable also supports native folders in floating Notes collections. Its file version is 0.6.63.65. The stable Windows executable matches the versioned download byte for byte. The installed Nextcloud app remains packaged at 0.6.62. [Verification ledger](../specs/FEATURE_PARITY.md)

| Package | Bytes | SHA-256 |
| --- | ---: | --- |
| Android APK | 13,674,000 | `106629d0319be6909f6daff8e72eaa0e107f8bf771dc23ee57e1862e9220cc71` |
| Windows portable | 101,403,484 | `bb4473047cab546f6d0bfddf72f2b3ab0173d4bd1661f8ebbbed0e1ecac90ef6` |

## 0.6.62 — Formatted stickies and independent creation windows

Notes and Deck descriptions keep their formatting controls when the document contains angle-bracket web links, email links or lower-level headings. The shared toolbar offers headings one through six. Widget excerpts preserve paragraphs, links, lists and checklist states. Previously cached previews are repaired when the visible note is next verified. The full Notes page keeps its opaque tiles, and widgets follow their own transparency setting. A note uses a neutral surface until a colour is chosen.

On Windows, **+** opens the full item form in a separate window. The pinned view remains interactive, including an item with an unsaved description. A popped-out Deck card opens with its Board subtask stack expanded. Each child shows its status, source and due date. Use the subtask count to collapse or expand the stack. Independent milestones appear under Dependencies. [Verification results](../specs/FEATURE_PARITY.md)

Local packages built on **2026-12-06**. The Windows portable has file version 0.6.62.64. Windows 11 reported native acrylic on a popped-out note in the packaged app. All 3,635 JavaScript tests and 301 Android JVM tests passed. The signed APK has versionCode 64 and the previous build’s signing certificate. A physical Android launcher check remains open.

| Package | Bytes | SHA-256 |
| --- | ---: | --- |
| Windows portable | 101,396,053 | `c1a19d12c0d064d38e0cbd4e072c5f398a49ea24cba8592be07a4ac3def03e1d` |
| Android APK | 13,606,136 | `9a512808bec34bf864ebc1de41e1f6f2769289be67aa8b4d4daefcf7247c565b` |
| Installed Nextcloud app | 2,345,739 | `492b0c5788ed8e1240509062ea408194149390c9f5b93410f05b3ec47b288abe` |

## 0.6.61 — Notes, floating editors and tablet event dragging

This release adds folder navigation, visible attachments, note colours and highlighting, creation from Windows floating windows, and separate actions for creating subtasks, prerequisites and dependent items. On Android it corrects held event drags and reduces the work required to publish a background Calendar and Tasks sync. [Changes since 0.6.60](RELEASE-NOTES-0.6.61.md) · [Maintainer handoff](MAINTAINER-HANDOFF.md)

Local packages built on **2026-12-05**. The signed Android APK is versionCode 63. The Windows portable has file version 0.6.61.63.

| Package | Bytes | SHA-256 |
| --- | ---: | --- |
| Windows portable | 101,394,154 | `61c82f3338b137174a0f364b8622254f9bed9ca6f6b3bc6765ca9f61f801f72d` |
| Android APK | 13,745,143 | `729687f529bdcfefa88f09b308c0852c57fc9aa1fae90e0857386d716dc71089` |
| Installed Nextcloud app | 2,339,173 | `3839b4adb090f26e33dacb2393538658f3fa250e285908c9036e91f1a2904e9e` |

## 0.6.60 — Faster pages and item confirmation

The GitHub source update covers 0.6.57 through 0.6.60. [Changes since v0.6.56](RELEASE-NOTES-0.6.60.md) · [Maintainer handoff](MAINTAINER-HANDOFF.md)

All six pages reuse the current Space membership and relationships. The Board avoids repeated layout measurements while scrolling. Overview ranks its first three agenda entries while keeping the full section counts. List reuses date conversions. Updates to a selected note can refresh its title and body after its tags have loaded.

On Windows and Android, creating an eligible item closes the form on durable local acceptance. Native task and event deletion closes the dialog on confirmed removal. The form can close before the workspace redraws or additional links finish saving. Failed submissions preserve the form. A failed follow-up identifies the unfinished work on the existing item. The installed Web app continues to use the signed-in Nextcloud session for its writes.

The Android worker sends the changed rows for ordinary inserts and deletes. Windows uses a targeted update for verified native creation and deletion. The installed Web app can reuse readable records and the Board's measured row heights. [Performance and verification results](../specs/FEATURE_PARITY.md)

Android Calendar reads nearby saved appointments and dated work while you swipe. The settled date range controls the check against Nextcloud. Once Nextcloud confirms a newly created task, its inspector can use the saved task's current permissions and revision, including when a refresh overlapped creation.

On busy weeks, Calendar gives the dates on screen priority and reads the closest additional days within a fixed storage budget. A quick swipe across an empty time slot can still scroll when Android delivers the movement together with finger release.

Local packages built on **2026-12-04**. The signed Android APK is versionCode 62. The Windows portable has file version 0.6.60.62.

| Package | Bytes | SHA-256 |
| --- | ---: | --- |
| Windows portable | 101,380,136 | `93a46dc7ede9d9a3b156ccf7e2e155b9f95704006be01205a5103bf3ac6e80c0` |
| Android APK | 13,899,406 | `7352dc9b8011a7ead9b4f20907df2963fcee05d7dc44358d17a1e45db956804a` |
| Installed Nextcloud app | 2,320,715 | `2e61abd10cc8cebee5529b9f02bc0a598d46a3eed73b8c76ca1ba4a6d1748697` |

## 0.6.59 — Notes, floating windows and Android background sync

Notes follows List in My overview and each Space. Quick note saves to a native Nextcloud Notes folder, including nested folders, and supports multiple Files tags. Notes can be searched and filtered by folder, favourite and tag. On Android and Windows you can display a Notes collection or pin a single note. On Windows you can edit the sticky directly. On Android tapping a note opens the editor.

Windows item windows give tasks a completion control, events a booking layout and Deck cards their Board subtasks. Calendar reuses date layout and label measurements as you pan. Android restores the saved page and combines locally queued dates with its indexed Calendar view. Its background readers handle valid empty Deck stacks and Calendar resources that change during a read.

On a 10,000-record Windows fixture, an unrelated note edit fell from 172 ms to 8–10 ms and caused zero floating-window content rebuilds. In the packaged Windows app, aggregate private memory was 288 MiB for the main window, 339 MiB with one card open and 475 MiB with four floating windows. Closing the four released all four renderer processes. The previous package used 285, 334 and 470 MiB in the same three configurations.

Local packages built on **2026-12-04**. The signed Android build is versionCode 61.

| Package | Bytes | SHA-256 |
| --- | ---: | --- |
| Windows portable | 101,378,381 | `24a2239aa9025653784fb468c322b29c4c0e3a1a649c89c437ea639d689e7632` |
| Android APK | 13,884,624 | `2d58b8c8d3d78b4a99f722e890ea668ba94cf855dc6162e4d98274f72edaddc3` |
| Installed Nextcloud app | 2,300,064 | `2e73440171cf95924ebb148a57d0fefbabf8e9ff176915d1a2d87f870d9b634c` |

## 0.6.58 — Android checks for changes when opened

Local Android release built on **2026-12-01**. Opening NextGlance or returning from another app displays the saved view and checks enabled sources and planner files for changes. The cloud indicator shows when the app is checking or waiting for Wi-Fi.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `android/release/NextGlance-0.6.58-Android-debug.apk` | 13,540,146 bytes | `55fbd89b022e52e7d0174fa2fda6191f8414cac15e7f13a7e731c09fc8a4d93c` |

The APK has versionCode 60 and the same signing certificate as 0.6.56. All 1,139 Android JavaScript checks passed. Gradle reused its passing result for 281 native unit tests. Package verification matched all 49 frontend assets and the headless worker to the build outputs. Foreground sync was verified with a simulated server. Physical tablet verification remains open.

## 0.6.57 — Schedule Deck cards on Windows

Local Windows release built on **2026-12-01**. Scheduling a Deck card now preserves unrelated edits to the card. Retry edit checks the current schedule and keeps competing changes available for review. The date editor also checks for a schedule change while the dialog is open.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.57-Windows.exe` | 101,359,645 bytes | `edfde3dcb52ed8ed139c7a575e8c24bc065f1e9eeaa2679af7b935ca1493b14c` |

An isolated Electron client exercised both the successful save and the conflict against a fictional Deck board. Nine browser checks covered the date editor and its Retry action. The packaged client opened in a disconnected profile, its 49 renderer assets matched the build, and the native bridge and Deck connector matched the verified source. The stable Windows executable matched the versioned download and reported file version 0.6.57.59.

## 0.6.56 — Windows Calendar resizing and inspector tab icons

Built on **2026-12-01**. Windows Calendar lets you drag either end of a dated item. Across all three clients, icons identify each tab in the item side panel. The release includes the Android Calendar sync and startup improvements made since the last GitHub source update. [Release notes and downloads](https://github.com/Byter3/nextglance/releases/tag/v0.6.56)

| Download | Size | SHA-256 |
| --- | ---: | --- |
| `NextGlance-0.6.56-Windows.exe` | 101,356,598 bytes | `8935bce8e6379f38830cdeb43760dc37753900b94a906b5c0f59e36468aba3b8` |
| `NextGlance-0.6.56-Android-debug.apk` | 13,538,022 bytes | `87328b2afcd4674193be966581253f4e79f4148815236de4c6e30d1ba6ab0980` |
| `NextGlance-0.6.56-Nextcloud.tar.gz` | 2,260,166 bytes | `5ed75be0c3f00e134b5ca9d1c7ab8cd2ece2200552f3364d6ffcea381599dec7` |

Pointer tests exercised Calendar resizing in Day, Week, Month and Overview. The inspector passed mouse, touch and keyboard tests at 360, 768 and 1440 pixels. The packaged Windows app opened with an isolated disconnected profile. The stable Windows executable matched the versioned download and reported file version 0.6.56.58.

The Android APK has versionCode 58 and the same signing certificate as 0.6.55. All 281 JVM tests passed. The packaged Android and Windows clients each matched their 49 built frontend assets. The Nextcloud archive contained 535 source files matching the verified build inputs. The physical tablet sync measurements below were taken with 0.6.55. Live installation of the Nextcloud app on Server 34 and 35 still needs verification.

## 0.6.55 — Android sync, widget memory and saved views

Built on **2026-12-01** for SYNC-35 and PERF-24. Android preserves Calendar checkpoints when startup and date navigation overlap, stores large saved-view headers in chunks and streams widget data to avoid the allocation that crashed the tablet. The Android foreground can publish status changes while preserving the displayed item IDs and drafts. The release also includes faster widget and floating-window projections, more efficient Calendar dragging and the Web save-queue memory fix.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.55-Windows.exe` | 101,355,543 bytes | `9b7aa3928165cc711e51d717eed5689f369123a84c51662a0ee93a261d4745a3` |
| `android/release/NextGlance-0.6.55-Android-debug.apk` | 13,991,880 bytes | `5482fb703f8b451e046a3ab5ae45c54ebbf56071ceb6f9e330262c3aa0d6be13` |
| `web/release/NextGlance-0.6.55-Nextcloud.tar.gz` | 2,253,902 bytes | `ac43cd1423b4cd317429b3f44fe01b05e71ccd03f6cc666d97dad30aebb3a365` |

The Android update installed over the existing app with its signing identity and data intact. Ten unchanged foreground refreshes on the tablet took 8.08–12.35 seconds, with a median of 8.93 seconds. The first manual check after upgrade took 41.7 seconds. An unchanged background Calendar and Tasks check took 1.46 seconds and read zero event bodies. A tagged task edit survived a confirmed process exit and appeared once on Nextcloud. A separate remote event change updated the device by processing one changed document. The five individual refresh measurements for each series and the remaining cold-start costs are recorded in `specs/FEATURE_PARITY.md`.

The Android build passed 281 JVM tests. Five isolated storage tests passed on the tablet. All 49 packaged Android frontend assets, the headless worker, 49 Windows assets and 532 embedded Nextcloud source files matched the verification inputs. The stable Windows executable matched the versioned file. The 944-file source freeze and all 115 prior packages were verified after packaging. The Nextcloud server package was built locally.

## 0.6.54 — List groups, Calendar widgets and Windows item pop-outs

Built on **2026-12-01** for VIEW-25, WIDGET-13 and DESKTOP-03. All three clients offer collapsible due-date groups on the List page. The Windows floating and Android widget Timelines show directed links to undated rows and support folding a card’s explicit subtasks. Android Calendar widgets keep the chosen agenda, day, week or month layout at ordinary widget sizes. Windows can pop out a task, Deck card, event, note or Collective page and restore open item windows on the next launch.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.54-Windows.exe` | 101,350,876 bytes | `a9de39bf144164b5a69f141f27a4603a8056cf9d6f72e7a7ee0b56c5519b2ec2` |
| `android/release/NextGlance-0.6.54-Android-debug.apk` | 13,489,718 bytes | `cbd8d57092460935f522552c2b88de25475b7c0fcdb94e833c7a5e7c1e3f8bb3` |
| `web/release/NextGlance-0.6.54-Nextcloud.tar.gz` | 2,236,748 bytes | `616cc5ff26ca4f2d536a1919ef189f51f9e2ecc5db2cc134124cd3ddb2af8957` |

The Windows portable launched in an isolated profile. Its packaged app restored open items after normal restart and forced fixture process exit and retained the folded List group. All 59 checked Windows files matched. The stable executable matched the versioned file at 0.6.54.56. Android versionCode 56 passed 263 JVM tests and matched the previous signing certificate. All 49 packaged frontend assets and the headless worker matched the local outputs. A session fixture exercised the packaged Nextcloud List against a fictional server and verified session expiry. All 530 embedded source files matched the freeze. All 922 frozen source files and 111 prior packages matched after packaging. Physical Android launcher rendering and a live Nextcloud deployment remain unverified.

## 0.6.53 — Windows floating planner views

Built on **2026-12-01** for DESKTOP-02. Floating Calendar includes events, tasks and Deck cards by default. Timeline shows work ranges, due points, explicit subtasks, dependencies and linked sessions. Board follows the selected Space’s status setup. Existing windows can change their sources, filters, layout, appearance and creation defaults in place.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.53-Windows.exe` | 101,344,434 bytes | `bf1d1195233367fa719f8e01b996aee609385b2c479f734a526b21da2f4d45c1` |

The packaged app opened and edited a saved 0.6.52 Calendar, exercised all five views, and restored the floating window’s pin and bounds across restart. In the native Windows test, changing a solid color behind the floating Calendar changed the color visible through its surface. The portable wrapper started successfully in an isolated profile. Its stable shortcut target matched at file version 0.6.53.55. All 49 checked packaged assets and modules, 906 frozen source files and 35 prior Windows executables matched their verification inputs.

## 0.6.52 — Android change checks and widgets, Windows tray and floating windows

Built on **2026-11-30** for SYNC-34, WIDGET-12 and DESKTOP-01. Android preserves verified Calendar and Tasks checkpoints across unrelated source updates and resumes unfinished manual refreshes. Widgets can use saved data after reconfiguration. Timeline shows eligible undated work, explicit subtasks and dependencies. Calendar provides named rows when multiday titles cannot fit. Windows offers saved floating views from the main menu and notification area. The installed Nextcloud app stays at 0.6.51.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `android/release/NextGlance-0.6.52-Android-debug.apk` | 13,472,954 bytes | `86e72e76d0ec3d7219ec3e8d43a4667ffb2d7867e0a3a4a6c7b6350ec4b9f912` |
| `win/release/NextGlance-0.6.52-Windows.exe` | 101,332,744 bytes | `36ab6883ca5aaa2f18edd144f0a9f2e2607f57a930262fd58bc022d5f711006f` |

Android versionCode 54 passed 261 JVM tests. Its signer matched 0.6.51 and all 49 packaged frontend assets and the headless worker matched the local build outputs. The packaged Windows app exercised all five floating views, item navigation, pinning and restore across restart. The versioned portable launched in an isolated profile, and `NextGlance-Latest.exe` matched it at file version 0.6.52.54. All 900 frozen files and all 50 prior Android and 34 prior Windows packages matched after packaging. Live Nextcloud and tablet launcher timings remain unmeasured.

## 0.6.51 — Editing during Android startup and the pending upload count

Built on **2026-11-30** for SYNC-33 and PRESENT-27. Android can queue edits to an eligible saved task, Deck card or ordinary event while Calendar history is loading. Opening the cloud button reveals locally pending edits and their review actions. The icon shows the outstanding count until the queue clears.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `android/release/NextGlance-0.6.51-Android-debug.apk` | 13,459,295 bytes | `924066e82db574a2789d605828201e735e62712a23674088c926af52bb88f48f` |
| `win/release/NextGlance-0.6.51-Windows.exe` | 101,322,684 bytes | `3a3a7bfb6d9f415a9c72b5c50ecb8bb921ac026ee9bc830a4cad0753cbf021db` |
| `web/release/NextGlance-0.6.51-Nextcloud.tar.gz` | 2,208,055 bytes | `2d62866830a13bb8d58df994de60e5999baf0a82ca697185bcb80200ede316e3` |

Android versionCode 53 passed 257 JVM tests and retained the previous signer. The packaged UI assets and background worker matched the build outputs. The Windows executable and stable shortcut target matched at file version 0.6.51.53. The portable passed an isolated launch and navigation check. The Nextcloud archive matched its checksum and its packaged UI passed a browser check with an isolated session fixture. All 882 frozen source files matched after packaging. Physical tablet timing and live-server verification remain open.

## 0.6.50 — Unscheduled work on Overview and Calendar cache reuse

Built on **2026-11-30** for VIEW-24 and SYNC-32. Overview and Timeline both honor the unscheduled-row checkbox in My overview and named Spaces. Calendar can reuse verified local event documents after reopening or changing dates. Android retains the full Calendar checkpoint across an early visible-date read and clears a previous archive-read warning after a successful read.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `android/release/NextGlance-0.6.50-Android-debug.apk` | 13,455,955 bytes | `94c567f7dc63d03e4625dc5d8eb8e452bac9be983d0b7908dd838b6935ed5336` |
| `win/release/NextGlance-0.6.50-Windows.exe` | 101,322,682 bytes | `ebbb3fa02e0d7ca2ef07aaee87c33ece8a0990d271f9eb32bf909a236804c6f8` |
| `web/release/NextGlance-0.6.50-Nextcloud.tar.gz` | 2,202,576 bytes | `d8a0b07e5edf397e761c09f21b6063ab0ef59e91dc211450d49eb42034fba864` |

Android versionCode 52 passed 256 JVM tests, retained the 0.6.49 signer and shipped the verified foreground and background assets. The Windows portable and its stable shortcut target matched at file version 0.6.50.52. The Nextcloud archive matched its checksum. The packaged Windows and Web interfaces showed, hid and restored an undated native task with the checkbox in isolated sessions. All 881 frozen source files matched after packaging. Physical tablet timings and live Nextcloud acceptance remain open.

## 0.6.49 — Deck comments on Android, Windows and Nextcloud

Built on **2026-11-30** for VIEW-23. Open a Deck card's Comments tab to read its native discussion, including on read-only boards. All three packages include the correction that keeps dependencies and subtasks independent. Android versionCode is **51** and the Windows file version is **0.6.49.51**.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `android/release/NextGlance-0.6.49-Android-debug.apk` | 13,453,431 bytes | `80b7ad77fab11a06281269d3248a70b55c2327595b43ffd9cf7cf0757756e9a2` |
| `win/release/NextGlance-0.6.49-Windows.exe` | 101,320,417 bytes | `94dac77cb18358da0c1ac4502be2d099ccdd994786d27b7aeb61410d94da7f3b` |
| `web/release/NextGlance-0.6.49-Nextcloud.tar.gz` | 2,196,727 bytes | `323cc0b7eafb01108fd17aea1738588b5c82f809e774a3c81b3c497b0f7ec77a` |

The Windows portable launched with an isolated profile, and its stable shortcut target matched the versioned executable. Packaged Windows and Web interfaces loaded read-only card comments on demand in isolated test sessions. The Web fixture also exercised pagination and session expiry. The Android build reported 256 passing JVM tests. Its signer matched 0.6.48, and the packaged foreground and headless assets matched the build outputs. All 881 source files matched the freeze after packaging. Physical-device and live Nextcloud acceptance are pending.

## 0.6.48 — Android widgets

Built on **2026-11-30** for WIDGET-11 and the VIEW-22 relationship correction. Android versionCode is **50**.

- Each of the five widget pages honors the sources selected for its Space. Updating the app regenerates older filtered views from saved data. Setup follows the app theme and offers a single source picker for calendars, task lists and Deck boards.
- Crowded Calendar and Overview charts offer scrollable names. Timeline rows wrap long titles, and Month shows a selected-day itinerary. Timed charts support tap-to-zoom and draw the local time in red.
- A dependency can run between a task and a Deck card in either direction. Timeline nesting uses the separate parent relationship.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `android/release/NextGlance-0.6.48-Android-debug.apk` | 13,449,903 bytes | `3b9dabdc515ab051acb75326ba787e2d0b2fdf1ed447e683b73f3581f4a3c11e` |

All 256 Android JVM tests passed. The signer matches 0.6.47, and the packaged foreground and headless assets matched the build outputs. The 46 earlier APKs retained their hashes. Package verification also confirmed the native widget settings, zoom controls and clock, and all 875 source files matched the freeze after packaging. Physical tablet launcher acceptance is pending.

## 0.6.47 — Android, Windows and Nextcloud

Built on **2026-11-30** for VIEW-22 and EDIT-28. Android versionCode is **49** and the Windows file version is **0.6.47.49**.

- Deck dependency confirmation resolves both local identities for the same server card. A protocol fixture exercised two attempts each to add and remove a directed dependency and confirmed one server change per operation.
- Checklist tasks have a Deck parent in Timeline and Overview. The narrow work list shows a unified-status accent. The item inspector includes Details, Schedule, Links and Attachments where applicable. Windows and Android display changes as the ordinary source refresh completes.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `android/release/NextGlance-0.6.47-Android-debug.apk` | 13,428,680 bytes | `3a56b9d4185b6319624dc7e6aceb46bea2d27f22242e26f6cb42c8a79d77bf3f` |
| `win/release/NextGlance-0.6.47-Windows.exe` | 101,317,973 bytes | `5185f4deb01ad248d9e31753213c3c927f6492a5f0b9c466096fb449157321d9` |
| `web/release/NextGlance-0.6.47-Nextcloud.tar.gz` | 2,180,543 bytes | `20ed53fb9621cb3823a2775ad8e6eeb55146d7ce8a19b2b759a163dd6005c658` |

All 247 Android JVM tests passed. The APK signer matches 0.6.46. Package checks verified the Android foreground and background assets, launched the Windows portable executable with an isolated profile, and matched its hash to the stable shortcut target. The packaged Web client passed the browser session fixture for tab navigation, draft retention, conditional Deck save and scoped refresh. The application source matched its freeze after packaging. Physical-tablet and live-server checks are pending.

## 0.6.46 — Android, Windows and Nextcloud

Built on **2026-11-30** for SYNC-31. Android versionCode is **48** and the Windows file version is **0.6.46.48**.

- Android direct connections save a new Deck checklist selection and its intended links locally in one transaction. A background worker resumes after process exit. In the three-task fixture, losing a server response still produced exactly three tasks and three links. An initial match to an existing external task uses the foreground workflow.
- The Android foreground and background readers share verified planner documents. In a workspace with 1,550 unrelated property files, a warm three-task run downloaded zero unrelated bodies. An empty cache made durable progress across interrupted workers. The normal warm test used 38 planner requests and seven native requests, including the three task creates.
- In a 10,000-record fixture, reopening a saved Space loaded the relevant work and Calendar rows. The first unchanged index publication after restart rewrote zero source rows. An index populated by 0.6.45 gains the extra revision and detail fields on its next full publication.
- All three clients ship the shared checklist form. Windows passed both portable and unpacked startup checks. The packaged Web assets passed the browser session, conditional save and scoped refresh fixture.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `android/release/NextGlance-0.6.46-Android-debug.apk` | 13,949,352 bytes | `f1a3e3839112f80fed937ba2d18d2985ffb712c4c4ab90fca5ce0cd68b0b3c1a` |
| `win/release/NextGlance-0.6.46-Windows.exe` | 101,308,536 bytes | `fca7bd2aa0d7961f6bba7667fdef802ca486c1ecf3ce22c2f9ba75684bd49023` |
| `web/release/NextGlance-0.6.46-Nextcloud.tar.gz` | 2,161,749 bytes | `625e30d8b0710ed941ff69d06a20a7bba44378fcb1fed1cd70d3bed252efd8ea` |

The APK signer matches 0.6.45. Package checks covered the foreground worker, headless bundle, native bridge, 246 JVM tests, Windows shortcut target and embedded Web source. All 44 prior APKs, 50 prior Windows executables and 38 prior Nextcloud package and checksum files retained their hashes. Physical Android scheduling and live Nextcloud timings still need a device run.

## 0.6.45 — Android, Windows and Nextcloud

Built on **2026-11-30** for SYNC-30. Android versionCode is **47** and the Windows file version is **0.6.45.47**.

- Android opens saved dates from an indexed view after source sync populates it. The durable task queue publishes a locally saved task during history loading and verifies an uncertain create before retrying. A newer changed background publication can use its guarded saved view until the index is refreshed.
- Calendar reads reuse verified event bodies. The Web session fixture showed zero event-body downloads for an unchanged range and one after a collaborator edited an event. Planner sync checks its inventory and legacy files concurrently and retains full inventory when folder markers are unverified.
- Windows avoids redundant archive copying on create acknowledgement. In the 10,000-record fixture, median confirmation fell from about 510 ms to 331 ms. The permanent shortcut matches the versioned EXE.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `android/release/NextGlance-0.6.45-Android-debug.apk` | 13,638,115 bytes | `c4e55d528ff2d998db7baa8bc5ee2b3e4f207bc90c5c9c5197e950a34b55c2b3` |
| `win/release/NextGlance-0.6.45-Windows.exe` | 101,305,280 bytes | `35393ecfa53d7c12086809c7e90c055c3a41dbdaaa3bde8c4fbab290c8d90d2e` |
| `web/release/NextGlance-0.6.45-Nextcloud.tar.gz` | 2,151,990 bytes | `118e7f4ddf6753949f51bab4efec70f77c7eb783b1cf00471ced4ff37d957429` |

The Android signing certificate, packaged assets and 244 JVM tests passed verification. Both Windows startup fixtures and the packaged Nextcloud session fixture passed. All 43 prior APKs, 49 prior Windows executables and 36 prior Nextcloud files retained their hashes. Physical-device and live Nextcloud measurements remain open.

## 0.6.44 — Android

Built on **2026-11-29** for SYNC-29 with Android versionCode **46**.

- Android Overview and Timeline use standard source sync. Date navigation still loads older calendar data as needed and keeps the saved row order.
- Calendar range reads preserve open drafts and show one retry action for a failed current request.
- Temporary local edit recovery failures can clear when their read finishes or is retried. Ordinary event creation can proceed in a verified writable calendar while the historical archive and unrelated planner data load.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `android/release/NextGlance-0.6.44-Android-debug.apk` | 13,370,560 bytes | `15105813c2ca03846169041497bb1d65211c229d3e22dddbdb40cc39ff4b2dbc` |

All 1,006 shared tests and 1,018 Android tests passed. Package verification confirmed the prior signing certificate, the packaged Worker commands and unchanged hashes for all 42 previous APKs. Testing on the tablet and on a live Nextcloud instance remains open.

## 0.6.43 — Windows, Android and Nextcloud

Built on **2026-11-29** for VIEW-21 and SYNC-28. Windows file version is **0.6.43.45** and Android versionCode is **45**. The 0.6.42 baseline was published before implementation. [Baseline commit](https://github.com/Byter3/nextglance/commit/0f7028aaf5f8901d301187843e1ad5ab796e4bf2)

- Checklist conversion looks up known tasks and dependencies through shared indexes. Windows and Android show pending linked tasks underneath the card after the local request commits.
- Timeline and Overview can signal source updates and refresh the active Space and date scope. The packaged browser fixture verified a collaborator's native Deck edit while keeping manually reordered rows in place. NextGlance-only Space metadata remains owned by each account.
- Android defaults to a six-hour periodic Calendar/Tasks and Deck check and keeps saved intervals. All three clients use theme colors and bottom-left placement for save notifications.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.43-Windows.exe` | 101,301,314 bytes | `910f39acdd3842f29f430d60854334f4ed414d1c7ed8938bec9d8fff8f1d5c21` |
| `android/release/NextGlance-0.6.43-Android-debug.apk` | 13,368,800 bytes | `11d56e983c7aa384488eaa67d188a38b6454a982ff1b640d3457b672a19ffdb9` |
| `web/release/NextGlance-0.6.43-Nextcloud.tar.gz` | 2,136,818 bytes | `d29b3daf6c2373208ddb3d57e171b00a9a42b7c1bfa8b22e24e9dd6c91d9ab35` |

The stable Windows shortcut matches the versioned EXE. Both Windows startup checks, 244 Android JVM tests, and the packaged browser session checks passed. The APK retains the prior signing certificate. All 854 frozen inputs, 48 prior Windows EXEs, 41 prior APKs and 34 prior Nextcloud archives and checksum files matched their saved hashes. Physical-device timings and collaboration on a live server remain open.

## 0.6.42 — Windows, Android and Nextcloud

Built on **2026-11-29** for VIEW-20 and SYNC-27. Windows file version is **0.6.42.44** and Android versionCode is **44**.

- Page and Space changes and Settings stay available while source refresh or writes run, subject to account and unsaved-draft safeguards. Android direct connections can overlap CalDAV, Deck and planner sync while preserving the ordering of shared cache updates.
- Android commits eligible new tasks locally. Creating tasks from a Deck card closes the form once the request is saved on the device. Nextcloud still confirms the reservation before task creation and linking. Interrupted requests can be resumed from the card.
- Windows saves ordinary new CalDAV tasks and eligible Deck description edits in a local queue that resumes on restart. Deck descriptions can expand into the same writing dialog as notes. The formatting toolbar stays in reach, and save notifications are dismissible from the top-right corner.
- The installed Nextcloud browser bundle starts without a Node runtime. An isolated browser session verified Deck editor placement, a conditional description save, and session expiry.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.42-Windows.exe` | 101,295,300 bytes | `a05f2cbaa4635ff8d283a6ef65dc19aed7ebadb2ea115396fa2750bcbae69461` |
| `android/release/NextGlance-0.6.42-Android-debug.apk` | 13,359,632 bytes | `53fe04420749dc4549643b687b10dbe613d92ed77f443bb2e122deaac2498bf9` |
| `web/release/NextGlance-0.6.42-Nextcloud.tar.gz` | 2,118,303 bytes | `5de8755eb44ec2be4a44fc75d282e8ca593f936a3ee6e2953eb0378ab1b933e8` |

The stable Windows shortcut matches the versioned EXE. Both Windows startup checks, 244 Android JVM tests, and the Web session checks passed. The APK retains the previous signing certificate. All 850 frozen inputs, 47 prior Windows EXEs, 40 prior APKs and 32 prior Nextcloud archives and checksum files matched their saved hashes. Tablet timings and live Nextcloud behavior remain unverified.

## 0.6.41 — Windows

Built on **2026-11-29** for EDIT-27 with file version **0.6.41.43**. The Deck description editor checks the original Markdown against the latest card. Unrelated edits such as label changes no longer block a description save. If the server's description changed, the editor keeps the draft for review.

The local `win/release/NextGlance-0.6.41-Windows.exe` is 101,292,026 bytes with SHA-256 `16dd1d5250fae0208a22ab33c72a33bdc58ef64f194ececb72a0246e80b3788a`. The stable shortcut matches the versioned EXE. The unpacked and portable startup tests passed, as did the focused isolated Windows-to-Deck fixture. All 46 prior Windows EXEs and 848 frozen build inputs retained their hashes through packaging. Live Nextcloud validation remains open.

## 0.6.40 — Windows, Android and Nextcloud

Built on **2026-11-29** for EDIT-26 and SYNC-26. Windows file version is **0.6.40.42** and Android versionCode is **42**.

- New tasks and events offer editable tags. Tasks created from a Deck card and bookings scheduled from existing work start with that item's tag names. The chosen categories are included in the original CalDAV save and kept through retry.
- Exact strong CalDAV acknowledgements can confirm category edits in one request. Android's compact edit and booking commits can proceed while a source archive is being written.
- Android uses two bounded direct CalDAV read slots while reserving an interactive slot. It reuses completed collection checkpoints across initial passes and shows that an eligible incomplete sync is continuing.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.40-Windows.exe` | 101,291,435 bytes | `2e651d369e2aced143b893b02d0f57bdeeefe448be778c5a23090f99ebabd259` |
| `android/release/NextGlance-0.6.40-Android-debug.apk` | 13,354,696 bytes | `96454f7eb3d1a5595a6d9e18857d4a2ea9716468ed51f25fcd44b6299d28ae99` |
| `web/release/NextGlance-0.6.40-Nextcloud.tar.gz` | 2,119,417 bytes | `a4f8cb1a26fc5afd09c1e9f0e37ad7a74aaca05d51cd0a82f757f805dfaf77f3` |

The Windows shortcut matches the versioned EXE and isolated portable startup passed. Android passed 243 JVM tests and retained the 0.6.39 signing certificate. The Nextcloud archive matches the compiled assets and 501 frozen source files, and the isolated session browser fixture passed. All 848 frozen inputs matched after packaging. All 45 prior Windows EXEs, 39 APKs and 30 Nextcloud archives and checksums retained their hashes. Physical Android sync and edit times and live Nextcloud behavior remain unverified.

## 0.6.39 — Android

Built on **2026-11-29** with Android versionCode **41** for SYNC-25 and PRESENT-26. Nextcloud wallpaper loads and restores independently of calendar history. System appearance follows the device when the planner and Nextcloud leave the mode on automatic. A first CalDAV refresh batches eligible reads, shows verified items as they arrive and resumes eligible incomplete passes.

The local `android/release/NextGlance-0.6.39-Android-debug.apk` is 13,350,232 bytes with SHA-256 `e5df795db668daf11583e8390b74f8d2fb87eae36f1dfcb7bfe747b2bd2f7a73`. All 243 Android JVM tests passed. The application ID and signing certificate match 0.6.38. All 38 earlier APKs and 845 frozen build inputs retained their hashes through packaging. Verification matched 47 foreground assets and the headless bundle. Wallpaper, device theme changes and first-sync timing still require physical-device verification.

## 0.6.38 — Android

Built on **2026-11-29** with Android versionCode **40** for SYNC-24. The existing sign-in seeds a fresh app-private SQLite working copy from Nextcloud.

- The Android planner restores from saved local data. Calendar, Tasks, Deck and Notes can queue supported edits before issuing any server request, with separate device-save and server-confirmation states.
- The same native runner processes the queue after a save and when Android wakes scheduled work. A lost CalDAV reply is recovered through the exact saved item or creation identity. A Deck or Notes creation with an unknown outcome is held for review.
- Background native uploads require Android 8 or later and a compatible JavaScriptSandbox provider. Invitations, recurring event edits, linked creation, deletions and attachments use their existing interactive operations. Physical-device launch and background timing remain separate acceptance checks.

The local `android/release/NextGlance-0.6.38-Android-debug.apk` is 13,346,192 bytes with SHA-256 `1b6b6b1ffe98626f12dd06281b10580bfbb87edc8f00cbe07664181d419b3ad9`. All 243 Android JVM tests passed. The application ID and signing certificate match 0.6.37. All 37 prior APK hashes and 844 frozen pre-build source hashes matched verification. The packaged headless script passed the isolated recovery fixture.

## 0.6.37 — Android

Built on **2026-11-29** with Android versionCode **39** for SYNC-22, SYNC-23, DIAG-04 and EDIT-25.

- New item opens from the saved account while NextGlance checks destinations. The form keeps the draft and selection as saved data loads.
- Cache transfers, access verification and independent CalDAV discovery reads can overlap within the existing connection limits.
- Android schedules pending planner changes for upload on direct connections after the UI closes. The job uses the normal conditional sync and conflict rules.
- Diagnostics export verifies the bytes stored by the file picker. Task and Deck edit retries check the affected item and preserve overlapping changes for review.

The local `android/release/NextGlance-0.6.37-Android-debug.apk` is 13,312,348 bytes with SHA-256 `e3c144bef2da1743aec6b1ad148ec3c10cc4db2e1987d8d769de33b37c2b665d`. All 238 JVM tests passed. The application ID and signing certificate match 0.6.36. All 36 prior APK hashes and the 833 frozen pre-build source hashes matched verification. Android scheduler timing, file picker behavior and edit recovery on a live server still need physical-device verification.

## 0.6.36 — Windows, Android and Nextcloud

Built on **2026-11-28** for SYNC-21, DIAG-03, EDIT-23 and EDIT-24. Windows file version is `0.6.36.38` and Android versionCode is `38`.

- Android restores saved planner metadata separately from the source archive. Cached navigation can be used during restoration, and switching apps leaves submitted edits tied to their original authorization and deadline.
- Android Troubleshooting records independently timed planner and source restoration, request queue delays and UI stalls. Its opt-in capture lasts up to 24 hours and resumes from the last private checkpoint after a process restart.
- The shared description editor preserves keyboard composition. The event editor suppresses the false external-change message during its own save. Task and Deck creation can stage dependencies, and task tag suggestions reuse names from loaded sources.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.36-Windows.exe` | 101,285,006 bytes | `b1cb40dfa2a25a8e2af2cfe839e9d1c352a11d2bb20ad569bf327ea92c8b26c0` |
| `android/release/NextGlance-0.6.36-Android-debug.apk` | 13,292,674 bytes | `9eb2df9c3ad36329f0e951ae9fd1f6cb8feb4791a2be6d307bbcb57211504d6a` |
| `web/release/NextGlance-0.6.36-Nextcloud.tar.gz` | 2,089,825 bytes | `8c84ff580a7e31596d38b0155740b1c545beb67f25af5e8d10659ee566240683` |

The shared suite passed 982 checks. Both isolated Windows launch checks passed, and the stable EXE matches the versioned package. Android passed 232 JVM tests and retained the 0.6.35 signing certificate. The Web session fixture passed and the archive contains matching assets and 496 matching source files. All 823 build inputs matched after packaging. The earlier 44 Windows executables, 35 APKs and 28 Web archives and checksums retained their hashes. Physical Android reopen timing, keyboard behavior and live-server acceptance remain unverified.

## 0.6.35 — Windows, Android and Nextcloud

Built on **2026-11-28** for SYNC-20, PERF-23, WIDGET-10 and EDIT-22. Windows file version is `0.6.35.37` and Android versionCode is `37`.

- Android reuses recent verified access after brief app switches and adopts newer saved background data. Linked event creation can reuse a strong CalDAV acknowledgement. Performance diagnostics record for up to one hour across app switches while the process lives.
- The Android system file picker leaves the write queue free. Uploads stream from the selected document and verify the new attachment against its Deck card.
- Compact Calendar and Overview widgets show native scrolling rows with titles. Larger widgets can switch between a chart and rows. Widget taps select the item in its configured planner page and Space.
- Native calendar forms support Busy/Free and repeat presets. Supported series can be edited together from an occurrence. Recurrence pattern changes and individual exceptions are managed in Nextcloud Calendar. Timed repeats use UTC.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.35-Windows.exe` | 101,280,709 bytes | `4c56774761d22adac88eba7495092771faec0d6b627c9e5bcab0da32cc101f9f` |
| `android/release/NextGlance-0.6.35-Android-debug.apk` | 13,280,802 bytes | `e9a05d35d69720f8e422bf0c11b3b67254d79ff32649e9a324987c50c445d26b` |
| `web/release/NextGlance-0.6.35-Nextcloud.tar.gz` | 2,076,264 bytes | `274a58a4d8e5fd11a7995193f24f9f937726620b0f17abca5ed974719b51127c` |

The shared suite passed 981 checks. Both isolated Windows launch checks passed and the stable EXE matches the versioned package. Android passed 230 JVM tests and retained the 0.6.34 signing certificate. The Web session fixture passed and the archive contains matching assets and 495 matching source files. All 819 build inputs matched after packaging. The earlier 43 Windows executables, 34 APKs and 26 Web archives and checksums retained their hashes. Physical Android performance, launcher rendering and live-server writes remain unverified.

## 0.6.34 — Windows, Android and Nextcloud

Built on **2026-11-24** for PERF-21 and PERF-22. Windows file version is `0.6.34.36`, Android versionCode is `36`, and the Nextcloud app version is `0.6.34`. Deck can confirm an attachment unlink in three requests when its card response includes the complete attachment list. The inspector remains available during unlinking. Windows performs less work to reconcile its cache, and the Nextcloud app avoids extra startup reads and theme requests.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.34-Windows.exe` | 101,278,832 bytes | `5fa534acf2d8bf756dd0ccf022b7d0d9fa935e5914d1b1f9f20dc05544baed24` |
| `android/release/NextGlance-0.6.34-Android-debug.apk` | 13,267,579 bytes | `8a7a67c26061c8ed0c096e41e65d638055d93ccd1cd605b2145b91f2d16d48a4` |
| `web/release/NextGlance-0.6.34-Nextcloud.tar.gz` | 2,066,006 bytes | `15c6c260d47c8d0dd23df473f8f20025cdc77fa949e72f31b09b953ce9b33a0b` |

The Windows shortcut target matches the versioned EXE, and both isolated Windows launch checks passed. The Android APK retains its signing certificate and passed 226 JVM tests. The Nextcloud archive contains matching compiled assets and 494 matching source files, and the isolated Web session browser fixture passed. All 1,951 client JavaScript tests passed before packaging. All 817 frozen inputs matched after packaging. The previous 42 Windows executables, 33 APKs and 24 Web archives and checksums retained their hashes. Physical Android latency, laptop thermals and live-server deployment remain unverified.

## 0.6.33 — Android

Built on **2026-11-24** for SYNC-19 with versionCode `35`. NextGlance checks the current browser authorization when returning to the app. **Check sign-in** retries the same attempt after a recoverable connection error. Settings shows the selected connection method after authorization succeeds, while source refresh continues separately.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `android/release/NextGlance-0.6.33-Android-debug.apk` | 13,262,263 bytes | `239871987c07a7c8188096dc1e3ffdeeae69a5f54653df882fe89bdce13faac6` |

Verified the package ID, version, matching 0.6.32 signing certificate, and the packaged foreground and headless assets. All 224 native JVM tests passed. The 126 focused Android checks and 1,412 shared vectors and regressions passed before packaging. All 817 frozen source files matched after packaging and the 32 previous APKs retained their checksums. Physical Android browser and live-server acceptance remain open.

## 0.6.32 — Android

Built on **2026-11-24** for SYNC-18 with versionCode `34`. Foreground and background sync share one Files request slot, duplicate foreground source discovery is coalesced, and queued automatic planner uploads stop when NextGlance goes inactive. **Settings & connection → Use direct connection** switches the saved Files account to direct Nextcloud authorization for the same user. Windows and Nextcloud remain at 0.6.31.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `android/release/NextGlance-0.6.32-Android-debug.apk` | 13,259,939 bytes | `33ca8ad4936fdb6f1068a25c6f661a12caff5219c99a0bfaf19fe53bee8614a0` |

Verified the package ID, version, matching 0.6.31 signing certificate, and the packaged foreground and headless assets. All 222 native JVM tests and 895 Android JavaScript tests passed. The shared vectors and focused regressions passed 1,402 checks. All 816 frozen source files matched after packaging and the 31 prior APKs retained their checksums. Physical Android and live-server acceptance remain open.

## 0.6.31 — Windows, Android and Nextcloud

Built on **2026-11-23** for HISTORY-03, VIEW-19 and EDIT-21. Windows file version is `0.6.31.33`, Android versionCode is `33`, and the Nextcloud app version is `0.6.31`. See the [release notes](RELEASE-NOTES-0.6.31.md).

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.31-Windows.exe` | 101,276,192 bytes | `997584fc21a9cf5adcf940a9d61a70f0326d5e24891df9b9fd9efc274a382065` |
| `android/release/NextGlance-0.6.31-Android-debug.apk` | 13,255,467 bytes | `96a38453c3c557cc589905898910b82e66158d6bd1a86acf9dcc1bdd0f15f052` |
| `web/release/NextGlance-0.6.31-Nextcloud.tar.gz` | 2,052,254 bytes | `d31ce58716fe75ba5f22b727d2c03903bccf8e549415acdfadcac2f1748c31d2` |

The Windows shortcut target `win/release/NextGlance-Latest.exe` matches the versioned EXE. Both the unpacked and portable launch checks passed. The Android APK retains its signing identity, matches the built assets and passed 217 JVM tests. The Nextcloud archive contains matching production assets and 494 matching source files. The embedded session browser fixture passed.

The shared suite passed 969 tests, and the three client suites passed 1,902 JavaScript tests. The scoped dependency layout also passed the phone and tablet touch browser fixture. All 816 frozen source files matched after packaging. The prior 41 Windows EXEs, 30 Android APKs and 22 Nextcloud archives and checksums retained their hashes. Live Deck and physical-device acceptance remain open.

## 0.6.30 — Windows, Android and Nextcloud

Built on **2026-11-23** for SYNC-17, PERF-19, PERF-20 and EDIT-20. Windows file version is `0.6.30.32`, Android versionCode is `32`, and the Nextcloud app version is `0.6.30`. See the [release notes](RELEASE-NOTES-0.6.30.md).

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.30-Windows.exe` | 101,275,116 bytes | `dd73a5ca76fb0c72639a7222e8a36b4b910314b30407fa2ce7f208175ba8894f` |
| `android/release/NextGlance-0.6.30-Android-debug.apk` | 13,254,775 bytes | `7ee500714a5cc5dc8ff4607a3c59c7840c4d085559259f52671590353bd7ee14` |
| `web/release/NextGlance-0.6.30-Nextcloud.tar.gz` | 2,046,396 bytes | `bba435de0e122b5c30908847e5bab8b34fa8cd8e5fc92da4a4a30bb4b16e2084` |

The permanent Windows shortcut target `win/release/NextGlance-Latest.exe` matches the versioned EXE byte for byte. The unpacked and portable Windows launch checks and the packaged task-deletion authorization check passed. The Android APK retains its signing identity, matches the built foreground and headless assets, and passed 217 JVM tests. The Nextcloud archive contains matching production assets and 494 matching source files. The embedded session browser fixture passed.

The shared suite passed 966 tests, Android passed 878 JavaScript tests, and Windows and Nextcloud passed 1,008 JavaScript tests. The source privacy scan reported no findings. The prior 40 Windows versioned executables, 29 Android APKs and 20 Nextcloud archives and checksums retained their hashes. Physical-device timing and live-server acceptance remain open.

## 0.6.29 — Windows, Android and Nextcloud

Built on **2026-11-23** for BOARD-07 / RELEASE-29. Windows file version is `0.6.29.31`, Android versionCode is `31`, and Nextcloud app version is `0.6.29`.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.29-Windows.exe` | 101,268,859 bytes | `c25be92ef27abfdf6a68c14b0c07dee5973d6373744289ea8e4054f08bf543f3` |
| `android/release/NextGlance-0.6.29-Android-debug.apk` | 13,245,547 bytes | `4336da31fea57b1882eb4c8d9857639815132e73b451c9339f752e43a1c800a0` |
| `web/release/NextGlance-0.6.29-Nextcloud.tar.gz` | 2,027,027 bytes | `f02fde7b53f291c6e7d984804beeb1a9f13ec073aebff9bca2d98f81d4c8f4cb` |

The Board now identifies tasks and Deck cards with source-colored icons. Standalone tasks show their title, source and due date in a compact row. See the [release notes](RELEASE-NOTES-0.6.29.md).

Windows passed unpacked and portable launch checks. `win/release/NextGlance-Latest.exe` matches the versioned EXE byte for byte. The Android APK retains its signing identity and includes the new Board markup and styles. Gradle reused 216 passing JVM results. The Nextcloud archive contains matching production assets and 492 files from the frozen workspace. All 948 shared tests, 1,859 client tests and the targeted Board and Nextcloud browser fixtures passed. All 778 frozen paths and 55 previous packages matched their prebuild checksums. Physical-device and live-server acceptance remain open.

## 0.6.28 — Windows and Android

Built on **2026-11-23** for EDIT-19 / RELEASE-28. Windows file version is `0.6.28.30` and Android versionCode is `30`.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.28-Windows.exe` | 101,270,611 bytes | `ce12fe278a73b420684c76cfaec71d9c715d24dff4336173301d3b993678d604` |
| `android/release/NextGlance-0.6.28-Android-debug.apk` | 13,245,151 bytes | `337f06482fe9005e49316ead78d9f2b1583043b0a28d1f6b61d8b6880483342b` |

Event deletion verifies the original DAV revision when the complete event matches and a GET response carries a different representation ETag. Linked work and saved relationships are retained. Isolated HTTP and client fixtures cover compressed responses, changed revisions and successful deletion of a linked event. All 948 shared tests, 1,859 client tests and 216 Android JVM tests passed. Windows passed isolated unpacked and portable launch checks. The Android APK retains the signing certificate. All 778 frozen source paths and 53 previous packages matched their prebuild checksums.

After the running Windows app closed, `NextGlance-Latest.exe` was refreshed. It reports file version `0.6.28.30` and matches the versioned Windows package byte for byte.

## 0.6.27 — Windows, Android and Nextcloud

Built on **2026-11-23** for WIDGET-09 / RELEASE-27. Windows file version is `0.6.27.29`, Android versionCode is `29`, and Nextcloud app version is `0.6.27`.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.27-Windows.exe` | 101,267,511 bytes | `41969160f2c60cdeb217ac7f4b943358a4bec447a1137f730a867a040d3abb7c` |
| `android/release/NextGlance-0.6.27-Android-debug.apk` | 13,244,151 bytes | `840ab0addc88dad4860764403d4430ddedaa90bfb1985de2a8d6da563d48078f` |
| `web/release/NextGlance-0.6.27-Nextcloud.tar.gz` | 2,022,610 bytes | `5c2e710d742afba01f5dad084aae5f1a3bc0095f573197e729e7348b681e7015` |

Overview and Timeline widgets use denser rows and connect scheduled bars with arrows inside the date grid. See the [release notes](RELEASE-NOTES-0.6.27.md) and [illustrated examples](WIDGET-EXAMPLES.md).

Windows passed isolated unpacked and portable launch checks. The stable shortcut target `win/release/NextGlance-Latest.exe` matches the versioned package byte for byte. The Android APK retains its signing identity and passed 216 JVM tests. The Nextcloud archive contains matching production assets and 492 files from the frozen workspace. The 946 shared and 1,840 client JavaScript tests passed. All 778 frozen source paths and 50 previous packages matched their prebuild checksums. Physical Android launcher and live Nextcloud server checks remain open.

## 0.6.26 — Windows, Android and Nextcloud

Built on **2026-11-23** for HISTORY-02, VIEW-18 and WIDGET-05. Windows file version is `0.6.26.28`, Android versionCode is `28`, and Nextcloud app version is `0.6.26`.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.26-Windows.exe` | 101,268,026 bytes | `20ff464a08ec4590d8d0a835c5cc70a40089191fb78b49c97a23d3f7a64a255f` |
| `android/release/NextGlance-0.6.26-Android-debug.apk` | 13,197,178 bytes | `e9bd32c944556bbf7e91ca9226daabb1240aa43319b6479a96621ac7119b7e83` |
| `web/release/NextGlance-0.6.26-Nextcloud.tar.gz` | 2,015,444 bytes | `f5d04f3f882893c64ed45a41074fea94dd04532b8ca75738610ff40a6142bc6c` |

Reading Calendar history no longer registers every occurrence in cloud planner metadata. Verified source data can be saved independently when planner metadata validation fails. Weekend shading is softer. Android widgets use clearer chart surfaces and show linked tasks under their parent Deck card. [Widget presentation and launcher limits](ANDROID-WIDGET-PLAN.md#reading-widgets-over-wallpaper)

Windows passed the unpacked and portable launch checks. The shortcut target `win/release/NextGlance-Latest.exe` matches the versioned package byte for byte. Android passed 185 JVM tests and the APK retains its signing identity. The Nextcloud archive contains the verified assets and 492 files matching the frozen source. The Web archive privacy scan found only previously reviewed fictional and security fixtures. All 762 frozen source paths and 47 previous packages matched their prebuild hashes. Physical Android launcher and live-account sync checks remain open.

## 0.6.25 — Windows, Android and Nextcloud

Built on **2026-11-23** for HISTORY-01 / RELEASE-25. Windows file version is `0.6.25.27`, Android versionCode is `27`, and Nextcloud app version is `0.6.25`.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.25-Windows.exe` | 101,269,437 bytes | `b31ad459178952c546f176cc3369c6854a41e984922fef282b13e9ba77e5e0a7` |
| `android/release/NextGlance-0.6.25-Android-debug.apk` | 13,185,582 bytes | `331f90e466d228a03eb5dd73847bbb6a463872071bcb0d96c9b4301942246cd2` |
| `web/release/NextGlance-0.6.25-Nextcloud.tar.gz` | 2,009,477 bytes | `2ac488bb320b46bba79bc4044d54873c1d412f4c7869acab20bb8c9787ef6002` |

Board filters show the past 14 days of completed work by default. Windows and Android let you choose how much Calendar history to sync, with All history selected by default. Both reuse unchanged files between refreshes. The Nextcloud app loads a bounded Calendar range on date navigation. [Usage guide](GETTING-STARTED.md)

`win/release/NextGlance-Latest.exe` was updated and matches the versioned package byte for byte. The Android build passed 181 JVM tests and retained its signing identity. The Nextcloud archive includes the current assets and 491 matching source files. All 752 frozen source paths and 44 prior packages matched their prebuild hashes.

## 0.6.24 — Android build 26

Built on **2026-11-23** for WIDGET-04 / RELEASE-24. Android versionCode is `26`. The application ID and signing certificate match 0.6.23.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `android/release/NextGlance-0.6.24-Android-debug.apk` | 13,180,966 bytes | `9e8d7061ef0f09bcd4da1be419b6a39114f2441b0a0e06ec3ee31faf1dcf7c2c` |

Charts retain their proportions during rasterization and launcher sizing. Calendar and Overview use clearer dates and event blocks. Overview aligns work ranges and bookings on one date axis. Board, Timeline, Agenda and List have clearer labels and spacing. The widget picker has a separate fictional preview. [Widget presentation notes](ANDROID-WIDGET-PLAN.md#responsive-presentation-in-0624)

The final build passed **180** JVM tests in **20** suites. The APK contains both launcher layouts, the revised native widget classes, and matching UI and headless assets. All 478 frozen source files and 23 prior APKs matched their prebuild hashes. Physical launcher visual and touch checks remain open.

## 0.6.23 — Windows, Android and Nextcloud

Built on **2026-11-23** for VIEW-17 / RELEASE-23. Windows file version is `0.6.23.25`, Android versionCode is `25`, and the Nextcloud app version is `0.6.23`. The Android APK uses the same application ID and signing certificate as 0.6.22. [Release notes](RELEASE-NOTES-0.6.23.md)

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.23-Windows.exe` | 101,260,792 bytes | `8e7369d8697bd10a6d531b9639f6b56ab9d1ef51aa12bd615c8cc176b4e19490` |
| `android/release/NextGlance-0.6.23-Android-debug.apk` | 13,166,437 bytes | `392e14b5770e27b8681c803288e91ac494db8e52c381e82cd515ee2f4a3bd775` |
| `web/release/NextGlance-0.6.23-Nextcloud.tar.gz` | 1,991,959 bytes | `e0ba819c520e92543305b591685df49b760560ecc521e822155f3dea2cb2f978` |

Fast verification passed **1,386** targeted tests including **424** shared vectors per client, three no-emit checks, PHP syntax and the mounted Nextcloud fixture. The fixture exercised weekend shading in all five planner views and verified contrast in both themes. Final Android packaging passed **169** JVM tests. Android signature, UI, headless assets and widget resource checks passed. Windows passed **24** packaged checks, including an isolated portable launch and weekend settings persistence. Windows executable versions, packaged assets, runtime code, notices and icons were verified. The Nextcloud package includes its built UI, manifests, licenses and byte-matched source. The 731 frozen paths and four baseline packages matched their prebuild hashes. Launcher appearance and installation on Nextcloud Server 34 or 35 still require device and server checks.

## 0.6.22 — Android build 24

Built on **2026-11-23** for WIDGET-03 and SYNC-16. Android versionCode is `24`. The application ID and signing certificate match 0.6.21. Windows remains 0.6.18/build20 and Nextcloud remains 0.6.17.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `android/release/NextGlance-0.6.22-Android-debug.apk` | 13,161,733 bytes | `8ed75eba066c840f2b4fc0e29e97f394257678dbf1d09b5ee35662ac2842dfc9` |

Calendar widgets offer Today and Week time grids alongside Agenda and Month. Overview shows ongoing work ranges above a calendar grid. Board keeps eligible linked tasks with visible cards when their unified status differs. Board project grouping and Timeline planner hierarchy use the shared membership rules. Widget items open their details in the ordinary planner with its saved page filters. The native layout uses a separate item strip for narrow or crowded charts. [Widget behavior and platform limits](ANDROID-WIDGET-PLAN.md)

Reopening offline can recover its access and metadata checks when an allowed network returns. Fresh source bodies stay cached. An interrupted application of saved background data leaves the generation eligible for another attempt. Widget presentation failures leave valid source publication intact. Connection settings show foreground errors beside background job results. [Android sync review](ANDROID-BACKGROUND-SYNC.md)

Verification passed for **1,498** consolidated checks including **416** exact vectors per client, all client no-emit checks, the mounted widget route fixture, and **162** final JVM tests across **19** suites. The packaged native charts, widget layouts, icon assets, headless projection, UI files and licenses were inspected. The APK signature is valid and **398** frozen files and six prior artifacts match their prebuild hashes. One UI appearance, touch and device startup or sync timing await physical verification.

## 0.6.21 — Android build 23

Built on **2026-11-22** for SYNC-15 / WIDGET-02 / RELEASE-21. Android versionCode is `23`; application ID and APK signing certificate match the prior build. Windows remains 0.6.18/build20 and Nextcloud remains 0.6.17. The earlier interrupted packaging attempt produced no APK; this is the completed package.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `android/release/NextGlance-0.6.21-Android-debug.apk` | 13,127,502 bytes | `b456879df4778d3bc5073a0833e71e42589077222bf1011847672960da39c43b` |

Saved sources retain their historical status while current access is checked separately. This avoids unnecessary first-sync presentation and recent-content scans. Jobs are reconciled even when opening offline. Foreground signaling and sandbox cancellation no longer wait on background disk publication/teardown on the Activity thread. Calendar/Tasks and Deck report independent download and usable-data timestamps. New/malformed interval settings default to one hour; valid saved choices, including Manual, remain unchanged. See [background sync](ANDROID-BACKGROUND-SYNC.md) for Android constraints and the source references.

Widget presentation now has distinct Calendar time columns, Board cards and linked tasks, Overview summaries, List work rows and a shared Timeline date axis. Compact headers, project icons and transparency remain configurable. Existing widgets and accounts keep their settings.

Fresh checks: **1,236** shared assertions including **402 exact vectors per client**, **227** targeted Android regressions, all-client no-emit checks, native compilation and **56** targeted JVM tests passed. Final packaging freshly passed **147 JVM tests across 18 suites**. All **387** frozen production/configuration files and five previous artifacts remained unchanged. The packaged 51 UI assets, shared headless code, 15 launcher PNGs, adaptive/themed icon layers, splash and manifest bindings match the frozen sources; there is no development-server URL.

These are compiler, fixture, concurrency and package checks. Physical launcher appearance, reboot/Doze execution, cold-launch timing, provider stability and battery behavior still require device acceptance. Android can release the process and defer jobs; no permanently resident UI or exact-minute synchronization is promised. No emulator, device installation, live-account write, deployment or push occurred.

## 0.6.20 — Android build 22

Built on **2026-11-22** for WIDGET-01 / RELEASE-20. Android versionCode is `22`; application ID and signing identity are unchanged. Windows remains 0.6.18/build20 and Nextcloud remains 0.6.17.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `android/release/NextGlance-0.6.20-Android-debug.apk` | 13,100,785 bytes | `788ba82fda350e526f6c654874e12ac6b15c96a081c1b95b998ff71de2c3734c` |

Adds native Overview, Calendar, Timeline, Board and List home widgets. Each instance has its own name, Space, sources, filters, creation destinations and transparency. Calendar supports an agenda and a month grid when space permits; Board includes linked tasks. Launcher rendering reads small private snapshots. **+** opens the existing app editor with eligible destinations; the full page uses temporary widget filters without replacing saved planner preferences. See the [short setup guide](../android/README.md#home-widgets).

Fresh checks: **1,186** shared-vector/widget/planner assertions, **89** targeted Android regressions, all-client no-emit checks and the mounted shared-UI route fixture passed. Final packaging freshly ran **123 JVM tests across 15 suites**, all passing. The 366 frozen production/configuration files are unchanged. The APK's version, signing continuity, 50 UI assets, headless code, widget resources/classes/manifest entries, 15 launcher PNGs and adaptive/themed/splash bindings were verified. No development-server URL is included; previous 0.6.19 and 0.6.17 APKs remain intact.

Install over the existing development APK, open NextGlance, then add **Widgets → NextGlance** from the home screen. Each widget can be reconfigured through its settings button. Background source updates use the existing account scheduler; planner metadata refreshes on normal app entry. API24/25 and unsupported background JavaScript providers retain their last valid widget snapshot. Physical launcher appearance, accessibility, cold-start and battery behavior remain unmeasured. No emulator, device installation, live-account writes, deployment, push or publication occurred.

## 0.6.19 — Android build 21

Built on **2026-11-22** for SYNC-14 / RELEASE-19. Android versionCode is `21`; the application ID and signing identity are unchanged. Windows remains 0.6.18/build20 and Nextcloud remains 0.6.17.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `android/release/NextGlance-0.6.19-Android-debug.apk` | 13,025,808 bytes | `f6ed7e29052dc19f6d33030fbbc9b596697cc55134a470c6126bf214769c31ab` |

Android checks Tasks/Calendar/Deck access independently of bulk source refresh, respects recent saved content timestamps, adopts newer guarded background data on resume and reads only the newest valid cache slot when possible. Native background CalDAV now compares collection tokens and reuses a certified unchanged inventory. Corrupt/partial/denied data, changed resource revisions and newer acknowledged edits still invalidate unsafe reuse. Final headless validation/publication remains; this is not a claim that unchanged sync has zero processing cost.

Fresh verification includes 187 Android regressions, 170 protocol checks, 366 shared cases per client and all-client no-emit checks. The final native test task executed, with **103 tests across 13 suites passing**. Packaged manifest/version, signing continuity, all 50 UI assets, the headless bundle, 15 launcher PNGs, adaptive/themed vectors and splash bindings were checked. No development-server URL is packaged. All 322 frozen production files and the prior 0.6.17 APK retained their hashes.

Install over the existing development APK; no data reset is required. Physical-device cold-start time, thermal behavior, background scheduling and actual-account acceptance remain unmeasured. The tests use fictional local fixtures and do not diagnose a particular Nextcloud Files crash. See the [investigation](ANDROID-SYNC-REVIEW.md) for causes, research and bounded measurements. No emulator, installation, live-account writes, deployment, push or binary publication was performed.

## 0.6.18 — Windows build 20

Built on **2026-11-18** for SYNC-13 / RELEASE-18. Windows file version is `0.6.18.20`. Android and Nextcloud packages remain at 0.6.17/build19.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.18-Windows.exe` | 101,243,784 bytes | `88d7d33f2b62599b24238a40f1da977b2e21f1da4a4c346267d108a116037b85` |

This fixes collection-token discovery incorrectly switching Windows into downloading the full historical calendar inventory. Windows retains server-filtered calendar queries and complete task queries, including old completed and undated tasks. Failed refreshes retain the previous successful timestamp without advancing it or granting edit access.

The package version and exact packaged protocol/Windows security fixes were verified against source, including extraction of the actual portable wrapper. Its eight isolated startup checks passed: extraction/startup, product title, private test profile, empty disconnected state, schema 2, sandboxed renderer, navigation and no renderer errors. All three license/notice files and nine approved icon payloads match. The previous 0.6.17 executable retains its recorded checksum. Close the previous Windows app before opening this portable executable; the existing account/profile location is unchanged. Actual synchronization against the affected account remains user acceptance, separate from fixture and package checks.

## 0.6.17 — build 19

Built and verified on **2026-11-17** for BRAND-01 / RELEASE-17. Windows file version is `0.6.17.19`; Android versionCode is `19`; the Nextcloud app version is `0.6.17`.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.17-Windows.exe` | 101,238,527 bytes | `1e194565a3455ef5b29365acd5e5eb056bccbd8d74c7ed04ed6903e2e2a6875f` |
| `android/release/NextGlance-0.6.17-Android-debug.apk` | 13,116,493 bytes | `138d456104e2e58f8ad88fdf229191b1b853492247bb75aac38e4e7de231f170` |
| `web/release/NextGlance-0.6.17-Nextcloud.tar.gz` | 1,903,568 bytes | `7176397c22a8ccbecbc11491e5e8c8e661baebe2caa32aed5ff1613042a3ee68` |

These packages incorporate the [approved project icon](BRANDING.md): blue/white launchers and favicons, Android adaptive/themed/splash variants, host-appropriate Nextcloud navigation artwork and the shared in-app mark. Existing planner behavior and stored data formats are unchanged.

Windows portable and unpacked executables contain all nine approved ICO frame payloads; the packaged window icon, favicon and visible header/welcome/navigation marks were verified. Packaged smoke passed and 41 UI assets match. Android retains its signing identity: all 15 launcher PNGs, compiled adaptive/themed/splash references, 47 UI assets and headless bundle match source/build, with no development URL. All 93 JVM tests freshly passed across 13 suites. Nextcloud packages the exact approved white and host-foreground navigation icons and an embedded shared SVG mark; 14 runtime/documentation files and 464 corresponding-source files match. All 374 frozen production/resource files remain unchanged.

All prior 0.6.16 artifacts retain their checksums, and technical application, account, signing and storage identities are unchanged. Physical launcher/taskbar behavior and live Nextcloud Server 34/35 acceptance remain separate from automated package verification. Install Android over the existing test app and close the previous Windows executable before opening the new one. Use the [manual Nextcloud deployment guide](../web/DEPLOYMENT.md) for server testing. No device installation, emulator, live-account writes, deployment or publication occurred.

## 0.6.16 — build 18

Built and verified on **2026-11-17** after VIEW-16 fast checks and source freeze. Windows file version is `0.6.16.18`; Android versionCode is `18`; the Nextcloud app version is `0.6.16`.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.16-Windows.exe` | 101,208,148 bytes | `cde91c371670cdeba0e251ca8d54bc1fa87a0b04f530f51282414d1f526a1b7f` |
| `android/release/NextGlance-0.6.16-Android-debug.apk` | 13,139,389 bytes | `8cc3f2e16159392c5b123f2f1963533c86be63451989821ce94829f2c8b3c7c5` |
| `web/release/NextGlance-0.6.16-Nextcloud.tar.gz` | 1,810,485 bytes | `0fab554045fb3d4e33ce8e7052814b3be8da92644b7675abea7eedcc6df38126` |

The Timeline Unscheduled sidebar now opens beside the chart on wide layouts and as a bounded side overlay on narrow layouts. **Hide unscheduled items in timeline** controls only chart rows; opening or closing the sidebar does not change that choice. Existing saved visibility, width and row-placement choices remain compatible. Calendar and Overview retain their existing dated-pane behavior.

Before packaging, **357 shared vectors per client**, all-client no-emit checks, responsive geometry/interaction tests, actual Electron checks and the embedded Web fixture passed. Final package verification: Windows packaged smoke and actual sidebar/checkbox/resize/reload checks passed; 40 UI assets, changed host modules and 134 portable-core/protocol files match frozen output/source. Android retains its application/signing identity, all 45 UI files and its headless projector match, and no development-server URL is present. Gradle reused the unchanged 93 passing JVM results across 13 suites; those tests were not freshly executed for this packaging run. The Nextcloud archive contains 13 matching runtime/documentation files plus a nested archive of 450 matching source files, with the correct app ID, version and license.

All previous 0.6.15 artifact checksums remain unchanged. Application, account, signing and storage identities are preserved. Physical Android and live Nextcloud Server 34/35 acceptance remain separate from these automated results. Install Android over the existing test app; close the previous Windows executable before opening the new one. Follow the [manual Nextcloud deployment guide](../web/DEPLOYMENT.md) for server testing. No emulator, live-account writes, deployment or publication occurred.

## 0.6.15 — build 17

Built and independently verified on **2026-11-17**. Windows file version is `0.6.15.17`; Android versionCode is `17`; the Nextcloud app version is `0.6.15`.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.15-Windows.exe` | 101,208,510 bytes | `7f0ad3e724fb183dc7bb134a318803394624141e792e1065ff50a0d477a01de9` |
| `android/release/NextGlance-0.6.15-Android-debug.apk` | 13,139,117 bytes | `dbe0baa8a5275b22271611387f4523ce98ba5596505dc16e22f6a749f28b7659` |
| `web/release/NextGlance-0.6.15-Nextcloud.tar.gz` | 1,805,639 bytes | `852ef3c264a3827647bdc412645177370f8d61da8fd68841980947a4df3fbfa9` |

This release reduces repeated synchronization and rendering work. Android uses revision-aware caches, prioritized edits, metadata checks and a guarded shared-core projector that refreshes usable saved data without an Activity or WebView. Correction on 2026-11-22: native background token comparison was previously claimed here but was missing; SYNC-14 addresses it. Unsupported JavaScript providers retain an explicit raw-cache-only fallback. Capable transports use DAV deltas and batched resource reads; Files SSO retains its supported request fallback. The link picker renders a bounded list, and checklist task creation uses one cloud reservation plus one final publication while saving each successful receipt durably.

Semantic filters now sync independently for each page and Space, including My overview, with conflict handling. Overview has a hideable/resizable Unscheduled sidebar; Timeline can keep undated rows inline or move them to the sidebar; Calendar shares the sidebar controls. Empty sidebars consume no space. Checklist selection now leads to a compact editable task form with touch-capable date controls.

Verification: **348 shared vectors per client**, **62** independently rerun core/host regressions, protocol delta/cache tests, shared browser interaction fixtures and all-client no-emit checks passed. Android focused suites cover startup, denial, background publication, prioritization and recovery; the final complete native suite freshly passed **93 tests across 13 suites**. Counts from overlapping suites are not additive. The 4,000-item picker fixture renders 18 rows and mounted in about 128 ms on the development PC; this is not a phone measurement.

Windows packaged smoke and actual Electron event-control tests passed; **40 UI assets, 3 changed host modules and 132 portable-core/protocol files** match frozen outputs/source. Android retains its application/signing identity, all **45 UI files** and its headless projector match the build, and no development-server URL is present. The Nextcloud archive contains matching compiled assets, metadata, license and corresponding source. Previous 0.6.14 artifacts retain their checksums.

The Windows title/calendar obstruction was **not reproduced in actual Electron**, including range-created events with the inspector open; no correction of that reported issue is claimed. Physical-device cold-start, thermal, background delivery and Files-provider crash acceptance remain outstanding, as does real Nextcloud Server 34/35 acceptance. Read the [sync review](ANDROID-SYNC-REVIEW.md) for the transport explanation and remaining measurements.

Install Android over the existing test app and close the old Windows app before opening the new executable. For Nextcloud, use the [manual deployment guide](../web/DEPLOYMENT.md). No emulator, live-account writes, deployment or publication occurred. The existing [Web boundaries](../web/README.md#current-boundaries) remain.

## 0.6.14 — build 16

Built and independently verified on **2026-11-14**. Windows file version is `0.6.14.16`; Android versionCode is `16`; the Nextcloud app version is `0.6.14`.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.14-Windows.exe` | 101,193,697 bytes | `5b8c5db6f9ffb8972f1505d798a82820975b17829f8ee3d8b585d1f9be25acad` |
| `android/release/NextGlance-0.6.14-Android-debug.apk` | 11,672,654 bytes | `d09730db57ad5d8e2168056870abaf1dd922dbaa22e83960522706b670781c8e` |
| `web/release/NextGlance-0.6.14-Nextcloud.tar.gz` | 1,760,760 bytes | `3f892bd50fba61f05e49853cbe4dae7d583b5a054e6e29d17f61faec47851076` |

Deck status changes now address the destination stack in the native reorder request, then read back the saved card. The adopted stack, snapshot and revision stay together for subsequent edits. Genuine concurrent changes still require review. Board dragging displays a floating card at the original grab offset, subdues its original position and highlights the eligible destination. Tasks and cards now share one incoming/outgoing Dependencies grid; **Link task**, **Create task**, **From checklist** and **Jump to** remain available.

All **339 shared vectors** pass through each client. Protocol and actual Windows IPC/Web controller fixtures cover native array acknowledgements, readback, consecutive move/edit operations and conflicts. Android service/Worker checks pass **78** cases and request guards **10**. Shared browser fixtures cover desktop native/mapped moves, optimistic placement, one write, failed-save retry, within-column order, tablet scrolling and phone touch hold/drop/cancel, plus mixed dependency and task creation/navigation flows. All client no-emit checks pass. These are fixture results; overlapping suite counts are not additive.

Windows passed eight isolated unpacked-app checks and **172** packaged-file comparisons. Android freshly ran **88 passing JVM tests**, retains its signing identity, and all **45** frontend files match; no development-server URL is present. The Nextcloud archive contains matching metadata/license, **9** runtime files and **430** corresponding source files. All previous 0.6.13 artifacts remain unchanged.

Install Android over the existing test app and close the old Windows app before opening the new executable. For Nextcloud, follow the [manual installation guide](../web/DEPLOYMENT.md). Physical-device and live Server 34/35 acceptance remain unverified. No live-account writes, deployment or publication occurred. The existing [Web boundaries](../web/README.md#current-boundaries) still apply.

## 0.6.13 — build 15

Built and independently verified on **2026-11-14**. Windows file version is `0.6.13.15`; Android versionCode is `15`; the Nextcloud app version is `0.6.13`.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.13-Windows.exe` | 101,190,217 bytes | `d2771a2f9641b974b8790f8f046d8d6a148ad866ea1c5b99f454ba81f7070341` |
| `android/release/NextGlance-0.6.13-Android-debug.apk` | 11,671,726 bytes | `8dfa24ce65dfa2f21301f22a2bc771483266cd2b0b0e05e91d4a4f3e77e10f1f` |
| `web/release/NextGlance-0.6.13-Nextcloud.tar.gz` | 1,749,317 bytes | `34bab03ae5c1a8af3a289be7fd330de98e073d0043fa8c16a8185978a1886643` |

Deck cards now have an explicit Tasks section for linking, native task creation and checklist conversion. Conversion previews existing matches and uses synchronized creation receipts plus native request identities to avoid duplicates after retries. Checked checklist rows create completed tasks; the original card checklist remains independent. Jump controls reveal linked work/events in the current date view, or offer Calendar/Timeline from Board and List.

All **337 shared vectors** pass through each client, with **20** focused creation/recovery/protocol tests, **3** navigation tests, **76** Android native-edit/Worker tests and **48** Web host/protocol/PHP/package checks. Desktop/phone shared UI fixtures verify scoped linking, drafts, date/Markdown inputs, canonical-reference remapping during failed creation, retry/deduplication, completed task stacks, incoming/outgoing placement, repeated reveal and retained filters. Actual Windows IPC/native-editing and embedded Web session UI regressions also pass. All three no-emit checks pass; suite counts overlap.

Windows passed eight isolated unpacked-app checks; **170** packaged files match source/assets. Android retains its application ID and signing certificate, and all **45** frontend files match; Gradle reused **88 passing JVM tests**, rather than executing them again. The Nextcloud archive's **9** runtime files and **426** corresponding source files match, with the correct app ID/license/version and checksum. Previous 0.6.12 Windows/Android artifacts retain their hashes.

Install Android over the existing test app and close the old Windows app before opening the new executable. For Nextcloud, follow the [manual installation guide](../web/DEPLOYMENT.md). Real Server 34/35 and physical-device acceptance remain unverified; no live deployment or publication occurred. Web still requires separate event creation plus **Link existing event** instead of one-step create-and-link booking; see its [current boundaries](../web/README.md#current-boundaries).

## 0.6.12 — build 14

Built and independently verified on **2026-11-14**. Both clients use version **0.6.12**, common build **14**: Windows executable file version `0.6.12.14`, Android version code `14`.

| Package | Size | SHA-256 |
| --- | ---: | --- |
| `win/release/NextGlance-0.6.12-Windows.exe` | 101,179,929 bytes | `3a9497a010b9b401298f764498b168ad1880302065074ede177afad8550c4af6` |
| `android/release/NextGlance-0.6.12-Android-debug.apk` | 11,869,428 bytes | `b1445742cdabf9b5206ae607fae38e78878d55f645a055018325ba0995fffa5b` |

Mobile dependency removal now uses the native Deck operation in both directions, with failed removals retained and retried inside the inspector. The audit also completed Android native stack/status moves, item colors/tags, Deck label creation, related-resource/Collective-image reads and planner metadata export. File export waits for the user's save/cancel action instead of expiring on a network timeout. Native authentication, source ownership and cloud formats are unchanged.

Verification evidence:

- All **329 shared vectors** run through Windows, Android and reserved Web consumers. Root no-emit and Android no-emit checks passed.
- Root independently passed **83** Android/shared-touch cases, **81** protocol/capability cases, and **18** final Worker/export cases. Android's broader targeted run passed **466** cases. Suites overlap; these are not additive unique totals.
- Actual phone/tablet-sized touch fixtures verified native incoming/outgoing add/remove, planner links, failure/retry, endpoint updates, statuses and tags. Windows desktop→IPC→HTTP and native-editing UI fixtures passed.
- Focused Android-capability UI acceptance also passed for personal columns, planner block creation/editing/deletion and generic related-item links. These operations wrote only planner metadata and left native records unchanged.
- Windows passed **eight unpacked-package checks** and **eight portable-wrapper checks** with isolated profiles. All **164** packaged frontend/host/shared files matched frozen source. Executable version/build and retained application identity verified.
- Android manifest, unchanged signing certificate, worker and all **43** frontend files verified; no development-server URL. **88 JVM tests** passed freshly in the first packaging run. A corrected frontend-only rebuild reused those unchanged Java results after the delayed file-picker fix; the final 18 Worker/export checks passed before that rebuild.
- All **27** relocated prior Windows executables and the prior Android 0.6.11 APK retain their hashes. Known private-content/generated-artifact and documentation-link checks passed for the source candidates; this is preparation, not a comprehensive security certification.

Windows retains its desktop credential/file dialogs; Android uses Files/browser authorization and the platform document picker. Legacy convenience/migration methods are not separate user features. Shared native limitations, including unsupported recurring/delegated event edits, remain explicit in both clients. Physical-device upgrade, Files authorization, live-server edits and sustained performance still require device acceptance; automated fixtures do not establish those results.

Install the APK over the existing test app; close the old Windows copy before opening the portable executable. No personal-device installation, live-account write, publication or Web implementation was performed. Historical reports were preserved locally outside the publishable docs; the [Web review](PLATFORM-ARCHITECTURE.md#web-plan-review) records decisions needed before development.

## Earlier milestones

These are historical results, not newly executed tests. Detailed acceptance history remains in [FEATURE_PARITY](../specs/FEATURE_PARITY.md); obsolete individual reports are excluded from publishable sources.

| Milestone | Packages | Main change |
| --- | --- | --- |
| 2026-11-14 | Android 0.6.11/code13 | Verified write readiness independent of bulk refresh, native Deck creation/descriptions, Board creation and tablet layering |
| 2026-11-13 | Windows 0.6.5; Android 0.6.10/code12 | Cache repair, event/invitation controls, independent Overview groups |
| 2026-11-13 | Windows 0.6.4; Android 0.6.9/code11 | Space deletion, per-page filters, scoped dependency choices and booking details |
| 2026-11-13 | Windows 0.6.3; Android 0.6.8/code10 | Native attachments, event deletion, sync diagnostics and performance fixes |
| 2026-11-12–13 | Android 0.6.3–0.6.7 | Incremental cache, worker transport, native editing and scheduling recovery iterations |
| 2026-11-12 | Windows/Android 0.6.2 | Whole-item drag, linked highlights, compact timelines and fictional guide |
| 2026-11-12 | Windows/Android 0.6.1 | Stable ordering and linked-task stacks |
| 2026-11-11–12 | 0.6.0 development packages | Shared planner presentation and initial native integration |

The 0.6.11 Android APK had 85 freshly passing JVM tests and 43 matched frontend assets. The previous Windows 0.6.5 package had eight isolated packaged smoke checks and 164 matched files. These did not establish physical-device or live-server acceptance.

Preserved reference checksums (SHA-256):

```text
Android 0.6.11  90718ceddc7319e52dff7d7a7f49b11558b2fffad3b6714dd5037b30c91c87f0
Windows 0.6.5  164e5561f852936f8aab8c056dedb78242496124ec34cd82e2413d77498b17a5
```

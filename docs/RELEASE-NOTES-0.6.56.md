# NextGlance 0.6.56

This release brings the Android sync improvements, Windows floating windows and shared planner updates made since the last GitHub source update at 0.6.42.

## Windows Calendar and desktop

- Drag the top or bottom of a timed item in Day or Week to change its start or end in 15-minute steps. Drag the left or right edge of an all-day range to change its dates. Month view moves the chosen edge one day at a time and keeps its local time. This also works in Overview’s Calendar for editable events, tasks and cards with date ranges, and planned sessions. Drag the middle to move the whole item, or press Escape to cancel.
- Keep NextGlance in the system tray. Create a floating Calendar, Timeline, Board, List or Overview from the main menu and reopen saved views from the tray. Each window remembers its sources, filters, appearance, position and pin setting, and can use a translucent background.
- A floating Calendar can show tasks and Deck cards alongside events. Board uses the Space’s status mapping. Timeline shows dependency lines and collapsible subtasks. You can also pop out an individual task, card, event, note or Collective page. Item windows that were open when NextGlance stopped reopen at the next launch.

## Android sync and home widgets

- Android opens a saved Space from its local index. On a direct connection, eligible task, card and ordinary event edits can be saved while Calendar history loads. New tasks created from a Deck checklist and their intended links can finish uploading after the app closes. The cloud icon shows how many changes are waiting and opens their details.
- Refresh reuses verified Calendar and Tasks checkpoints. Changing dates loads the range you need, and a manual refresh can resume unfinished sources after switching apps. Periodic Calendar, Tasks and Deck checks default to six hours. Existing interval choices are preserved.
- Fixed a tablet startup crash caused by preparing a large widget snapshot in memory. Widgets now stream that data. Each widget follows its selected Space and sources, and can use its saved view while refreshing.
- Choose Agenda, Day, Week or Month in Calendar widget settings. Crowded days offer an itinerary with item names. Timed charts support tap-to-zoom and show the current time in red. Timeline widgets include unscheduled work, dependency lines and foldable subtasks. List widgets support collapsible due-date groups.

On one physical tablet running 0.6.55, ten unchanged manual refreshes took **8.08–12.35 seconds** from Refresh to all five sources verified, with a median of **8.93 seconds**. The first manual check after the upgrade took **41.7 seconds**. An unchanged background Calendar and Tasks check took **1.46 seconds** and read zero event bodies from disk or the network. After a single remote event edit, Android reprocessed one of 5,087 documents. A task edit was acknowledged locally in **346 ms**, survived a process restart and was verified on Nextcloud.

## Across the planner

- Item side panels now have labeled icons for **Details**, **Schedule**, **Links**, **Attachments** and, on Deck cards, **Comments**. Open Comments to read the native Deck discussion, load older replies or refresh it.
- Checklist-created tasks appear under their parent card. Incoming and outgoing dependencies remain independent, so a client approval can block a card while keeping its own Timeline row. Deck dependency edits now recognize the same server card across local identities.
- Overview and Timeline honor the unscheduled-work checkbox in every Space. The collapsed work list shows status colors. List pages group work by due date and let you fold individual groups.
- Windows and Android apply source changes during the usual refresh. The installed Nextcloud app offers **Refresh Timeline** for the current Space and date range. It reuses unchanged Calendar documents during the session and releases old workspace snapshots after edits.

## Downloads

| Platform | Release asset | How to use it |
| --- | --- | --- |
| Windows | `NextGlance-0.6.56-Windows.exe` | Run the portable executable. |
| Android | `NextGlance-0.6.56-Android-debug.apk` | Install the debug APK. Existing debug installations with the same signing identity can update in place. |
| Nextcloud Server | `NextGlance-0.6.56-Nextcloud.tar.gz` | Install the packaged app in your custom-app directory. It includes the compiled assets and matching source. |

The Nextcloud app targets Server 34 and 35. Live installation acceptance is still pending on both versions. [Installation, update and rollback guide](https://github.com/Byter3/nextglance/blob/v0.6.56/web/DEPLOYMENT.md)

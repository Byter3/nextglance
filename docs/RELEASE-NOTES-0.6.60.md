# NextGlance 0.6.60

This source update covers four versions since the 1 December GitHub release, `v0.6.56`. The current Android, Windows and Nextcloud clients are 0.6.60. The three 0.6.60 packages were built locally. The downloadable GitHub release is 0.6.56. [Local package names and checksums](RELEASES.md) · [Published downloads](https://github.com/Byter3/nextglance/releases/tag/v0.6.56)

| Version | What changed |
|---|---|
| 0.6.57 | On Windows, scheduling a Deck card now succeeds after an unrelated card edit. If another user changes the same dates, Retry checks the current schedule and keeps the draft available for review. |
| 0.6.58 | Opening Android or returning from another app shows the saved view and checks enabled sources and planner data for changes. The cloud icon reports progress or a wait for Wi-Fi. Manual-only sources and the six-hour periodic default retain their settings. |
| 0.6.59 | Notes follows List in every Space and My overview. Quick note supports native category folders, nested paths and Files tags. Windows and Android offer a Notes collection or a single sticky. Windows adds distinct task, event and Deck card layouts, including the card's explicit subtasks. Android shows locally queued dated tasks in Calendar and its widget, and its background readers handle valid empty Deck stacks, Calendar revision races and eligible Notes refreshes. |
| 0.6.60 | Opening and updating the six planner pages does less repeated work. Eligible native creates close their forms when saved locally, and task or event delete confirmations close when removal is confirmed. Android reads saved appointments as the viewport moves, gives visible dates priority and limits extra reads on crowded weeks. |

## What changed in use

- On the test phone, five consecutive refreshes of an already-synced account brought all five sources to a fresh successful check in **4.32–5.47 seconds**. One live task appeared locally in **577 ms**, reached Nextcloud in **8.21 seconds**, and took **1.08 seconds** to delete through the confirmation dialog.
- During rapid cold-start Calendar swipes, populated dates appeared empty in **55 of 157** forward-first samples before the fix and **9 of 167** afterward. The backward-first comparison went from **138 of 175** to **13 of 248**. The longest pause on an already-open Calendar during sync fell from **1,033 ms to 267 ms**.
- In the 10,000-record Windows fixture, the task creation dialog went from **335–388 ms to 63–64 ms** to close. Updating an unrelated note stopped rebuilding the contents of four open floating windows. In the packaged Web Calendar fixture, median time from clicking the tab to painting it fell from **521 ms to 196 ms**.

A cold Calendar open on the phone still took **4.17–5.46 seconds**. Some dates were briefly empty during fast movement, and the forward cold-swipe 95th-percentile frame interval went from 100 to 150 ms. One background Calendar/Tasks check took **48.7 seconds** even with zero event bodies downloaded. Manually triggering Android's scheduler verified closed-app execution. Natural six-hour wake timing, a repeat on the tablet and live Nextcloud Server 34/35 acceptance are still open. [Measurement conditions and results](NOTES-AND-PERFORMANCE-PLAN.md) · [Maintainer handoff](MAINTAINER-HANDOFF.md)

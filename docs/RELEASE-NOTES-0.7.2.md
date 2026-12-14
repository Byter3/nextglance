# NextGlance 0.7.2

14 December 2026 · Changes since the 0.6.64 source update

The Windows portable and signed Android debug APK were built locally. The installed Nextcloud package remains at 0.7.1. This source update includes the shared interface and browser changes after that archive. The browser continues to use the signed-in session for online edits. [Package history](RELEASES.md) · [User guide](GETTING-STARTED.md) · [Maintainer handoff](MAINTAINER-HANDOFF.md)

## Save changes while other work continues

In Windows and Android, move an ordinary personal event and immediately delete it. Once you confirm, the item disappears after the device has saved the request. The cloud menu shows **Pending deletion** while the app finishes the move and deletes the version it just wrote. The same ordering protects ordinary task edits. You can continue working on other items.

NextGlance keeps a recoverable copy for review. A collaborator's change, a permission change or an uncertain earlier write can stop delivery. Check the cloud menu before trying again. A lost delete reply triggers a check for the original item. Invitations, repeating series and new items still awaiting their first confirmation have separate safeguards.

## See what needs attention

- Open **Overview → Priorities** for a matrix of open tasks and Deck cards with the current page filters. Follow the dependency arrows to the named items or schedule work from a card. Bookings leave the quadrant unchanged.
- Choose **High priority** in Details or during creation. NextGlance uses native task priority and categories or a board's Deck label. The main menu lets you change the initial 48-hour urgency window and choose between a red flag and a quadrant icon.
- Overview starts in **Timeline / Calendar** and remembers the last mode per Space on this device. The switch shares the toolbar with navigation. Drag Timeline column dividers to resize them. Use the inspector to jump to the same item on Board.

## Create and organize work

- **Dependencies** offers one search across tasks and cards and a full creation form. Pick **Waits for** or **Needed by**. Subtasks keep their own parent assignment. The app checks delayed Deck responses before asking you to retry.
- **Deck** keeps the completion checkmark and stack separate. Choose **Move to Done** for a stack move. **Archive card** asks for confirmation. **Post comment** has a visible button.
- **Calendar** has updated date and time controls and a preview of repeat starts. Supported recurring personal appointments allow deleting one occurrence or the whole series. Review the scope carefully. The entire series includes past occurrences.
- **Notes** supports creating nested folders, browsing empty folders and deleting a reviewed note. Related items stay intact.

## Performance and recovery

Windows keeps its download logic. Floating windows share more preparation work, skip unchanged rows and avoid redrawing all groups when one List group changes. In a controlled test at 12 updates per second, the 100-group List renderer went from 11.55% to 4.55% of one logical CPU. Scrolling still uses GPU time, especially with glass surfaces.

Android checks for changes on return. If a check is interrupted, eligible source families can continue through Android's scheduler. Manual refresh can recover an incomplete save once and report any remaining stale data. Widget readers now look up pending edits under the same account key as the upload queue. A full history refresh or changed Deck projection can still be expensive.

## Verification and limits

The Windows tests used an isolated profile, a fictional server and the packaged portable. The destructive edit tests used simulated services.

On the signed update, all five sources confirmed in 5.070–8.203 seconds across five warm tablet refreshes, with a median of 5.231 seconds. Android resumed interrupted checks after leaving the app. Calendar/Tasks published in 1.171 seconds when it could reuse the saved index. Deck took 27–33 seconds after dispatch.

**Remaining Android delay.** In a second test Android restarted the service and Deck published with the UI closed. Calendar/Tasks waited in the system queue for over five minutes. We requested dispatch with all constraints enforced. The worker could not verify the saved index and took 75.221 seconds to publish, despite downloading zero event bodies. It processed about 34 MB locally.

A periodic widget update after an external edit, real collaborative edits, power management and server compatibility still need their own checks. See [measurements and remaining checks](RESPONSIVENESS-AND-UX.md) and [the verification ledger](../specs/FEATURE_PARITY.md#ordered-local-edits-and-sync-continuity).

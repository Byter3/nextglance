# NextGlance 0.6.61

Changes since 0.6.60 (`b2cc011`). Android uses versionCode 63 and the Windows file version is 0.6.61.63.

## Notes and Markdown

Browse native Notes categories as folders, including intermediate folders in nested paths. The selected folder also supplies the starting location for quick capture. Note tiles use an opaque surface and show readable attached work. Choose a note colour independently of its folder and Files tags. The colour is synchronized through the existing planner metadata.

Use the formatted editor to write and edit Markdown. Inline highlighting is stored in the note itself. Existing notes retain their underlying Markdown when opened without editing. Unsupported formatting has a lossless fallback. Nextcloud Notes continues to own the note and its native revision.

## Dependencies and subtasks

Open a card’s **Dependencies** tab to create a subtask, assign an existing task or convert checklist entries. A newly created subtask appears under its card. The creation receipt gives a retry the original task identity if Nextcloud accepted the request before the response was lost.

Choose **Create prerequisite** for work the current item waits for, or **Create dependent item** for work that needs the current item first. The creation form shows the intended direction before submission. An ordinary dependency leaves each task’s parent and Timeline position independent.

## Windows floating windows

Create items directly from floating views and item windows using the full creation form. The window uses the current account and its permitted destinations. Item windows follow the item colour. A Deck card shows each explicit subtask as a separate task row.

## Android background Calendar and Tasks

A background job could finish downloading changes and then run out of time preparing the saved view. This release reduces repeated work on the device, keeps verified collection information through interruptions and retries a recoverable failure while preparing that view. Diagnostics now distinguish local processing from network failures. Notes widgets also display bounded formatted excerpts, the note colour and readable attached work.

On the tablet running the final APK with the app backgrounded, the normal worker completed in 47.7 seconds when the collection discovery result differed. It downloaded zero event bodies but spent 31.6 seconds processing the saved view locally. The repeat completed in 5.2 seconds and skipped that local work. In a separate matched diagnostic run, rebuilding the view fell from 57.5 to 52.2 seconds and local input fell from 42.2 to 35.2 MB. These jobs were manually dispatched through Android's scheduler. A natural six-hour wake and widget delivery still need device verification.

## Dragging Calendar and Timeline items

Hold an editable event, then drag to move it. Android's long-press signal can arm the event directly. If the screen is busy and movement arrives before the application's hold timer runs, the original touch timestamps determine whether to drag the item or scroll the page. A quick swipe still scrolls. A second finger cancels the edit and starts the pinch gesture. While a saved Space is opening, a held item can become editable as its permissions are verified. The app checks that it is still the same item and that its dates and revision still match before saving the move.

On the tablet running the final APK, held items followed the drag on the Calendar all-day band and the Timeline event band even while the screen was busy. The device checks cancelled before saving to protect existing appointments. Separate browser tests confirmed that dropping a fictional event saved exactly one move and kept the viewport in place.

[Package checksums](RELEASES.md) · [Verification and remaining checks](../specs/FEATURE_PARITY.md) · [Maintainer handoff](MAINTAINER-HANDOFF.md)

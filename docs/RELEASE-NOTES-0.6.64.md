# NextGlance 0.6.64

This source update brings the changes from 0.6.62, 0.6.63 and 0.6.64 together for Windows, Android and the installed Nextcloud app. The latest local packages have Windows file version 0.6.64.66, Android versionCode 66 and Nextcloud app version 0.6.64. GitHub’s downloadable packages are from 0.6.56. [Checksums by version](RELEASES.md) · [Published downloads](https://github.com/Byter3/nextglance/releases/tag/v0.6.56)

## Working with cards and calendar events

- **Deck discussions.** Open a card’s **Comments** tab to read and post. Replies show their authors, and **Details → Assigned to** shows assignees’ avatars with initials when a thumbnail is unavailable. A failed discussion read can be retried on the same card.
- **Recurring appointments.** Open an event and choose **This occurrence** to change one date or **Entire series** for shared details. Existing exceptions keep their own edits. Unsupported recurring operations open in Nextcloud.
- **Connection status.** Settings distinguishes a server that cannot be reached from a refresh that succeeded for only some sources. It preserves the last successful check and identifies a recognised connection refusal for sources, planner data and Deck discussions.

## Notes and Windows floating windows

- The formatted editor for notes and Deck descriptions handles lower-level headings, angle-bracket web links and email links. Note previews retain Markdown paragraphs, links and checklists. Notes without a chosen colour use a neutral surface.
- A floating Notes collection can follow one native folder and offer that folder for new notes. A popped-out Deck card opens with its explicit subtasks visible as individual rows. The **+** button opens a separate creation window and leaves the pinned item available.

## Android background Calendar and Tasks sync

Android gives the local save step its own time budget after a background download. Recovery can reuse verified local data when further documents are needed for processing. In four recorded unchanged runs on the 0.6.63 tablet build, the app reused nine collection checkpoints, downloaded zero event bodies and completed in 5.4–14.0 seconds. The tests included dismissing the app from Recents. A natural scheduled wake and a physical 0.6.64 acceptance run remain to be verified. [Background sync evidence](ANDROID-BACKGROUND-SYNC.md) · [Maintainer handoff](MAINTAINER-HANDOFF.md)

## Documentation

The user guide follows a fictional design team from choosing sources through scheduling, Notes and Deck discussions. Its eight screenshots use the production renderer. The widget guide adds two actual Windows floating-window captures. Both demos run locally so contributors can reproduce the pictures without an account. [User guide](GETTING-STARTED.md) · [Widgets and floating windows](WIDGET-EXAMPLES.md) · [Screenshot instructions](README.md#reproduce-the-guide-screenshots)

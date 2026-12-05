# NextGlance inside Nextcloud

NextGlance is an app in Nextcloud's own navigation, using the account already signed in. It shares the Windows/Android planner views, rules and metadata. It is **online-only**, with no second login, offline content store or pending-write queue.

The illustrated guide covers Spaces, source groups, pages and platform differences. [Getting started](../docs/GETTING-STARTED.md)

The 0.6.61 installable package is local at `web/release/NextGlance-0.6.61-Nextcloud.tar.gz`. The GitHub release with a downloadable server package is 0.6.56. Nextcloud 34.x and 35.x are the targets. Installation and live-session checks are pending on both versions. [Installation, update and rollback](DEPLOYMENT.md) · [Package checksums](../docs/RELEASES.md) · [0.6.56 downloads](https://github.com/Byter3/nextglance/releases/tag/v0.6.56)

In 0.6.60 the Board renders long columns in windows as you scroll. Saving an existing note reuses the other displayed items. Browser fixture results and the remaining live-server checks are recorded in the [parity ledger](../specs/FEATURE_PARITY.md).

Open **Notes** after **List**. Use **Quick note** to save directly to Nextcloud Notes. Enter a folder such as `Projects/Reviews` to file it in a nested category. You can apply Nextcloud Files tags during creation and filter the page by folder, favorite or tag. The folder pane includes parent folders. Each opaque note tile shows its chosen colour and readable attached work. Opening a note loads its current text into the same formatted editor used elsewhere, with coloured highlighting for notes. If assigning tags fails after a note was created, retry the tags on the saved note.

## Architecture

- `appinfo/`, `lib/`, `templates/`: authenticated PHP host and session endpoint. Internal app ID: `nextglance`; namespace: `OCA\Nextglance`.
- `src/`: same-origin session transport, online-only `WorkspaceApi` adapter and entry point. Nextcloud enforces native permissions and request-token protection. No credential proxy or browser password store.
- Shared `packages/`: Vue views, pure core, native Nextcloud protocol and folder metadata client. Native data stays in Calendar/Tasks/Deck/Notes/Files; organization stays in `/Workspace/Nextspace/` (schema 2, folder protocol 1).
- `scripts/`: Web-only CSS scoping and explicit archive packaging. Nextcloud's navigation/theme remain outside the embedded planner.

Browser memory can speed repeated reads while the page is open. Losing connection disables writes; session expiry hides private state. Reloading requires the server. Cookies belong to the existing Nextcloud session, not an offline database.

You can add incoming and outgoing dependencies when creating a Task or Deck card. Choose candidates from the current Space. The new item opens in its inspector. The Task and Calendar creation forms accept tags and suggest names already loaded from your sources. Tasks created from a Deck card start with the card's tag names, and you can edit the selection before saving.

Calendar supports Busy and Free availability and daily, weekly, monthly and yearly repeat presets. An editable series opens with its original start and end dates, even when you select a later occurrence.

The item side panel uses labeled icons for **Details**, **Schedule**, **Dependencies** and **Attachments** when available. Open a Deck card’s **Comments** tab to read its discussion, including on read-only boards. **Load older comments** shows the next page. **Refresh** checks for new comments.

On Timeline, a task created from a card checklist appears under its parent. Use **Dependencies** to manage subtasks and dependencies independently. For example, an external approval can block the card and keep its own row. The List page groups work by due date. Select a group heading to fold or expand it.

Calendar starts with the recent period. Navigating to older or later dates loads that period on demand, including the edges of a month grid. These requests read Calendar only; they do not reload Tasks or Deck or download the intervening years. The page retains its recent data and one additional date range in memory. A failed or incomplete read remains retryable. Refresh and session expiry invalidate that extra coverage.

The page opens after Nextcloud verifies the session. Timeline sources can appear while separate planner settings, Notes and Collectives finish loading. When Timeline or Overview detects a source change, **Refresh Timeline** reloads the current Space and date range. The full source refresh is still available from Settings. This works for native calendars, lists and boards shared through Nextcloud.

Board and Timeline filters can hide completed Tasks and Deck cards after a chosen number of days. Both default to 14 days and remember their settings independently in the browser. Choose All to retain completed work or 0 to hide it.

Settings & connection → Appearance lets you choose which weekdays receive weekend shading. Saturday and Sunday are the defaults. This small appearance preference is saved in the browser for every Space and page; no planner records or offline content are stored with it.

Filters are shared by account, Space and page, including My overview. They use the separate `/Workspace/Nextspace/view-preferences.json` file; the current page, dates and panel layout remain local presentation choices. The Web app keeps no offline copy or pending-write queue. Conflicting filter edits remain available for review rather than overwriting another device.

## Current boundaries

The adapter covers native source reads, planner organization, task/card/note edits and native event creation, editing and deletion. Actual enabled operations depend on source permissions and the host capability list. Use Nextcloud Calendar to edit individual occurrences, recurring invitations, or series with exceptions or unsupported patterns, and to delete recurring series.

Deck cards offer task linking, task creation and checklist conversion. Shared creation receipts are confirmed in the planner folder before the native task is created; a retry reuses its native request identity and repairs a failed link. These receipts are stored on the server, not in an offline browser queue.

**Create and link a calendar booking in one operation remains disabled** until the Web host has durable recovery for a booking created before its planner-link write fails. You can create an event normally, then use **Link existing event**. No silent metadata replacement for a failed native write is permitted. Collective content uses the native read path; collaborative editing stays in Nextcloud.

Automated protocol/controller/component fixtures and shared vectors are separate from server installation, real-user session expiry, CSRF middleware, optional-app compatibility and performance acceptance. See [FEATURE_PARITY](../specs/FEATURE_PARITY.md#nextcloud-web-host--web-01-2026-11-14) for the evidence and outstanding gates. This is not yet a claim of full Windows/Android feature parity.

## Fast development checks

From the repository root, after installing the locked workspace dependencies:

```powershell
pnpm --filter @nextspace/nextcloud typecheck
pnpm --filter @nextspace/nextcloud test
pnpm --filter @nextspace/nextcloud test:ui
```

PHP host checks need a PHP 8.2+ CLI (`PHP_BINARY` can point to it). When PHP is unavailable, the native PHP tests report a skip; that is not a passing PHP check.

The UI test uses a fictional Nextcloud host fixture, not a live account. Install its Chromium browser once with `pnpm exec playwright install chromium`; Linux runners may also need [Playwright's system dependencies](https://playwright.dev/docs/browsers#install-system-dependencies). To use an already installed browser instead, set `PLAYWRIGHT_CHANNEL` to a supported channel such as `msedge` or `chrome` before running `test:ui`. No browser is installed automatically by the test.

Do not run full asset builds during iterations; the [deployment guide](DEPLOYMENT.md) gives the one-time milestone build/package commands.

## License and distribution

Project-owned code is [AGPL-3.0-or-later](../LICENSE); dependencies retain their own [license obligations](../NOTICE.md). The manual package includes matching source and a **Source code** settings link. Source and server app are intended to be free of charge; store clients may be paid.

The server package is unsigned and supports manual installation. A Nextcloud App Store listing would require signing, compatibility testing and submission. [Nextcloud publishing requirements](https://docs.nextcloud.com/server/stable/developer_manual/app_publishing_maintenance/publishing.html)

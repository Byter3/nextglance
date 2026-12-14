# NextGlance inside Nextcloud

Open **NextGlance** from Nextcloud's app navigation. It uses the account already signed in. Your native calendars, task lists, Deck boards, notes and Collective pages appear according to that account's permissions. Spaces and relationships use the same planner files as Windows and Android. This client requires a live connection. [Illustrated guide to the six planner pages](../docs/GETTING-STARTED.md)

The local 0.7.1 archive is `web/release/NextGlance-0.7.1-Nextcloud.tar.gz`. The app targets Nextcloud Server 34.x and 35.x. Real-server installation, session handling and integration checks remain open on both majors. [Installation, update and rollback](DEPLOYMENT.md) · [Release record](../docs/RELEASES.md) · [Published downloads](https://github.com/Byter3/nextglance/releases)

## Choosing what to work on

Open **Overview → Priorities** to sort open tasks and Deck cards into four quadrants. Choose **High priority** in an item's **Details** to change its native task priority or Deck label. The main menu lets you adjust the initial 48-hour urgency window. The browser remembers which Overview mode you last used in each Space.

Select the name beside a dependency arrow to inspect the related item. An arrow pointing **toward** the bar shows a prerequisite. An arrow pointing **away** shows what depends on the current item. Hover over the name for the full relationship.

Open a task or Deck card and choose **Jump to Board** to find it in the current Space. Board filters still apply. In **Timeline / Calendar**, drag the divider after **Tasks & cards**, **Status** or **Due** to resize that column.

## Opening and refreshing a Space

The page checks the Nextcloud session before showing private data. Timeline sources can appear while planner settings, Notes and Collectives finish loading. When a change is detected in Timeline or Overview, **Refresh Timeline** checks the current Space and date range. **Settings & connection → Refresh sources** runs the full source check. Settings reports **Nextcloud unreachable** for a network failure across all reporting sources and **Source refresh incomplete** for mixed results.

Calendar starts with recent dates. Navigating into another period reads those dates, including the edges of a month grid, independently of Tasks and Deck. While the page is open, it keeps recent Calendar data and at most one extra date range in memory. An incomplete read can be retried. Refresh and session expiry invalidate the extra coverage.

The browser disables writes while offline. After session expiry it hides the private view and asks you to sign in through Nextcloud again. Reloading requires the server. Page and Space filters synchronize through `/Workspace/Nextspace/view-preferences.json`. Local presentation settings include weekend shading and the independent Board and Timeline completed-item age limits (both initially 14 days).

## Editing native items

This list describes the current source. **New folder**, **Delete note**, **Move to Done**, **Archive card**, priority at creation, and deleting a repeat occurrence or an entire series were added after the 0.7.1 web archive. They require a newer package and server verification. The browser continues to require a connected session. Local upload queues are available in the Android and Windows clients.

- **Notes.** Use **New folder** at Notes root or inside a folder. You can browse empty folders. Use **Quick note** to create a note, choose a nested category such as `Projects/Reviews` and add Files tags. Filter by folder, favourite or tag. Open a note for formatted editing. If tagging fails after a successful creation, retry the tags on the saved note. **Delete note** removes the confirmed note and leaves related work intact.
- **Deck cards.** **Mark done** sets completion. **Move to Done** changes the stack independently. **Archive card** removes a confirmed card from active work while keeping related items.
- **Dependencies.** Choose **Link existing** to search tasks and Deck cards together, or **Create new** to start a task or card. Check the direction before saving. **Waits for** lists prerequisites. **Needed by** lists work that depends on the selected item. Adding a dependency leaves the parent assignment unchanged.
- **Subtasks.** Use **Create subtask**, **Link existing task** or **From checklist** on a Deck card. A task made from a checklist appears under its parent in Timeline. Task creation can inherit editable tag names from a card. Checklist creation receipts in the planner folder let a retry verify the same native task and finish its link.
- **Deck discussions.** Open **Comments** on a saved, readable card, including a card on a read-only board. **Load older comments** pages through earlier messages. **Retry** repeats a failed read. If delivery of a post is uncertain, refresh the discussion before deliberately sending the draft again. Assigned users and comment authors show an avatar or initials.
- **Calendar.** Set Busy or Free and choose a supported repeat preset. For a writable recurring appointment without scheduling participants, choose **This occurrence** to change or delete one appointment or **Entire series** to edit the master or delete all occurrences. The series editor opens on the master's dates, even when you selected a later appointment.

## Current boundaries

The browser uses the online Nextcloud session for supported reads and edits. It has no persistent private record cache or offline upload queue. Work that requires multiple durable steps differs by host. To schedule work from this client, create the event, then choose **Link existing event**. The one-step create-and-link action requires a durable recovery journal. Use Nextcloud Calendar for recurring invitations and unsupported series changes. Open a Collective in Nextcloud for collaborative editing. [Behavior contract](../specs/BEHAVIOR_SPEC.md) · [Verification ledger](../specs/FEATURE_PARITY.md)

## Architecture and fast checks

The PHP app ID is `nextglance`, with namespace `OCA\Nextglance`. The PHP shell exposes the planner page and a protected session endpoint. Browser requests use the same origin, installation path, session cookie and request token. The frontend mounts shared Vue views within Nextcloud's content area. Native Nextcloud apps own their records. Workspace schema 2 uses folder protocol 1 under `/Workspace/Nextspace/`. [PHP routes](appinfo/routes.php) · [Session transport](src/session-transport.mjs) · [Controller](src/session-controller.mjs)

With locked workspace dependencies installed, run the applicable checks from the repository root.

```powershell
pnpm --filter @nextspace/nextcloud typecheck
node --test web/tests/spec-vectors.test.mjs web/tests/session-controller.test.mjs web/tests/native-session.test.mjs
node --test web/tests/session-transport.test.mjs web/tests/calendar-window.test.mjs web/tests/php-host.test.mjs
node --test web/tests/scoped-sync-volume.test.mjs
pnpm --filter @nextspace/nextcloud test:ui
```

### Single-item publication check

On 14 December 2026 a desktop Node fixture exercised the installed session controller with 2,000 fictional tasks, 7,900 events, 100 Deck cards, one subscriber and immutable display rows. Across six task completion and six Deck dependency saves, the previous path took 111–143 ms per operation and retained no display row references. Reusing verified identities for unchanged native locators took 1.5–3.7 ms and retained 9,999 rows per save. The [volume regression](tests/scoped-sync-volume.test.mjs) checks row reuse, dependency resolution and planner writes. The timings cover the in-memory controller and fake source calls only. Browser layout, network and Nextcloud Server 34 and 35 still need independent measurement.

The PHP fixtures and syntax checks need a PHP 8.2+ CLI (`PHP_BINARY` can select it). The test runner reports skipped PHP cases when it cannot find PHP. The UI fixture starts its own loopback development server. To use an installed Chrome or Edge, set `PLAYWRIGHT_CHANNEL` to `chrome` or `msedge`. Alternatively, install the Playwright Chromium binary with `pnpm exec playwright install chromium`. The package's `test` script runs all its Node suites. [Web development instructions](AGENTS.md)

The unsigned manual package includes matching source, project and dependency notices. **Source code** in Settings downloads the source archive. Project-owned code is released under AGPL-3.0-or-later. [License](../LICENSE) · [Third-party notices](../NOTICE.md)

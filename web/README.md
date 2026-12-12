# NextGlance inside Nextcloud

Open **NextGlance** from Nextcloud's app navigation. It uses the account already signed in. Your native calendars, task lists, Deck boards, notes and Collective pages appear according to that account's permissions. Spaces and relationships use the same planner files as Windows and Android. This client requires a live connection. [Illustrated guide to the six planner pages](../docs/GETTING-STARTED.md)

The local 0.6.64 archive is `web/release/NextGlance-0.6.64-Nextcloud.tar.gz`. The app targets Nextcloud Server 34.x and 35.x. An isolated browser session exercised the packaged JavaScript. Real-server installation, session handling and integration checks remain open on both majors. [Installation, update and rollback](DEPLOYMENT.md) · [Release record](../docs/RELEASES.md) · [Published downloads](https://github.com/Byter3/nextglance/releases)

## Opening and refreshing a Space

The page checks the Nextcloud session before showing private data. Timeline sources can appear while planner settings, Notes and Collectives finish loading. When a change is detected in Timeline or Overview, **Refresh Timeline** checks the current Space and date range. **Settings & connection → Refresh sources** runs the full source check. Settings reports **Nextcloud unreachable** for a network failure across all reporting sources and **Source refresh incomplete** for mixed results.

Calendar starts with recent dates. Navigating into another period reads those dates, including the edges of a month grid, independently of Tasks and Deck. While the page is open, it keeps recent Calendar data and at most one extra date range in memory. An incomplete read can be retried. Refresh and session expiry invalidate the extra coverage.

The browser disables writes while offline. After session expiry it hides the private view and asks you to sign in through Nextcloud again. Reloading requires the server. Page and Space filters synchronize through `/Workspace/Nextspace/view-preferences.json`. Local presentation settings include weekend shading and the independent Board and Timeline completed-item age limits (both initially 14 days).

## Editing native items

- **Notes.** Use **Quick note** to create a note, choose a nested category such as `Projects/Reviews` and add Files tags. Filter by folder, favourite or tag. Open a note for formatted editing. If tagging fails after a successful creation, retry the tags on the saved note.
- **Deck and Tasks.** Use **Dependencies** to create or assign a subtask or add an incoming or outgoing dependency. A task made from a checklist appears under its parent in Timeline. A dependency can keep its own row. Task creation can inherit editable tag names from a card. Checklist creation receipts in the planner folder let a retry verify the same native task and finish its link.
- **Deck discussions.** Open **Comments** on a saved, readable card, including a card on a read-only board. **Load older comments** pages through earlier messages. **Retry** repeats a failed read. If delivery of a post is uncertain, refresh the discussion before deliberately sending the draft again. Assigned users and comment authors show an avatar or initials.
- **Calendar.** Set Busy or Free and choose a supported repeat preset. For a writable recurring appointment without scheduling participants, choose **This occurrence** to change one appointment or **Entire series** to edit the master. The series editor opens on the master's dates, even when you selected a later appointment.

## Current boundaries

The browser uses the online Nextcloud session for supported reads and edits. It has no persistent private record cache or offline upload queue. Work that requires multiple durable steps differs by host. To schedule work from this client, create the event, then choose **Link existing event**. The one-step create-and-link action requires a durable recovery journal. Use Nextcloud Calendar for recurring invitations, unsupported series changes and series deletion. Open a Collective in Nextcloud for collaborative editing. [Behavior contract](../specs/BEHAVIOR_SPEC.md) · [Verification ledger](../specs/FEATURE_PARITY.md)

## Architecture and fast checks

The PHP app ID is `nextglance`, with namespace `OCA\Nextglance`. The PHP shell exposes the planner page and a protected session endpoint. Browser requests use the same origin, installation path, session cookie and request token. The frontend mounts shared Vue views within Nextcloud's content area. Native Nextcloud apps own their records. Workspace schema 2 uses folder protocol 1 under `/Workspace/Nextspace/`. [PHP routes](appinfo/routes.php) · [Session transport](src/session-transport.mjs) · [Controller](src/session-controller.mjs)

With locked workspace dependencies installed, run the applicable checks from the repository root.

```powershell
pnpm --filter @nextspace/nextcloud typecheck
node --test web/tests/spec-vectors.test.mjs web/tests/session-controller.test.mjs web/tests/native-session.test.mjs
node --test web/tests/session-transport.test.mjs web/tests/calendar-window.test.mjs web/tests/php-host.test.mjs
pnpm --filter @nextspace/nextcloud test:ui
```

The PHP fixtures and syntax checks need a PHP 8.2+ CLI (`PHP_BINARY` can select it). The test runner reports skipped PHP cases when it cannot find PHP. The UI fixture starts its own loopback development server. To use an installed Chrome or Edge, set `PLAYWRIGHT_CHANNEL` to `chrome` or `msedge`. Alternatively, install the Playwright Chromium binary with `pnpm exec playwright install chromium`. The package's `test` script runs all its Node suites. [Web development instructions](AGENTS.md)

The unsigned manual package includes matching source, project and dependency notices. **Source code** in Settings downloads the source archive. Project-owned code is released under AGPL-3.0-or-later. [License](../LICENSE) · [Third-party notices](../NOTICE.md)

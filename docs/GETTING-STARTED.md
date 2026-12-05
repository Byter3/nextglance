# NextGlance: a practical guide

Updated for **NextGlance 0.6.61** on Windows, Android and Nextcloud. The screenshots use fictional data and show an earlier version of the interface. [Public 0.6.56 downloads](https://github.com/Byter3/nextglance/releases/tag/v0.6.56)

## Start here

On **Windows or Android**, open **Settings & connection** and connect your Nextcloud account. Android offers **Continue with Nextcloud Files** or browser sign-in. The **Nextcloud Web app** uses your existing Nextcloud login and needs a connection; there is no separate sign-in or offline mode.

On Android 0.6.32 and later, switch a saved Nextcloud Files connection through **Settings & connection → Use direct connection**. Sign in to your server in the browser with the same Nextcloud user. NextGlance keeps your account, saved data, and background sync settings. Foreground and background sync then connect directly to your server.

**My overview** brings your accessible sources together. Its filters still apply. If an item seems missing, check source visibility, assignments and status filters. To organize this overview without making a Space, use **My overview → ⋯ → Group sources**.

In 0.6.23 and later, use **Settings & connection → Appearance → Weekend days** to change which dates are shaded. Saturday and Sunday are selected by default. Each installation remembers its own choice.

## 1. Space: choose which sources belong together

Open navigation, choose **+ beside Spaces**, name the Space **Work**, and select Work tasks, Work Deck and Work calendar.

![Work Space shows its selected work sources; Home tasks remain outside it.](images/guide/01-space-view.png)

Work’s pages show items from the selected sources wherever they apply. For example, Board shows the Work tasks and Deck cards, and Notes shows notes included in that Space. Home tasks remain in My overview. Use Work’s **⋯ menu** to change sources or **Delete Space**. Deleting a Space keeps the original items.

## 2. Source group: combine related sources under one heading

Within Work, open **Group sources**, create **Delivery**, and assign the three Work sources.

![Delivery combines one-day tasks and longer Deck card ranges; connectors show which work depends on which task.](images/guide/02-source-group-view.png)

Timeline and Overview now group their rows under Delivery. Select Delivery in navigation to focus on those sources. Each item keeps its source color and permissions. This grouping affects Work only—not another Space or My overview. **Narrow by tags** can include just part of a source.

In these examples, each task takes one day; Deck cards represent the larger assignment. The Timeline connectors show task-to-card dependencies. Use **Dependencies → Link task** on a card to connect your own tasks.

## 3. Project: focus on a particular outcome

Choose **Add project** from Work’s menu. Name it **Project A**, select its sources and choose its native project tag under **Narrow by tags**.

![Project A shows matching tagged cards from a Deck board shared with Project B.](images/guide/03-project-view.png)

Project A and Project B can share a calendar or Deck board while showing different tagged items, including future matches. Several selected tags mean **any** matching tag. You can also add individual items from their details. Projects remain inside their Space and can sit within a source group.

## Overview: work and bookings together

![Overview aligns the work timeline above the calendar, with linked tasks, a Deck card and its review booking highlighted.](images/guide/04-overview.png)

**Overview** puts task/card dates above calendar bookings on the same date axis. Select or hover an item to highlight linked work across the panes. Here, one-day tasks support a longer Deck card, and its linked review is an actual calendar booking. Work dates and booked time remain separate.

## Board: keep linked tasks with their card

Standalone tasks use a compact row with the title, source list and due date. The circle identifies a task and the kanban folder identifies a Deck card. Hover or focus a task to reveal its details.

Enable **Group linked tasks** in the Board toolbar (or its menu on smaller screens). Tasks the card waits for appear above it, such as **Gather reference images**; tasks that need the card appear below it, such as **Share design summary**.

An explicit subtask belongs to its parent card. In the card’s **Dependencies** tab, choose **Create subtask** to make a new task, **Link existing task** to assign one you already have, or **From checklist** to convert checklist entries. To record a work dependency, choose **Create prerequisite** under **Waits for**, or **Create dependent item** under **Needed by**. A task connected only by a dependency keeps its own Timeline row even when Board shows the two items together.

Under **Board → Filters → Completed items**, choose how long completed tasks and cards stay visible. The default is 14 days. You can set another number of days, hide completed items, or show them all.

**Timeline → Filters → Completed items** has the same 14-day default and remembers its own setting.

![Board shows linked tasks stacked around Deck cards, including an expanded stack and a clearly crossed-out completed task.](images/guide/05-board-linked-tasks.png)

Tasks peek out from behind the card until you hover or select it; the stack then expands so you can read them. Completed tasks are crossed out. Completed Deck cards stay visible; archived cards are hidden. Completed tasks linked to a visible card remain visible even when other completed tasks are hidden. On touch, hold the card before dragging it—the card follows your finger and highlights its destination.

## Notes

Open **Notes** after **List** in My overview or a Space. Choose a folder, a Files tag or **Favorites** to narrow the collection. Open a note to read or edit its Markdown. **Quick note** uses the first line as the title when you leave the title empty. Type a nested folder such as `Production/Reviews`, choose tags, then save. Nextcloud Notes holds the text and folder. Nextcloud Files holds the tags.

The folder pane includes the parent folders of nested categories. Select a folder before choosing **Quick note** to start a note there. A note tile shows its attached tasks, cards and events when they are readable in the current Space. Open the note to select a colour or restore its default. In the formatted editor, select text to apply or remove a coloured highlight. A note's overall colour and its highlighted text are independent.

On Android, add a NextGlance home widget, choose **Notes** and select a folder or a single note. Tap a sticky to open it. On Windows, use **Floating windows** in the main menu for a collection. It shows a title and excerpt for each note. Select one to open its own editable sticky, or use **Quick note** to add to the collection. The window frame uses frosted glass when Windows transparency is available. The notes in a collection use opaque surfaces. Use the creation button in any floating view or popped-out item to open the full item form in that window. The available destinations follow the window’s account and Space.

## Everyday planning

**Adjust a Calendar item on Windows.** To finish a booking at 16:00 while keeping its start at 14:00, drag its bottom edge to 16:00 and release. Drag its top edge to adjust the start. In the all-day lane or Month view, use the left and right edges to change dates. Drag the middle to move the whole interval. Press Escape before releasing to cancel. A single-date deadline has no duration to resize.

**Move an event on a touchscreen.** In Calendar or Timeline, hold the editable event until its outline appears, then drag. Lift your finger to save the new position. A short swipe scrolls through dates. A second finger cancels the edit and lets you pinch the view.

**Find information about an item.** Open it and choose a tab by its icon and name. **Details** shows the item's fields, **Schedule** covers dates and bookings, **Dependencies** shows parents, subtasks and the order of work, and **Attachments** lists attached files where supported. Open **Comments** on a Deck card to read its discussion. On narrow screens you can scroll the tabs horizontally.

**Organize tasks.** In Timeline, expand a card to see its explicit subtasks. Use **From checklist** to create subtasks from selected checklist entries. Use **Waits for** or **Needed by** when an item depends on another stage, such as a client approval. A dependency can connect items anywhere on the Timeline. In List, group items by due date and collapse any group by selecting its heading.

**Keep a view close by.** On Windows, choose **Floating windows** from navigation to save a view, or pop out an individual item from its inspector. The tray menu can reopen saved windows. On Android, add a NextGlance widget from your launcher's widget picker. Choose its Space, sources and layout. Calendar widgets offer agenda, day, week and month views.

- **Choose a page.** Overview combines the work timeline and calendar. Calendar offers **Day / Week / Month**. Timeline shows work ranges and dependencies, Board uses status columns, List groups work by due date, and Notes opens your note collection. On phones, tap the current page name to switch.
- **Calendar history:** Windows and Android default to **All history** under **Settings & connection → Calendar sync → Calendar history**. You can set a past-day limit there. In the Nextcloud app, pick an earlier date to load that part of the calendar when you need it. [DAVx⁵ past event limit](https://manual.davx5.com/settings.html#past-event-time-limit)
- **Unscheduled work:** open **Not scheduled** on Overview, Calendar or Timeline. Hide the sidebar with its header button or drag its left edge to resize. On Timeline, **Hide unscheduled items in timeline** controls chart rows independently of the sidebar. Calendar and Overview’s dated panes already omit undated work.
- **Dates and bookings** — **Edit dates** changes a task or card’s work range. On Windows and Android, **Schedule in calendar** creates a linked booking and preselects the work item’s tags. You can edit its title, description, location, reminders and tags. On Web, create the event first and use **Link existing event**. Moving a booking does not automatically move the work deadline.
- **Events:** open an event to edit its details or use **Delete event**. Supported invitations offer attendee controls or Accept/Tentative/Decline. Restricted recurring/delegated edits open in Nextcloud.
- **Tasks** — Open a task and choose **Delete task** in the inspector. Verify the task and list in the confirmation. Linked items stay available. For recurring or shared tasks that are read-only here, use Nextcloud Tasks.
- **Dependencies** — **Waits for** lists prerequisites and **Needed by** lists dependent work. Linked task rows show the current Space's unified status label and color. In a Deck card, **Create task** and **From checklist** preselect the card’s tag names for new tasks. Edit the Tags selection before submitting. **Link task** and checklist matches preserve tags on existing tasks.
- **Attachments** — Use the **×** next to a shared file in a Deck card to remove the attachment link. The file stays in Nextcloud Files or Notes.
- **Statuses and filters:** **Map statuses** customizes the current Space; **Use default** restores inheritance. **Filters → Unified statuses** limits the current page. Each page has independent filters, synchronized across devices—including My overview.
- **Find linked work:** use **Jump to** beside a linked task or event. Board/List offer Calendar or Timeline as the destination.

## Sync and troubleshooting

Spaces, groups, projects, status maps, custom ordering and saved filters sync through Nextcloud. Open pages, dates, scroll positions and panel sizes stay local. Android’s **Background sync** settings control intervals and Wi-Fi preference; Android determines when background jobs actually run.

Tap the **cloud icon** to check source and planner status and retry a failed sync. On Android, use **Settings & connection → Troubleshooting → Start recording**. Reproduce the slow action or reopen the app, then return to stop and **Save log**. The rolling capture runs for up to 24 hours and retains its last saved checkpoint across restarts. Windows offers **Performance diagnostics** for shorter captures. Both reports contain operational timings, counts and error codes with item content excluded.

On Android, **New item** opens while saved destinations are being checked. Fill in a draft and choose a destination. Create becomes available when NextGlance verifies that it can write to that destination. If a task or Deck edit reports a version conflict, **Retry edit** checks the current item. When changes overlap, use **Review item** to see the current version. You can then discard the failed attempt and make a replacement edit.

On Android with a direct connection, **Saved on this device** means an eligible edit is in the durable upload queue. NextGlance attempts the upload promptly and can resume after the app closes. Tap the **cloud icon** to see how many uploads are pending and review any failed edit. Invitations, recurring events and attachments can require a live connection. The six-hour default is for periodic background checks. Android schedules those checks according to network and battery conditions.

Android checks enabled sources and planner data when you open the app or return to it. You can browse the saved view during this check. Calendar reads nearby saved dates while you swipe. A busy week can briefly fill in when you reach it. The cloud icon reports whether the app is checking, waiting for Wi-Fi or has a change to upload. A first sync, a change in permissions or an expired checkpoint can require a longer read.

For Web installation, use the [manual deployment guide](../web/DEPLOYMENT.md). Current platform limits and unverified device/server behavior are recorded in the [parity ledger](../specs/FEATURE_PARITY.md).

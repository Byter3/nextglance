# Using NextGlance

Plan work across Nextcloud Tasks, Calendar and Deck, and keep the notes and files that explain it close by. This walkthrough uses a fictional design team in NextGlance 0.6.64. The screenshots come from the app’s shared interface running in the Windows renderer. The same pages are available on Android and in the installed Nextcloud app.

## Connect your account

On Windows or Android, open **Settings & connection**. Android offers **Continue with Nextcloud Files** and browser sign-in. To switch an existing Files connection, choose **Use direct connection** and sign in as the same Nextcloud user. In the web client, open **NextGlance** from the Nextcloud app menu while signed in.

Start in **My overview** to see accessible sources together. If expected items are missing, check the selected Space, page filters and source status in the cloud menu. [Windows setup](../win/README.md) · [Android setup](../android/README.md) · [Web installation](../web/DEPLOYMENT.md)

## Choose what belongs in a Space

1. Open navigation, choose **+** beside **Spaces** and name the Space. In this example, **Work** includes a task list, a Deck board and a calendar.
2. Open the Space’s **⋯** menu and choose **Manage Space** to change its sources. Removing the Space keeps the original Nextcloud items.
3. For a heading shared by several sources, choose **Group sources**. The team groups its three work sources under **Delivery**. You can also group sources in **My overview**.
4. To follow one project on a shared board, choose **Add project**. Select the sources, then use **Narrow by tags**. Items matching any selected tag appear in the project, including future additions.

![The Manage Space dialog includes Work calendar, Work tasks and Work Deck. Home tasks is unchecked.](images/guide/01-space-view.png)

The **Project A** board below shows matching cards on **Work Deck**. Selecting the whole Work Space also makes Project B’s cards available.

![Project A's board shows Design landing page, Build sign-up form and Review accessibility in their respective columns.](images/guide/03-project-view.png)

## Choose a page

| Page | Use it to |
| --- | --- |
| **Overview** | See work ranges above calendar bookings for the same dates. Drag the divider to give either pane more room. |
| **Calendar** | Browse day, week or month. Open a booking for its details or reserve time for a work item. |
| **Timeline** | See ranges, due dates, prerequisites and explicit subtasks. Expand a parent to reveal its children. |
| **Board** | Move through status columns, inspect checklists and group related tasks around a card. |
| **List** | Scan work by due date. Select a group heading to collapse or expand it. |
| **Notes** | Browse native Notes folders, find a note by tag or favourite, or write a quick note. |

On a narrow screen, tap the current page name to switch pages. Page filters are saved separately for each page and Space. **Map statuses** changes how the current Space displays statuses from its different sources.

## Work ranges, subtasks and dependencies

Expand **Design landing page** on Timeline. **Sketch the layout** is indented because it belongs to that card. **Gather reference images** has its own row and a connector because the card waits for it. Collapsing the card hides its explicit child. A client approval milestone can likewise be a prerequisite for several cards and keep its place on the timeline.

![The Delivery timeline shows a parent card, its indented subtask and separate rows joined by dependency arrows.](images/guide/02-source-group-view.png)

Open a card’s **Dependencies** tab to choose the relationship:

| What you want | What to do |
| --- | --- |
| A new child under this card | Choose **Create subtask**. To use entries in the card description, choose **From checklist**, select the rows and review the destination task list and tags. |
| An existing task under this card | Under **Subtasks**, choose **Link existing task**. |
| Work that must finish first | Under **Dependencies**, link an existing item or create a prerequisite. **Waits for** shows incoming work. **Needed by** shows what follows it. |

On Board, enable **Group linked tasks** to read prerequisites and follow-up tasks alongside the card. They retain their own completion and status. An expanded board stack can therefore show more work than the card’s Timeline subtree.

![Board places related tasks around Design landing page and preserves the completed task’s strikethrough.](images/guide/05-board-linked-tasks.png)

For an undated task, open **Not scheduled**. Leave **Hide unscheduled items in timeline** unchecked to show its row in Timeline or in the upper work timeline on Overview. This applies in both **My overview** and named Spaces. Closing the tray and hiding timeline rows are independent choices. Source, assignment and completed-work filters still apply.

## Schedule or change a booking

In **Overview**, select or hover over a work item to identify its linked booking. **Edit dates** sets the task or card’s work range. On Windows and Android, **Schedule in calendar** creates a real event for the time you reserve. Review the destination, times and inherited tags before saving. On the web, create the event and choose **Link existing event**. The booking can move independently of the work deadline.

![Overview highlights the connection between the Design landing page card above and its Design review booking below.](images/guide/04-overview.png)

On Windows, drag the middle of an editable calendar item to move it. Drag the top or bottom edge of a timed booking to change only its start or finish. In an all-day lane or Month view, use the left and right edges. Press Escape before dropping to cancel. On a touchscreen, hold the editable item until its selection outline appears, then drag. A short swipe scrolls the view.

For a recurring appointment, open the event, select **Edit event** and choose **This occurrence** or **Entire series**. Use **This occurrence** to move a single meeting. Use **Entire series** to change shared details while preserving separately edited occurrences. Invitations and unsupported changes can be opened in Nextcloud Calendar.

![The recurring Design review event editor offers This occurrence and Entire series.](images/guide/08-recurring-event.png)

## Read or post a Deck comment

Open a card and select **Comments**. Type under **Add a comment** and choose **Post comment**. If the connection drops during a post, keep the card open and refresh the discussion to check whether the message arrived before sending it again. In **Details → Assigned to**, each assignee has an avatar or initials.

![The Comments tab displays a Deck discussion with a reply and an unsent draft beside the List page.](images/guide/07-deck-comments.png)

The inspector also has **Schedule** for dates and bookings and **Attachments** for linked files and notes. Removing a file link from a Deck card keeps the original file in Nextcloud. **Jump to** on a linked item takes you to its position in a supported view.

## Notes

Open **Notes** after **List**. Select a folder to see the notes filed there. **Quick note** lets you choose a folder and tags when adding a note. A nested category such as `Delivery/Design` is part of the Nextcloud Notes folder hierarchy. In the collection you can see favourites and which work a note is attached to before you open it.

![Delivery and its Design folder appear beside three notes. The selected Homepage brief shows a heading and a checklist in its inspector.](images/guide/06-notes-folders.png)

Open a note to use the formatted Markdown editor. Its toolbar supports headings, lists, checklists, links and coloured highlights. **Note color** sets the accent for the note as a whole. **Reset color** returns it to its neutral appearance. Deck descriptions share the formatted editor. Windows floating Notes collections can follow one folder, and both Windows and Android can display a single note. [Widgets and floating windows](WIDGET-EXAMPLES.md)

## Sync and troubleshooting

| What you see | What to do |
| --- | --- |
| A number and **!** on the cloud icon | Open it to see which local changes are waiting for upload. **Saved on this device** acknowledges eligible local edits. Server confirmation follows when the upload succeeds. |
| **Nextcloud unreachable** or **Source refresh incomplete** | Open **Settings & connection** and inspect the affected sources and their last successful check. Check server access, then use **Refresh sources**. Planner files have their own sync status. |
| A failed edit or a conflict | Use **Retry edit** to check the latest item. If the server and your draft changed the same field, review the current item before replacing or discarding the draft. |
| Older dates or completed work seem to be missing | Check the account’s **Calendar history** on Windows or Android, the page’s completed-work age filter and the Space’s source filters. In the web app, navigating to earlier dates requests that date range. |
| Android sync needs investigating | In **Settings & connection → Troubleshooting**, start a recording, reproduce the issue, then stop and choose **Save log**. Windows has **Performance diagnostics**. |

Android shows saved data while it checks for changes on open or return. Eligible uploads can continue after dismissal. Periodic checks default to six hours and depend on Android scheduling, battery and network settings. Android’s system **Force stop** suspends jobs until you reopen the app. The installed web client needs an active connection. [Android sync settings and evidence](ANDROID-BACKGROUND-SYNC.md) · [Platform verification](../specs/FEATURE_PARITY.md)

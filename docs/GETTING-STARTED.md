# Using NextGlance

Plan work across Nextcloud Tasks, Calendar and Deck, and keep the notes and files that explain it close by. This walkthrough follows a fictional design team from setting up a Space to booking a review.

**Which version do you have?** The latest local [packages](RELEASES.md) are 0.7.2 for Windows and Android and 0.7.1 for the app installed in Nextcloud. Sections marked **0.7.2** describe the newer Windows and Android controls. The web source includes the new editing controls, but the 0.7.1 archive predates them. The browser always requires an active Nextcloud session and a connection to save.

The screenshots show the shared interface running in the Windows renderer with example data on 0.6.64. Some controls have moved since then. [How the screenshots were made](README.md#reproduce-the-guide-screenshots)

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
| **Overview** | Switch between **Timeline / Calendar** and **Priorities**. In the split view, drag the divider to give either pane more room. |
| **Calendar** | Browse day, week or month. Open a booking for its details or reserve time for a work item. |
| **Timeline** | See ranges, due dates, prerequisites and explicit subtasks. Expand a parent to reveal its children. |
| **Board** | Move through status columns, inspect checklists and group related tasks around a card. |
| **List** | Scan work by due date. Select a group heading to collapse or expand it. |
| **Notes** | Browse native Notes folders, find a note by tag or favourite, or write a quick note. |

On a narrow screen, tap the current page name to switch pages. Page filters are saved separately for each page and Space. **Map statuses** changes how the current Space displays statuses from its different sources.

## Decide what to work on next

Open **Overview → Priorities**. In **0.7.2**, the switch sits in the toolbar with the date controls. The four quadrants show open tasks and Deck cards that match the current Space and filters. On a wide screen the agenda sits to the right.

The default **Urgency window** is **48 hours**. A deadline exactly 48 hours away is already urgent. Overdue work stays urgent, and work without a deadline stays in the right column. Change the window in the main menu (☰) on this device.

| | Urgent | Later or undated |
| --- | --- | --- |
| **High Priority** | Focus now | Important |
| **Other open work** | Handle soon | Revisit later |

Select a task or Deck card to see its quadrant beside the status and source, above the inspector tabs. In **Details**, use **High priority** beside the tags and item color. A filled red flag means the item is marked. For example, a high-priority task due tomorrow goes in **Focus now** even if you have already booked time for it. Choose **Open in Calendar** to find that booking.

Select a dependency by name on a Priorities card. The vertical bar represents the current item. **→|** points into it from a prerequisite. **|→** points out to work that depends on it. Hover over the name for **Waiting for**, **Unblocks** or **Needed by**. **Unblocks** means this is the last outstanding prerequisite. **Needed by** means another blocker remains.

From a task or Deck card’s **Details** tab, choose **Jump to Board**. NextGlance opens the current Space’s Board and highlights the item, expanding its stack when needed. If the Board’s filters hide it, you’ll see a message and keep your current view.

The **High Priority** tag always appears red on tasks, Deck cards, events and notes. NextGlance uses red for newly created High Priority labels in Deck and preserves the original colors of existing labels in Nextcloud.

Use the arrows beside a quadrant’s count to browse more items. You can inspect a task, follow a dependency, and return to the same quadrant page. Overview starts in **Timeline / Calendar**. Each device remembers your last choice separately for each Space and My overview.

In Board, Timeline, Calendar and List, a small flag identifies high-priority work. Under **Filters**, enable **Show priority quadrant** to see a four-cell icon next to each classified item. The filled cell matches its position in Overview. These display choices leave your Nextcloud items unchanged.

Changing **High priority** on the item itself writes to Nextcloud. Tasks count as important with the **High Priority** category or a native priority from 1 to 4. Clearing the flag removes that category and clears only a high priority. On a Deck card, clearing the flag removes the card’s label assignment and leaves the board label available.

## Create an item and set its dates

Choose **New item**, pick the item type and check the destination. A task belongs to a task list, a Deck card needs a board and stack, and a booking belongs to a calendar. On Calendar you can also select a range to fill in the dates.

In **0.7.2**, try these shortcuts when planning a review.

1. Create a task called **Approve layout**. Choose **High priority** and **Tomorrow** for its deadline. For a one-day task, a deadline is enough. **Date only** includes the selected day. A task deadline leaves your calendar free.
2. To book a review, create an event. Choose **Today**, **Tomorrow** or **In a week** for the start, or use the calendar button for another day. Open a specific date field first to apply a shortcut to that field.
3. Use the clock button to choose an hour and quarter-hour, or enter a 24-hour time such as `14:10` and choose **Set time**. Open the end-time picker to choose **15m**, **30m**, **1h** or **2h**. An all-day event ends on the first day after the event.

You can also mark a new Deck card **High priority**. If the card saves but Deck cannot apply the label, reopen the saved card and check its flag before trying the label again. Creating the card again could make a duplicate.

## Work ranges, subtasks and dependencies

To make more room for long titles, drag the right edge of the **Tasks & cards** heading. You can resize **Status** and **Due** the same way when they are visible. With a keyboard, Tab to the divider and use the Left and Right arrow keys. This works in Timeline and in Overview’s **Timeline / Calendar** view.

Expand **Design landing page** on Timeline. **Sketch the layout** is indented because it belongs to that card. **Gather reference images** has its own row and a connector because the card waits for it. Collapsing the card hides its explicit child. A client approval milestone can likewise be a prerequisite for several cards and keep its place on the timeline.

![The Delivery timeline shows a parent card, its indented subtask and separate rows joined by dependency arrows.](images/guide/02-source-group-view.png)

Open a card’s **Dependencies** tab and choose the relationship that fits.

| What you want | What to do |
| --- | --- |
| A new child under this card | Choose **Create subtask**. To use entries in the card description, choose **From checklist**, select the rows and review the destination task list and tags. |
| An existing task under this card | Under **Subtasks**, choose **Link existing task**. |
| An existing prerequisite or follow-up | Under **Dependencies**, choose **Link existing**. Search **All** or narrow the list to **Tasks** or **Deck cards**. Choose **Waits for** if the selected work comes first, or **Needed by** if it comes after the open item. Choose **Link dependency** to save. |
| A new prerequisite or follow-up | Under **Dependencies**, choose **Create new**, then select **Task** or **Deck card**. The form describes the direction from the new item's perspective. **New item → Needed by** makes it a prerequisite of the open item. **New item → Waits for** makes it a follow-up. |
| A connection without an order of work | In **Related items**, choose **Link related item**. |

For example, a client approval task can block a delivery card while staying outside its subtask list. Open the delivery card, choose **Link existing → Waits for**, then select the approval task.

If Deck takes time to confirm a card dependency, NextGlance checks the card again. If the warning remains, keep the draft open and choose **Retry edit**. NextGlance checks whether the change already took effect before sending it again.

On Board, enable **Group linked tasks** to read prerequisites and follow-up tasks alongside the card. They retain their own completion and status. An expanded board stack can therefore show more work than the card’s Timeline subtree.

![Board places related tasks around Design landing page and preserves the completed task’s strikethrough.](images/guide/05-board-linked-tasks.png)

For an undated task, open **Not scheduled**. Leave **Hide unscheduled items in timeline** unchecked to show its row in Timeline or in the upper work timeline on Overview. This applies in both **My overview** and named Spaces. Closing the tray and hiding timeline rows are independent choices. Source, assignment and completed-work filters still apply.

## Schedule or change a booking

In **Overview**, select or hover over a work item to identify its linked booking. **Edit dates** sets the task or card’s work range. On Windows and Android, **Schedule in calendar** creates a real event for the time you reserve. Review the destination, times and inherited tags before saving. On the web, create the event and choose **Link existing event**. The booking can move independently of the work deadline.

![Overview highlights the connection between the Design landing page card above and its Design review booking below.](images/guide/04-overview.png)

On Windows, drag the middle of an editable calendar item to move it. Drag the top or bottom edge of a timed booking to change only its start or finish. In an all-day lane or Month view, use the left and right edges. Press Escape before dropping to cancel. On a touchscreen, hold the editable item until its selection outline appears, then drag. A short swipe scrolls the view.

For a recurring appointment, open the event, select **Edit event** and choose **This occurrence** or **Entire series**. Use **This occurrence** to move a single meeting. Use **Entire series** to change shared details while preserving separately edited occurrences. Invitations and unsupported changes can be opened in Nextcloud Calendar.

![The recurring Design review event editor offers This occurrence and Entire series.](images/guide/08-recurring-event.png)

### Repeat or remove a meeting

In **0.7.2**, set **Repeat** on a new event to **Daily**, **Weekly**, **Monthly** or **Yearly**. Review the three dates under **Next repeats**. A monthly meeting on the 31st skips months without that date. Timed repeats use UTC, so the local time can change with daylight saving.

To cancel one review, open that date on Calendar and choose **Delete event**. Check **Selected occurrence**, choose **This occurrence**, then **Delete occurrence**. The other meetings stay on the calendar. To remove the whole series, choose **Entire series → Delete entire series**. These changes require a connection and a writable calendar. For invitations, unsupported series or changes to the repeat rule, use Nextcloud Calendar.

## Complete, move or archive a Deck card

**Mark done** checks off the card in Deck. Your NextGlance Board can show the completed card under Done while the card still sits in its original Deck stack. To move it as well, use the separate action in **0.7.2**.

1. Open the card’s **Details** and choose **Move to Done**.
2. Review **Destination stack**. NextGlance can suggest a stack from the board’s Done mapping. If there is no clear mapping, choose the stack yourself.
3. Select **Move card**. The completion checkmark stays as it was.

When the board no longer needs the card, choose **Details → Archive card** and confirm the title. The card leaves active work after Deck confirms the archive. Linked items stay in place.

## Read or post a Deck comment

Open a card and select **Comments**. Type under **Add a comment** and choose **Post comment**. In **0.7.2**, the button shows when the post is in progress. If the connection drops during a post, keep the card open and refresh the discussion to check whether the message arrived before sending it again. In **Details → Assigned to**, each assignee has an avatar or initials.

![The Comments tab displays a Deck discussion with a reply and an unsent draft beside the List page.](images/guide/07-deck-comments.png)

The inspector also has **Schedule** for dates and bookings and **Attachments** for linked files and notes. Removing a file link from a Deck card keeps the original file in Nextcloud. **Jump to** on a linked item takes you to its position in a supported view.

## Notes

Open **Notes** after **List**. Select a folder to see the notes filed there. **Quick note** lets you choose a folder and tags when adding a note. A nested category such as `Delivery/Design` is part of the Nextcloud Notes folder hierarchy. In the collection you can see favourites and which work a note is attached to before you open it.

![Delivery and its Design folder appear beside three notes. The selected Homepage brief shows a heading and a checklist in its inspector.](images/guide/06-notes-folders.png)

Open a note to use the formatted Markdown editor. Its toolbar supports headings, lists, checklists, links and coloured highlights. **Note color** sets the accent for the note as a whole. **Reset color** returns it to its neutral appearance. Deck descriptions share the formatted editor. Windows floating Notes collections can follow one folder, and both Windows and Android can display a single note. [Widgets and floating windows](WIDGET-EXAMPLES.md)

### Create folders and delete a note

In **0.7.2**, connect to Nextcloud and open **Notes**.

1. Select **Notes root → New folder**. Enter `Delivery` and choose **Create folder**. Empty folders are visible, so you can organize the notebook before writing its first note.
2. Select **Delivery**, then repeat the steps with `Design`. Enter one folder name at a time without a slash. Select **Design → Quick note** to file a note in `Delivery/Design`.
3. To remove a note, open it and choose **Delete note**. Check the title before confirming. This deletes the note from Nextcloud Notes and keeps any related tasks, cards and events.

## Sync and troubleshooting

On Windows and Android **0.7.2**, you can change the same ordinary task or personal event again while a previous change uploads. A local save keeps the change on this device through a restart. The app sends changes to that item in order. Check the cloud icon for anything still awaiting Nextcloud.

After you confirm **Delete task** or **Delete event**, an eligible existing item can disappear locally while deletion waits behind your edit. This also applies to widgets and floating views. If someone else changed the item, NextGlance stops for review and shows it again where access permits. New items still waiting for their first upload, invitations and recurring events need separate handling. Use a connection for those changes and for multi-step actions such as creating a linked booking.

| What you see | What to do |
| --- | --- |
| A number and **!** on the cloud icon | Open it to see which local changes are waiting for upload. **Saved on this device** acknowledges eligible local edits. Server confirmation follows when the upload succeeds. |
| **Nextcloud unreachable** or **Source refresh incomplete** | Open **Settings & connection** and inspect the affected sources and their last successful check. Check server access, then use **Refresh sources**. Planner files have their own sync status. |
| A failed edit or a conflict | Use **Retry edit** to check the latest item. If the server and your draft changed the same field, review the current item before replacing or discarding the draft. |
| Older dates or completed work seem to be missing | Check the account’s **Calendar history** on Windows or Android, the page’s completed-work age filter and the Space’s source filters. In the web app, navigating to earlier dates requests that date range. |
| Android sync needs investigating | In **Settings & connection → Troubleshooting**, start a recording, reproduce the issue, then stop and choose **Save log**. Windows has **Performance diagnostics**. |

### Check Android background sync

Open **Settings & connection → Background sync**. **Calendar & Tasks** and **Deck** have separate intervals. The default is six hours. **Manual only** waits for **Refresh sources**. If **Automatic sync on Wi-Fi only** is on, a manual refresh can still use mobile data.

Android shows saved work while checking enabled sources on open or return. Dismissing the app leaves scheduled checks and eligible uploads available. Android chooses when checks run and may defer them to save battery. System **Force stop** pauses jobs until you reopen the app.

Compare **Last background check**, **Downloaded** and **Saved planner data**. An attempted check can finish downloading before the saved view or widget has updated. If a check did not finish, open the cloud menu and review the affected source before retrying. [Android sync settings and evidence](ANDROID-BACKGROUND-SYNC.md)

### Using the installed Nextcloud app

The web app works in your signed-in session. **Refresh Timeline** checks the current Space and date range when an update is detected. **Refresh sources** checks the full set of sources. The browser has no offline upload queue. Wait for confirmation before leaving the page. [Web setup and limits](../web/README.md) · [Platform verification](../specs/FEATURE_PARITY.md)

# Eisenhower matrix for Overview

> Historical design notes. Overview now starts in Timeline / Calendar and remembers the mode per Space on this device. The initial urgency window is 48 hours. Change it in the main menu. See the [current guide](GETTING-STARTED.md) and [behavior specification](../specs/BEHAVIOR_SPEC.md) for the shipped controls.

**Implementation handoff for Windows, Android and the installed Nextcloud app.** Give people one place to decide what needs their attention across their selected sources. Overview owns the matrix. Board owns the workflow and supplies the visual design for the cards.

## The Overview experience

Put a two-button **Timeline / Calendar | Priorities** switch in the Overview toolbar. **Timeline / Calendar** opens the existing split view. **Priorities** shows open tasks and Deck cards from the active scope and filters. Keep the two-by-two matrix visible together on desktop, with the agenda on its right.

| | Deadline is urgent | Deadline is later or absent |
| --- | --- | --- |
| **Marked important** | **Focus now** · red · upper left | **Important** · orange · upper right |
| **Other open work** | **Handle soon** · blue · lower left | **Revisit later** · green · lower right |

Give each quadrant a name, color accent and exact item count. Use Board-style tiles with the item-type icon, source accent, title and due date. Let users browse every matching item in a crowded quadrant. Preserve existing Board and Timeline ordering when users switch views.

Show dependencies and bookings directly on the tile so people can see what is blocked and where time is already reserved.

- **Dependencies.** Use an incoming (→|) or outgoing (|→) arrow alongside the visible item title for each relationship. Show its full description on hover and in its accessible name. If **Approve storyboard** is the last outstanding prerequisite for **Publish preview**, use **Unblocks Publish preview** on the first item and **Waiting for Approve storyboard** on the second. Use **Needed by** when another prerequisite would still block progress. Selecting the arrow or title opens the related item. Subtask membership is a separate relationship.
- **Booked work.** Show the next linked work session and **Open in Calendar** when time is already reserved. Offer **Schedule work** when there is no booking. Two important items with the same deadline belong in the same quadrant even if only one has time booked.

Selecting a tile or agenda booking opens the **existing item inspector** on the right, with its normal tabs and responsive behavior. Following a dependency uses the inspector’s existing back navigation. Closing the inspector restores the user’s place in the matrix, including the quadrant page, filters and scroll position.

## Where importance is edited and displayed

| Surface | Required behavior |
| --- | --- |
| Task or Deck card inspector | Show the quadrant icon and name beside the status and source above the tabs. In Details, group the **High priority** flag toggle with tags and item color. Expose its pressed state and respect source write permissions. |
| Priorities matrix tile | The quadrant heading identifies every tile beneath it. Clicking a tile opens the inspector. |
| Other views with **Show priority quadrant** off (default) | Show a small passive pennant on important items, with the accessible description “High Priority”. |
| Other views with **Show priority quadrant** on | Replace the pennant with the quadrant icon on each classified task or Deck card, including those in **Handle soon** and **Revisit later**. |

Offer **Show priority quadrant** wherever task and Deck card items are displayed outside the matrix, including Board, Timeline, Calendar, List and the corresponding widgets and floating views. The icon represents the viewer’s current urgency window and the item’s importance. Displaying it creates no native tag or label.

Draw the icon as a tiny **2×2 grid** about the size of the flag. Outline all four cells and fill exactly one. Use the same positions and colors as the Overview matrix above so the filled position is readable even without color. Give the marker its own space beside the title.

Keep the inline icon read-only. Expose the full quadrant name on hover where supported and in the item’s accessible description. Clicking, tapping or focusing the item follows its usual behavior. The indicator adds no separate action or tab stop. On touchscreens the full name is available by opening the item inspector.

## How urgency works

Put the **Urgency window** setting in the main navigation menu and remember it when the user reopens the view. Use the same window for tasks and Deck cards.

For a timed deadline, an open item becomes urgent when the time remaining is less than or equal to the chosen window. Overdue work stays urgent. A date-only deadline is due throughout its local calendar day and becomes overdue the following day. An undated item appears in **Important** or **Revisit later** according to its importance.

Recalculate membership and counts when the user changes the window or the clock crosses a boundary. For example, an important card due in 36 hours moves from **Important** to **Focus now** when the user widens the window from 24 to 48 hours. This is a view calculation. It preserves the native deadline, importance, workflow state, bookings and relationships.

## How importance is saved in Nextcloud

Use the literal native category or label name **High Priority**. An edit through the inspector is visible to collaborators with access to the item. Opening the matrix or reading an item never creates a label or changes source data.

| Item | Read as important when | Mark important | Clear importance |
| --- | --- | --- | --- |
| CalDAV task | Its iCalendar `CATEGORIES` contains `High Priority` **or** its native `PRIORITY` is 1–4. | Add the category. Keep an existing priority of 1–4, otherwise set it to 1. | Remove the category. Clear a priority of 1–4 to unspecified. Preserve an existing medium or low priority. |
| Deck card | It carries its own board’s `High Priority` label. | Find the label on that board, create it if missing, then assign it to the card. | Remove the assignment from that card. Keep the board label and its assignments to other cards. |

Save task category and priority together in one version-checked operation. Preserve unrelated fields, categories and labels. For Deck, look up labels per board and recheck after an interrupted request before retrying. Use the existing permission, conflict and retry handling. [Nextcloud Tasks model](https://github.com/nextcloud/tasks/blob/main/src/models/task.js) · [iCalendar priority](https://www.rfc-editor.org/rfc/rfc5545#section-3.8.1.9) · [Deck label and card APIs](https://github.com/nextcloud/deck/blob/main/docs/API.md)

## Implementation order

1. Settle the first-use defaults below. Before changing clients, record the shared behavior in `specs/BEHAVIOR_SPEC.md`, add cases to `specs/TEST_VECTORS.json` and record acceptance criteria in `specs/FEATURE_PARITY.md`.
2. Implement the native read and write rules through the existing source adapters. Put quadrant classification in the shared core with an injectable clock.
3. Add the user-adjustable urgency window, the inspector’s **High Priority** toggle and the **Show priority quadrant** display option. Feed the matrix and all passive indicators from the same classification. In `packages/ui/src/`, keep `OverviewSplit.vue` for Timeline / Calendar, reuse `OverviewAgenda.vue` for bookings and reuse the card presentation from `PlannerBoard.vue`. Route selection through `openRecord` and dependency navigation through `openLinkedRecord` in `App.vue`.

## Acceptance checks

- **Native round trip.** Cover tasks marked by category alone, native priority alone and both. Preserve priority 3 when marking and priority 7 when clearing a category-only task. On two Deck boards, exercise an existing label and a missing label. Retry after an uncertain creation response and clear one of two marked cards. Verify the resulting data in native Tasks and Deck.
- **Urgency and booking.** Widen and narrow the window for both importance states. Check the exact timed boundary, a clock transition while the view stays open, local midnight, an overdue item and an undated item. Reopen to verify the saved window. A booked card retains its session when it changes quadrant.
- **Editing and display.** Mark and clear a task and a Deck card from Details. Check the resulting quadrant, counts and passive markers. Matrix tiles omit the marker. In other views, pressing the marker area performs the item’s usual action and never writes priority.
- **Quadrant icon.** Start with the display option off and verify the flag appears only on important items. Turn it on and check all four filled-cell positions and colors, the hover and accessible names, and the full name in the inspector. Widen the urgency window and verify that the same item's icon and matrix quadrant agree. Switch the option off again. Neither setting adds an indicator inside the matrix or writes to a native item.
- **Navigation under load.** Use a quadrant with dozens of items. Browse past the first page, open a card, follow a dependency, go back and close the inspector. Check that the same items are in view. Open an agenda booking and switch back to the split Timeline / Calendar. Verify desktop and narrow-screen inspector behavior across the three clients.

## Confirmed first-use settings

The owner chose **48 hours** as the initial urgency window and **Timeline / Calendar** as the initial Overview mode. Each device remembers the last selected mode for each Space, including My overview.

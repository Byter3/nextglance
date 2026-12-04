# Android widget examples

Give each widget its own name, page, Space, sources and filters. For example, keep a calendar-only widget beside a Board widget that combines Tasks and Deck.

![Overview and Timeline widgets with compact work rows and dependency arrows between scheduled bars.](images/widgets/work-timelines.png)

The Overview and Timeline illustration uses the 0.6.27 layout geometry with fictional Studio data. The launcher’s size and system text settings determine the final appearance and visible rows. [Open the full-size illustration](images/widgets/work-timelines.png).

| Example | Settings to try |
| --- | --- |
| **Notes collection** | Choose **Notes**, select the folders under Sources and leave **Notes collection or pinned note** on **Notes collection**. Tap a preview to open the note in NextGlance. Use **+** for a quick note. |
| **Single note** | Choose **Notes** and pick one note under **Notes collection or pinned note**. Its identity survives a title change. |
| **Calendar · Today** | Choose **Calendar**, **Day** layout and **Today** under Dates. Overlapping bookings share the time grid. **Agenda** gives you a list instead. |
| **Calendar · Week** | Page: Calendar; layout: Week; select only your calendar sources. All-day items have their own strip. |
| **Overview** | Select Calendar events, Tasks and Deck cards. Dated work sits above the timed calendar on the same dates. |
| **Timeline** | Choose a Space and **App hierarchy**. Expand a Deck card to show its explicit subtasks. Arrows between scheduled work show which item is waiting for another. Use **Hide unscheduled work in Timeline** to control undated rows. |
| **Board** | Enable **Group linked tasks with Deck cards**. The card can show its subtasks, prerequisites and follow-up work. Each linked task keeps its own status. |
| **List** | Select Tasks and group by **Date** for due-date groups, including unscheduled items. Tap a group heading to collapse or expand it. |

Add **NextGlance** from your launcher's widget picker, then choose its settings. Use the gear to change that widget; deleting it removes its configuration without deleting your Nextcloud data. **+** opens creation in the app using the widget's allowed destinations. Tap an item for details or **Open** for the normal page and Space. Widget filters do not replace the app's saved page filters.

Adjust transparency to control how much wallpaper shows through. Weekend-day shading follows **Settings & connection → Appearance**. Resize a widget to see more content. Calendar Month shows the selected day’s itinerary when space allows. Tap the widget title to open the planner for small or overlapping schedule blocks.

The [original six-widget design gallery](images/widgets/widget-gallery.png) shows Calendar Today and Week, Overview, Timeline, Board and List from an earlier design. Both illustrations use fixed sample dates and synthesized data projected by the [shared widget core](../packages/core/src/widgets.mjs).

[Android setup and limits](../android/README.md#home-widgets) · [Windows floating windows](../win/README.md#tray-and-floating-windows) · [Implementation and verification](ANDROID-WIDGET-PLAN.md)

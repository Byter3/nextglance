# Android widgets and Windows floating windows

Use a Calendar beside your daily task list, keep one Deck card and its subtasks on screen, or open a folder of review notes. Android puts widgets on the launcher. Windows opens independent windows that can stay above the main planner.

## Add an Android home widget

1. Open your launcher's widget picker, select **NextGlance** and place a widget on the home screen.
2. Choose the page and Space. Select the sources you want that widget to show. For example, choose only **Work calendar** for a meeting calendar, or include both a task list and a Deck board for a work Timeline.
3. Set dates, filters, grouping and transparency. Resize the widget on the launcher. The gear reopens this widget’s configuration.
4. Tap an item for its details, **Open** for the page and Space, or **+** to create an item using the widget’s available destinations.

| Widget | Settings worth trying |
| --- | --- |
| **Calendar** | Choose **Day** or **Week** for a time grid, **Month** for dates, or **Agenda** for a list. All-day and timed bookings use separate areas on the grid. A larger widget gives titles more room. |
| **Overview** | Include Tasks, Deck and Calendar to put work and bookings on the same dates. |
| **Timeline** | Choose **App hierarchy**, expand the card to show explicit subtasks and use the undated-work setting to include tasks without dates. Connectors identify dependencies between scheduled items. |
| **Board** | Select both task and Deck sources, then enable **Group linked tasks with Deck cards**. Each task keeps its own status. |
| **List** | Choose Tasks and group by **Date** for due-date groups. Tap a group heading to expand or collapse it. |
| **Notes** | Select the Notes sources or folders and choose **Notes collection** or a single pinned note. Tap a preview to open it. A pinned note follows the same note when its title changes. |

The widget keeps its own source choices and filters. Check these settings if its contents differ from the main page. The last valid saved view can remain visible during a refresh. Widget delivery also depends on the launcher and Android’s background scheduling. [Android widget setup](../android/README.md#home-widgets) · [Android background sync](ANDROID-BACKGROUND-SYNC.md)

## Save a Windows floating view

Open navigation in the Windows app and choose **Floating windows**. Create a view, give it a recognisable name, then choose its page, Space, sources and display options. Use the pin button to keep it on top. Closing a saved view leaves it in the library. Reopen it from **Floating windows** or the tray menu.

For a **Notes** view, select **All notes**, **Notes root** or a folder. A folder shows the notes filed directly there. The window remembers the selection and **Quick note** uses that folder when writable. Here, **Review notebook** shows three notes filed in **Studio/Review**.

![A Windows floating Notes collection shows the Studio/Review folder and three colour-accented note previews.](images/windows/notes-folder.png)

## Pop out one item on Windows

Open the item’s inspector and choose its floating-window action. A task window shows task information, an event window shows its booking, and a single note opens as one editable sticky note. For a Deck card, the top-level card and each explicit subtask have their own rows. Select the subtask count to collapse or expand them.

![A floating Deck card shows Edit the opening sequence and its two distinct child tasks, one complete and one still open.](images/windows/deck-card.png)

Use **+** in a floating window to open creation in a separate window. You can keep the original item and its draft visible. NextGlance remembers which item windows were open across an app restart. The tray menu also lets you bring back the main planner or quit the process. [Windows tray and floating windows](../win/README.md#tray-and-floating-windows)

Both screenshots were taken from real Electron windows with fictional records in a disposable profile. [Reproduce the screenshots](README.md#reproduce-the-guide-screenshots)

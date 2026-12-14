# Android widgets and Windows floating windows

Use a Calendar beside your daily task list, keep one Deck card and its subtasks on screen, or open a folder of review notes. This guide covers the local Windows and Android 0.7.2 [packages](RELEASES.md). Android puts widgets on the launcher. Windows opens independent windows that can stay above the main planner. The installed Nextcloud app runs in the browser and has neither type of window.

## Add an Android home widget

1. Open your launcher's widget picker, select **NextGlance** and place a widget on the home screen.
2. Choose the page and Space. Select the sources you want that widget to show. For example, choose only **Work calendar** for a meeting calendar, or include both a task list and a Deck board for a work Timeline.
3. Set dates, filters, grouping and transparency. Under **Creation destinations**, check where new items should go. Resize the widget on the launcher. The gear reopens this widget’s configuration.
4. Tap an item for its details. Tap the widget title or **Open** for the page and Space. If the widget can only show part of the list, **All** displays the total count.

| Widget | Settings worth trying |
| --- | --- |
| **Calendar** | Under **Calendar layout**, choose **Day** or **Week** for a time grid, **Month** for dates, or **Agenda** for a list. All-day and timed bookings use separate areas on the grid. A larger widget gives titles more room. |
| **Overview** | Include Tasks, Deck and Calendar to put work and bookings on the same dates. |
| **Timeline** | Choose **App hierarchy** and expand the card to show explicit subtasks. Clear **Hide unscheduled work in Timeline** to include tasks without dates. Connectors identify dependencies between scheduled items. |
| **Board** | Select both task and Deck sources, then enable **Group linked tasks with Deck cards**. Each task keeps its own status. |
| **List** | Choose Tasks and group by **Date** for due-date groups. Tap a group heading to expand or collapse it. |
| **Notes** | Select the Notes sources or folders and choose **Notes collection** or a single pinned note. Tap a preview to open it. A pinned note follows the same note when its title changes. |

### Add an appointment from a widget

Tap **+** to open the planner’s creation form. Choose **Event**, check the calendar and [set the date and time](GETTING-STARTED.md#create-an-item-and-set-its-dates). NextGlance can use a previously verified writable calendar while the saved view is still opening. For a simple event without guests or repeats, **Saved on this device** means you can leave the editor. Open the cloud menu to check the upload.

If the form says it is checking write access, you can prepare the draft while it checks the destination. Invitations, repeating appointments and items with dependencies need a connection. If the wrong calendar is offered, open this widget’s gear and check both the included sources and **Creation destinations**.

### If the widget looks out of date

The widget keeps its own filters. Check the Space, sources, date range and **Include** settings first. For example, a Calendar widget with only **Calendar events** selected will omit tasks even if their task list is available.

The last saved view can remain visible during a refresh. In the app, open **Settings & connection → Background sync** and compare the last download with **Saved planner data**. A Notes widget enables a separate Notes check at the shortest enabled **Calendar & Tasks** or **Deck** interval. Setting both to **Manual only** turns that scheduled check off. Android and the launcher control the exact timing. [Android widget setup](../android/README.md#home-widgets) · [Android background sync](ANDROID-BACKGROUND-SYNC.md)

## Read priority and dependency markers

A small red flag identifies high-priority work. For Board, Timeline, Calendar and List, enable **Show priority quadrant** in an Android widget or Windows floating view’s settings to replace the flag with a four-cell icon. Its filled corner matches [Overview → Priorities](GETTING-STARTED.md#decide-what-to-work-on-next) and uses the **Urgency window** set in the main menu (☰) on that device. Change the flag itself in the item’s **Details**.

In dependency summaries, **→|** means the current item waits for other work. **|→** means other work needs this item. To group a task as a child of a card on Timeline, [add it as a subtask](GETTING-STARTED.md#work-ranges-subtasks-and-dependencies).

## Save a Windows floating view

Open navigation in the Windows app and choose **Floating windows**. Create a view, give it a recognisable name, then choose its page, Space, sources and display options. Use the pin button to keep it on top. Closing a saved view leaves it in the library. Reopen it from **Floating windows** or the tray menu. If you only need a few views today, close the others to free their window resources.

For a **Notes** view, select **All notes**, **Notes root** or a folder. A folder shows the notes filed directly there. The window remembers the selection and **Quick note** uses that folder when writable. Here, **Review notebook** shows three notes filed in **Studio/Review**.

![A Windows floating Notes collection shows the Studio/Review folder and three colour-accented note previews.](images/windows/notes-folder.png)

## Pop out one item on Windows

Open the item’s inspector and choose its floating-window action. A task window shows task information, an event window shows its booking, and a single note opens as one editable sticky note. For a Deck card, the top-level card and each explicit subtask have their own rows. Select the subtask count to collapse or expand them.

![A floating Deck card shows Edit the opening sequence and its two distinct child tasks, one complete and one still open.](images/windows/deck-card.png)

Use **+**, **New item** or **Quick note** to open creation in a separate window. You can keep the original item and its draft visible. For a new task or Deck card, you can set **High priority** before you save. NextGlance remembers which item windows were open across an app restart. The tray menu also lets you bring back the main planner or quit the process. [Windows tray and floating windows](../win/README.md#tray-and-floating-windows)

Both screenshots were taken from real Electron windows with fictional records in a disposable profile. [Reproduce the screenshots](README.md#reproduce-the-guide-screenshots)

package com.nextspace.app;

import com.google.gson.*;
import java.time.*;
import java.time.temporal.ChronoUnit;

/** Display-only transforms of one verified, bounded snapshot. List rows retain their original IDs and order. */
final class NativeWidgetViewport {
    static final int NOW_RED = 0xffed4545;

    static boolean timeChart(JsonObject config) {
        String page = NativeWidgetPolicy.text(config, "page", "");
        String layout = NativeWidgetPolicy.text(config, "calendarLayout", "week");
        return "timeline".equals(page) || "overview".equals(page)
            || "calendar".equals(page) && ("day".equals(layout) || "week".equals(layout));
    }

    static boolean canFocus(JsonObject snapshot) {
        JsonObject grid=NativeWidgetPolicy.object(snapshot,"calendarGrid");
        int days=NativeWidgetPolicy.array(grid,"days").size();
        return days>1 || (days==1 && NativeWidgetPolicy.number(grid,"hourEnd",18)-NativeWidgetPolicy.number(grid,"hourStart",8)>4)
            || NativeWidgetPolicy.array(NativeWidgetPolicy.object(snapshot, "timelineAxis"), "ticks").size() > 2;
    }

    static JsonObject display(JsonObject saved, Instant instant, ZoneId deviceZone, boolean focus) {
        if (!saved.has("calendarGrid") && !saved.has("timelineAxis")) return saved;
        ZoneId zone = deviceZone;
        try { zone = ZoneId.of(NativeWidgetPolicy.text(saved, "timeZone", deviceZone.getId())); }
        catch (DateTimeException ignored) { /* Older cached snapshots used the device zone. */ }
        var time = instant.atZone(zone);
        var date = time.toLocalDate();
        int minute = time.getHour() * 60 + time.getMinute();
        JsonObject result = saved.deepCopy();
        JsonObject grid = NativeWidgetPolicy.object(result, "calendarGrid");
        JsonArray days = NativeWidgetPolicy.array(grid, "days");
        if (!days.isEmpty()) {
            int today = -1;
            for (int i = 0; i < days.size(); i++) {
                JsonObject day = days.get(i).getAsJsonObject();
                boolean current = date.toString().equals(NativeWidgetPolicy.text(day, "date", ""));
                day.addProperty("today", current);
                if (current) today = i;
            }
            if (today >= 0) grid.addProperty("nowMinute", minute);
            if (focus && days.size() > 1) focusDay(grid, Math.max(0, today));
            else if (focus) focusHours(grid, today>=0?minute:NativeWidgetPolicy.number(grid,"hourStart",8)*60);
        }
        JsonObject axis = NativeWidgetPolicy.object(result, "timelineAxis");
        if (!axis.isEmpty()) {
            try {
                LocalDate start = LocalDate.parse(NativeWidgetPolicy.text(axis, "start", ""));
                LocalDate end = LocalDate.parse(NativeWidgetPolicy.text(axis, "end", ""));
                int count = Math.toIntExact(ChronoUnit.DAYS.between(start, end));
                if (count < 1 || count > 31) return result;
                int offset = Math.toIntExact(ChronoUnit.DAYS.between(start, date));
                if (focus && count > 1) {
                    int index = offset >= 0 && offset < count ? offset : 0;
                    focusAxis(result, axis, start.plusDays(index), index, count);
                    offset -= index;
                    count = 1;
                }
                if (offset >= 0 && offset < count) {
                    axis.addProperty("todayIndex", offset);
                    axis.addProperty("nowFraction", (offset + minute / 1440.0) / count);
                } else axis.addProperty("todayIndex", -1);
            } catch (DateTimeException | ArithmeticException ignored) { /* No marker outside a valid axis. */ }
        }
        return result;
    }

    private static void focusDay(JsonObject grid, int index) {
        JsonObject day = grid.getAsJsonArray("days").get(index).getAsJsonObject();
        JsonArray days = new JsonArray(); days.add(day); grid.add("days", days);
        grid.addProperty("label", NativeWidgetPolicy.text(day, "label", NativeWidgetPolicy.text(day, "date", "")));
        JsonArray timed = new JsonArray(), allDay = new JsonArray();
        for (JsonElement value : NativeWidgetPolicy.array(grid, "timed")) {
            JsonObject item = value.getAsJsonObject();
            if (NativeWidgetPolicy.number(item, "dayIndex", -1) != index) continue;
            item.addProperty("dayIndex", 0); timed.add(item);
        }
        for (JsonElement value : NativeWidgetPolicy.array(grid, "allDay")) {
            JsonObject item = value.getAsJsonObject();
            if (NativeWidgetPolicy.number(item,"startDay",0) > index || NativeWidgetPolicy.number(item,"endDay",0) <= index) continue;
            item.addProperty("startDay",0); item.addProperty("endDay",1); item.addProperty("lane",allDay.size()); allDay.add(item);
        }
        grid.add("timed", timed); grid.add("allDay", allDay); grid.addProperty("allDayLanes",allDay.size());
    }

    private static void focusHours(JsonObject grid, int minute) {
        int begin = NativeWidgetPolicy.number(grid,"hourStart",8), end = NativeWidgetPolicy.number(grid,"hourEnd",18);
        if (end - begin <= 4) return;
        int from = Math.max(begin,Math.min(end - 4, minute / 60 - 2));
        grid.addProperty("hourStart",from); grid.addProperty("hourEnd",from+4);
        // Point events outside the magnified window must not collect at its clipped endpoints.
        JsonArray timed = new JsonArray();
        for (JsonElement value : NativeWidgetPolicy.array(grid,"timed")) {
            JsonObject item = value.getAsJsonObject();
            if (NativeWidgetPolicy.number(item,"startMinute",0) < (from+4)*60 && NativeWidgetPolicy.number(item,"endMinute",0) >= from*60) timed.add(item);
        }
        grid.add("timed",timed);
    }

    private static void focusAxis(JsonObject snapshot, JsonObject axis, LocalDate day, int index, int count) {
        JsonArray ticks = NativeWidgetPolicy.array(axis,"ticks");
        String label = index < ticks.size() ? NativeWidgetPolicy.text(ticks.get(index).getAsJsonObject(),"label",day.toString()) : day.toString();
        axis.addProperty("start",day.toString()); axis.addProperty("end",day.plusDays(1).toString()); axis.addProperty("label",label);
        JsonArray focused = new JsonArray();
        JsonObject first = new JsonObject(), last = new JsonObject();
        first.addProperty("offset",0); first.addProperty("label",label); last.addProperty("offset",100); last.addProperty("label","");
        focused.add(first); focused.add(last); axis.add("ticks",focused);
        for (JsonElement value : NativeWidgetPolicy.array(snapshot,"rows")) {
            JsonObject row = value.getAsJsonObject(), range = NativeWidgetPolicy.object(row,"timeline");
            if (range.isEmpty()) continue;
            var previous = NativeWidgetPresentation.range(range);
            double start = previous.offset()*count-index*100, end = start+previous.length()*count;
            double left = Math.max(0, Math.min(100, start));
            range.addProperty("offset", left);
            // The saved range is made of calendar days expressed as percentages. Adjacent day boundaries
            // can differ by rounding noise (for example 1/31), which must never create a visible bar.
            double width=Math.min(100,end)-left;
            range.addProperty("length", width>1e-7?width:0);
            if(previous.length()>0 && width<=1e-7)range.addProperty("outsideFocus",true);
        }
    }
}

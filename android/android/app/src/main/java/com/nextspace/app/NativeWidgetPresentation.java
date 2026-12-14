package com.nextspace.app;

import com.google.gson.*;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;

/** Pure presentation decisions. Membership, status and date selection remain in shared core. */
final class NativeWidgetPresentation {
    static final int ROW_LAYOUT_COUNT = 9;
    private static final int PLOT_UNIT = 4;
    static final int COMPACT_TIMELINE_AXIS_HEIGHT = 22;
    static final int COMPACT_TIMELINE_BAR_HEIGHT = 12;
    enum Style { SECTION, BOOKING, CARD, TASK, TIMELINE }
    record NoteColors(int tint, int alpha, int accent, int title, int excerpt) {}
    record NoteRun(String text, boolean bold, boolean italic, boolean code, boolean link, boolean strike, int highlight) {}

    static int surfaceAlpha(JsonObject config, boolean highContrast) {
        int transparency = Math.max(0, Math.min(50, NativeWidgetPolicy.number(config, "transparency", 32)));
        return highContrast ? 255 : (int)Math.round(255 * (1 - transparency / 100.0));
    }

    static NoteColors noteColors(JsonObject row, boolean dark, boolean pinned, int shellAlpha) {
        int shell = dark ? 0xff1d2532 : 0xffffffff;
        int accent = NativeWidgetSettings.rgb(row, "color", 0);
        int tint = accent == 0 ? (dark ? 0xff2b3441 : 0xffedf0f4) : accent;
        // The shell already provides the backdrop. Taper the extra row tint as transparency increases.
        int alpha = pinned && accent == 0 ? 0 : (int)Math.round(255 * Math.pow(shellAlpha / 255.0, 4));
        int surface = 0xff000000;
        for (int shift : new int[]{0, 8, 16}) {
            int rowChannel = (tint >> shift) & 255, shellChannel = (shell >> shift) & 255;
            surface |= ((rowChannel * alpha + shellChannel * (255 - alpha) + 127) / 255) << shift;
        }
        return new NoteColors(tint, alpha, accent, NativeWidgetSettings.readable(dark ? 0xffeff4fb : 0xff243044, surface),
                NativeWidgetSettings.readable(dark ? 0xffc3cfde : 0xff435666, surface));
    }

    static List<NoteRun> noteRuns(JsonObject row) {
        List<NoteRun> result=new ArrayList<>();
        JsonArray runs=NativeWidgetPolicy.array(row,"noteRuns");
        int remaining=240;
        for(int i=0;i<Math.min(240,runs.size()) && remaining>0;i++){
            if(!runs.get(i).isJsonObject())continue;
            var run=runs.get(i).getAsJsonObject();
            String text=boundedNoteText(NativeWidgetPolicy.text(run,"text",""),remaining);
            if(text.isEmpty())continue;
            int highlight=switch (NativeWidgetPolicy.text(run,"highlight","")) {
                case "yellow" -> 0xffffe48b;
                case "green" -> 0xffa9e3b4;
                case "blue" -> 0xffadd6fb;
                case "pink" -> 0xffffbfda;
                default -> 0;
            };
            result.add(new NoteRun(text,NativeWidgetPolicy.flag(run,"bold",false),NativeWidgetPolicy.flag(run,"italic",false),
                    NativeWidgetPolicy.flag(run,"code",false),NativeWidgetPolicy.flag(run,"link",false),
                    NativeWidgetPolicy.flag(run,"strike",false),highlight));
            remaining-=text.length();
        }
        if(result.isEmpty())result.add(new NoteRun(boundedNoteText(NativeWidgetPolicy.text(row,"summary",""),240),false,false,false,false,false,0));
        return result;
    }

    static String boundedNoteText(String text,int limit) {
        if(text.length()<=limit)return text;
        int end=limit;
        if(end>0&&Character.isHighSurrogate(text.charAt(end-1)))end--;
        return text.substring(0,end);
    }
    record Layout(boolean narrow, boolean compact, boolean context, boolean overview, boolean timeline, int width) {}
    record Row(Style style, String title, String secondary, String leading, String trailing,
               boolean completed, boolean linked, String color, String accessible) {}
    record Tick(double offset, String label) {}
    record Range(double offset, double length) {}
    record Choices(List<String> ids, List<String> labels) {}
    record Timeline(NativeWidgetPlotLinks.Plan dependencies, List<Integer> rowTops, List<Integer> rowHeights, long chartBudget,
                    NativeWidgetWorkLayout.Columns columns, int titleWidth, int chartWidth,
                    int headerHeight, int groupHeight, int rowHeight, boolean alignedRaster) {
        boolean split() { return columns.split(); }
        int rowTop(int position) { return rowTops.get(position); }
    }
    record TimelineLabel(String source, String status, String due, boolean overdue, String secondary) {}

    static Timeline timeline(JsonObject snapshot, int width, float fontScale, long budget) {
        return timeline(snapshot, width, fontScale, budget, false);
    }

    static Timeline timeline(JsonObject snapshot, int width, float fontScale, long budget, boolean canSizeColumns) {
        return timeline(snapshot,width,fontScale,budget,canSizeColumns,(title,available)->0);
    }

    interface TitleHeight { int measure(String title,int availableWidth); }
    static Timeline timeline(JsonObject snapshot, int width, float fontScale, long budget, boolean canSizeColumns, TitleHeight measure) {
        return planTimeline(snapshot,width,fontScale,budget,canSizeColumns,false,measure);
    }

    /** Legacy RemoteViews use the fixed XML column and tile heights. These match across every scrolling row. */
    static Timeline launcherTimeline(JsonObject snapshot,int width,float fontScale,long budget,boolean resizable,boolean compact,TitleHeight measure){
        if(compact)return timeline(snapshot,width,fontScale,budget,false);
        boolean fixed=!resizable && width>=172 && fontScale<=1.5f;
        return planTimeline(snapshot,width,fontScale,budget,resizable,fixed,measure);
    }

    private static Timeline planTimeline(JsonObject snapshot,int width,float fontScale,long budget,boolean resizable,boolean fixed,TitleHeight measure){
        JsonObject axis = NativeWidgetPolicy.object(snapshot, "timelineAxis");
        int days = NativeWidgetPolicy.array(axis, "ticks").size() - 1;
        var columns = fixed && days>0 ? new NativeWidgetWorkLayout.Columns(116,0,0) :
            NativeWidgetWorkLayout.columns(resizable ? width : 0, days, fontScale);
        if(resizable && !columns.split() && days>0 && width>=Math.round(168*Math.max(1,fontScale)))
            columns=new NativeWidgetWorkLayout.Columns(Math.round(width*.48f),0,0);
        int header = fixed ? 20 : plotSize(NativeWidgetWorkLayout.dateHeadingHeight(fontScale));
        int group = fixed ? 20 : plotSize(NativeWidgetWorkLayout.sectionHeight(fontScale));
        int row = fixed ? 52 : plotSize(NativeWidgetWorkLayout.workRowHeight(fontScale));
        int chartWidth = columns.split() ? (width - columns.labelWidth()) / PLOT_UNIT * PLOT_UNIT : width;
        int titleWidth = columns.split() ? width - chartWidth - columns.statusWidth() - columns.dueWidth() : 0;
        List<NativeWidgetPlotLinks.Row> rows = new ArrayList<>();
        List<Integer> rowTops = new ArrayList<>();
        List<Integer> rowHeights = new ArrayList<>();
        int tallest = row;
        int itemCount = 0;
        int top = 0;
        for (JsonElement element : NativeWidgetPolicy.array(snapshot, "rows")) {
            JsonObject entry = element.isJsonObject() ? element.getAsJsonObject() : new JsonObject();
            boolean item = "item".equals(NativeWidgetPolicy.text(entry, "type", ""));
            int height = item ? row : group;
            if(item && columns.split() && !fixed){
                int indent=Math.min(5+Math.min(5,Math.max(0,NativeWidgetPolicy.number(entry,"depth",0)))*5,titleWidth/5);
                int textHeight=measure.measure(NativeWidgetPolicy.text(entry,"title",""),Math.max(1,titleWidth-indent-23-(entry.has("foldKey")?30:0)));
                height=plotSize(Math.max(row,textHeight+(int)Math.ceil(16*fontScale)+3));
            }
            rowHeights.add(height);
            tallest=Math.max(tallest,height);
            rowTops.add(top);
            JsonObject dates=NativeWidgetPolicy.object(entry,"timeline");
            boolean undated=NativeWidgetPolicy.text(entry,"rangeStartDay","").isEmpty()
                && !NativeWidgetPolicy.flag(dates,"outsideFocus",false);
            rows.add(new NativeWidgetPlotLinks.Row(item ? NativeWidgetDependencies.workId(entry) : "",
                range(dates),top + height / 2f,undated));
            top += element.isJsonObject() ? height : 0;
            if (item) itemCount++;
        }
        long chartBudget = budget / (1 + (columns.split() ? rows.size() : itemCount));
        long minimumTile = 4L * (chartWidth / PLOT_UNIT) * (Math.max(tallest, header) / PLOT_UNIT);
        boolean alignedRaster = columns.split() && chartBudget >= minimumTile;
        var dependencies = NativeWidgetPlotLinks.plan(snapshot, rows, alignedRaster ? chartWidth : 0, fontScale);
        return new Timeline(dependencies, List.copyOf(rowTops), List.copyOf(rowHeights), chartBudget, columns, titleWidth, chartWidth,
            header, group, tallest, alignedRaster);
    }

    private static int plotSize(int size) { return (size + PLOT_UNIT - 1) / PLOT_UNIT * PLOT_UNIT; }

    /** Use one exact raster scale across differently sized rows to avoid jogs at the seams. */
    static NativeWidgetChartLayout.Raster timelineRaster(Timeline timeline, int height, float density) {
        int width = timeline.chartWidth();
        long budget = timeline.chartBudget();
        if (!timeline.alignedRaster()) return NativeWidgetChartLayout.raster(width, height, density, budget);
        int tallest = Math.max(timeline.rowHeight(), timeline.headerHeight());
        double maximum = Math.sqrt(budget / (4.0 * width * tallest));
        int scale = Math.max(1, (int) Math.floor(PLOT_UNIT * Math.min(density, maximum)));
        return new NativeWidgetChartLayout.Raster(width / PLOT_UNIT * scale, height / PLOT_UNIT * scale);
    }

    static TimelineLabel timelineLabel(JsonObject row, boolean metadataColumns) {
        String source = NativeWidgetPolicy.text(row, "secondaryLabel", NativeWidgetPolicy.text(row, "subtitle", ""));
        String status = NativeWidgetPolicy.text(row, "statusLabel", "");
        String savedDue = NativeWidgetPolicy.text(row, "due", "");
        String oldLabel = savedDue.isBlank() ? "" : NativeWidgetPolicy.text(row, "dateLabel", "");
        String due = "event".equals(NativeWidgetPolicy.text(row, "kind", "")) ? "" : NativeWidgetPolicy.text(row, "trailingLabel", oldLabel);
        boolean overdue = due.startsWith("Overdue · ");
        String secondary = metadataColumns ? source : String.join(" · ", List.of(status, due, source).stream().filter(value -> !value.isBlank()).toList());
        if(!NativeWidgetPolicy.text(row,"parentId","").isEmpty())secondary=timelineContext(secondary,"Subtask");
        return new TimelineLabel(source, status, overdue ? due.substring("Overdue · ".length()) : due, overdue, secondary);
    }

    static String timelineContext(String secondary, String dependencies) {
        if (secondary.isBlank()) return dependencies;
        return dependencies.isBlank() ? secondary : dependencies + " · " + secondary;
    }
    static int panelColor(boolean dark) { return dark ? 0xE61b2836 : 0xEBf6f9fc; }
    record Cluster(boolean parent, boolean child, boolean last, String title, String color, int count, String relationship) {
        static Cluster none() { return new Cluster(false, false, false, "", "", 0, ""); }
    }
    /** Adjacent projected rows form a visual plate; native code never selects or reparents work. */
    static Cluster cluster(JsonObject value, JsonObject snapshot, String page) {
        if (!"board".equals(page) || !"item".equals(NativeWidgetPolicy.text(value,"type",""))) return Cluster.none();
        String id=NativeWidgetPolicy.text(value,"recordId",""), parentId=NativeWidgetPolicy.text(value,"parentId","");
        JsonArray rows=NativeWidgetPolicy.array(snapshot,"rows"); int index=-1;
        for(int i=0;i<rows.size();i++)if(rows.get(i).isJsonObject()){
            JsonObject row=rows.get(i).getAsJsonObject();
            if(id.equals(NativeWidgetPolicy.text(row,"recordId",""))&&parentId.equals(NativeWidgetPolicy.text(row,"parentId",""))){index=i;break;}
        }
        if(index<0)return Cluster.none();
        int parent=index;
        if(!parentId.isEmpty()){
            while(parent>0&&rows.get(parent).isJsonObject()&&parentId.equals(NativeWidgetPolicy.text(rows.get(parent).getAsJsonObject(),"parentId","")))parent--;
        }
        if(!rows.get(parent).isJsonObject())return Cluster.none();
        JsonObject card=rows.get(parent).getAsJsonObject();
        if(!"card".equals(NativeWidgetPolicy.text(card,"kind",""))||!parentId.isEmpty()&&!parentId.equals(NativeWidgetPolicy.text(card,"recordId","")))return Cluster.none();
        String cardId=NativeWidgetPolicy.text(card,"recordId","");int end=parent+1;
        while(end<rows.size()&&rows.get(end).isJsonObject()&&cardId.equals(NativeWidgetPolicy.text(rows.get(end).getAsJsonObject(),"parentId","")))end++;
        int count=end-parent-1;if(count==0||index>=end)return Cluster.none();
        String relationship=switch (NativeWidgetPolicy.text(value,"direction","")) {
            case "incoming" -> "Prerequisite for";
            case "outgoing" -> "Follow-up to";
            default -> parentId.isEmpty() ? "" : "Subtask of";
        };
        return new Cluster(index==parent,index!=parent,index==end-1,NativeWidgetPolicy.text(card,"title",""),NativeWidgetPolicy.text(card,"color","#70bfce"),count,relationship);
    }
    static Choices calendarChoices(String page, String saved) {
        return "overview".equals(page)
            ? new Choices(List.of("day", Set.of("agenda", "month").contains(saved) ? saved : "week"), List.of("Today", "Week"))
            : new Choices(List.of("agenda", "day", "week", "month"), List.of("Agenda", "Day", "Week", "Month"));
    }

    static Layout layout(String page, int width, int height) {
        return new Layout(width < 240, height < 240, height >= 240 || "overview".equals(page), "overview".equals(page) && height >= 260,
            "timeline".equals(page), Math.max(104, width - (width < 240 && height < 240 ? 8 : 20)));
    }
    static boolean compactFooter(String page, int height) { return !"timeline".equals(page) || height >= 220; }
    static int monthCellHeight(int height,int weeks){
        return Math.max(16,Math.min(44,(height-104)/Math.max(1,weeks+1)));
    }
    static boolean monthAgenda(int height, int weeks) {
        return monthAgenda(height,weeks,1);
    }
    static boolean monthAgenda(int height,int weeks,float fontScale) {
        int itinerary=Math.round(100+Math.max(0,fontScale-1)*34);
        return height - (16 + 44 + 18 + 20 + (weeks + 1) * 44) >= itinerary;
    }
    static Row row(JsonObject value, String page, int contentWidth) {
        Row row = row(value, page);
        if (contentWidth >= 220 || row.style() == Style.SECTION || row.trailing().isEmpty()) return row;
        String secondary = row.trailing() + (row.secondary().isEmpty() ? "" : " \u00b7 " + row.secondary());
        return new Row(row.style(), row.title(), secondary, row.leading(), "", row.completed(), row.linked(), row.color(), row.accessible());
    }
    static Row row(JsonObject value, String page) {
        boolean section = "heading".equals(NativeWidgetPolicy.text(value, "type", ""));
        String kind = NativeWidgetPolicy.text(value, "kind", "task");
        Style style = section ? Style.SECTION : "timeline".equals(page) ? Style.TIMELINE
            : "event".equals(kind) ? Style.BOOKING : "card".equals(kind) ? Style.CARD : Style.TASK;
        String title = NativeWidgetPolicy.text(value, "title", "");
        String leading = NativeWidgetPolicy.text(value, "leadingLabel", "");
        String secondary = NativeWidgetPolicy.text(value, "secondaryLabel", NativeWidgetPolicy.text(value, "subtitle", ""));
        String trailing = section ? String.valueOf(NativeWidgetPolicy.number(value, "sectionCount", NativeWidgetPolicy.number(value, "subtitle", 0)))
            : NativeWidgetPolicy.text(value, "trailingLabel", "event".equals(kind) ? "" : NativeWidgetPolicy.text(value, "dateLabel", ""));
        boolean completed = NativeWidgetPolicy.flag(value, "completed", false);
        boolean linked = !section && "task".equals(kind) && !NativeWidgetPolicy.text(value, "parentId", "").isBlank();
        String status = NativeWidgetPolicy.text(value, "statusLabel", "");
        String day = NativeWidgetPolicy.text(value, "displayDay", "");
        if ((linked || style==Style.TIMELINE&&!"event".equals(kind)) && !status.isBlank())
            secondary = status + (secondary.isBlank() ? "" : " \u00b7 " + secondary);
        if(style==Style.TIMELINE)trailing=day.isBlank()?trailing:day;
        var priority = NativeWidgetPriority.from(value);
        String accessible = List.of(title, priority == null ? "" : priority.label(), day, leading, secondary, style==Style.TIMELINE&&trailing.equals(day)?"":trailing, completed ? "Completed" : "", linked ? "Linked task" : "").stream().filter(part -> !part.isBlank()).collect(java.util.stream.Collectors.joining(". "));
        return new Row(style, title, secondary, leading, trailing, completed, linked,
            NativeWidgetPolicy.text(value, "color", "#70bfce"), accessible);
    }
    static List<Tick> ticks(JsonObject axis) {
        List<Tick> result = new ArrayList<>();
        for (JsonElement value : NativeWidgetPolicy.array(axis, "ticks")) {
            if (!value.isJsonObject()) continue;
            try {
                double offset = value.getAsJsonObject().get("offset").getAsDouble();
                if (Double.isFinite(offset) && offset >= 0 && offset <= 100)
                    result.add(new Tick(offset, NativeWidgetPolicy.text(value.getAsJsonObject(), "label", "")));
            } catch (Exception ignored) { }
        }
        return result;
    }
    static List<Tick> labeledTicks(List<Tick> ticks, int width) {
        return compactLabels(dateLabels(ticks), width);
    }
    private static List<Tick> dateLabels(List<Tick> ticks) {
        // The final boundary remains available for shading and bar alignment in legacy snapshots too.
        return ticks.stream().filter(tick -> tick.offset() < 100 && !tick.label().isBlank()).toList();
    }
    private static List<Tick> compactLabels(List<Tick> ticks, int width) {
        if (ticks.size() < 3) return ticks;
        List<Tick> labels = new ArrayList<>(List.of(ticks.get(0)));
        if (width >= 240) labels.add(ticks.stream().min(Comparator.comparingDouble(t -> Math.abs(t.offset() - 50))).orElse(ticks.get(0)));
        labels.add(ticks.get(ticks.size() - 1));
        return labels;
    }
    static List<Tick> labeledTicks(List<Tick> ticks, int width, float fontScale) {
        ticks=dateLabels(ticks);
        if (ticks.size() < 3 || width < 320) return compactLabels(ticks, Math.round(width / Math.max(1, fontScale)));
        double spacing = 88 * Math.max(1, fontScale); List<Tick> labels = new ArrayList<>();
        Tick first = ticks.get(0), last = ticks.get(ticks.size() - 1); labels.add(first);
        for (int i = 1; i < ticks.size() - 1; i++) {
            Tick tick = ticks.get(i);
            if (position(tick.offset, width) - position(labels.get(labels.size() - 1).offset, width) >= spacing && position(last.offset, width) - position(tick.offset, width) >= spacing) labels.add(tick);
        }
        labels.add(last); return labels;
    }
    static Range range(JsonObject value) {
        try {
            double offset = value.get("offset").getAsDouble(), length = value.get("length").getAsDouble();
            if (!Double.isFinite(offset) || !Double.isFinite(length)) return new Range(0, 0);
            offset = Math.max(0, Math.min(100, offset));
            return new Range(offset, Math.max(0, Math.min(100 - offset, length)));
        } catch (Exception ignored) { return new Range(0, 0); }
    }
    static double position(double offset, int width) { return Math.max(0, Math.min(100, offset)) * Math.max(0, width - 2) / 100.0 + 1; }
    static String compactFreshness(JsonObject snapshot, Locale locale, ZoneId zone) {
        String source = shortStamp(NativeWidgetPolicy.text(snapshot, "sourceVerifiedAt", ""), locale, zone);
        String metadata = shortStamp(NativeWidgetPolicy.text(snapshot, "metadataVerifiedAt", ""), locale, zone);
        return "Data " + source + " \u00b7 Space " + metadata;
    }
    private static String shortStamp(String stamp, Locale locale, ZoneId zone) {
        try { return DateTimeFormatter.ofPattern("MMM d HH:mm", locale).withZone(zone).format(Instant.parse(stamp)); }
        catch (Exception ignored) { return "unchecked"; }
    }
}

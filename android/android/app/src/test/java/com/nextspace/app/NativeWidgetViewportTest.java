package com.nextspace.app;

import com.google.gson.*;
import java.time.*;
import org.junit.Test;
import static org.junit.Assert.*;

public class NativeWidgetViewportTest {
    private static JsonObject json(String value){return JsonParser.parseString(value).getAsJsonObject();}
    private static final ZoneId DEVICE=ZoneId.of("America/Los_Angeles");
    private static final Instant NOON=Instant.parse("2026-04-02T10:00:00Z");
    private static JsonObject snapshot(){
        return json("""
            {"timeZone":"Europe/Berlin","calendarGrid":{"days":[{"date":"2026-04-01"},{"date":"2026-04-02"}],"hourStart":8,"hourEnd":16,
                "timed":[{"recordId":"a","title":"First event","dayIndex":0,"startMinute":480,"endMinute":540},
                    {"recordId":"b","title":"Second event","dayIndex":1,"startMinute":720,"endMinute":780}],
                "allDay":[{"recordId":"c","title":"Both days","startDay":0,"endDay":2,"lane":0}],"allDayLanes":1},
             "timelineAxis":{"start":"2026-04-01","end":"2026-04-03","ticks":[{"label":"Wed"},{"label":"Thu"},{}]},
             "dependencies":{"edges":[{"prerequisiteId":"a","dependentId":"b"}]},
             "rows":[{"recordId":"a","type":"item","kind":"task","timeline":{"offset":0,"length":50}},
                     {"recordId":"b","type":"item","kind":"task","timeline":{"offset":50,"length":50}}]}
            """);
    }
    @Test public void localNoonAlignsCalendarAndWorkOnTheSecondDay(){
        var result=NativeWidgetViewport.display(snapshot(),NOON,DEVICE,false);
        var grid=NativeWidgetChartLayout.grid(result.getAsJsonObject("calendarGrid"),550,480,true);
        assertEquals(grid.days().get(1).rect().x(),grid.nowLine().x(),0);
        assertEquals(grid.timedTop()+(480-grid.timedTop()-2)/2,grid.nowLine().y(),.001);
        var axis=result.getAsJsonObject("timelineAxis");
        assertEquals(.75,axis.get("nowFraction").getAsDouble(),.001);
        assertEquals(1,axis.get("todayIndex").getAsInt());
        var tomorrow=NativeWidgetViewport.display(snapshot(),NOON.plus(Duration.ofDays(1)),DEVICE,false);
        assertNull(NativeWidgetChartLayout.grid(tomorrow.getAsJsonObject("calendarGrid"),550,480,true).nowLine());
        assertFalse(tomorrow.getAsJsonObject("timelineAxis").has("nowFraction"));
    }
    @Test public void zoomKeepsFullNamedRowActionsAndClipsOutsideBarsAndArrows(){
        var saved=snapshot();var original=saved.deepCopy();
        var focused=NativeWidgetViewport.display(saved,NOON,DEVICE,true);
        assertEquals(original,saved);
        var axis=focused.getAsJsonObject("timelineAxis");
        assertEquals("2026-04-02",axis.get("start").getAsString());
        assertEquals(.5,axis.get("nowFraction").getAsDouble(),0);
        var grid=focused.getAsJsonObject("calendarGrid");
        assertEquals(1,grid.getAsJsonArray("days").size());
        assertEquals("b",grid.getAsJsonArray("timed").get(0).getAsJsonObject().get("recordId").getAsString());
        assertEquals(1,grid.getAsJsonArray("allDay").get(0).getAsJsonObject().get("endDay").getAsInt());
        var rows=focused.getAsJsonArray("rows");
        assertEquals(2,rows.size());
        assertEquals("a",rows.get(0).getAsJsonObject().get("recordId").getAsString());
        assertEquals("b",rows.get(1).getAsJsonObject().get("recordId").getAsString());
        var outside=NativeWidgetPresentation.range(rows.get(0).getAsJsonObject().getAsJsonObject("timeline"));
        assertFalse(NativeWidgetPlotLinks.bounds(outside,300).visible());
        var inside=NativeWidgetPresentation.range(rows.get(1).getAsJsonObject().getAsJsonObject("timeline"));
        assertEquals(100,inside.length(),0);
        assertTrue(NativeWidgetPresentation.timeline(focused,950,1f,1000000,true).dependencies().routes().isEmpty());
        var wide=NativeWidgetViewport.display(saved,NOON,DEVICE,false);
        assertEquals(saved.get("rows"),wide.get("rows"));
        assertFalse(NativeWidgetPresentation.timeline(wide,950,1f,1000000,true).dependencies().routes().isEmpty());
    }
    @Test public void dayFocusUsesLocalFourHoursWithoutPhantomPointEvents(){
        var saved=json("""
            {"timeZone":"Europe/Berlin","calendarGrid":{"days":[{"date":"2026-04-02"}],"hourStart":0,"hourEnd":24,
              "timed":[{"recordId":"early","startMinute":540,"endMinute":540,"point":true},{"recordId":"noon","startMinute":720,"endMinute":765}]}}
            """);
        var grid=NativeWidgetViewport.display(saved,NOON,DEVICE,true).getAsJsonObject("calendarGrid");
        assertEquals(10,grid.get("hourStart").getAsInt());
        assertEquals(14,grid.get("hourEnd").getAsInt());
        assertEquals(1,grid.getAsJsonArray("timed").size());
        assertEquals("noon",grid.getAsJsonArray("timed").get(0).getAsJsonObject().get("recordId").getAsString());
    }
    @Test public void missingTitlesAndDurationsSuppressAutomaticChartEvenOnTablet(){
        var saved=snapshot();
        var grid=saved.getAsJsonObject("calendarGrid");
        grid.remove("allDay");grid.remove("allDayLanes");
        var large=NativeWidgetChartLayout.grid(grid,1000,800,false);
        assertTrue(NativeWidgetChartLayout.labelsReachable(saved,large,0,1,(name,rect)->true,(name,width)->true));
        assertFalse(NativeWidgetChartLayout.labelsReachable(saved,large,0,1,(name,rect)->!name.equals("Second event"),(name,width)->true));
        // Named rows exist for items with no chart geometry, and for events that become thin point marks.
        var events=grid.getAsJsonArray("timed");var first=events.get(0).getAsJsonObject();
        first.addProperty("point",true);
        assertFalse(NativeWidgetChartLayout.labelsReachable(saved,NativeWidgetChartLayout.grid(grid,1000,800,false),0,1,(name,rect)->true,(name,width)->true));
        events.remove(0);
        assertFalse(NativeWidgetChartLayout.labelsReachable(saved,NativeWidgetChartLayout.grid(grid,1000,800,false),0,1,(name,rect)->true,(name,width)->true));
    }
    @Test public void legacyFilteredSnapshotsStayHiddenPendingVerifiedProjection(){
        var legacy=new JsonObject();
        assertTrue(NativeWidgetPolicy.verifiedSourceScope(legacy,json("{\"sourceMode\":\"all\",\"collectionIds\":[]}")));
        for(String config:new String[]{"{\"sourceMode\":\"all\",\"collectionIds\":[\"chosen\"]}","{\"sourceMode\":\"selected\",\"collectionIds\":[]}"}){
            assertFalse(NativeWidgetPolicy.verifiedSourceScope(legacy,json(config)));
            assertTrue(NativeWidgetPolicy.verifiedSourceScope(json("{\"sourceScopeVersion\":1}"),json(config)));
        }
    }
}

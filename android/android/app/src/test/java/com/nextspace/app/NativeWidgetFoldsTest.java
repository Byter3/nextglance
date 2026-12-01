package com.nextspace.app;

import com.google.gson.*;
import java.util.List;
import org.junit.Test;
import static org.junit.Assert.*;

public class NativeWidgetFoldsTest {
    private static JsonObject json(String value){return JsonParser.parseString(value).getAsJsonObject();}
    private static List<String> ids(JsonObject projected){
        return projected.getAsJsonArray("rows").asList().stream().map(row->row.getAsJsonObject().get("id").getAsString()).toList();
    }

    @Test public void foldingExplicitChildKeepsUndatedPrerequisiteAndRoutesOnlyVisibleEndpoints(){
        var config=json("{\"page\":\"timeline\"}");
        var snapshot=json("""
            {"timelineAxis":{"ticks":[{},{},{},{},{},{},{},{}]},
            "rows":[{"type":"item","id":"a","recordId":"a","kind":"card","title":"Delivery","timeline":{"offset":0,"length":0}},
                {"type":"item","id":"b","recordId":"b","parentId":"a","kind":"task","title":"Details"},
                {"type":"item","id":"c","recordId":"c","kind":"task","title":"Approval"}],
            "dependencies":{"edges":[{"prerequisiteId":"c","dependentId":"a"},{"prerequisiteId":"b","dependentId":"c"}]}}
            """);
        var folded=NativeWidgetFolds.change(config,snapshot,new JsonArray(),"parent:a",true);
        var filtered=NativeWidgetFolds.display(config,snapshot,folded);
        assertEquals(List.of("a","c"),ids(filtered));
        assertTrue(filtered.getAsJsonArray("rows").get(0).getAsJsonObject().get("folded").getAsBoolean());
        for(boolean modern:List.of(true,false)){
            var plot=NativeWidgetPresentation.launcherTimeline(filtered,210,1,1_000_000,modern,false,(title,width)->15);
            assertTrue(plot.split());
            assertEquals(1,plot.dependencies().routes().size());
            var arrow=plot.dependencies().routes().get(0);
            assertEquals(1,arrow.prerequisiteRow());
            assertEquals(0,arrow.dependentRow());
            assertEquals(6,arrow.start().x(),0);
            assertEquals(6,arrow.end().x(),0);
        }
        assertEquals(folded,NativeWidgetFolds.change(config,snapshot,folded,"parent:unknown",true));
        var expanded=NativeWidgetFolds.change(config,snapshot,folded,"parent:a",false);
        assertEquals(ids(snapshot),ids(NativeWidgetFolds.display(config,snapshot,expanded)));
    }

    @Test public void listDisclosuresArePerWidgetAndReachTheLocalReprojection(){
        var config=json("{\"page\":\"list\",\"widgetId\":4,\"accountKey\":\"test\"}");
        var snapshot=json("""
            {"rows":[{"type":"heading","id":"heading:overdue"},{"type":"item","id":"a"},
                {"type":"heading","id":"heading:today"},{"type":"item","id":"b"}]}
            """);
        var folded=NativeWidgetFolds.change(config,snapshot,new JsonArray(),"heading:overdue",true);
        assertEquals(List.of("heading:overdue","heading:today","b"),ids(NativeWidgetFolds.display(config,snapshot,folded)));
        var state=NativeWidgetState.empty();
        state.getAsJsonObject("configs").add("4",config);
        var second=config.deepCopy();second.addProperty("widgetId",5);state.getAsJsonObject("configs").add("5",second);
        var folds=new JsonObject();folds.add("4",folded);state.add("folds",folds);
        var inputs=NativeWidgetState.projectionConfigs(state,"test");
        assertEquals(folded,inputs.get(0).getAsJsonObject().get("collapsedListGroups"));
        assertFalse(inputs.get(1).getAsJsonObject().has("collapsedListGroups"));
        assertTrue(NativeWidgetState.projectionConfigs(state,"other").isEmpty());
        assertTrue(NativeWidgetState.folds(NativeWidgetState.delete(state,new int[]{4}),4).isEmpty());
    }
}

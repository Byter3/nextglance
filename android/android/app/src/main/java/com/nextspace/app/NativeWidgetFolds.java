package com.nextspace.app;

import com.google.gson.*;
import java.util.*;

/** Applies local disclosure state after source filtering and before chart layout. */
final class NativeWidgetFolds {
    static JsonObject display(JsonObject config, JsonObject snapshot, JsonArray folded) {
        String page = NativeWidgetPolicy.text(config, "page", "");
        boolean list = "list".equals(page);
        if ((!list && !"timeline".equals(page)) || !snapshot.has("rows")) return snapshot;
        JsonArray rows = NativeWidgetPolicy.array(snapshot, "rows");
        Set<String> parents = new HashSet<>(), closed = new HashSet<>();
        for (JsonElement value : folded) if (value.isJsonPrimitive()) closed.add(value.getAsString());
        for (JsonElement value : rows) if (value.isJsonObject()) {
            JsonObject row = value.getAsJsonObject();
            if ("task".equals(NativeWidgetPolicy.text(row,"kind",""))) parents.add(NativeWidgetPolicy.text(row,"parentId",""));
        }
        JsonArray visible = new JsonArray();
        int foldedDepth = Integer.MAX_VALUE;
        for (JsonElement value : rows) {
            if (!value.isJsonObject()) continue;
            JsonObject row = value.getAsJsonObject();
            String key = "";
            if (list) {
                if ("heading".equals(NativeWidgetPolicy.text(row,"type",""))) {
                    int depth = NativeWidgetPolicy.number(row,"depth",0);
                    if (depth > foldedDepth) continue;
                    key = NativeWidgetPolicy.text(row,"id","");
                    foldedDepth = closed.contains(key) ? depth : Integer.MAX_VALUE;
                } else if (foldedDepth != Integer.MAX_VALUE) continue;
            } else {
                if (closed.contains("parent:" + NativeWidgetPolicy.text(row,"parentId",""))) continue;
                String id = NativeWidgetPolicy.text(row,"recordId","");
                if (!id.isEmpty() && "card".equals(NativeWidgetPolicy.text(row,"kind","")) && parents.contains(id)) key = "parent:" + id;
            }
            if (!key.isEmpty()) {
                row = row.deepCopy();
                row.addProperty("foldKey",key);
                row.addProperty("folded",closed.contains(key));
            }
            visible.add(row);
        }
        JsonObject result = new JsonObject();
        for (var entry : snapshot.entrySet()) if (!"rows".equals(entry.getKey())) result.add(entry.getKey(),entry.getValue());
        result.add("rows",visible);
        return result;
    }

    static JsonArray change(JsonObject config, JsonObject snapshot, JsonArray previous, String key, boolean collapse) {
        if (key == null || key.isBlank()) return previous;
        // Validate against current visible rows. An obsolete heading or hidden parent's tap cannot change the widget.
        Set<String> allowed = new HashSet<>();
        for (JsonElement value : NativeWidgetPolicy.array(display(config,snapshot,previous),"rows")) {
            allowed.add(NativeWidgetPolicy.text(value.getAsJsonObject(),"foldKey",""));
        }
        if (!allowed.contains(key)) return previous;
        JsonArray next = new JsonArray();
        for (JsonElement value : previous) if (value.isJsonPrimitive() && !key.equals(value.getAsString())) next.add(value);
        if (collapse) next.add(key);
        return next;
    }
}

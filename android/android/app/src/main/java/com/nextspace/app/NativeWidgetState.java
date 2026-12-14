package com.nextspace.app;

import com.google.gson.*;
import java.util.*;

/** Pure local instance lifecycle. Storage, account lookup and launcher effects are injected by the host. */
final class NativeWidgetState {
    static JsonObject empty(){JsonObject s=new JsonObject();s.addProperty("version",1);s.addProperty("revision",0);s.add("configs",new JsonObject());return s;}
    static JsonObject config(JsonObject state,int id){return NativeWidgetPolicy.object(NativeWidgetPolicy.object(state,"configs"),String.valueOf(id)).deepCopy();}
    static JsonArray folds(JsonObject state,int id){
        return NativeWidgetPolicy.array(NativeWidgetPolicy.object(state,"folds"),String.valueOf(id));
    }
    static JsonArray projectionConfigs(JsonObject state,String account){
        JsonArray configs=new JsonArray();
        for(var entry:NativeWidgetPolicy.object(state,"configs").entrySet()){
            if(!entry.getValue().isJsonObject())continue;
            JsonObject config=entry.getValue().getAsJsonObject();
            if(!account.equals(NativeWidgetPolicy.text(config,"accountKey","")))continue;
            JsonObject input=config.deepCopy();
            JsonArray foldKeys=folds(state,NativeWidgetPolicy.number(config,"widgetId",0));
            if("list".equals(NativeWidgetPolicy.text(config,"page",""))&&!foldKeys.isEmpty())
                input.add("collapsedListGroups",foldKeys.deepCopy());
            configs.add(input);
        }
        return configs;
    }
    static JsonObject monthSelection(JsonObject state,int id){return NativeWidgetPolicy.object(NativeWidgetPolicy.object(state,"monthSelections"),String.valueOf(id)).deepCopy();}
    static JsonObject withMonthSelection(JsonObject state,int id,JsonObject selection){
        JsonObject next=state.deepCopy(),selections=NativeWidgetPolicy.object(next,"monthSelections");
        if(selection.isEmpty())selections.remove(String.valueOf(id));else selections.add(String.valueOf(id),selection.deepCopy());
        if(selections.isEmpty())next.remove("monthSelections");else next.add("monthSelections",selections);
        return next;
    }
    static JsonObject save(JsonObject state,int id,JsonObject value,String account){
        if(id<=0||!account.equals(NativeWidgetPolicy.text(value,"accountKey","")))throw new IllegalArgumentException("The selected widget account changed.");
        JsonObject s=withMonthSelection(state,id,new JsonObject()),config=value.deepCopy();
        NativeWidgetPolicy.object(s,"priorityBoundaries").remove(String.valueOf(id));
        NativeWidgetPolicy.object(s,"folds").remove(String.valueOf(id));config.addProperty("widgetId",id);config.addProperty("generation",Math.addExact(NativeWidgetPolicy.number(config(s,id),"generation",0),1));if(!NativeWidgetPolicy.validConfig(config))throw new IllegalArgumentException("Check the widget settings.");NativeWidgetPolicy.object(s,"configs").add(String.valueOf(id),config);s.addProperty("revision",Math.addExact(NativeWidgetPolicy.number(s,"revision",0),1));return s;
    }
    static JsonObject reusePresentation(JsonObject snapshot, JsonObject previous, JsonObject next, String account) {
        if(!NativeWidgetPolicy.snapshotMatches(snapshot,previous,account)||!NativeWidgetPolicy.verifiedSourceScope(snapshot,previous))return new JsonObject();
        JsonObject before=previous.deepCopy(), after=next.deepCopy();
        for(String key:List.of("generation","title","theme","density","transparency","creationDefaults")){
            before.remove(key);
            after.remove(key);
        }
        for(String flag:List.of("hideUnscheduled","showPriorityQuadrant")){
            if(!NativeWidgetPolicy.flag(before,flag,false))before.remove(flag);
            if(!NativeWidgetPolicy.flag(after,flag,false))after.remove(flag);
        }
        if(!before.equals(after))return new JsonObject();
        JsonObject reused=snapshot.deepCopy();
        reused.add("generation",next.get("generation"));
        reused.add("title",next.get("title"));
        return reused;
    }
    static JsonObject delete(JsonObject state,int[] ids){
        JsonObject s=state.deepCopy();
        for(int id:ids)for(String entries:List.of("priorityBoundaries","folds","configs","monthSelections"))
            NativeWidgetPolicy.object(s,entries).remove(String.valueOf(id));
        s.addProperty("revision",Math.addExact(NativeWidgetPolicy.number(s,"revision",0),1));
        return s;
    }
    static JsonObject restore(JsonObject state,int[] oldIds,int[] newIds,String account){
        JsonObject s=delete(state,oldIds);for(int i=0;i<Math.min(oldIds.length,newIds.length);i++){JsonObject c=config(state,oldIds[i]);if(newIds[i]>0&&NativeWidgetPolicy.validConfig(c)&&account.equals(NativeWidgetPolicy.text(c,"accountKey",""))){NativeWidgetPolicy.object(s,"monthSelections").remove(String.valueOf(newIds[i]));NativeWidgetPolicy.object(s,"folds").remove(String.valueOf(newIds[i]));c.addProperty("widgetId",newIds[i]);c.addProperty("generation",Math.addExact(NativeWidgetPolicy.number(c,"generation",0),1));NativeWidgetPolicy.object(s,"configs").add(String.valueOf(newIds[i]),c);}}return s;
    }
    static void requirePublication(JsonObject state,String account,int revision,JsonObject catalog,JsonArray snapshots){
        if(revision!=NativeWidgetPolicy.number(state,"revision",-1))throw new IllegalArgumentException("Widget settings changed during preparation.");
        if(!account.equals(NativeWidgetPolicy.text(catalog,"accountKey","")))throw new IllegalArgumentException("Invalid widget catalog account.");
        Set<Integer> seen=new HashSet<>();for(JsonElement e:snapshots){if(!e.isJsonObject())throw new IllegalArgumentException("Invalid widget snapshot.");JsonObject snapshot=e.getAsJsonObject();int id=NativeWidgetPolicy.number(snapshot,"widgetId",0);if(!seen.add(id)||!NativeWidgetPolicy.snapshotMatches(snapshot,config(state,id),account))throw new IllegalArgumentException("Widget snapshot is obsolete.");}
    }
}

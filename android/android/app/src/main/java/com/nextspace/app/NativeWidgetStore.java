package com.nextspace.app;

import android.content.Context;
import android.util.AtomicFile;
import com.google.gson.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Tiny per-instance render files, separate from configuration catalogs and native source archives. */
final class NativeWidgetStore {
    record RenderState(JsonObject config,JsonObject snapshot,String monthDate){}
    private static final Object LOCK=new Object();
    private final Context context;
    NativeWidgetStore(Context context){this.context=context.getApplicationContext();}
    static String accountKey(Context context){try{var a=NativeSyncRuntime.savedAccount(context);return a==null?"":NativeLoginFlow.digest(a.serverUrl()+"\0"+a.username()+"\0"+a.name());}catch(Exception ignored){return "";}}
    private AtomicFile file(String name){return new AtomicFile(new File(context.getFilesDir(),name));}
    private String snapshotName(int id){if(id<=0)throw new IllegalArgumentException("Invalid widget ID.");return "nextspace-widget-v2-"+id+".json";}
    private String catalogName(String account){if(!account.matches("[a-f0-9]{64}"))throw new IllegalArgumentException("Invalid widget account.");return "nextspace-widget-catalog-v2-"+account+".json";}
    private JsonObject readFile(String name,int limit)throws Exception{
        AtomicFile file=file(name);File base=file.getBaseFile(),backup=new File(base.getPath()+".bak");if(!base.exists()&&!backup.exists())return new JsonObject();
        try(InputStream in=file.openRead()){ByteArrayOutputStream bytes=new ByteArrayOutputStream();byte[] chunk=new byte[8192];int n;while((n=in.read(chunk))!=-1){if(bytes.size()+n>limit)throw new IOException("Widget data exceeds its storage limit.");bytes.write(chunk,0,n);}return JsonParser.parseString(bytes.toString(StandardCharsets.UTF_8)).getAsJsonObject();}
    }
    private void writeFile(String name,JsonObject value,int limit)throws Exception{byte[] bytes=value.toString().getBytes(StandardCharsets.UTF_8);if(bytes.length>limit)throw new IOException("Widget data exceeds its storage limit.");AtomicFile file=file(name);FileOutputStream out=null;try{out=file.startWrite();out.write(bytes);file.finishWrite(out);}catch(Exception error){if(out!=null)file.failWrite(out);throw error;}}
    private JsonObject read()throws Exception{JsonObject s=readFile("nextspace-widgets-v1.json",8*1024*1024);if(s.isEmpty())return NativeWidgetState.empty();if(NativeWidgetPolicy.number(s,"version",0)!=1)throw new IOException("Unsupported widget settings version.");return s;}
    private void write(JsonObject state)throws Exception{writeFile("nextspace-widgets-v1.json",state,8*1024*1024);}
    private JsonArray currentDenials()throws Exception{var account=NativeSyncRuntime.savedAccount(context);return account==null?new JsonArray():NativeSyncRuntime.readDenials(context,account);}
    private String currentAccessProof()throws Exception{return NativeLoginFlow.digest(currentDenials().toString());}
    static java.util.Set<String> noteTagFilters(NativeSyncRuntime.Session session)throws Exception {
        String key=accountKey(session.context());
        var tags=new java.util.HashSet<String>();
        for(var value:NativeWidgetPolicy.array(new NativeWidgetStore(session.context()).projectionSettings(key),"configs")){
            var config=value.getAsJsonObject();
            if("notes".equals(NativeWidgetPolicy.text(config,"page","")))for(var tag:NativeWidgetPolicy.array(config,"tagNames"))tags.add(tag.getAsString());
        }
        return tags;
    }

    JsonObject projectionSettings(String account)throws Exception{synchronized(LOCK){
        JsonObject state=read(),settings=new JsonObject();settings.addProperty("revision",NativeWidgetPolicy.number(state,"revision",0));
        settings.add("configs",NativeWidgetState.projectionConfigs(state,account));return settings;
    }}
    JsonObject state(String account)throws Exception{synchronized(LOCK){JsonObject out=projectionSettings(account);out.add("catalog",NativeWidgetPolicy.openProjection(readFile(catalogName(account),4*1024*1024),currentAccessProof()));return out;}}
    JsonObject config(int id){synchronized(LOCK){try{return NativeWidgetState.config(read(),id);}catch(Exception ignored){return new JsonObject();}}}
    JsonObject rolloverSettings(){synchronized(LOCK){try{return read();}catch(Exception unreadable){return NativeWidgetState.empty();}}}
    private JsonObject readSnapshot(int id,JsonObject config,String account)throws Exception{
        JsonObject snapshot=NativeWidgetPolicy.openProjection(readFile(snapshotName(id),1_001_000),currentAccessProof());
        return NativeWidgetPolicy.snapshotMatches(snapshot,config,account) && NativeWidgetPolicy.verifiedSourceScope(snapshot,config)?snapshot:new JsonObject();
    }
    JsonObject snapshot(int id){synchronized(LOCK){try{return readSnapshot(id,NativeWidgetState.config(read(),id),accountKey(context));}catch(Exception ignored){return new JsonObject();}}}
    boolean setupNeedsProjection()throws Exception{synchronized(LOCK){
        String account=accountKey(context);
        JsonObject state=read();
        for(var entry:NativeWidgetPolicy.object(state,"configs").entrySet()){
            if(!entry.getValue().isJsonObject())continue;
            JsonObject config=entry.getValue().getAsJsonObject();
            if(!account.equals(NativeWidgetPolicy.text(config,"accountKey","")))continue;
            int id=NativeWidgetPolicy.number(config,"widgetId",0);
            JsonObject snapshot=readSnapshot(id,config,account);
            if(snapshot.isEmpty() || "list".equals(NativeWidgetPolicy.text(config,"page","")) &&
                !NativeWidgetPolicy.array(snapshot,"appliedListFolds").equals(NativeWidgetState.folds(state,id)))return true;
        }
        return false;
    }}
    RenderState renderState(int id)throws Exception{synchronized(LOCK){
        JsonObject state=read(),config=NativeWidgetState.config(state,id),snapshot=readSnapshot(id,config,accountKey(context));
        JsonObject month=NativeWidgetPolicy.object(snapshot,"month"),selection=NativeWidgetState.monthSelection(state,id);
        if(!month.isEmpty()&&!selection.isEmpty()&&(!NativeWidgetMonth.matches(selection,config,month)||NativeWidgetMonth.cell(month,NativeWidgetPolicy.text(selection,"date","")).isEmpty())){
            try{write(NativeWidgetState.withMonthSelection(state,id,new JsonObject()));}catch(Exception ignored){/* The obsolete selection cannot affect rendering. */}
        }
        JsonArray folds=NativeWidgetState.folds(state,id);
        return new RenderState(config,NativeWidgetFolds.display(config,snapshot,folds),NativeWidgetMonth.selectedDate(month,selection,config));
    }}
    boolean fold(int id,int generation,String account,String key,boolean collapse)throws Exception{synchronized(LOCK){
        if(!account.equals(accountKey(context)))return false;
        JsonObject state=read(),config=NativeWidgetState.config(state,id);
        if(generation!=NativeWidgetPolicy.number(config,"generation",0)||!account.equals(NativeWidgetPolicy.text(config,"accountKey","")))return false;
        JsonObject folds=NativeWidgetPolicy.object(state,"folds");
        String widget=String.valueOf(id);
        JsonArray previous=NativeWidgetPolicy.array(folds,widget);
        JsonArray next=NativeWidgetFolds.change(config,readSnapshot(id,config,account),previous,key,collapse);
        if(previous.equals(next))return false;
        if(next.isEmpty())folds.remove(widget);else folds.add(widget,next);
        state.add("folds",folds);
        if("list".equals(NativeWidgetPolicy.text(config,"page","")))state.addProperty("revision",Math.addExact(NativeWidgetPolicy.number(state,"revision",0),1));
        write(state);return true;
    }}
    boolean selectMonthDate(int id,int generation,String account,String month,String date)throws Exception{synchronized(LOCK){
        if(!account.equals(accountKey(context)))return false;
        JsonObject state=read(),config=NativeWidgetState.config(state,id),snapshot=readSnapshot(id,config,account);
        JsonObject selection=NativeWidgetMonth.select(config,snapshot,account,month,date,generation);
        if(selection.isEmpty()||selection.equals(NativeWidgetState.monthSelection(state,id)))return false;
        write(NativeWidgetState.withMonthSelection(state,id,selection));return true;
    }}
    JsonObject save(int id,JsonObject config)throws Exception{synchronized(LOCK){
        String account=accountKey(context),proof=currentAccessProof();
        JsonObject state=read(),previous=NativeWidgetState.config(state,id);
        JsonObject next=NativeWidgetState.save(state,id,config,account),updated=NativeWidgetState.config(next,id);
        JsonObject saved;
        try{saved=NativeWidgetPolicy.openProjection(readFile(snapshotName(id),1_001_000),proof);}catch(IOException ignored){saved=new JsonObject();}
        JsonObject reused=NativeWidgetState.reusePresentation(saved,previous,updated,account);
        if(reused.has("nextPriorityChangeAt")){
            var boundaries=NativeWidgetPolicy.object(next,"priorityBoundaries");
            boundaries.add(String.valueOf(id),reused.get("nextPriorityChangeAt"));
            next.add("priorityBoundaries",boundaries);
        }
        write(next);
        if(!reused.isEmpty())writeFile(snapshotName(id),NativeWidgetPolicy.sealProjection(reused,proof),1_001_000);
        // Generation and access proof hide incompatible snapshots even after an interrupted write.
        return updated;
    }}
    void delete(int[] ids)throws Exception{synchronized(LOCK){write(NativeWidgetState.delete(read(),ids));for(int id:ids)if(id>0)file(snapshotName(id)).delete();}}
    void restore(int[] oldIds,int[] newIds)throws Exception{synchronized(LOCK){write(NativeWidgetState.restore(read(),oldIds,newIds,accountKey(context)));for(int id:oldIds)if(id>0)file(snapshotName(id)).delete();for(int id:newIds)if(id>0)file(snapshotName(id)).delete();}}
    void publish(String account,int revision,JsonObject catalog,JsonArray snapshots,String preparedReadDenials)throws Exception{synchronized(LOCK){
        if(!account.equals(accountKey(context)))throw new IOException("The selected account changed.");
        NativeWidgetPolicy.requireUnchangedAccess(preparedReadDenials,currentDenials());
        String proof=NativeLoginFlow.digest(preparedReadDenials);
        JsonObject state=read();
        NativeWidgetState.requirePublication(state,account,revision,catalog,snapshots);
        writeFile(catalogName(account),NativeWidgetPolicy.sealProjection(catalog,proof),4*1024*1024);
        // Keep only small timestamps with the instance settings. Scheduling does not need to open the saved item rows.
        JsonObject boundaries=NativeWidgetPolicy.object(state,"priorityBoundaries").deepCopy();
        for(JsonElement value:snapshots){
            JsonObject snapshot=value.getAsJsonObject();
            int id=NativeWidgetPolicy.number(snapshot,"widgetId",0);
            String widgetKey=String.valueOf(id);
            boundaries.remove(widgetKey);
            if(snapshot.has("nextPriorityChangeAt") && snapshot.get("nextPriorityChangeAt").isJsonPrimitive()){
                boundaries.add(widgetKey,snapshot.get("nextPriorityChangeAt"));
            }
            JsonObject old;
            try{old=NativeWidgetPolicy.openProjection(readFile(snapshotName(id),1_001_000),proof);}catch(Exception unreadable){old=new JsonObject();}
            JsonArray folds="list".equals(NativeWidgetPolicy.text(snapshot,"page",""))?NativeWidgetState.folds(state,id):new JsonArray();
            if(!folds.isEmpty())snapshot.add("appliedListFolds",folds.deepCopy());
            if(!NativeWidgetPolicy.text(old,"fingerprint","").equals(NativeWidgetPolicy.text(snapshot,"fingerprint","missing"))
                    || !NativeWidgetPolicy.array(old,"appliedListFolds").equals(folds)){
                writeFile(snapshotName(id),NativeWidgetPolicy.sealProjection(snapshot,proof),1_001_000);
            }
        }
        if(!boundaries.equals(NativeWidgetPolicy.object(state,"priorityBoundaries"))){
            state.add("priorityBoundaries",boundaries);
            write(state);
        }
    }}
    void invalidateAccount(String account)throws Exception{synchronized(LOCK){
        JsonObject s=read();
        for(var e:NativeWidgetPolicy.object(s,"configs").entrySet())if(e.getValue().isJsonObject()&&account.equals(NativeWidgetPolicy.text(e.getValue().getAsJsonObject(),"accountKey",""))){
            file(snapshotName(NativeWidgetPolicy.number(e.getValue().getAsJsonObject(),"widgetId",0))).delete();
            for(String section:List.of("priorityBoundaries","monthSelections","folds"))NativeWidgetPolicy.object(s,section).remove(e.getKey());
        }
        file(catalogName(account)).delete();s.addProperty("revision",Math.addExact(NativeWidgetPolicy.number(s,"revision",0),1));write(s);
    }}
}

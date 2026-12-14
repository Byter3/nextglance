package com.nextspace.app;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import com.google.gson.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;

/** One-shot local projection after setup/date changes. No source requests or resident WebView. */
final class NativeWidgetProjector {
    private static final ExecutorService EXECUTOR=Executors.newSingleThreadExecutor();
    private static boolean running,again;
    private static final List<Runnable> callbacks=new ArrayList<>();
    static void schedule(Context context){schedule(context,null);}
    static void schedule(Context context,Runnable callback){
        android.app.job.JobScheduler jobs=context.getSystemService(android.app.job.JobScheduler.class);
        if(jobs!=null)jobs.schedule(new android.app.job.JobInfo.Builder(671203,new android.content.ComponentName(context,NativeWidgetUpdateService.class)).setMinimumLatency(0).setOverrideDeadline(30_000).build());
        if(callback!=null||jobs==null)run(context,callback);
    }
    /** Start while setup is foreground; retain a system job if the process exits. */
    static void configurationChanged(Context context){
        android.app.job.JobScheduler jobs=context.getSystemService(android.app.job.JobScheduler.class);
        android.os.PersistableBundle extras=new android.os.PersistableBundle();
        extras.putBoolean("setup",true);
        if(jobs!=null)jobs.schedule(new android.app.job.JobInfo.Builder(671203,new android.content.ComponentName(context,NativeWidgetUpdateService.class))
            .setExtras(extras).setMinimumLatency(15_000).setOverrideDeadline(30_000).build());
        run(context,null);
    }
    static void runSetupJob(Context context,Runnable complete){
        Context app=context.getApplicationContext();
        EXECUTOR.execute(()->{
            try{
                if(!new NativeWidgetStore(app).setupNeedsProjection()){
                    new Handler(Looper.getMainLooper()).post(complete);
                    return;
                }
            }catch(Exception ignored){/* A full local check may repair an unreadable snapshot. */}
            run(app,complete);
        });
    }
    static synchronized void run(Context context,Runnable callback){
        if(callback!=null)callbacks.add(callback);
        again=true;
        if(running)return;
        running=true;
        Context app=context.getApplicationContext();
        EXECUTOR.execute(()->{
            List<Runnable> done;
            while(true){
                synchronized(NativeWidgetProjector.class){again=false;}
                try{project(app);}catch(Exception ignored){/* Keep verified last-known contents. */}
                synchronized(NativeWidgetProjector.class){
                    if(again)continue;
                    running=false;
                    done=new ArrayList<>(callbacks);
                    callbacks.clear();
                    break;
                }
            }
            NativeWidgetProvider.refreshAll(app);
            Handler main=new Handler(Looper.getMainLooper());
            for(Runnable callbackDone:done)main.post(callbackDone);
        });
    }
    static Map<String,String> revisions(Context context,String key)throws Exception{NativeCacheFile cache=new NativeCacheFile(context);Map<String,String> out=new LinkedHashMap<>();for(String k:List.of(key,NativeLoginFlow.digest("metadata\0"+key),NativeLoginFlow.digest("launch\0"+key),NativeLoginFlow.digest("source-edits\0"+key),NativeLoginFlow.digest("sync-settings\0"+key)))for(int slot=0;slot<2;slot++){String path="cache/"+k+"."+slot+".json";out.put(path,cache.revision(path));}return out;}
    private static void project(Context context)throws Exception{
        if(!NativeHeadlessProjector.supported())return;
        var account=NativeSyncRuntime.savedAccount(context);if(account==null)return;var session=NativeSyncRuntime.session(context,account.name());String key=NativeWidgetStore.accountKey(context);NativeWidgetStore store=new NativeWidgetStore(context);JsonObject widgets=store.state(key);long deadline=SystemClock.elapsedRealtime()+45_000;
        NativeSyncRuntime.scheduleNotes(context,session,NativeSyncRuntime.savedSettings(session));
        NativeResourceCache.Guard guard=()->{session.check();if(SystemClock.elapsedRealtime()>deadline)throw NativeSyncPolicy.failure("TIMEOUT","Widget preparation reached its limit.");};
        NativeCacheFile cache=new NativeCacheFile(context);
        Map<String,String> revisions=revisions(context,key);
        String archive="cache/"+key+".", launch="cache/"+NativeLoginFlow.digest("launch\0"+key)+".";
        var database=NativeSyncDatabase.forContext(context);
        NativeWidgetIndex.Port index=new NativeSourceViewStore(database,key,guard::check)::execute;
        NativeWidgetIndex.Read saved=NativeWidgetIndex.open(index,key);
        JsonObject input=new JsonObject();
        // The serialized archive uses the presentation digest, whereas
        // outgoing SQLite rows are partitioned by the runtime session key.
        String queueKey=NativeSyncRuntime.key(session);
        var edits=database.widgetEdits(queueKey);input.add("pendingRows",edits.entries());
        input.add("account",new Gson().toJsonTree(account));input.addProperty("kind","widgets");input.add("widgetConfigs",widgets.getAsJsonArray("configs"));input.addProperty("configRevision",NativeWidgetPolicy.number(widgets,"revision",0));input.addProperty("now",System.currentTimeMillis());input.addProperty("timeZone",java.time.ZoneId.systemDefault().getId());input.addProperty("locale",Locale.getDefault().toLanguageTag());input.add("readDenials",NativeSyncRuntime.readDenials(context,account));input.addProperty("seed",UUID.randomUUID().toString());
        String script;try(InputStream stream=context.getAssets().open("headless/projector.js")){ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] chunk=new byte[65536];int count;while((count=stream.read(chunk))!=-1){if(out.size()+count>8*1024*1024)throw new IOException("Widget projector exceeds its limit.");out.write(chunk,0,count);}script=out.toString(StandardCharsets.UTF_8);}
        for(int pass=0;pass<2;pass++){
            boolean indexed=pass==0 && saved!=null;
            Map<String,String> filesUsed=new LinkedHashMap<>(revisions);
            filesUsed.keySet().removeIf(path->path.startsWith(launch)||indexed&&path.startsWith(archive));
            NativeProjectionPayload.Fields rows = indexed ? (writer, count) -> NativeWidgetIndex.write(index, saved, writer, count) : null;
            JsonObject result = NativeProjectionCacheFiles.evaluate(input,filesUsed,key,null,NativeLoginFlow.digest("metadata\0"+key),path->cache.stat(path,guard::check),selected->
                NativeProjectionPayload.evaluate(context.getCacheDir(), input,
                slots -> NativeProjectionCacheFiles.write(slots, cache, selected, guard::check), rows, stream -> {
                    NativeJavascriptRuntime.Remaining remaining = () -> { guard.check(); return deadline-SystemClock.elapsedRealtime(); };
                    try (NativeJavascriptRuntime js = new NativeJavascriptRuntime(context, remaining, 16*1024*1024)) {
                        return JsonParser.parseString(js.evaluate(script, stream, remaining)).getAsJsonObject();
                    }
                }));
            if(indexed && "ARCHIVE_REQUIRED".equals(NativeWidgetPolicy.text(result,"code","")))continue;
            if(!NativeWidgetPolicy.flag(result,"complete",false)||!key.equals(NativeWidgetPolicy.text(result,"accountKey","")))return;
            Map<String,String> fence=new LinkedHashMap<>(revisions);
            fence.keySet().removeIf(path->path.startsWith(launch));
            NativeReadGeneration.publish(fence,cache::revision,guard,()->{
                if(indexed)NativeWidgetIndex.requireCurrent(index,saved);
                if(!database.currentWidgetEdits(queueKey,edits.revision()))throw new IOException("Pending widget edits changed.");
                store.publish(key,NativeWidgetPolicy.number(result,"configRevision",-1),NativeWidgetPolicy.object(result,"widgetCatalog"),NativeWidgetPolicy.array(result,"widgetSnapshots"),input.getAsJsonArray("readDenials").toString());
            });
            return;
        }
    }
}

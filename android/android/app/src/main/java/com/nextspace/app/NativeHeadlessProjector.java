package com.nextspace.app;

import android.content.Context;
import android.os.Build;
import android.os.SystemClock;
import com.google.gson.*;
import com.google.gson.stream.JsonWriter;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Headless shared core in an isolated JavaScript service; never creates an Activity or WebView. */
final class NativeHeadlessProjector implements AutoCloseable {
    static List<String> cacheKeys(String key)throws Exception {
        return List.of(key,NativeLoginFlow.digest("metadata\0"+key),NativeLoginFlow.digest("launch\0"+key),NativeLoginFlow.digest("source-edits\0"+key),NativeLoginFlow.digest("sync-settings\0"+key));
    }
    static boolean writablePath(String path,List<String> keys) {
        return keys.subList(0,3).stream().anyMatch(key->path.equals("cache/"+key+".0.json")||path.equals("cache/"+key+".1.json"));
    }
    private static final int MAX_INPUT = 96 * 1024 * 1024;
    private final NativeSyncRuntime.Session session;
    private final NativeResourceCache.Guard guard;
    private final java.util.function.LongSupplier deadline;
    private final Map<String, JsonObject> replies = new LinkedHashMap<>();
    private int replyBytes;
    private final java.util.concurrent.atomic.AtomicReference<AutoCloseable> runtime=new java.util.concurrent.atomic.AtomicReference<>();
    private JsonObject denial;
    private int localBodies;
    private long localInputBytes;
    private long sandboxMillis;
    private String mode="full";
    private String handoffReason="not-checked";
    String projectionCounts(){return "projection="+mode+" localBodies="+localBodies+" localInputBytes="+localInputBytes+" sandboxMs="+sandboxMillis+" handoff="+handoffReason;}
    NativeHeadlessProjector(NativeSyncRuntime.Session session, NativeResourceCache.Guard guard, java.util.function.LongSupplier deadline) {this.session=session;this.guard=guard;this.deadline=deadline;}
    static boolean supported() { return Build.VERSION.SDK_INT >= 26 && NativeJavascriptRuntime.supported(); }
    private long remaining() throws Exception {guard.check();long value=deadline.getAsLong()-SystemClock.elapsedRealtime();if(value<=0)throw NativeSyncPolicy.failure("TIMEOUT","Background projection reached its time budget.");return value;}
    void capture(String url, String method, NativeSourceTransport.Reply reply) throws Exception {
        guard.check();
        if (reply.status()==304 || "REPORT".equals(method)) return;
        String etag=reply.headers().getOrDefault("etag", "");
        // Strong/weak validated bodies are already durable resource entries.
        if ("GET".equals(method) && !url.contains("/apps/notes/api/") && !url.contains("/boards?details=true") && NativeSyncPolicy.cacheEtag(url.contains("/apps/deck/")?"deck":"dav",etag)) return;
        String body=new String(reply.body(),StandardCharsets.UTF_8);
        replyBytes+=reply.body().length;
        if(replyBytes>64*1024*1024||replies.size()>=10000)throw NativeSyncPolicy.failure("LIMIT","Background source snapshot reached its bounded limit.");
        JsonObject value=new JsonObject();value.addProperty("url",url);value.addProperty("method",method);value.addProperty("status",reply.status());value.addProperty("body",body);value.add("headers",new Gson().toJsonTree(reply.headers()));
        replies.put(method+"\0"+url,value);
    }
    boolean project(String kind) throws Exception {
        return project(kind,null);
    }
    boolean project(String kind,NativeSyncEngine engine) throws Exception {
        if(Build.VERSION.SDK_INT<26){NativeSyncRuntime.projection(session,kind,"unavailable",null);return false;}
        // Download jobs can overlap. The projection must read the previous
        // source family's committed archive before replacing the shared cache.
        try {
            return NativeSyncRuntime.projectBackgroundSources(guard, () -> projectSources(kind,engine));
        } catch (Exception failure) {
            throw projectionFailure(failure);
        }
    }

    static NativeLoginFlow.Failure projectionFailure(Exception failure) {
        Throwable cause=failure;
        while(cause instanceof java.util.concurrent.ExecutionException && cause.getCause()!=null)cause=cause.getCause();
        if(cause instanceof NativeLoginFlow.Failure known)return known;
        if(cause instanceof java.util.concurrent.TimeoutException)
            return NativeSyncPolicy.failure("TIMEOUT","Processing the downloaded records reached the background time limit. Saved downloads are kept for the next check.");
        if(cause instanceof InterruptedException || cause instanceof java.util.concurrent.CancellationException)
            return NativeSyncPolicy.failure("CANCELLED","The background check was interrupted while preparing the saved view.");
        return NativeSyncPolicy.failure("PROJECTION_FAILED","Android could not prepare the saved view from its local data. The previous view is available and the background check will retry.");
    }

    boolean useForegroundDav(String discovery,int collections) throws Exception {
        var store=NativeDavForegroundReceipt.store(session);
        boolean[] used={false};
        NativeSyncRuntime.commitBackground(session,()->{
            guard.check();
            if(!NativeSyncRuntime.readDenials(session.context(),session.account()).isEmpty())return;
            var environment=store.environment(session);
            used[0]=store.use(discovery,collections,environment,()->{
                guard.check();
                if(!NativeSyncRuntime.readDenials(session.context(),session.account()).isEmpty())
                    throw NativeSyncPolicy.failure("CANCELLED","Source access changed during the calendar check.");
                NativeSyncRuntime.downloaded(session,"dav");
                NativeSyncRuntime.projection(session,"dav","ready",System.currentTimeMillis());
                NativeSyncRuntime.finished(session,"dav",null);
            });
        });
        handoffReason=store.reason();
        if(used[0])mode="foreground-receipt";
        return used[0];
    }
    private Map<String,String> revisions(NativeCacheFile cache,List<String> keys)throws Exception{
        Map<String,String> result=new LinkedHashMap<>();
        for(String key:keys)for(int slot=0;slot<2;slot++){
            remaining();
            String path="cache/"+key+"."+slot+".json";
            result.put(path,cache.revision(path));
        }
        return result;
    }
    static String localStamp(Map<String,String> revisions,JsonObject input)throws Exception{
        long time=input.get("now").getAsLong();
        String zone=input.get("timeZone").getAsString();
        // DAV recurrence coverage uses the UTC day. Widgets use the local day.
        return NativeLoginFlow.digest("dav-v1\n"+new TreeMap<>(revisions)+"\n"+Math.floorDiv(time,86_400_000L)+"\n"
                +java.time.Instant.ofEpochMilli(time).atZone(java.time.ZoneId.of(zone)).toLocalDate()+"\n"+zone+"\n"
                +input.get("locale").getAsString()+"\n"+input.get("configRevision").getAsInt()+"\n"+input.get("readDenials")
                +(input.has("pendingRevision")?"\n"+input.get("pendingRevision").getAsString():""));
    }
    void prepareNoteDetails(NativeSyncEngine engine)throws Exception{
        projectSources("notes",engine,true);
    }
    private boolean projectSources(String kind,NativeSyncEngine engine)throws Exception {
        return projectSources(kind,engine,false);
    }
    private boolean projectSources(String kind,NativeSyncEngine engine,boolean planNotes) throws Exception {
        remaining();
        String key=NativeLoginFlow.digest(session.account().serverUrl()+"\0"+session.account().username()+"\0"+session.account().name());
        List<String> keys=cacheKeys(key);
        NativeCacheFile cache=new NativeCacheFile(session.context());
        Map<String,String> revisions=revisions(cache,keys);
        JsonObject input=new JsonObject();input.add("account",new Gson().toJsonTree(session.account()));input.add("readDenials",NativeSyncRuntime.readDenials(session.context(),session.account()));input.addProperty("kind",kind);input.addProperty("now",System.currentTimeMillis());input.addProperty("seed",UUID.randomUUID().toString());if(denial!=null)input.add("denial",denial);
        NativeWidgetStore widgetStore=new NativeWidgetStore(session.context());
        JsonObject widgets=widgetStore.projectionSettings(key);input.add("widgetConfigs",NativeWidgetPolicy.array(widgets,"configs"));input.addProperty("configRevision",NativeWidgetPolicy.number(widgets,"revision",0));input.addProperty("timeZone",java.time.ZoneId.systemDefault().getId());input.addProperty("locale",Locale.getDefault().toLanguageTag());
        if(planNotes)input.addProperty("planNoteDetails",true);
        if("notes".equals(kind)&&engine!=null)input.add("noteTagMembership",engine.noteMemberships());
        boolean dav="dav".equals(kind)&&engine!=null&&denial==null&&input.getAsJsonArray("readDenials").isEmpty();
        boolean deck="deck".equals(kind)&&engine!=null&&engine.deckStamp()!=null&&denial==null&&input.getAsJsonArray("readDenials").isEmpty();
        NativeSyncDatabase database=NativeSyncDatabase.forContext(session.context());
        // The cheap queue revision is sufficient for the unchanged path. Do
        // not load, parse or copy outbox bodies until projection is required.
        var pending=input.getAsJsonArray("widgetConfigs").isEmpty()?null:
                NativeReadGeneration.PendingWidgets.inspect(session,database::widgetEditRevision);
        if(pending!=null)input.addProperty("pendingRevision",pending.revision());
        String deckKey=NativeLoginFlow.digest("deck-projection-v1\0"+key);
        String receiptKey=deck?deckKey:key;
        var previous=(dav||deck)?database.readDavProjection(receiptKey):null;
        String initialStamp=localStamp(revisions,input);
        boolean sameLocal=previous!=null&&previous.localStamp().equals(initialStamp);
        String discovery=dav?engine.discoveryStamp():deck?engine.deckStamp():null;
        if(sameLocal && (deck||engine.reusedAll()) && previous.discoveryStamp().equals(discovery)){
            mode="unchanged";
            NativeSyncRuntime.commitBackground(session,()->{
                if(!NativeSyncRuntime.readDenials(session.context(),session.account()).isEmpty())throw NativeSyncPolicy.failure("CANCELLED","Source access changed during the calendar check.");
                if(pending!=null&&!pending.current(database::widgetEditRevision))throw NativeSyncPolicy.failure("CONFLICT","Saved widget edits changed during a source check.");
                NativeReadGeneration.publish(revisions,cache::revision,guard,()->{});
            });
            NativeSyncRuntime.projection(session,kind,"ready",System.currentTimeMillis());
            return true;
        }
        String siblingKey=dav?deckKey:key;
        var sibling=(dav||deck)?database.readDavProjection(siblingKey):null;
        boolean checkSibling=sibling!=null && sibling.localStamp().equals(initialStamp);
        if(checkSibling)input.addProperty("checkSibling",true);
        if(!supported()){NativeSyncRuntime.projection(session,kind,"unavailable",null);return false;}
        if(pending!=null)input.add("pendingRows",pending.load(database::widgetEdits));
        input.add("segmentedSlots",database.segmentedSourceSlots(key));
        if(engine!=null)engine.replayListings();
        NativeJavascriptRuntime active;
        try{active=new NativeJavascriptRuntime(session.context(),this::remaining,MAX_INPUT);}catch(NativeLoginFlow.Failure unavailable){if("UNAVAILABLE".equals(unavailable.code)){NativeSyncRuntime.projection(session,kind,"unavailable",null);return false;}throw unavailable;}
        runtime.set(active);
        try {
            String script;try(var asset=session.context().getAssets().open("headless/projector.js")){java.io.ByteArrayOutputStream buffer=new java.io.ByteArrayOutputStream();byte[] chunk=new byte[65536];int length;while((length=asset.read(chunk))!=-1){if(buffer.size()+length>8*1024*1024)throw NativeSyncPolicy.failure("LIMIT","Background runtime asset exceeds its limit.");buffer.write(chunk,0,length);}script=new String(buffer.toByteArray(),StandardCharsets.UTF_8);}
            var bodies=dav||deck?engine.changedBodies():null;
            if(bodies!=null)mode="delta";
            JsonObject selective=evaluate(active,script,input,cache,revisions,kind,key,bodies,deck?engine:null);
            // A foreground write, missing resource or broader display window can make
            // the archive request more bodies than the native token's delta.
            JsonObject result=selective;
            if(dav && bodies!=null && !selective.get("complete").getAsBoolean() &&
                    "PROJECTION_INCOMPLETE".equals(NativeWidgetPolicy.text(selective,"code","")) && selective.has("missingDavHrefs")){
                var hrefs=selective.getAsJsonArray("missingDavHrefs");
                if(hrefs.size()>50_000)throw NativeSyncPolicy.failure("LIMIT","Too many missing calendar resources.");
                if(!hrefs.isEmpty()){
                    Set<String> missing=new LinkedHashSet<>();
                    for(var href:hrefs)missing.add(href.getAsString());
                    mode="recovery";
                    var needed=engine.missingDavBodies(missing);
                    String resumed=NativeProjectionPayload.evaluate(session.context().getCacheDir(),new JsonObject(),slots->{},
                            (writer,bytes)->{
                                writer.name("snapshot").beginObject().name("resources").beginArray();
                                writeCachedBodies(writer,kind,needed,null);
                                writer.endArray().endObject();
                            },stream->{
                                long started=SystemClock.elapsedRealtime();
                                try{return active.recoverCalendar(stream,this::remaining);}
                                finally{sandboxMillis+=SystemClock.elapsedRealtime()-started;}
                            });
                    result=JsonParser.parseString(resumed).getAsJsonObject();
                }
            }
            if(!result.get("complete").getAsBoolean()){
                if("CACHE_MISSING".equals(NativeWidgetPolicy.text(result,"code","")))
                    throw NativeSyncPolicy.failure("CACHE_MISSING","Open NextGlance to finish saving the first source view on this device.");
                throw NativeSyncPolicy.failure("PROJECTION_FAILED","The downloaded records could not yet form a complete saved view. The previous view is available and the background check will retry.");
            }
            final JsonObject publication=result;
            if(planNotes){
                if(!key.equals(result.get("accountKey").getAsString()))throw NativeSyncPolicy.failure("SECURITY","Notes scope changed.");
                var ids=new java.util.LinkedHashSet<String>();
                for(var id:result.getAsJsonArray("noteDetailIds"))ids.add(id.getAsString());
                if(ids.size()>25)throw NativeSyncPolicy.failure("LIMIT","Too many visible note requests.");
                engine.noteDetails(ids);
                return true;
            }
            if(!key.equals(result.get("accountKey").getAsString()))throw NativeSyncPolicy.failure("SECURITY","Background projection changed its account.");
            List<String[]> stages=new ArrayList<>();String owner=UUID.randomUUID().toString();long epoch=session.epoch();
            try{
                for(JsonElement element:result.getAsJsonArray("writes")){
                    JsonObject write=element.getAsJsonObject();String path=write.get("path").getAsString();
                    if(!revisions.containsKey(path)||!writablePath(path,keys))throw NativeSyncPolicy.failure("SECURITY","Invalid background read-store destination.");
                    byte[] bytes=write.get("text").getAsString().getBytes(StandardCharsets.UTF_8);String token=cache.begin(path,bytes.length,epoch,owner,guard::check);stages.add(new String[]{path,token});
                    for(int offset=0;offset<bytes.length;offset+=NativeCacheFile.CHUNK)cache.append(path,token,epoch,owner,offset,Arrays.copyOfRange(bytes,offset,Math.min(bytes.length,offset+NativeCacheFile.CHUNK)),guard::check);
                }
                // Recheck EVERY input, including settings and acknowledged-edit slots, at publication.
                NativeSyncRuntime.commitBackground(session,()->{
                    remaining();
                    if (!input.getAsJsonArray("readDenials").equals(NativeSyncRuntime.readDenials(session.context(),session.account())))
                        throw NativeSyncPolicy.failure("CANCELLED","Source access changed during background projection.");
                    NativeReadGeneration.publish(revisions,cache::revision,guard,()->{
                        database.commitReadStore(key,publication.has("archiveParts")?publication.getAsJsonObject("archiveParts"):null,revisions,guard::check,()->{
                            for(String[] stage:stages)cache.commit(stage[0],stage[1],epoch,owner,guard::check);
                            if(dav||deck){
                                String committed=localStamp(revisions(cache,keys),input);
                                database.saveDavProjection(receiptKey,new NativeSyncDatabase.DavProjection(committed,discovery));
                                // The next reader must still verify its own remote discovery.
                                // Only carry an exact pre-commit receipt if its records,
                                // coverage and local authority survived this slot rotation.
                                if(checkSibling && publication.has("preservedSibling") && publication.get("preservedSibling").getAsBoolean() &&
                                        sibling.equals(database.readDavProjection(siblingKey)))
                                    database.saveDavProjection(siblingKey,new NativeSyncDatabase.DavProjection(committed,sibling.discoveryStamp()));
                            }
                        });
                        if(publication.has("widgetCatalog"))try{if(pending==null||pending.current(database::widgetEditRevision))new NativeWidgetStore(session.context()).publish(key,NativeWidgetPolicy.number(publication,"configRevision",-1),NativeWidgetPolicy.object(publication,"widgetCatalog"),NativeWidgetPolicy.array(publication,"widgetSnapshots"),input.getAsJsonArray("readDenials").toString());}catch(Exception ignored){/* Changed widget configuration cannot invalidate a successful source read. */}
                    });
                    if(denial==null)NativeSyncRuntime.verifiedReads(session,"dav".equals(kind)?Set.of("tasks","calendar"):Set.of(kind));
                });
                NativeSyncRuntime.projection(session,kind,denial==null?"ready":"incomplete",denial==null?System.currentTimeMillis():null);NativeWidgetProvider.refreshAll(session.context());if(!input.getAsJsonArray("readDenials").equals(NativeSyncRuntime.readDenials(session.context(),session.account())))NativeWidgetProjector.schedule(session.context());return true;
            }finally{cache.clearStages();}
        } finally {close();}
    }
    private JsonObject evaluate(NativeJavascriptRuntime active,String script,JsonObject input,NativeCacheFile cache,Map<String,String> revisions,String kind,String key,List<NativeSyncPolicy.Locator> bodies,NativeSyncEngine verifiedDeck)throws Exception{
        return NativeProjectionCacheFiles.evaluate(input,revisions,key,NativeLoginFlow.digest("launch\0"+key),NativeLoginFlow.digest("metadata\0"+key),
                path->cache.stat(path,guard::check),selected->{
            String output=NativeProjectionPayload.evaluate(session.context().getCacheDir(),input,
                    slots -> localInputBytes+=NativeProjectionCacheFiles.write(slots,cache,selected,guard::check),
                    (writer,bytesWritten) -> writeSnapshot(writer,kind,bodies,verifiedDeck),
                    stream -> {
                        long started=SystemClock.elapsedRealtime();
                        try { return active.evaluate(script,stream,this::remaining); }
                        finally { sandboxMillis+=SystemClock.elapsedRealtime()-started; }
                    });
            remaining();
            return JsonParser.parseString(output).getAsJsonObject();
        });
    }
    private void writeSnapshot(JsonWriter writer,String kind,List<NativeSyncPolicy.Locator> bodies,NativeSyncEngine verifiedDeck) throws Exception {
        writer.name("snapshot").beginObject();
        writer.name("resources").beginArray();
        Set<String> cached=writeCachedBodies(writer,kind,bodies,verifiedDeck);
        writer.endArray();
        writer.name("replies").beginArray();
        Gson gson=new Gson();
        for(var reply:replies.values()){
            remaining();
            if(!"GET".equals(reply.get("method").getAsString())||!cached.contains(reply.get("url").getAsString()))
                gson.toJson(reply,writer);
        }
        writer.endArray().endObject();
    }
    private Set<String> writeCachedBodies(JsonWriter writer,String kind,List<NativeSyncPolicy.Locator> bodies,NativeSyncEngine verifiedDeck) throws Exception {
        Set<String> cached=new HashSet<>();
        Gson gson=new Gson();
        NativeResourceCache.SnapshotEntry append=entry->{
            gson.toJson(entry,NativeSyncPolicy.Entry.class,writer);
            cached.add(entry.href());
            localBodies++;
        };
        if(denial==null && !"notes".equals(kind)){
            var resources=session.cacheBatch(guard);
            if(bodies==null)resources.visitSnapshot(kind,Set.of(),append);
            else for(var locator:bodies){
                var entry=resources.get(locator);
                if(verifiedDeck!=null)verifiedDeck.verifyDeckBody(entry);
                if(entry!=null)append.accept(entry);
            }
        }
        return cached;
    }
    void deny(String kind,String code,String collection)throws Exception{
        NativeSyncRuntime.cacheOperation(()->{
            NativeSyncRuntime.denyRead(session,kind,code,collection);
            return null;
        });
        // An indexed view may exist without a legacy launch slot. Revoke both
        // under the same publication fence before reading or rotating archives.
        String key=NativeLoginFlow.digest(session.account().serverUrl()+"\0"+session.account().username()+"\0"+session.account().name());
        String launch=NativeLoginFlow.digest("launch\0"+key);
        NativeCacheFile cache=new NativeCacheFile(session.context());
        NativeSyncRuntime.commitBackground(session,()->{
            new NativeSourceViewStore(NativeSyncDatabase.forContext(session.context()),key,guard::check).execute("clear",new JsonObject());
            for(int slot=0;slot<2;slot++)cache.remove("cache/"+launch+"."+slot+".json",guard::check);
        });
        var resources=session.cacheBatch(guard);
        if("AUTH".equals(code))resources.clear();
        else if(!"notes".equals(kind)) {
            resources.invalidateInventories(kind,collection);
            if(collection==null)resources.retain(kind,Set.of());
            else resources.prune(kind,collection,Set.of());
        }
        denial=new JsonObject();denial.addProperty("code",code);if(collection==null)denial.add("collection",JsonNull.INSTANCE);else denial.addProperty("collection",collection);
        replies.clear();NativeSyncRuntime.projection(session,kind,"incomplete",null);project(kind);
    }
    void closeAsync(){NativeDeadline.cleanup(this::close);}
    @Override public void close(){AutoCloseable value=runtime.getAndSet(null);if(value!=null)try{value.close();}catch(Exception ignored){}}
}

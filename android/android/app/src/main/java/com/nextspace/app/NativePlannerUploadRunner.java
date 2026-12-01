package com.nextspace.app;

import android.os.SystemClock;
import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

/** Runs the foreground planner protocol with guarded, persisted effects in a separate isolate. */
final class NativePlannerUploadRunner implements AutoCloseable {
    record Result(String status,String code) {
        boolean retry(){return "pending".equals(status)||NativePlannerJobPolicy.retry(code);}
    }
    private static final Gson GSON=new GsonBuilder().disableHtmlEscaping().create();
    private final NativeSyncRuntime.Session session;
    private final NativeResourceCache.Guard guard;
    private final long deadline;
    private final NativeSourceTransport transport;
    private final NativeCacheFile cache;
    private final Map<String,String> revisions=new LinkedHashMap<>();
    private final AtomicReference<NativeJavascriptRuntime> runtime=new AtomicReference<>();
    private final String key,owner=UUID.randomUUID().toString();
    private boolean receipt;

    NativePlannerUploadRunner(NativeSyncRuntime.Session session,NativeResourceCache.Guard guard,long deadline)throws Exception {
        this.session=session;this.guard=guard;this.deadline=deadline;
        var account=session.account();
        key=NativeLoginFlow.digest("metadata\0"+NativeLoginFlow.digest(account.serverUrl()+"\0"+account.username()+"\0"+account.name()));
        cache=new NativeCacheFile(session.context());
        transport=new NativeSourceTransport(session.context(),account,guard,NativeDeadline.Lane.BACKGROUND);
    }

    Result run()throws Exception {
        remaining();
        var engine=new NativeJavascriptRuntime(session.context(),this::remaining,NativePlannerJobPolicy.MAX_INPUT);
        runtime.set(engine);
        try {
            engine.load(script(),this::remaining);
            JsonObject start=new JsonObject(),input=new JsonObject();
            input.add("account",GSON.toJsonTree(session.account()));
            input.add("files",files());
            String accountKey=NativeSyncRuntime.key(session);
            var database=NativeSyncDatabase.forContext(session.context());
            input.addProperty("plannerDocuments",true);
            input.addProperty("checklistReconciliation",database.needsChecklistReconciliation(accountKey));
            input.addProperty("now",System.currentTimeMillis());
            input.addProperty("seed",UUID.randomUUID().toString());
            start.add("start",input);
            JsonObject message=start;
            for(int sequence=1;sequence<=NativePlannerJobPolicy.MAX_EFFECTS+1;sequence++) {
                remaining();
                byte[] payload=GSON.toJson(message).getBytes(StandardCharsets.UTF_8);
                if(payload.length>NativePlannerJobPolicy.MAX_INPUT)throw limit();
                JsonObject output=JsonParser.parseString(engine.plannerStep(payload,this::remaining)).getAsJsonObject();
                if(output.has("done")) {
                    JsonObject done=output.getAsJsonObject("done");
                    String status=NativePlannerJobPolicy.text(done,"status");
                    if(!Set.of("idle","synced","pending","error","conflict","local").contains(status))throw denied();
                    String code=done.has("code")?NativePlannerJobPolicy.text(done,"code"):null;
                    if(code!=null&&!code.matches("[A-Z_]{1,64}"))throw denied();
                    return new Result(status,code);
                }
                JsonObject call=output.getAsJsonObject("call");
                if(sequence>NativePlannerJobPolicy.MAX_EFFECTS||NativePlannerJobPolicy.integer(call,"id",NativePlannerJobPolicy.MAX_EFFECTS)!=sequence)throw denied();
                JsonObject response=new JsonObject();
                response.addProperty("id",sequence);
                try {
                    JsonObject value=switch(NativePlannerJobPolicy.text(call,"kind")) {
                        case "request" -> request(call);
                        case "store" -> store(call);
                        case "readPlannerDocuments", "savePlannerDocuments" -> {
                            boolean write = "savePlannerDocuments".equals(NativePlannerJobPolicy.text(call,"kind"));
                            var entries = NativePlannerDocumentCache.access(database, accountKey, NativePlannerJobPolicy.text(call,"generation"),
                                    call.getAsJsonArray("entries"), write, guard);
                            var result = new JsonObject();
                            if (write) result.addProperty("saved", true);
                            else result.add("entries", entries);
                            yield result;
                        }
                        default -> throw denied();
                    };
                    response.add("value",value);
                } catch(Exception error) {
                    // Cancellation has no surviving JavaScript effect or account authority.
                    remaining();
                    JsonObject failure=new JsonObject();
                    String code=error instanceof NativeLoginFlow.Failure failureCode?failureCode.code:"NETWORK";
                    failure.addProperty("code",code);
                    response.add("error",failure);
                }
                message=new JsonObject();
                message.add("response",response);
            }
            throw limit();
        } finally {close();}
    }

    private JsonObject files()throws Exception {
        JsonObject files=new JsonObject();
        long loaded=0;
        for(int slot=0;slot<2;slot++) {
            remaining();
            String path="cache/"+key+"."+slot+".json";
            String revision=cache.revision(path);
            Long size=cache.size(path);
            revisions.put(path,revision);
            if(size==null)continue;
            loaded+=size;
            if(loaded>NativePlannerJobPolicy.MAX_INPUT)throw limit();
            ByteArrayOutputStream bytes=new ByteArrayOutputStream(size.intValue());
            for(long offset=0;offset<size;offset+=NativeCacheFile.CHUNK) {
                int length=(int)Math.min(NativeCacheFile.CHUNK,size-offset);
                bytes.write(cache.read(path,offset,length,size,revision,guard::check));
            }
            files.addProperty(path,bytes.toString(StandardCharsets.UTF_8.name()));
        }
        return files;
    }

    private JsonObject request(JsonObject call)throws Exception {
        var account=session.account();
        var request=NativePlannerJobPolicy.request(account.serverUrl(),account.username(),call,receipt);
        publish(()->{});
        var reply=transport.request(request.url(),request.method(),request.headers(),request.body(),request.limit(),Math.min(25_000,remaining()));
        remaining();
        JsonObject value=new JsonObject();
        value.addProperty("status",reply.status());
        value.add("headers",GSON.toJsonTree(reply.headers()));
        value.addProperty("body",new String(reply.body(),StandardCharsets.UTF_8));
        return value;
    }

    private JsonObject store(JsonObject call)throws Exception {
        String path=NativePlannerJobPolicy.text(call,"path"),text=NativePlannerJobPolicy.text(call,"text");
        if(!revisions.containsKey(path))throw denied();
        byte[] bytes=text.getBytes(StandardCharsets.UTF_8);
        if(bytes.length>NativeCacheFile.MAX)throw limit();
        boolean publication=NativePlannerJobPolicy.receipt(text,key);
        long epoch=session.epoch();
        String token=cache.begin(path,bytes.length,epoch,owner,guard::check);
        try {
            for(int offset=0;offset<bytes.length;offset+=NativeCacheFile.CHUNK) {
                cache.append(path,token,epoch,owner,offset,Arrays.copyOfRange(bytes,offset,Math.min(bytes.length,offset+NativeCacheFile.CHUNK)),guard::check);
            }
            publish(()->{
                cache.commit(path,token,epoch,owner,guard::check);
                revisions.put(path,cache.revision(path));
            });
        } finally {cache.clearStages();}
        receipt=publication;
        JsonObject result=new JsonObject();
        result.addProperty("saved",true);
        return result;
    }

    private void publish(NativeReadGeneration.Commit commit)throws Exception {
        try {
            NativeSyncRuntime.commitBackground(session,()->NativeReadGeneration.publish(revisions,cache::revision,guard,commit));
        } catch(NativeLoginFlow.Failure changed) {
            if(!"CANCELLED".equals(changed.code))throw changed;
            remaining();
            throw NativeSyncPolicy.failure("PLANNER_READ_CHANGED","Saved planner data changed during the background upload.");
        }
    }

    private String script()throws Exception {
        try(var source=session.context().getAssets().open("headless/projector.js")) {
            ByteArrayOutputStream script=new ByteArrayOutputStream();
            byte[] buffer=new byte[64*1024];
            for(int length;(length=source.read(buffer))!=-1;) {
                remaining();
                if(script.size()+length>8*1024*1024)throw limit();
                script.write(buffer,0,length);
            }
            return script.toString(StandardCharsets.UTF_8.name());
        }
    }

    private long remaining()throws Exception {
        guard.check();
        long remaining=deadline-SystemClock.elapsedRealtime();
        if(remaining<=0)throw NativeSyncPolicy.failure("TIMEOUT","Background planner reached its time budget.");
        return remaining;
    }

    private static NativeLoginFlow.Failure denied(){return NativeSyncPolicy.failure("SECURITY","Invalid scheduled planner effect.");}
    private static NativeLoginFlow.Failure limit(){return NativeSyncPolicy.failure("LIMIT","Background planner exceeded its size budget.");}
    void stop(){transport.close();NativeDeadline.cleanup(this::close);}
    @Override public void close(){
        transport.close();
        var engine=runtime.getAndSet(null);
        if(engine!=null)engine.close();
    }
}

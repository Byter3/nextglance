package com.nextspace.app;

import static org.junit.Assert.*;
import android.database.sqlite.SQLiteDatabase;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.google.gson.JsonArray;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import java.io.File;
import java.time.Instant;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class NativeDavForegroundReceiptDeviceTest {
    @Test public void verifiedProjectionSurvivesProcessRestartButCannotCertifyChangedInputs() throws Exception {checkReceipt(false);}
    @Test public void verifiedLegacySlotSurvivesRestartAndRejectsAnInterruptedSlot() throws Exception {checkReceipt(true);}
    private void checkReceipt(boolean legacy) throws Exception {
        var context=InstrumentationRegistry.getInstrumentation().getTargetContext();
        File file=File.createTempFile("dav-foreground-", ".db",context.getCacheDir());
        String key="a".repeat(64), queue="b".repeat(64), discovery="c".repeat(64);
        long now=Instant.parse("2026-02-14T12:00:00Z").toEpochMilli(), day=86_400_000L, start=now-12*3_600_000L;
        var env=new NativeDavForegroundReceipt.Environment(now,"UTC","en",2);
        try {
            try(var db=new NativeSyncDatabase(context,file)) {
                var store=new NativeSourceViewStore(db,key,()->{});
                String revision, path="cache/"+key+".0.json", payload="{\"version\":1,\"generation\":3,\"value\":{\"records\":[]}}";
                if (legacy) {
                    File data=File.createTempFile("mock-slot-", ".json",context.getCacheDir());
                    try {
                        java.nio.file.Files.write(data.toPath(),payload.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                        db.write(path,data,data.length(),()->{});
                        java.nio.file.Files.write(data.toPath(),payload.replace("generation\":3","generation\":4").getBytes(java.nio.charset.StandardCharsets.UTF_8));
                        db.write("cache/"+key+".1.json",data,data.length(),()->{});
                        // Updating the older rowid leaves slot zero as the newest generation.
                        String large=payload.replace("generation\":3","generation\":5").replace("[]","[\""+"x".repeat(NativeCacheFile.CHUNK)+"\"]");
                        java.nio.file.Files.write(data.toPath(),large.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                        db.write(path,data,data.length(),()->{});
                        revision=db.header(path).revision();
                    }finally{data.delete();}
                }else{
                    var slots=new JsonArray();slots.add(JsonNull.INSTANCE);slots.add(JsonNull.INSTANCE);
                    var args=new JsonObject();args.add("slots",slots);args.addProperty("slot",0);
                    args.add("token",store.execute("archiveBegin",args).get("token"));
                    var content=new JsonArray();content.add(payload);
                    args.add("parts",content);args.addProperty("after",0);
                    store.execute("archiveAppend",args);args.addProperty("parts",1);
                    revision=store.execute("archiveCommit",args).get("revision").getAsString();
                }
                var head=new JsonObject();
                head.addProperty("accountKey",key);head.addProperty("sourceRevision",revision);head.addProperty("rowDigest","f".repeat(64));
                head.addProperty("calendarHistoryDays",14);head.addProperty("acknowledgedSequence",2);
                var begin=new JsonObject();begin.add("header",head);begin.add("stamp",store.execute("header",new JsonObject()).get("stamp"));
                store.execute("commit",store.execute("begin",begin));
                var proof=new JsonObject();
                proof.addProperty("version",1);proof.addProperty("sourceRevision",revision);proof.addProperty("discoveryStamp",discovery);
                proof.addProperty("acknowledgedSequence",2);proof.addProperty("calendarHistoryDays",14);
                proof.addProperty("collectionCount",1);proof.addProperty("from",start-14*day);proof.addProperty("to",start+91*day);
                var receipt=new NativeDavForegroundReceipt(db,key,queue,()->{});
                assertTrue(receipt.save(proof,env,()->{}));
                proof.addProperty("acknowledgedSequence",3);
                assertFalse(receipt.save(proof,env,()->{}));
            }
            try(var db=new NativeSyncDatabase(context,file)) {
                var receipt=new NativeDavForegroundReceipt(db,key,queue,()->{});
                assertTrue(receipt.use(discovery,1,env,()->{}));
                assertFalse(receipt.use("d".repeat(64),1,env,()->fail("changed access proof")));
                assertFalse(receipt.use(discovery,2,env,()->fail("changed collection set")));
                assertFalse(receipt.use(discovery,1,new NativeDavForegroundReceipt.Environment(now+day,"UTC","en",2),()->fail("new coverage")));
                assertFalse(receipt.use(discovery,1,new NativeDavForegroundReceipt.Environment(now,"UTC","en",3),()->fail("changed widget")));
                var wrongAccount=new NativeDavForegroundReceipt(db,"e".repeat(64),queue,()->{});
                assertFalse(wrongAccount.use(discovery,1,env,()->fail("changed account")));
                if(legacy) {
                    db.getWritableDatabase().delete("cache_chunk","path=? AND offset>0",new String[]{"cache/"+key+".0.json"});
                    assertFalse(receipt.use(discovery,1,env,()->fail("incomplete legacy slot")));
                    return;
                }
                db.getWritableDatabase().execSQL("INSERT INTO outgoing(account,id,target,entry_bytes,status,attempts) VALUES(?,?,?,1,'pending',0)",new Object[]{queue,"edit","target"});
                assertFalse(receipt.use(discovery,1,env,()->fail("pending upload")));
                db.getWritableDatabase().delete("outgoing","account=?",new String[]{queue});
                assertFalse(receipt.use(discovery,1,env,()->fail("write since receipt")));
            }
        } finally {SQLiteDatabase.deleteDatabase(file);}
    }
}

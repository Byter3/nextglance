package com.nextspace.app;

import static org.junit.Assert.*;

import android.content.Context;
import android.database.sqlite.SQLiteDatabase;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import java.io.File;
import java.nio.file.Files;
import java.util.UUID;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class NativeSyncDatabaseDeviceTest {
    private static final String ACCOUNT = "a".repeat(64), OTHER_ACCOUNT = "b".repeat(64);

    @Test public void segmentedSourceSlotReadsAndReusesVerifiedBytesAfterReopen() throws Exception {
        Context context=InstrumentationRegistry.getInstrumentation().getContext();
        File file=File.createTempFile("source-archive-",".db",context.getCacheDir());
        String path="cache/"+ACCOUNT+".0.json",other="cache/"+ACCOUNT+".1.json";
        String first="one🌊two",second="one🌊three";
        String revision;
        try {
            try(var db=new NativeSyncDatabase(context,file)){
                var store=new NativeSourceViewStore(db,ACCOUNT,()->{});
                JsonArray empty=new JsonArray();empty.add(com.google.gson.JsonNull.INSTANCE);empty.add(com.google.gson.JsonNull.INSTANCE);
                JsonObject args=new JsonObject();args.addProperty("slot",0);args.add("slots",empty);
                args.add("token",store.execute("archiveBegin",args).get("token"));
                JsonArray parts=new JsonArray();parts.add("one");parts.add("🌊");parts.add("two");
                args.add("parts",parts);args.addProperty("after",0);store.execute("archiveAppend",args);
                args.addProperty("parts",3);revision=store.execute("archiveCommit",args).get("revision").getAsString();
            }
            try(var db=new NativeSyncDatabase(context,file)){
                var store=new NativeSourceViewStore(db,ACCOUNT,()->{});
                JsonArray slots=new JsonArray();slots.add(revision);slots.add(com.google.gson.JsonNull.INSTANCE);
                JsonObject args=new JsonObject();args.addProperty("slot",1);args.add("slots",slots);
                var begin=store.execute("archiveBegin",args);assertTrue(begin.get("reusable").getAsBoolean());args.add("token",begin.get("token"));
                JsonArray parts=new JsonArray(),reuse=new JsonArray();reuse.add(0);reuse.add(2);parts.add(reuse);parts.add("three");
                args.add("parts",parts);args.addProperty("after",0);store.execute("archiveAppend",args);
                assertNull(db.header(other).size());
                args.addProperty("parts",3);String next=store.execute("archiveCommit",args).get("revision").getAsString();
                byte[] original=first.getBytes(java.nio.charset.StandardCharsets.UTF_8),updated=second.getBytes(java.nio.charset.StandardCharsets.UTF_8);
                assertArrayEquals(original,db.read(path,0,original.length,original.length,revision));
                assertArrayEquals(updated,db.read(other,0,updated.length,updated.length,next));
                assertArrayEquals(java.util.Arrays.copyOfRange(updated,2,7),db.read(other,2,5,updated.length,next));
                db.remove(path);
                assertArrayEquals(updated,db.read(other,0,updated.length,updated.length,next));
            }
        } finally {SQLiteDatabase.deleteDatabase(file);}
    }

    @Test public void attemptedEditsAndAcknowledgementsSurviveDatabaseReopen() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getContext();
        File file = File.createTempFile("sync-store-", ".db", context.getCacheDir());
        String oldDrainer = UUID.randomUUID().toString();
        String drainer = UUID.randomUUID().toString();
        JsonObject first = entry("task-1", "x".repeat(2 * 1024 * 1024));
        JsonObject sameTarget = entry("task-1", "next edit");
        JsonObject independent = entry("task-2", "other edit");
        try {
            try (var database = new NativeSyncDatabase(context, file)) {
                assertTrue(database.list(ACCOUNT).isEmpty());
                database.enqueue(ACCOUNT, first);
                database.enqueue(ACCOUNT, sameTarget);
                database.enqueue(ACCOUNT, independent);
                assertEquals(first, database.claimNext(ACCOUNT, oldDrainer, 0).getAsJsonObject("entry"));
                database.markSent(ACCOUNT, id(first), oldDrainer);
                assertFalse(database.discard(ACCOUNT, id(first)));
            }
            try (var database = new NativeSyncDatabase(context, file)) {
                assertTrue(database.list(OTHER_ACCOUNT).isEmpty());
                JsonObject recovered = database.claimNext(ACCOUNT, drainer, 0);
                assertEquals(first, recovered.getAsJsonObject("entry"));
                assertTrue(recovered.get("mayHaveSent").getAsBoolean());
                assertThrows(Exception.class, () -> database.markSent(ACCOUNT, id(first), oldDrainer));
                database.finish(ACCOUNT, id(first), drainer, "review", new JsonObject(), 0);
                assertEquals(independent, database.claimNext(ACCOUNT, drainer, 0).getAsJsonObject("entry"));
                database.finish(ACCOUNT, id(independent), drainer, "confirmed", new JsonObject(), 0);
                assertNull(database.claimNext(ACCOUNT, drainer, 0));
            }
            try (var database = new NativeSyncDatabase(context, file)) {
                assertEquals(3, database.list(ACCOUNT).size());
                assertTrue(database.acknowledge(ACCOUNT, id(independent)));
                assertTrue(database.discard(ACCOUNT, id(first)));
                assertEquals(sameTarget, database.claimNext(ACCOUNT, drainer, 0).getAsJsonObject("entry"));
            }
        } finally {
            SQLiteDatabase.deleteDatabase(file);
        }
    }

    @Test public void checklistClaimsAndCheckpointsRecoverTogetherAfterProcessExit() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getContext();
        File file = File.createTempFile("checklist-", ".db", context.getCacheDir());
        String drainer = UUID.randomUUID().toString(), successor = UUID.randomUUID().toString();
        JsonArray entries = new JsonArray();
        for (int i = 0; i < 3; i++) {
            JsonObject row = entry("task-" + i, "draft");
            var receipt = new JsonObject();
            receipt.addProperty("requestId", id(row));
            var reservation = new JsonObject();
            reservation.add("receipt", receipt);
            var checklist = new JsonObject();
            checklist.add("entry", reservation);
            row.add("checklist", checklist);
            entries.add(row);
        }
        String first = id(entries.get(0).getAsJsonObject()), second = id(entries.get(1).getAsJsonObject());
        String third = id(entries.get(2).getAsJsonObject());
        JsonObject reserved = new JsonObject();
        reserved.addProperty("generation", "data-" + UUID.randomUUID());
        reserved.addProperty("phase", "reserved");
        try {
            try (var db = new NativeSyncDatabase(context, file)) {
                assertThrows(Exception.class, () -> db.enqueueChecklist(ACCOUNT, entries, () -> {throw new Exception("Cancelled");}));
                assertTrue(db.list(ACCOUNT).isEmpty());
                assertEquals(3, db.enqueueChecklist(ACCOUNT, entries, () -> {}).size());
                assertTrue(db.discard(ACCOUNT, third));
                assertNotNull(db.claimNext(ACCOUNT, drainer, 0));
                var siblings = db.claimChecklistSiblings(ACCOUNT, first, drainer, 0);
                assertEquals(1, siblings.size());
                assertEquals(second, id(siblings.get(0).getAsJsonObject().getAsJsonObject("entry")));
                assertFalse(db.discard(ACCOUNT, second));
                db.saveChecklistStage(ACCOUNT, second, drainer, reserved);
                db.markSent(ACCOUNT, second, drainer);
            }
            try (var db = new NativeSyncDatabase(context, file)) {
                assertEquals(first, id(db.claimNext(ACCOUNT, successor, 0).getAsJsonObject("entry")));
                var reclaimed = db.claimChecklistSiblings(ACCOUNT, first, successor, 0);
                assertEquals(1, reclaimed.size());
                assertTrue(reclaimed.get(0).getAsJsonObject().get("mayHaveSent").getAsBoolean());
                assertEquals(reserved, db.checklistStage(ACCOUNT, second, successor));
                assertThrows(Exception.class, () -> db.saveChecklistStage(ACCOUNT, second, drainer, reserved));
                db.releaseDrainer(ACCOUNT, successor);
                assertEquals(2, db.list(ACCOUNT).size());
                assertTrue(db.hasReadyWork(ACCOUNT));
            }
        } finally {
            SQLiteDatabase.deleteDatabase(file);
        }
    }

    @Test public void chunkReadCanCrossCursorRowsAndDetectDifferentRevision() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getContext();
        File file = File.createTempFile("sync-slots-", ".db", context.getCacheDir());
        File stage = File.createTempFile("sync-slot-", ".part", context.getCacheDir());
        String path = "cache/" + "a".repeat(64) + ".0.json";
        byte[] payload = new byte[2 * 1024 * 1024 + 8];
        payload[NativeCacheFile.CHUNK - 1] = 12;
        payload[NativeCacheFile.CHUNK] = 34;
        Files.write(stage.toPath(), payload);
        try (var database = new NativeSyncDatabase(context, file)) {
            assertNull(database.header(path).size());
            database.write(path, stage, payload.length, () -> {});
            var first = database.header(path);
            assertArrayEquals(new byte[]{12, 34}, database.read(path, NativeCacheFile.CHUNK - 1, 2, payload.length, first.revision()));
            var sqlite = database.getWritableDatabase();
            sqlite.execSQL("CREATE TEMP TABLE changed_blocks (offset INTEGER)");
            sqlite.execSQL("CREATE TEMP TRIGGER observe_chunks AFTER INSERT ON cache_chunk BEGIN INSERT INTO changed_blocks VALUES(NEW.offset); END");
            database.write(path, stage, payload.length, () -> {});
            assertNotEquals(first.revision(), database.header(path).revision());
            assertThrows(Exception.class, () -> database.read(path, 0, 1, payload.length, first.revision()));
            try (var count = sqlite.compileStatement("SELECT count(*) FROM changed_blocks")) {
                assertEquals(0, count.simpleQueryForLong());
                payload[NativeCacheFile.CHUNK] = 56;
                Files.write(stage.toPath(), payload);
                database.write(path, stage, payload.length, () -> {});
                assertEquals(1, count.simpleQueryForLong());
                assertArrayEquals(new byte[]{56}, database.read(path, NativeCacheFile.CHUNK, 1, payload.length, database.header(path).revision()));
                database.write(path, stage, NativeCacheFile.CHUNK, () -> {});
                assertEquals(1, count.simpleQueryForLong());
                assertEquals(Long.valueOf(NativeCacheFile.CHUNK), database.header(path).size());
            }
        } finally {
            SQLiteDatabase.deleteDatabase(file);
            stage.delete();
        }
    }

    @Test public void plannerDocumentsRequireTheSameAccountGenerationAndStrongVersionAfterReopen() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getContext();
        File file = File.createTempFile("planner-envelopes-", ".db", context.getCacheDir());
        String generation = "data-" + UUID.randomUUID();
        var query = new JsonObject();
        query.addProperty("path", "core.json");
        query.addProperty("etag", "\"one\"");
        var queries = new JsonArray();
        queries.add(query);
        var saved = query.deepCopy();
        var document = new JsonObject();
        document.addProperty("kind", "core");
        saved.add("document", document);
        var writes = new JsonArray();
        writes.add(saved);
        try {
            try (var db = new NativeSyncDatabase(context, file)) {
                NativePlannerDocumentCache.access(db, ACCOUNT, generation, writes, true, () -> {});
            }
            try (var db = new NativeSyncDatabase(context, file)) {
                assertEquals(writes, NativePlannerDocumentCache.access(db, ACCOUNT, generation, queries, false, () -> {}));
                assertTrue(NativePlannerDocumentCache.access(db, OTHER_ACCOUNT, generation, queries, false, () -> {}).isEmpty());
                assertTrue(NativePlannerDocumentCache.access(db, ACCOUNT, "data-" + UUID.randomUUID(), queries, false, () -> {}).isEmpty());
                query.addProperty("etag", "\"new\"");
                assertTrue(NativePlannerDocumentCache.access(db, ACCOUNT, generation, queries, false, () -> {}).isEmpty());
                query.addProperty("etag", "W/\"one\"");
                assertThrows(Exception.class, () -> NativePlannerDocumentCache.access(db, ACCOUNT, generation, queries, false, () -> {}));
            }
        } finally {
            SQLiteDatabase.deleteDatabase(file);
        }
    }

    @Test public void reviewedDeletionKeepsTheExactReceiptAfterAcknowledgementAndDatabaseReopen() throws Exception {
        Context context=InstrumentationRegistry.getInstrumentation().getContext();
        File file=File.createTempFile("ordered-edits-",".db",context.getCacheDir());
        String drainer=UUID.randomUUID().toString();
        var first=entry("work","first");
        var second=entry("work","second");
        var deletion=entry("work","reviewed");
        second.add("input",new JsonObject());
        second.getAsJsonObject("input").addProperty("predecessorId",id(first));
        deletion.add("input",new JsonObject());
        deletion.addProperty("operation","deleteTask");
        var receipt=new JsonObject();
        receipt.addProperty("status","confirmed");
        receipt.addProperty("verifiedWrite",true);
        receipt.addProperty("value","first revision");
        try {
            try(var db=new NativeSyncDatabase(context,file)){
                db.enqueue(ACCOUNT,first);
                assertEquals(first,db.claimNext(ACCOUNT,drainer,0).getAsJsonObject("entry"));
                db.enqueue(ACCOUNT,second);
                assertThrows(Exception.class,()->db.enqueue(ACCOUNT,deletion));
                deletion.getAsJsonObject("input").addProperty("predecessorId",id(second));
                assertThrows(Exception.class,()->db.enqueue(OTHER_ACCOUNT,deletion));
                db.enqueue(ACCOUNT,deletion);
                assertThrows(Exception.class,()->db.enqueue(ACCOUNT,entry("work","late edit")));
                assertThrows(Exception.class,()->db.discard(ACCOUNT,id(second)));
                assertNull(db.claimNext(ACCOUNT,drainer,0));
                db.finish(ACCOUNT,id(first),drainer,"confirmed",receipt,0);
                assertTrue(db.acknowledge(ACCOUNT,id(first)));
                var middle=db.claimNext(ACCOUNT,drainer,0);
                assertEquals(receipt,middle.getAsJsonObject("predecessor").getAsJsonObject("outcome"));
                receipt.addProperty("value","second revision");
                db.finish(ACCOUNT,id(second),drainer,"confirmed",receipt,0);
                assertTrue(db.acknowledge(ACCOUNT,id(second)));
            }
            try(var db=new NativeSyncDatabase(context,file)){
                var next=db.claimNext(ACCOUNT,drainer,0);
                assertEquals(deletion,next.getAsJsonObject("entry"));
                var proof=next.getAsJsonObject("predecessor");
                assertEquals(id(second),id(proof));
                assertEquals(receipt,proof.getAsJsonObject("outcome"));
                assertTrue(db.list(OTHER_ACCOUNT).isEmpty());
                db.markSent(ACCOUNT,id(deletion),drainer);
                db.releaseDrainer(ACCOUNT,drainer);
                assertThrows(Exception.class,()->db.discard(ACCOUNT,id(deletion)));
                assertTrue(db.claimNext(ACCOUNT,drainer,0).get("mayHaveSent").getAsBoolean());
            }
        } finally {SQLiteDatabase.deleteDatabase(file);}
    }

    @Test public void predecessorConflictRestoresDeletionForReviewInsteadOfAdvancingIt() throws Exception {
        Context context=InstrumentationRegistry.getInstrumentation().getContext();
        File file=File.createTempFile("review-edits-",".db",context.getCacheDir());
        String drainer=UUID.randomUUID().toString();
        var first=entry("work","first");
        var deletion=entry("work","reviewed");
        deletion.add("input",new JsonObject());
        deletion.getAsJsonObject("input").addProperty("predecessorId",id(first));
        deletion.addProperty("operation","deleteEvent");
        try(var db=new NativeSyncDatabase(context,file)){
            db.enqueue(ACCOUNT,first);
            db.enqueue(ACCOUNT,deletion);
            assertNotNull(db.claimNext(ACCOUNT,drainer,0));
            db.finish(ACCOUNT,id(first),drainer,"review",new JsonObject(),0);
            assertEquals("review",db.get(ACCOUNT,id(deletion)).get("status").getAsString());
            assertFalse(db.retry(ACCOUNT,id(deletion)));
            assertNull(db.claimNext(ACCOUNT,drainer,0));
            assertTrue(db.discard(ACCOUNT,id(deletion)));
            assertTrue(db.discard(ACCOUNT,id(first)));
        } finally {SQLiteDatabase.deleteDatabase(file);}
    }

    private static JsonObject entry(String target, String body) {
        JsonObject entry = new JsonObject();
        entry.addProperty("id", UUID.randomUUID().toString());
        entry.addProperty("targetKey", target);
        entry.addProperty("accountKey",ACCOUNT);
        entry.addProperty("body", body);
        return entry;
    }

    private static String id(JsonObject entry) {
        return entry.get("id").getAsString();
    }
}

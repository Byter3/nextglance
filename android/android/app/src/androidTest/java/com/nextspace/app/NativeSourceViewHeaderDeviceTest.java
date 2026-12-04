package com.nextspace.app;

import static org.junit.Assert.*;

import android.content.Context;
import android.database.sqlite.SQLiteDatabase;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class NativeSourceViewHeaderDeviceTest {
    private static final String ACCOUNT = "a".repeat(64), OTHER = "b".repeat(64);
    private Context context;
    private File file;
    private NativeSyncDatabase database;
    private NativeSourceViewStore store;

    @Before public void open() throws Exception {
        context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        file = File.createTempFile("source-header-test-", ".db", context.getCacheDir());
        reopen();
    }
    private void reopen() {
        if (database != null) database.close();
        database = new NativeSyncDatabase(context, file);
        store = new NativeSourceViewStore(database, ACCOUNT, () -> {});
    }
    @After public void close() {
        if (database != null) database.close();
        if (file != null) SQLiteDatabase.deleteDatabase(file);
    }

    private static String hash(String text) throws Exception {
        byte[] bytes = MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8));
        StringBuilder hex = new StringBuilder(64);
        for (byte b : bytes) hex.append(Character.forDigit((b & 255) >>> 4, 16)).append(Character.forDigit(b & 15, 16));
        return hex.toString();
    }
    private static JsonObject reference(String digest, int count) {
        JsonObject ref = new JsonObject();
        ref.addProperty("digest", digest);
        ref.addProperty("parts", count);
        return ref;
    }
    private JsonObject descriptor() throws Exception {
        return store.execute("header", new JsonObject());
    }
    private static JsonObject fence(JsonObject descriptor) {
        JsonObject result = new JsonObject();
        result.add("stamp", descriptor.get("stamp"));
        if (descriptor.has("revision")) result.add("revision", descriptor.get("revision"));
        return result;
    }
    private static JsonObject header(String account, String digest, int count) {
        JsonObject value = new JsonObject(), refs = new JsonObject();
        value.addProperty("version", 1);
        value.addProperty("accountKey", account);
        value.add("state", new JsonObject());
        refs.add("workspace", reference(digest, count));
        value.add("headerParts", refs);
        return value;
    }
    private static JsonObject putArgs(JsonObject descriptor, String digest, int index, int count, String value) {
        JsonObject write = fence(descriptor);
        write.addProperty("field", "workspace");
        write.addProperty("digest", digest);
        write.addProperty("part", index);
        write.addProperty("count", count);
        write.addProperty("text", value);
        return write;
    }
    private static JsonObject readArgs(String revision, String digest, int index) {
        JsonObject read = new JsonObject();
        read.addProperty("revision", revision);
        read.addProperty("digest", digest);
        read.addProperty("part", index);
        return read;
    }
    private String read(String revision, String digest, int index) throws Exception {
        return store.execute("readHeaderPart", readArgs(revision, digest, index)).get("text").getAsString();
    }
    private JsonObject activateArgs(JsonObject descriptor, String digest, int count) {
        JsonObject args = fence(descriptor);
        args.add("header", header(ACCOUNT, digest, count));
        return args;
    }
    private String commit(JsonObject args) throws Exception {
        return store.execute("commit", store.execute("begin", args)).get("revision").getAsString();
    }

    @Test public void largeUnicodeWorkspaceReopensAndSparseHeaderAndRowUpdatesRetainItsParts() throws Exception {
        List<String> parts = new ArrayList<>();
        String sample = "ú漢🧭".repeat(28_000);
        for (int i = 0; i < 10; i++) parts.add((i == 0 ? "{\"label\":\"" : "") + sample + (i == 9 ? "\"}" : ""));
        String digest = hash(String.join("",parts));
        JsonObject before = descriptor();
        for (int i = 0; i < parts.size(); i++)
            store.execute("putHeaderPart", putArgs(before,digest,i,parts.size(),parts.get(i)));
        String revision = commit(activateArgs(before, digest, parts.size()));
        reopen();
        JsonObject saved = descriptor();
        assertEquals(revision, saved.get("revision").getAsString());
        assertEquals(reference(digest, parts.size()), saved.getAsJsonObject("header").getAsJsonObject("headerParts").get("workspace"));
        assertTrue(saved.toString().length() < 1024);
        for (int i = 0; i < parts.size(); i++) assertEquals(parts.get(i), read(revision, digest, i));

        JsonObject update = fence(saved), small = saved.getAsJsonObject("header").deepCopy();
        small.getAsJsonObject("state").addProperty("revision", 2);
        update.add("header",small);
        String next = store.execute("updateHeader",update).get("revision").getAsString();
        assertNotEquals(revision,next);
        assertThrows(Exception.class, () -> read(revision, digest, 0));
        JsonObject patch = new JsonObject(), row = new JsonObject(), record = new JsonObject();
        record.addProperty("id","task-test"); record.addProperty("source","tasks");
        row.addProperty("id","task-test"); row.addProperty("digest",hash(record.toString())); row.add("record",record);
        JsonArray changes = new JsonArray(); changes.add(row); patch.add("changes",changes);
        String sparse = store.execute("patchRows",patch).get("revision").getAsString();
        assertNotEquals(next,sparse);
        assertEquals(parts.get(9),read(sparse,digest,9));
    }

    @Test public void speculativeDateReadsRequireTheWholeScopedResultToFit() throws Exception {
        JsonObject empty = descriptor();
        String header = "{\"spaces\":[]}", digest = hash(header);
        store.execute("putHeaderPart",putArgs(empty,digest,0,1,header));
        String revision = commit(activateArgs(empty,digest,1));
        String first = "{\"id\":\"one\",\"title\":\"☀\"}", second = "{\"id\":\"two\"}";
        int bytes = first.getBytes(StandardCharsets.UTF_8).length + second.getBytes(StandardCharsets.UTF_8).length;
        SQLiteDatabase db = database.getWritableDatabase();
        String insert = "INSERT INTO source_view_row(account,id,source,position,starts,ends,body,collection) VALUES(?,?,'calendar',?,1,3,?,?)";
        db.execSQL(insert,new Object[]{ACCOUNT,"two",2,second,"work"});
        db.execSQL(insert,new Object[]{ACCOUNT,"one",1,first,"work"});
        db.execSQL(insert,new Object[]{ACCOUNT,"hidden",0,"malformed fixture body","hidden"});
        JsonObject args = new JsonObject();
        args.addProperty("revision",revision); args.addProperty("from",0); args.addProperty("to",4); args.addProperty("after",-1);
        JsonArray scope = new JsonArray(); scope.add("work"); args.add("collectionIds",scope);
        assertFalse(store.execute("rows",args).has("bytes"));
        args.addProperty("reportBytes",true);
        assertEquals(bytes,store.execute("rows",args).get("bytes").getAsInt());
        args.remove("reportBytes");
        args.addProperty("maxRows",2); args.addProperty("maxBytes",bytes);
        JsonObject exact = store.execute("rows",args);
        assertEquals(bytes,exact.get("bytes").getAsInt());
        assertEquals("one",exact.getAsJsonArray("records").get(0).getAsJsonObject().get("id").getAsString());
        assertEquals("two",exact.getAsJsonArray("records").get(1).getAsJsonObject().get("id").getAsString());
        args.addProperty("maxBytes",bytes-1);
        assertTrue(store.execute("rows",args).get("overBudget").getAsBoolean());
        args.addProperty("maxRows",0);
        args.remove("collectionIds");
        JsonObject dense = store.execute("rows",args);
        assertTrue(dense.get("overBudget").getAsBoolean());
        assertEquals(0,dense.getAsJsonArray("records").size());
        assertFalse(dense.has("after"));
        args.addProperty("from",4); args.addProperty("to",5); args.addProperty("maxBytes",0);
        JsonObject none = store.execute("rows",args);
        assertEquals(0,none.getAsJsonArray("records").size());
        assertEquals(0,none.get("bytes").getAsInt());
        args.addProperty("revision","stale fixture revision");
        assertThrows(Exception.class,()->store.execute("rows",args));
    }

    @Test public void overloadedPrefetchReturnsOnlyVerifiedUnpaddedCoverageInEitherDirection() throws Exception {
        long day=86_400_000L;
        JsonObject empty=descriptor();
        String header="{\"spaces\":[]}",digest=hash(header);
        store.execute("putHeaderPart",putArgs(empty,digest,0,1,header));
        String revision=commit(activateArgs(empty,digest,1));
        SQLiteDatabase db=database.getWritableDatabase();
        String insert="INSERT INTO source_view_row(account,id,source,position,starts,ends,body) VALUES(?,?,'calendar',?,?,?,?)";
        long[] times={day/2,8*day,16*day-day/2};
        for (int i=0;i<times.length;i++)
            db.execSQL(insert,new Object[]{ACCOUNT,"r"+i,i,times[i],times[i]+1,"{\"id\":\"r"+i+"\"}"});
        JsonObject input=new JsonObject();
        input.addProperty("revision",revision);input.addProperty("from",-day);input.addProperty("to",17*day);input.addProperty("after",-1);
        input.addProperty("maxRows",1);input.addProperty("maxBytes",196608);
        assertTrue(store.execute("rows",input).get("overBudget").getAsBoolean());
        for (int direction : new int[]{1,-1}) {
            input.addProperty("edgeDirection",direction);
            JsonObject result=store.execute("rows",input);
            assertEquals(direction==1 ? 0 : 12*day,result.get("coveredFrom").getAsLong());
            assertEquals(direction==1 ? 4*day : 16*day,result.get("coveredTo").getAsLong());
            assertEquals(1,result.getAsJsonArray("records").size());
            assertEquals(direction==1?"r0":"r2",result.getAsJsonArray("records").get(0).getAsJsonObject().get("id").getAsString());
        }
        input.addProperty("maxRows",3);
        JsonObject full=store.execute("rows",input);
        assertFalse(full.has("coveredFrom"));assertFalse(full.has("coveredTo"));assertEquals(3,full.getAsJsonArray("records").size());
        input.addProperty("maxRows",0);
        JsonObject dense=store.execute("rows",input);
        assertTrue(dense.get("overBudget").getAsBoolean());assertFalse(dense.has("coveredFrom"));assertEquals(0,dense.getAsJsonArray("records").size());
    }

    @Test public void invalidOrIncompleteGenerationCannotReplaceOrCorruptThePublishedWorkspace() throws Exception {
        final String oldBody = "{\"previous\":\"✓\"}", newBody = "{\"next\":\"🧭\"}";
        final String oldDigest = hash(oldBody), newDigest = hash(newBody);
        JsonObject empty = descriptor();
        store.execute("putHeaderPart",putArgs(empty,oldDigest,0,1,oldBody));
        String current = commit(activateArgs(empty,oldDigest,1));
        JsonObject active = descriptor();
        assertThrows(Exception.class, () -> store.execute("putHeaderPart",putArgs(empty,newDigest,0,1,newBody)));
        // A replay of an already active digest cannot replace the verified bytes.
        store.execute("putHeaderPart",putArgs(active,oldDigest,0,1,newBody));
        assertEquals(oldBody, read(current,oldDigest,0));

        store.execute("putHeaderPart",putArgs(active,newDigest,0,2,"{\"next\":"));
        assertThrows(Exception.class, () -> store.execute("updateHeader",activateArgs(active,newDigest,2)));
        assertThrows(Exception.class, () -> read(current,newDigest,0));
        reopen();
        assertEquals(current, descriptor().get("revision").getAsString());
        store.execute("putHeaderPart",putArgs(active,newDigest,1,2,"\"wrong\"}"));
        assertThrows(Exception.class, () -> store.execute("begin",activateArgs(active,newDigest,2)));
        assertThrows(Exception.class, () -> store.execute("updateHeader",activateArgs(active,newDigest,2)));
        assertEquals(oldBody, read(current,oldDigest,0));
    }

    @Test public void competingRevisionAndClearDiscardUnpublishedEditsWithinTheirAccount() throws Exception {
        String body = "{\"project\":\"example\"}", digest = hash(body);
        JsonObject empty = descriptor();
        store.execute("putHeaderPart",putArgs(empty,digest,0,1,body));
        String revision = commit(activateArgs(empty,digest,1));
        JsonObject active = descriptor();
        String otherBody = "{\"project\":\"next\"}", otherDigest = hash(otherBody);
        store.execute("putHeaderPart",putArgs(active,otherDigest,0,1,otherBody));
        JsonObject stage = store.execute("begin",activateArgs(active,otherDigest,1));
        JsonObject inline = fence(active), hdr = header(ACCOUNT,digest,1);
        hdr.remove("headerParts");
        hdr.getAsJsonObject("state").addProperty("workspace","small");
        inline.add("header",hdr);
        String latest = store.execute("updateHeader",inline).get("revision").getAsString();
        assertThrows(Exception.class, () -> store.execute("commit",stage));
        assertThrows(Exception.class, () -> read(latest,otherDigest,0));
        assertThrows(Exception.class, () -> read(revision,digest,0));

        var other = new NativeSourceViewStore(database,OTHER,()->{});
        assertThrows(Exception.class, () -> other.execute("readHeaderPart",readArgs(latest,digest,0)));
        JsonObject otherFence = other.execute("header",new JsonObject());
        other.execute("putHeaderPart",putArgs(otherFence,digest,0,1,body));
        JsonObject args = fence(otherFence); args.add("header",header(OTHER,digest,1));
        String otherRev = other.execute("commit",other.execute("begin",args)).get("revision").getAsString();

        store.execute("clear",new JsonObject());
        assertFalse(descriptor().has("revision"));
        assertThrows(Exception.class, () -> store.execute("commit",stage));
        try (var rows = database.getReadableDatabase().rawQuery("SELECT count(*) FROM source_view_header_part WHERE account=?",new String[]{ACCOUNT})) {
            assertTrue(rows.moveToFirst());
            assertEquals(0,rows.getInt(0));
        }
        assertEquals(body,other.execute("readHeaderPart",readArgs(otherRev,digest,0)).get("text").getAsString());
    }
}

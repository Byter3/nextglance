package com.nextspace.app;

import static org.junit.Assert.*;

import android.content.Context;
import android.database.sqlite.SQLiteDatabase;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.google.gson.JsonObject;
import java.io.File;
import java.nio.file.Files;
import java.util.UUID;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class NativeSyncDatabaseDeviceTest {
    private static final String ACCOUNT = "a".repeat(64), OTHER_ACCOUNT = "b".repeat(64);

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
            database.write(path, stage, payload.length, () -> {});
            assertNotEquals(first.revision(), database.header(path).revision());
            assertThrows(Exception.class, () -> database.read(path, 0, 1, payload.length, first.revision()));
        } finally {
            SQLiteDatabase.deleteDatabase(file);
            stage.delete();
        }
    }

    private static JsonObject entry(String target, String body) {
        JsonObject entry = new JsonObject();
        entry.addProperty("id", UUID.randomUUID().toString());
        entry.addProperty("targetKey", target);
        entry.addProperty("body", body);
        return entry;
    }

    private static String id(JsonObject entry) {
        return entry.get("id").getAsString();
    }
}

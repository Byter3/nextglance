package com.nextspace.app;

import android.content.ContentValues;
import android.database.sqlite.SQLiteDatabase;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.regex.Pattern;

/** Disposable, account-scoped folder envelopes. Reading the fresh remote inventory
 * grants access; the strong ETag must match before any previously saved body is used. */
final class NativePlannerDocumentCache {
    private static final Pattern GENERATION = Pattern.compile("data-[a-f0-9-]{36}");
    private static final Pattern DOCUMENT = Pattern.compile("(?:(?:core|organization|settings|dependencies|identities)\\.json|(?:links|plans|properties|workflow|arrangements)/[a-f0-9]{64}\\.json)");
    private static final Pattern ETAG = Pattern.compile("\"[^\"\r\n]*\"");
    private static final java.util.concurrent.atomic.AtomicInteger writes = new java.util.concurrent.atomic.AtomicInteger();
    private static final int FILE_LIMIT = 8 * 1024 * 1024;
    private static final int PAGE_LIMIT = 16 * 1024 * 1024;

    static JsonArray access(NativeSyncDatabase store, String account, String generation, JsonArray entries,
                            boolean write, NativeResourceCache.Guard guard) throws Exception {
        if (!account.matches("[a-f0-9]{64}") || generation == null || !GENERATION.matcher(generation).matches()
                || entries == null || entries.size() > 64) throw invalid();
        String accountPrefix = "planner-envelope/" + account + "/";
        String folder = accountPrefix + generation + "/";
        var result = new JsonArray();
        var db = store.getWritableDatabase();
        if (write) db.beginTransactionNonExclusive();
        try {
            int bytes = 0;
            for (var element : entries) {
                guard.check();
                var entry = element.getAsJsonObject();
                String path = NativeDurableEditPolicy.text(entry, "path"), etag = NativeDurableEditPolicy.text(entry, "etag");
                if (!DOCUMENT.matcher(path).matches() || etag.length() > 2048 || !ETAG.matcher(etag).matches()
                        || etag.indexOf(0) >= 0) throw invalid();
                String slot = folder + path;
                if (write) {
                    byte[] body = NativeDurableEditPolicy.object(entry, "document").toString().getBytes(StandardCharsets.UTF_8);
                    bytes += body.length;
                    if (body.length > FILE_LIMIT || bytes > PAGE_LIMIT) throw invalid();
                    replace(db, slot, etag, body);
                } else {
                    var header = store.header(slot);
                    if (header.size() == null || header.size() <= 0 || header.size() > FILE_LIMIT
                            || bytes + header.size() > PAGE_LIMIT || !etag.equals(header.revision())) continue;
                    // Observe revision and all chunks together (a foreground writer
                    // may replace this disposable value while the worker is reading).
                    try {
                        byte[] body = store.read(slot, 0, Math.toIntExact(header.size()), header.size(), etag);
                        var hit = entry.deepCopy();
                        hit.add("document", JsonParser.parseString(new String(body, StandardCharsets.UTF_8)).getAsJsonObject());
                        result.add(hit);
                        bytes += body.length;
                    } catch (NativeLoginFlow.Failure | com.google.gson.JsonParseException | IllegalStateException racedOrCorrupt) {
                        // An absent body uses the normal verified remote read.
                    }
                }
            }
            guard.check();
            if (write) {
                if ((writes.getAndIncrement() & 63) == 0) prune(db, accountPrefix, folder);
                db.setTransactionSuccessful();
            }
            return result;
        } finally {
            if (write) db.endTransaction();
        }
    }

    private static void replace(SQLiteDatabase db, String path, String etag, byte[] body) {
        db.delete("cache_slot", "path=?", new String[]{path});
        var header = new ContentValues();
        header.put("path", path);
        header.put("size", body.length);
        header.put("revision", etag);
        db.insertOrThrow("cache_slot", null, header);
        for (int offset = 0; offset < body.length; offset += NativeCacheFile.CHUNK) {
            var chunk = new ContentValues();
            chunk.put("path", path);
            chunk.put("offset", offset);
            chunk.put("bytes", Arrays.copyOfRange(body, offset, Math.min(body.length, offset + NativeCacheFile.CHUNK)));
            db.insertOrThrow("cache_chunk", null, chunk);
        }
    }

    private static void prune(SQLiteDatabase db, String account, String folder) {
        // Older generations, churned filenames and excess tombstones are disposable.
        // All keys use the literal-safe grammar enforced above.
        db.delete("cache_slot", "path GLOB ? AND path NOT GLOB ?", new String[]{account+"*",folder+"*"});
        try (var usage = db.rawQuery("SELECT COUNT(*), COALESCE(SUM(size),0) FROM cache_slot WHERE path GLOB ?", new String[]{folder+"*"})) {
            if (!usage.moveToFirst() || usage.getLong(0) <= 130000 && usage.getLong(1) <= 384L * 1024 * 1024) return;
        }
        db.execSQL("DELETE FROM cache_slot WHERE rowid IN (SELECT rowid FROM cache_slot WHERE path GLOB ? ORDER BY rowid LIMIT 256)", new Object[]{folder+"*"});
    }

    private static NativeLoginFlow.Failure invalid() {
        return NativeSyncPolicy.failure("VALIDATION", "Invalid saved planner document page.");
    }
}

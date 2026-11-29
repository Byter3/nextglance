package com.nextspace.app;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.UUID;

/** Fresh device-local slots and durable outgoing intents. No legacy files are read. */
final class NativeSyncDatabase extends SQLiteOpenHelper implements NativeCacheFile.SlotStore {
    private static final String NAME = "nextglance-local-v1.db";
    private static final int MAX_ENTRY_BYTES = 8 * 1024 * 1024;
    private static final int MAX_PENDING_ENTRIES = 128;
    private static final int MAX_INTENT_BYTES = 16 * 1024 * 1024;
    private static final int MAX_LIST_BYTES = MAX_INTENT_BYTES + MAX_ENTRY_BYTES;
    private static final String[] ROW = {"sequence", "status", "attempts", "attempted", "entry_bytes", "outcome_bytes", "retry_at"};
    private static NativeSyncDatabase singleton;

    static synchronized NativeSyncDatabase forContext(Context context) {
        if (singleton == null) singleton = new NativeSyncDatabase(context.getApplicationContext(), new File(context.getNoBackupFilesDir(), NAME));
        return singleton;
    }

    NativeSyncDatabase(Context context, File databaseFile) {
        super(context, databaseFile.getAbsolutePath(), null, 1, database -> {
            // Preserve a damaged local queue for investigation. SQLite reports the failure.
        });
        setWriteAheadLoggingEnabled(true);
    }

    @Override public void onConfigure(SQLiteDatabase database) {
        database.setForeignKeyConstraintsEnabled(true);
        database.execSQL("PRAGMA synchronous=FULL");
    }

    @Override public void onCreate(SQLiteDatabase database) {
        database.execSQL("CREATE TABLE cache_slot (path TEXT PRIMARY KEY, size INTEGER NOT NULL, revision TEXT NOT NULL)");
        database.execSQL("CREATE TABLE cache_chunk (path TEXT NOT NULL REFERENCES cache_slot(path) ON DELETE CASCADE, offset INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(path, offset))");
        database.execSQL("CREATE TABLE outgoing (sequence INTEGER PRIMARY KEY AUTOINCREMENT, account TEXT NOT NULL, id TEXT NOT NULL, target TEXT NOT NULL, entry_bytes INTEGER NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, attempted INTEGER NOT NULL DEFAULT 0, retry_at INTEGER NOT NULL DEFAULT 0, drainer TEXT, outcome_bytes INTEGER NOT NULL DEFAULT 0, UNIQUE(account, id))");
        database.execSQL("CREATE TABLE outgoing_part (sequence INTEGER NOT NULL REFERENCES outgoing(sequence) ON DELETE CASCADE, kind TEXT NOT NULL, offset INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(sequence, kind, offset))");
        database.execSQL("CREATE INDEX outgoing_due ON outgoing(account, status, retry_at, sequence)");
        database.execSQL("CREATE INDEX outgoing_target ON outgoing(account, target, sequence)");
    }

    @Override public void onUpgrade(SQLiteDatabase database, int oldVersion, int newVersion) {
        throw new IllegalStateException("Unsupported local database version.");
    }

    @Override public NativeCacheFile.Header header(String path) {
        try (Cursor cursor = getReadableDatabase().query("cache_slot", new String[]{"size", "revision"}, "path=?", new String[]{path}, null, null, null)) {
            return cursor.moveToFirst() ? new NativeCacheFile.Header(cursor.getLong(0), cursor.getString(1)) : new NativeCacheFile.Header(null, "missing");
        }
    }

    @Override public byte[] read(String path, long offset, int length, long expected, String revision) throws Exception {
        if (length == 0) {
            var header = header(path);
            if (header.size() == null || header.size() != expected || !header.revision().equals(revision)) throw invalidSlot();
            return new byte[0];
        }
        long first = offset / NativeCacheFile.CHUNK * NativeCacheFile.CHUNK;
        long last = (offset + length - 1L) / NativeCacheFile.CHUNK * NativeCacheFile.CHUNK;
        String query = "SELECT chunk.offset, chunk.bytes FROM cache_chunk chunk JOIN cache_slot slot ON slot.path=chunk.path WHERE chunk.path=? AND slot.size=? AND slot.revision=? AND chunk.offset BETWEEN ? AND ? ORDER BY chunk.offset";
        byte[] bytes = new byte[length];
        int read = 0;
        try (Cursor cursor = getReadableDatabase().rawQuery(query, new String[]{path, Long.toString(expected), revision, Long.toString(first), Long.toString(last)})) {
            while (cursor.moveToNext()) {
                long chunkStart = cursor.getLong(0);
                byte[] chunk = cursor.getBlob(1);
                int from = (int) Math.max(0, offset - chunkStart);
                int count = Math.min(length - read, chunk.length - from);
                if (chunkStart + from != offset + read || count <= 0) throw invalidSlot();
                System.arraycopy(chunk, from, bytes, read, count);
                read += count;
            }
        }
        if (read != length) throw invalidSlot();
        return bytes;
    }

    @Override public void write(String path, File stage, long length, NativeCacheFile.Guard guard) throws Exception {
        transaction(database -> {
            guard.check();
            database.delete("cache_slot", "path=?", new String[]{path});
            ContentValues header = new ContentValues();
            header.put("path", path);
            header.put("size", length);
            header.put("revision", UUID.randomUUID().toString());
            database.insertOrThrow("cache_slot", null, header);
            try (RandomAccessFile input = new RandomAccessFile(stage, "r")) {
                for (long offset = 0; offset < length; offset += NativeCacheFile.CHUNK) {
                    guard.check();
                    byte[] bytes = new byte[(int) Math.min(NativeCacheFile.CHUNK, length - offset)];
                    input.readFully(bytes);
                    ContentValues chunk = new ContentValues();
                    chunk.put("path", path);
                    chunk.put("offset", offset);
                    chunk.put("bytes", bytes);
                    database.insertOrThrow("cache_chunk", null, chunk);
                }
            }
            guard.check();
            return null;
        });
    }

    @Override public void remove(String path) {
        getWritableDatabase().delete("cache_slot", "path=?", new String[]{path});
    }

    /** Persist the intended change and its optimistic projection as one entry. */
    JsonObject enqueue(String account, JsonObject entry) throws Exception {
        requireAccount(account);
        String id = validId(field(entry, "id"));
        String target = field(entry, "targetKey");
        if (target.length() > 512) throw invalidEntry();
        byte[] payload = checkedPayload(entry);
        return transaction(database -> {
            JsonObject previous = find(database, account, id);
            if (previous != null) {
                if (!entry.equals(previous.getAsJsonObject("entry"))) throw invalidEntry();
                return previous;
            }
            try (Cursor cursor = database.rawQuery("SELECT COUNT(*), COALESCE(SUM(entry_bytes), 0) FROM outgoing WHERE account=?", new String[]{account})) {
                if (!cursor.moveToFirst() || cursor.getLong(0) >= MAX_PENDING_ENTRIES || cursor.getLong(1) + payload.length > MAX_INTENT_BYTES)
                    throw failure("LIMIT", "Too many edits are waiting to sync. Review or sync saved edits before adding more.");
            }
            ContentValues values = new ContentValues();
            values.put("account", account);
            values.put("id", id);
            values.put("target", target);
            values.put("entry_bytes", payload.length);
            values.put("status", "pending");
            long sequence = database.insertOrThrow("outgoing", null, values);
            writeParts(database, sequence, "entry", payload);
            return find(database, account, id);
        });
    }

    JsonArray list(String account) throws Exception {
        return queue(account, null).entries();
    }

    record QueueRead(String revision, JsonArray entries) {}

    QueueRead queue(String account, String knownRevision) throws Exception {
        requireAccount(account);
        return transaction(database -> {
            String revision = queueRevision(database, account);
            if (revision.equals(knownRevision)) return new QueueRead(revision, null);
            JsonArray entries = new JsonArray();
            // Pending edits stay visible. Return confirmed receipts in bounded batches;
            // acknowledgement removes each adopted receipt before the next list.
            String order = "CASE WHEN status='confirmed' THEN 1 ELSE 0 END, sequence";
            int receiptBytes = 0;
            try (Cursor cursor = database.query("outgoing", ROW, "account=?", new String[]{account}, null, null, order)) {
                while (cursor.moveToNext()) {
                    int size = cursor.getInt(4) + cursor.getInt(5);
                    if ("confirmed".equals(cursor.getString(1))) {
                        if (receiptBytes + size > MAX_LIST_BYTES) break;
                        receiptBytes += size;
                    }
                    entries.add(row(database, cursor));
                }
            }
            return new QueueRead(revision, entries);
        });
    }

    JsonObject get(String account, String id) throws Exception {
        requireAccount(account);
        validId(id);
        return transaction(database -> find(database, account, id));
    }

    private static String queueRevision(SQLiteDatabase database, String account) throws Exception {
        String[] fields = {"sequence", "status", "attempts", "attempted", "retry_at", "outcome_bytes"};
        StringBuilder fingerprint = new StringBuilder(account);
        try (Cursor cursor = database.query("outgoing", fields, "account=?", new String[]{account}, null, null, "sequence")) {
            while (cursor.moveToNext())
                for (int field = 0; field < fields.length; field++) fingerprint.append('\0').append(cursor.getString(field));
        }
        return NativeLoginFlow.digest(fingerprint.toString());
    }

    boolean hasReadyWork(String account) throws Exception {
        requireAccount(account);
        String query = "SELECT 1 FROM outgoing pending WHERE pending.account=? AND pending.status IN ('pending','sending') AND NOT EXISTS (SELECT 1 FROM outgoing earlier WHERE earlier.account=pending.account AND earlier.target=pending.target AND earlier.sequence<pending.sequence AND earlier.status<>'confirmed') LIMIT 1";
        try (Cursor cursor = getReadableDatabase().rawQuery(query, new String[]{account})) {
            return cursor.moveToFirst();
        }
    }

    /** The caller holds the account drain lock for its entire run. */
    JsonObject claimNext(String account, String drainer, long now) throws Exception {
        requireAccount(account);
        validId(drainer);
        return transaction(database -> {
            ContentValues released = scheduled();
            database.update("outgoing", released, "account=? AND status='sending' AND drainer<>?", new String[]{account, drainer});
            String query = "SELECT pending.id FROM outgoing pending WHERE pending.account=? AND pending.status='pending' AND pending.retry_at<=? AND NOT EXISTS (SELECT 1 FROM outgoing earlier WHERE earlier.account=pending.account AND earlier.target=pending.target AND earlier.sequence<pending.sequence AND earlier.status<>'confirmed') ORDER BY pending.sequence LIMIT 1";
            String id;
            try (Cursor cursor = database.rawQuery(query, new String[]{account, Long.toString(now)})) {
                if (!cursor.moveToFirst()) return null;
                id = cursor.getString(0);
            }
            database.execSQL("UPDATE outgoing SET status='sending', drainer=?, attempts=attempts+1 WHERE account=? AND id=?", new Object[]{drainer, account, id});
            return find(database, account, id);
        });
    }

    void markSent(String account, String id, String drainer) throws Exception {
        ContentValues sending = new ContentValues();
        sending.put("attempted", 1);
        updateClaim(account, id, drainer, sending);
    }

    void finish(String account, String id, String drainer, String status, JsonObject outcome, long nextAttemptAt) throws Exception {
        if ("waiting".equals(status)) status = "pending";
        if (!"pending".equals(status) && !"confirmed".equals(status) && !"review".equals(status)) throw invalidEntry();
        requireAccount(account);
        validId(id);
        validId(drainer);
        byte[] payload = outcome == null ? new byte[0] : checkedPayload(outcome);
        ContentValues values = new ContentValues();
        values.put("status", status);
        values.put("retry_at", Math.max(0, nextAttemptAt));
        values.put("outcome_bytes", payload.length);
        values.putNull("drainer");
        transaction(database -> {
            long sequence;
            try (Cursor cursor = database.query("outgoing", new String[]{"sequence"}, "account=? AND id=? AND drainer=? AND status='sending'", new String[]{account, id, drainer}, null, null, null)) {
                if (!cursor.moveToFirst()) throw staleClaim();
                sequence = cursor.getLong(0);
            }
            database.update("outgoing", values, "sequence=?", new String[]{Long.toString(sequence)});
            database.delete("outgoing_part", "sequence=? AND kind='outcome'", new String[]{Long.toString(sequence)});
            writeParts(database, sequence, "outcome", payload);
            return null;
        });
    }

    boolean retry(String account, String id) throws Exception {
        requireAccount(account);
        validId(id);
        return getWritableDatabase().update("outgoing", scheduled(), "account=? AND id=? AND status IN ('pending','review')", new String[]{account, id}) == 1;
    }

    boolean discard(String account, String id) throws Exception {
        requireAccount(account);
        validId(id);
        return getWritableDatabase().delete("outgoing", "account=? AND id=? AND status IN ('pending','review')", new String[]{account, id}) == 1;
    }

    boolean acknowledge(String account, String id) throws Exception {
        requireAccount(account);
        validId(id);
        return getWritableDatabase().delete("outgoing", "account=? AND id=? AND status='confirmed'", new String[]{account, id}) == 1;
    }

    void releaseDrainer(String account, String drainer) throws Exception {
        requireAccount(account);
        validId(drainer);
        getWritableDatabase().update("outgoing", scheduled(), "account=? AND drainer=? AND status='sending'", new String[]{account, drainer});
    }

    private void updateClaim(String account, String id, String drainer, ContentValues values) throws Exception {
        requireAccount(account);
        validId(id);
        validId(drainer);
        if (getWritableDatabase().update("outgoing", values, "account=? AND id=? AND drainer=? AND status='sending'", new String[]{account, id, drainer}) != 1)
            throw staleClaim();
    }

    private static ContentValues scheduled() {
        ContentValues values = new ContentValues();
        values.put("status", "pending");
        values.put("retry_at", 0);
        values.putNull("drainer");
        return values;
    }

    private static JsonObject find(SQLiteDatabase database, String account, String id) throws Exception {
        try (Cursor cursor = database.query("outgoing", ROW, "account=? AND id=?", new String[]{account, id}, null, null, null)) {
            return cursor.moveToFirst() ? row(database, cursor) : null;
        }
    }

    private static JsonObject row(SQLiteDatabase database, Cursor cursor) throws Exception {
        long sequence = cursor.getLong(0);
        JsonObject result = new JsonObject();
        result.add("entry", readParts(database, sequence, "entry", cursor.getInt(4)));
        result.addProperty("status", cursor.getString(1));
        result.addProperty("attempts", cursor.getInt(2));
        result.addProperty("mayHaveSent", cursor.getInt(3) != 0);
        int outcomeSize = cursor.getInt(5);
        if (outcomeSize > 0) result.add("outcome", readParts(database, sequence, "outcome", outcomeSize));
        result.addProperty("nextAttemptAt", cursor.getLong(6));
        return result;
    }

    private static void writeParts(SQLiteDatabase database, long sequence, String kind, byte[] payload) {
        for (int offset = 0; offset < payload.length; offset += NativeCacheFile.CHUNK) {
            ContentValues part = new ContentValues();
            part.put("sequence", sequence);
            part.put("kind", kind);
            part.put("offset", offset);
            part.put("bytes", Arrays.copyOfRange(payload, offset, Math.min(payload.length, offset + NativeCacheFile.CHUNK)));
            database.insertOrThrow("outgoing_part", null, part);
        }
    }

    private static JsonObject readParts(SQLiteDatabase database, long sequence, String kind, int length) throws Exception {
        if (length <= 0 || length > MAX_ENTRY_BYTES) throw invalidEntry();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream(length);
        try (Cursor cursor = database.query("outgoing_part", new String[]{"offset", "bytes"}, "sequence=? AND kind=?", new String[]{Long.toString(sequence), kind}, null, null, "offset")) {
            while (cursor.moveToNext()) {
                byte[] part = cursor.getBlob(1);
                if (cursor.getInt(0) != bytes.size() || part.length > NativeCacheFile.CHUNK || part.length > length - bytes.size())
                    throw invalidEntry();
                bytes.write(part);
            }
        }
        if (bytes.size() != length) throw invalidEntry();
        return JsonParser.parseString(bytes.toString(StandardCharsets.UTF_8.name())).getAsJsonObject();
    }
    private interface Transaction<T> {
        T run(SQLiteDatabase database) throws Exception;
    }

    private <T> T transaction(Transaction<T> work) throws Exception {
        SQLiteDatabase database = getWritableDatabase();
        database.beginTransactionNonExclusive();
        try {
            T result = work.run(database);
            database.setTransactionSuccessful();
            return result;
        } finally {
            database.endTransaction();
        }
    }

    private static byte[] checkedPayload(JsonObject payload) throws Exception {
        byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_ENTRY_BYTES) throw failure("LIMIT", "This edit exceeds the device's saved edit size limit.");
        return bytes;
    }

    private static String field(JsonObject entry, String name) throws Exception {
        var value = entry == null ? null : entry.get(name);
        if (value == null || !value.isJsonPrimitive() || !value.getAsJsonPrimitive().isString()) throw invalidEntry();
        String string = value.getAsString();
        if (string.isBlank() || string.indexOf(0) >= 0) throw invalidEntry();
        return string;
    }

    private static String validId(String id) throws Exception {
        if (id == null || !id.matches("[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")) throw invalidEntry();
        return id;
    }

    private static void requireAccount(String account) throws Exception {
        if (account == null || !account.matches("[a-f0-9]{64}")) throw failure("SECURITY", "Invalid saved edit account.");
    }

    private static NativeLoginFlow.Failure invalidEntry() {
        return failure("VALIDATION", "Invalid saved edit.");
    }

    private static NativeLoginFlow.Failure invalidSlot() {
        return failure("CACHE_FORMAT", "Saved cache changed while being read.");
    }

    private static NativeLoginFlow.Failure staleClaim() {
        return failure("CANCELLED", "This saved edit belongs to a different sync attempt.");
    }

    private static NativeLoginFlow.Failure failure(String code, String message) {
        return new NativeLoginFlow.Failure(code, message);
    }
}

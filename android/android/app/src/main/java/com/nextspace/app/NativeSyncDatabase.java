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
        super(context, databaseFile.getAbsolutePath(), null, 5, database -> {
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
        NativeSourceViewStore.createSchema(database);
        createDavProjectionTable(database);
        NativeSourceArchiveStore.createSchema(database);
        NativeIndexHeaderParts.createSchema(database);
    }

    @Override public void onUpgrade(SQLiteDatabase database, int oldVersion, int newVersion) {
        if (newVersion != 5 || oldVersion < 1 || oldVersion > 4) throw new IllegalStateException("Unsupported local database version.");
        if (oldVersion == 1) NativeSourceViewStore.createSchema(database);
        else if (oldVersion == 2) NativeSourceViewStore.addRowKeys(database);
        if (oldVersion < 4) {
            createDavProjectionTable(database);
            NativeSourceArchiveStore.createSchema(database);
        }
        NativeIndexHeaderParts.createSchema(database);
    }

    private static void createDavProjectionTable(SQLiteDatabase database) {
        database.execSQL("CREATE TABLE dav_projection (account TEXT PRIMARY KEY, local_stamp TEXT NOT NULL, discovery_stamp TEXT NOT NULL)");
    }

    record DavProjection(String localStamp, String discoveryStamp) {}

    JsonArray segmentedSourceSlots(String account) {
        JsonArray slots=new JsonArray();
        for(int slot=0;slot<2;slot++)slots.add(NativeSourceArchiveStore.hasParts(getReadableDatabase(),"cache/"+account+"."+slot+".json"));
        return slots;
    }

    /** Publish the source fragments, dependent slots and optional receipt together.
     * The previous generation remains intact if the worker is interrupted. */
    void commitReadStore(String account, JsonObject patch, java.util.Map<String,String> expected,
                         NativeCacheFile.Guard guard, NativeReadGeneration.Commit slots) throws Exception {
        transaction(database->{
            guard.check();
            if(patch!=null){
                int slot=patch.get("slot").getAsInt();
                if(slot!=0&&slot!=1)throw invalidSlot();
                JsonArray revisions=new JsonArray();
                for(int index=0;index<2;index++)revisions.add(expected.get("cache/"+account+"."+index+".json"));
                var store=new NativeSourceArchiveStore(database,account,guard);
                var begin=new JsonObject();begin.addProperty("slot",slot);begin.add("slots",revisions);
                var stage=store.execute("archiveBegin",begin);
                var append=new JsonObject();append.add("token",stage.get("token"));append.addProperty("after",0);append.add("parts",patch.getAsJsonArray("parts"));
                var result=store.execute("archiveAppend",append);
                var commit=new JsonObject();commit.add("token",stage.get("token"));commit.add("parts",result.get("parts"));
                store.execute("archiveCommit",commit);
            }
            slots.run();
            guard.check();
            return null;
        });
    }

    DavProjection readDavProjection(String account) {
        try (Cursor cursor = getReadableDatabase().query("dav_projection", new String[]{"local_stamp", "discovery_stamp"},
                "account=?", new String[]{account}, null, null, null)) {
            return cursor.moveToFirst() ? new DavProjection(cursor.getString(0), cursor.getString(1)) : null;
        }
    }

    void saveDavProjection(String account, DavProjection verified) {
        ContentValues values = new ContentValues();
        values.put("account", account);
        values.put("local_stamp", verified.localStamp());
        values.put("discovery_stamp", verified.discoveryStamp());
        getWritableDatabase().replaceOrThrow("dav_projection", null, values);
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
        SQLiteDatabase readable=getReadableDatabase();
        if(NativeSourceArchiveStore.hasParts(readable,path))
            return NativeSourceArchiveStore.read(readable,path,offset,length,expected,revision);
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
            NativeSourceArchiveStore.discardPath(database,path);
            ContentValues header = new ContentValues();
            header.put("size", length);
            header.put("revision", UUID.randomUUID().toString());
            if (database.update("cache_slot", header, "path=?", new String[]{path}) == 0) {
                header.put("path", path);
                database.insertOrThrow("cache_slot", null, header);
            }
            database.delete("cache_chunk", "path=? AND (offset>=? OR offset<0 OR offset % ? != 0)",
                    new String[]{path, Long.toString(length), Integer.toString(NativeCacheFile.CHUNK)});
            // Both slots remain complete. SQLite leaves byte-identical pages in
            // place, including when a small edit changes only one archive block.
            String writeChanged = "INSERT OR REPLACE INTO cache_chunk(path,offset,bytes) " +
                    "SELECT ?1,?2,?3 WHERE NOT EXISTS(SELECT 1 FROM cache_chunk WHERE path=?1 AND offset=?2 AND bytes=?3)";
            try (RandomAccessFile input = new RandomAccessFile(stage, "r");
                 var chunk = database.compileStatement(writeChanged)) {
                chunk.bindString(1, path);
                for (long offset = 0; offset < length; offset += NativeCacheFile.CHUNK) {
                    guard.check();
                    byte[] bytes = new byte[(int) Math.min(NativeCacheFile.CHUNK, length - offset)];
                    input.readFully(bytes);
                    chunk.bindLong(2, offset);
                    chunk.bindBlob(3, bytes);
                    chunk.execute();
                }
            }
            guard.check();
            return null;
        });
    }

    @Override public void remove(String path) throws Exception {
        transaction(database -> {
            NativeSourceArchiveStore.discardPath(database,path);
            database.delete("cache_slot", "path=?", new String[]{path});
            return null;
        });
    }

    /** Persist the intended change and its optimistic projection as one entry. */
    JsonObject enqueue(String account, JsonObject entry) throws Exception {
        requireAccount(account);
        return transaction(database -> enqueue(database, account, entry));
    }

    JsonArray enqueueChecklist(String account, JsonArray entries, NativeResourceCache.Guard guard) throws Exception {
        requireAccount(account);
        if (entries == null || entries.isEmpty() || entries.size() > 200) throw invalidEntry();
        return transaction(database -> {
            JsonArray results = new JsonArray();
            var group = new JsonArray();
            for (var element : entries) {
                var entry = element.getAsJsonObject();
                var saved = enqueue(database, account, entry);
                results.add(saved);
                if (saved.get("attempts").getAsInt() != 0 || !"pending".equals(saved.get("status").getAsString())) continue;
                group.add(field(entry, "id"));
                if (group.size() == 8) {
                    storeChecklistGroup(database, account, group);
                    group = new JsonArray();
                }
            }
            if (group.size() > 1) storeChecklistGroup(database, account, group);
            guard.check();
            return results;
        });
    }

    private static void storeChecklistGroup(SQLiteDatabase database, String account, JsonArray ids) throws Exception {
        try (var cursor = database.rawQuery("SELECT sequence FROM outgoing WHERE account=? AND id=?",
                new String[]{account, ids.get(0).getAsString()})) {
            if (!cursor.moveToFirst()) throw staleClaim();
            long leader = cursor.getLong(0);
            var batch = new JsonObject();
            batch.add("ids", ids);
            database.delete("outgoing_part", "sequence=? AND kind='checklist-batch'", new String[]{Long.toString(leader)});
            writeParts(database, leader, "checklist-batch", checkedPayload(batch));
        }
    }

    private JsonObject enqueue(SQLiteDatabase database, String account, JsonObject entry) throws Exception {
        String id = validId(field(entry, "id"));
        String target = field(entry, "targetKey");
        if (target.length() > 512) throw invalidEntry();
        byte[] payload = checkedPayload(entry);
        JsonObject previous = find(database, account, id);
        if (previous != null) {
            var saved = previous.getAsJsonObject("entry");
            if (!entry.equals(saved) && !sameChecklistRequest(entry, saved)) throw invalidEntry();
            return previous;
        }
        // Check the actual tail inside this admission transaction. An Activity
        // snapshot cannot authorize skipping a concurrent edit or tombstone.
        boolean deleting = deleting(entry);
        JsonObject input = entry.getAsJsonObject("input");
        String predecessor = input!=null && input.has("predecessorId") ? validId(field(input,"predecessorId")) : null;
        long receipt = 0;
        try (Cursor cursor = database.rawQuery("SELECT sequence,id,status FROM outgoing WHERE account=? AND target=? ORDER BY sequence DESC LIMIT 1",
                new String[]{account,target})) {
            if (cursor.moveToFirst()) {
                if (isDeletion(database,cursor.getLong(0)) || "review".equals(cursor.getString(2)) ||
                        (deleting || predecessor!=null) && !cursor.getString(1).equals(predecessor))
                    throw failure("CONFLICT","This item already has a pending change. Check saved edits before continuing.");
                if (predecessor!=null && "confirmed".equals(cursor.getString(2))) receipt = cursor.getLong(0);
            } else if (deleting && predecessor != null) throw failure("CONFLICT","The saved item changed. Check its current version.");
        }
        try (Cursor cursor = database.rawQuery("SELECT COUNT(*), COALESCE(SUM(entry_bytes), 0) FROM outgoing WHERE account=?", new String[]{account})) {
            int capacity = entry.has("checklist") ? Math.max(MAX_PENDING_ENTRIES, 200) : MAX_PENDING_ENTRIES;
            if (!cursor.moveToFirst() || cursor.getLong(0) >= capacity || cursor.getLong(1) + payload.length > MAX_INTENT_BYTES)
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
        if (deleting) writeParts(database, sequence, "deleting", new byte[]{1});
        if (receipt > 0) savePredecessor(database,receipt,sequence);
        return find(database, account, id);
    }

    private static boolean deleting(JsonObject entry) {
        return entry.has("operation") && ("deleteTask".equals(entry.get("operation").getAsString()) ||
                "deleteEvent".equals(entry.get("operation").getAsString()));
    }

    private static boolean isDeletion(SQLiteDatabase db, long sequence) {
        try (Cursor cursor = db.rawQuery("SELECT 1 FROM outgoing_part WHERE sequence=? AND kind='deleting' AND offset=0",
                new String[]{Long.toString(sequence)})) { return cursor.moveToFirst(); }
    }

    // Keep an immutable copy beside the next edit until its own acknowledgement.
    // This also covers a process exit after the earlier receipt was adopted.
    private static void savePredecessor(SQLiteDatabase db, long previous, long next) {
        db.execSQL("INSERT INTO outgoing_part(sequence,kind,offset,bytes) SELECT ?,'predecessor',offset,bytes FROM outgoing_part WHERE sequence=? AND kind='outcome'",
                new Object[]{next,previous});
    }

    private static void attachPredecessor(SQLiteDatabase db, JsonObject row) throws Exception {
        var entry = row.getAsJsonObject("entry");
        if (!entry.has("input") || !entry.getAsJsonObject("input").has("predecessorId")) return;
        long sequence = row.get("sequence").getAsLong();
        try (Cursor cursor = db.rawQuery("SELECT SUM(length(bytes)) FROM outgoing_part WHERE sequence=? AND kind='predecessor'",
                new String[]{Long.toString(sequence)})) {
            if (!cursor.moveToFirst() || cursor.getInt(0) == 0) return; // worker will require review
            var proof = new JsonObject();
            proof.add("id",entry.getAsJsonObject("input").get("predecessorId"));
            proof.add("accountKey",entry.get("accountKey"));
            proof.add("targetKey",entry.get("targetKey"));
            proof.add("outcome",readParts(db,sequence,"predecessor",cursor.getInt(0)));
            row.add("predecessor",proof);
        }
    }

    private static long laterDeletion(SQLiteDatabase db, String account, long sequence) {
        String sql = "SELECT q.sequence FROM outgoing q JOIN outgoing_part p ON p.sequence=q.sequence " +
                "WHERE q.account=? AND q.target=(SELECT target FROM outgoing WHERE sequence=?) AND q.sequence>? AND p.kind='deleting' AND p.offset=0 LIMIT 1";
        try (Cursor cursor = db.rawQuery(sql, new String[]{account,Long.toString(sequence),Long.toString(sequence)})) {
            return cursor.moveToFirst() ? cursor.getLong(0) : 0;
        }
    }

    private static void reviewDeletion(SQLiteDatabase db, long sequence) throws Exception {
        var outcome = new JsonObject();
        outcome.addProperty("status","review");
        outcome.addProperty("code","CONFLICT");
        byte[] bytes = checkedPayload(outcome);
        String[] params = {Long.toString(sequence)};
        db.delete("outgoing_part","sequence=? AND kind='outcome'",params);
        writeParts(db,sequence,"outcome",bytes);
        db.execSQL("UPDATE outgoing SET status='review',outcome_bytes=?,retry_at=0 WHERE sequence=?",new Object[]{bytes.length,sequence});
    }

    private static boolean sameChecklistRequest(JsonObject fresh, JsonObject saved) {
        // The collection title, colour and optimistic projection can differ after a refresh.
        // Admission has already verified the account, exact native parent and destination.
        if (!fresh.has("checklist") || !saved.has("checklist")) return false;
        var a = fresh.getAsJsonObject("checklist");
        var b = saved.getAsJsonObject("checklist");
        return fresh.get("href").equals(saved.get("href")) && fresh.get("input").equals(saved.get("input"))
                && fresh.get("targetKey").equals(saved.get("targetKey")) && a.get("entry").equals(b.get("entry"))
                && a.get("card").getAsJsonObject().get("remote").equals(b.get("card").getAsJsonObject().get("remote"))
                && a.get("card").getAsJsonObject().getAsJsonObject("identity").get("key")
                    .equals(b.get("card").getAsJsonObject().getAsJsonObject("identity").get("key"))
                && java.util.Objects.equals(a.get("generation"), b.get("generation"));
    }

    /** Claim only extant, eligible siblings from the recorded selection. A discarded
     * row never contributes a reservation, and a claimed row cannot be discarded. */
    JsonArray claimChecklistSiblings(String account, String id, String drainer, long now) throws Exception {
        return transaction(database -> {
            JsonArray result = new JsonArray();
            String sql = "SELECT q.sequence, SUM(length(p.bytes)) FROM outgoing q JOIN outgoing_part p USING(sequence) WHERE q.account=? AND q.id=? AND q.drainer=? AND q.status='sending' AND p.kind='checklist-batch' GROUP BY q.sequence";
            JsonObject batch;
            try (var cursor = database.rawQuery(sql, new String[]{account, id, drainer})) {
                if (!cursor.moveToFirst()) return result;
                batch = readParts(database, cursor.getLong(0), "checklist-batch", cursor.getInt(1));
            }
            String claim = "UPDATE outgoing SET status='sending', drainer=?, attempts=attempts+1 "
                    + "WHERE account=? AND id=? AND status='pending' AND retry_at<=? "
                    + "AND NOT EXISTS (SELECT 1 FROM outgoing earlier WHERE earlier.account=outgoing.account "
                    + "AND earlier.target=outgoing.target AND earlier.sequence<outgoing.sequence AND earlier.status<>'confirmed')";
            try (var update = database.compileStatement(claim)) {
                for (var hint : batch.getAsJsonArray("ids")) {
                    String sibling = hint.getAsString();
                    if (id.equals(sibling)) continue;
                    update.bindString(1, drainer);
                    update.bindString(2, account);
                    update.bindString(3, sibling);
                    update.bindLong(4, now);
                    if (update.executeUpdateDelete() == 1) result.add(find(database, account, sibling));
                }
            }
            return result;
        });
    }

    String createdNote(String account,String id)throws Exception{
        try(var cursor=getReadableDatabase().rawQuery("SELECT p.bytes FROM outgoing q JOIN outgoing_part p USING(sequence) WHERE q.account=? AND q.id=? AND p.kind='created-note' AND p.offset=0",new String[]{account,id})){
            return cursor.moveToFirst()?new String(cursor.getBlob(0),StandardCharsets.US_ASCII):null;
        }
    }

    void saveCreatedNote(String account,String id,String drainer,String fileId)throws Exception{
        if(!fileId.matches("[1-9][0-9]{0,15}"))throw invalidEntry();
        transaction(database->{
            try(var claim=database.rawQuery("SELECT sequence FROM outgoing WHERE account=? AND id=? AND drainer=? AND status='sending'",new String[]{account,id,drainer})){
                if(!claim.moveToFirst())throw staleClaim();
                String saved=createdNote(account,id);
                if(saved==null)writeParts(database,claim.getLong(0),"created-note",fileId.getBytes(StandardCharsets.US_ASCII));
                else if(!fileId.equals(saved))throw invalidEntry();
            }
            return null;
        });
    }

    JsonObject checklistStage(String account, String id, String drainer) throws Exception {
        try (Cursor cursor = getReadableDatabase().rawQuery("SELECT p.bytes FROM outgoing q JOIN outgoing_part p USING(sequence) WHERE q.account=? AND q.id=? AND q.drainer=? AND q.status='sending' AND p.kind='checklist' AND p.offset=0", new String[]{account,id,drainer})) {
            return cursor.moveToFirst() ? JsonParser.parseString(new String(cursor.getBlob(0), StandardCharsets.UTF_8)).getAsJsonObject() : null;
        }
    }

    void saveChecklistStage(String account, String id, String drainer, JsonObject stage) throws Exception {
        String generation=field(stage,"generation"), phase=field(stage,"phase");
        var phases = java.util.List.of("reserved", "created", "publishing");
        if (!generation.matches("data-[a-f0-9-]{36}") || !phases.contains(phase)) throw invalidEntry();
        if ("publishing".equals(phase)) {
            String graphVersion = field(stage, "graphVersion");
            if (stage.size()!=3 || graphVersion.length()>2048 || !graphVersion.matches("\"[^\"\r\n]+\"")) throw invalidEntry();
        } else if (stage.size()!=2) throw invalidEntry();
        transaction(database -> {
            long sequence;
            try (Cursor cursor=database.rawQuery("SELECT sequence FROM outgoing WHERE account=? AND id=? AND drainer=? AND status='sending'",new String[]{account,id,drainer})) {
                if (!cursor.moveToFirst()) throw staleClaim();
                sequence=cursor.getLong(0);
            }
            var previous=checklistStage(account,id,drainer);
            if (previous == null) {
                if (!"reserved".equals(phase)) throw invalidEntry();
            } else {
                String before = field(previous, "phase");
                if (!generation.equals(field(previous,"generation")) || phases.indexOf(phase)<phases.indexOf(before)
                        || "publishing".equals(before) && !previous.equals(stage)) throw invalidEntry();
            }
            database.delete("outgoing_part","sequence=? AND kind='checklist'",new String[]{Long.toString(sequence)});
            writeParts(database,sequence,"checklist",checkedPayload(stage));
            return null;
        });
    }

    JsonArray list(String account) throws Exception {
        return queue(account, null).entries();
    }

    record QueueRead(String revision, JsonArray entries) {}

    QueueRead widgetEdits(String account) throws Exception {
        var saved=queue(account,null);
        JsonArray rows=new JsonArray();
        for(var element:saved.entries()){
            var row=element.getAsJsonObject();
            var entry=row.getAsJsonObject("entry");
            var projected=new JsonObject();var display=new JsonObject();
            for(String field:java.util.List.of("id","accountKey"))display.add(field,entry.get(field));
            if(deleting(entry))display.add("operation",entry.get("operation"));
            var optimistic=entry.getAsJsonObject("optimistic").deepCopy();
            if(optimistic.has("body")){
                var content=optimistic.remove("body");
                if(content.isJsonPrimitive() && content.getAsJsonPrimitive().isString()){
                    String text=content.getAsString();
                    optimistic.addProperty("noteExcerpt",NativeWidgetPresentation.boundedNoteText(text,512));
                    optimistic.addProperty("noteExcerptFormat","markdown");
                }
            }
            display.add("optimistic",optimistic);
            for(String field:java.util.List.of("collection","record")){
                if(!entry.has(field))continue;
                var original=entry.getAsJsonObject(field);
                var target=new JsonObject();
                for(String property:java.util.List.of("id","source","collectionId"))
                    if(original.has(property))target.add(property,original.get(property));
                if(original.has("identity")){
                    var identity=new JsonObject();
                    identity.add("key",original.getAsJsonObject("identity").get("key"));
                    target.add("identity",identity);
                }
                display.add(field,target);
            }
            projected.add("entry",display);
            String status=row.get("status").getAsString();
            if("confirmed".equals(status) && row.has("outcome")){
                var receipt=row.getAsJsonObject("outcome").getAsJsonObject("record");
                if(receipt!=null){
                    var target=new JsonObject();for(String field:java.util.List.of("id","source","fileId","collectionId"))
                        if(receipt.has(field))target.add(field,receipt.get(field));
                    projected.add("confirmedRecord",target);
                }
                status="pending";
            }
            projected.addProperty("status",status);rows.add(projected);
        }
        return new QueueRead(saved.revision(),rows);
    }

    boolean currentWidgetEdits(String account,String revision)throws Exception{
        return revision.equals(widgetEditRevision(account));
    }

    String widgetEditRevision(String account) throws Exception {
        requireAccount(account);
        return queueRevision(getReadableDatabase(),account);
    }

    QueueRead queue(String account, String knownRevision) throws Exception {
        requireAccount(account);
        return transaction(database -> {
            String revision = queueRevision(database, account);
            if (revision.equals(knownRevision)) return new QueueRead(revision, null);
            JsonArray entries = new JsonArray();
            // Pending edits stay visible. Return confirmed receipts in bounded batches;
            // acknowledgement removes each adopted receipt before the next list.
            // Both the Activity and native widgets must overlay later edits
            // last, even if an earlier receipt is waiting for adoption.
            String order = "sequence";
            int receiptBytes = 0;
            try (Cursor cursor = database.query("outgoing", ROW, "account=?", new String[]{account}, null, null, order)) {
                while (cursor.moveToNext()) {
                    int size = cursor.getInt(4) + cursor.getInt(5);
                    if ("confirmed".equals(cursor.getString(1))) {
                        if (receiptBytes + size > MAX_LIST_BYTES) {
                            // Never expose a row just because its deletion
                            // receipt falls outside this adoption batch.
                            receiptBytes = MAX_LIST_BYTES;
                            if (isDeletion(database,cursor.getLong(0))) {
                                var tombstone = row(database,cursor);
                                tombstone.remove("outcome");
                                tombstone.addProperty("status","pending");
                                entries.add(tombstone);
                            }
                            continue;
                        }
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

    boolean needsChecklistReconciliation(String account) throws Exception {
        requireAccount(account);
        String sql = "SELECT p.bytes FROM outgoing q JOIN outgoing_part p USING(sequence) "
                + "WHERE q.account=? AND q.status IN ('pending','sending') AND q.outcome_bytes BETWEEN 1 AND 200 "
                + "AND p.kind='outcome' AND p.offset=0";
        try (var cursor = getReadableDatabase().rawQuery(sql, new String[]{account})) {
            while (cursor.moveToNext()) {
                var saved = JsonParser.parseString(new String(cursor.getBlob(0), StandardCharsets.UTF_8)).getAsJsonObject();
                if (saved.has("code") && "PLANNER_RECONCILE".equals(saved.get("code").getAsString())) return true;
            }
            return false;
        }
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
            var claim = find(database, account, id);
            attachPredecessor(database,claim);
            return claim;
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
            if ("review".equals(values.getAsString("status"))) {
                long deletion = laterDeletion(database,account,sequence);
                if (deletion>0) reviewDeletion(database,deletion);
            } else if ("confirmed".equals(values.getAsString("status"))) {
                // Only the immediate predecessor can grant a new revision.
                try (Cursor cursor = database.rawQuery("SELECT sequence,entry_bytes FROM outgoing WHERE account=? AND target=(SELECT target FROM outgoing WHERE sequence=?) AND sequence>? ORDER BY sequence LIMIT 1",
                        new String[]{account,Long.toString(sequence),Long.toString(sequence)})) {
                    if (cursor.moveToFirst()) {
                        long next = cursor.getLong(0);
                        var input = readParts(database,next,"entry",cursor.getInt(1)).getAsJsonObject("input");
                        if (input!=null && input.has("predecessorId") && id.equals(field(input,"predecessorId"))) savePredecessor(database,sequence,next);
                    }
                }
            }
            return null;
        });
    }

    boolean retry(String account, String id) throws Exception {
        requireAccount(account);
        validId(id);
        return getWritableDatabase().update("outgoing", scheduled(), "account=? AND id=? AND status IN ('pending','review') " +
                "AND NOT EXISTS (SELECT 1 FROM outgoing earlier WHERE earlier.account=outgoing.account AND earlier.target=outgoing.target " +
                "AND earlier.sequence<outgoing.sequence AND earlier.status='review')",new String[]{account,id})==1;
    }

    boolean discard(String account, String id) throws Exception {
        requireAccount(account);
        validId(id);
        return transaction(database -> {
            var row = find(database,account,id);
            if (row==null || !java.util.Set.of("pending","review").contains(field(row,"status"))) return false;
            long sequence = row.get("sequence").getAsLong();
            if ("pending".equals(field(row,"status")) && row.get("mayHaveSent").getAsBoolean() && isDeletion(database,sequence))
                throw failure("CONFLICT","This delete may already have reached Nextcloud. Verify it before discarding.");
            if (laterDeletion(database,account,sequence)>0)
                throw failure("CONFLICT","Review or discard the dependent deletion first.");
            return database.delete("outgoing", "account=? AND id=? AND status IN ('pending','review')", new String[]{account, id}) == 1;
        });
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
        result.addProperty("sequence",sequence);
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

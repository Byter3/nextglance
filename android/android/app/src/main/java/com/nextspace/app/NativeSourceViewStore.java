package com.nextspace.app;

import android.content.ContentValues;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.google.gson.JsonPrimitive;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/** Account-private materialized source view. Reads never open the DAV archive. */
final class NativeSourceViewStore {
    private static final int PAGE_BYTES = 768 * 1024;
    private static final int PAGE_ROWS = 256;
    private static final int MAX_HEADER = PAGE_BYTES;
    private static final int MAX_POSITION = 200_000;
    private static final Set<String> SOURCES = Set.of("tasks", "calendar", "deck", "notes", "collectives");
    private final NativeSyncDatabase database;
    private final String account;
    private final NativeCacheFile.Guard guard;

    NativeSourceViewStore(NativeSyncDatabase database, String account, NativeCacheFile.Guard guard) {
        this.database = database;
        this.account = account;
        this.guard = guard;
    }

    static void createSchema(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE source_view (account TEXT PRIMARY KEY, revision TEXT NOT NULL, stamp TEXT NOT NULL, header TEXT NOT NULL)");
        db.execSQL("CREATE TABLE source_view_row (account TEXT NOT NULL REFERENCES source_view(account) ON DELETE CASCADE, id TEXT NOT NULL, source TEXT NOT NULL, position INTEGER NOT NULL, starts INTEGER, ends INTEGER, body TEXT NOT NULL, PRIMARY KEY(account,id))");
        db.execSQL("CREATE INDEX source_view_dates ON source_view_row(account,source,ends,starts)");
        db.execSQL("CREATE INDEX source_view_order ON source_view_row(account,position,id)");
        db.execSQL("CREATE TABLE source_view_stage (account TEXT PRIMARY KEY, token TEXT NOT NULL, previous TEXT, stamp TEXT NOT NULL, header TEXT NOT NULL)");
        db.execSQL("CREATE TABLE source_view_patch (account TEXT NOT NULL REFERENCES source_view_stage(account) ON DELETE CASCADE, id TEXT NOT NULL, source TEXT, position INTEGER, starts INTEGER, ends INTEGER, body TEXT, PRIMARY KEY(account,id))");
        addRowKeys(db);
    }

    static void addRowKeys(SQLiteDatabase db) {
        for (String table : List.of("source_view_row","source_view_patch")) {
            db.execSQL("ALTER TABLE " + table + " ADD COLUMN collection TEXT");
            db.execSQL("ALTER TABLE " + table + " ADD COLUMN digest TEXT");
            db.execSQL("ALTER TABLE " + table + " ADD COLUMN detail TEXT");
        }
        db.execSQL("CREATE INDEX source_view_scope ON source_view_row(account,collection,position)");
    }

    JsonObject execute(String operation, JsonObject input) throws Exception {
        guard.check();
        if(operation.startsWith("archive"))
            return mutate(db -> new NativeSourceArchiveStore(db,account,guard).execute(operation,input));
        return switch (operation) {
            case "header" -> header(input);
            case "rows" -> rows(input);
            case "manifest" -> manifest(input);
            case "detail" -> detail(input);
            case "readHeaderPart" -> readHeaderPart(input);
            case "putHeaderPart" -> mutate(db -> putHeaderPart(db,input));
            case "begin" -> mutate(db -> begin(db, input));
            case "append" -> mutate(db -> append(db, input));
            case "commit" -> mutate(db -> commit(db, input));
            case "updateHeader" -> mutate(db -> updateHeader(db, input));
            case "patchRows" -> mutate(db -> patchRows(db,input));
            case "clear" -> mutate(db -> {
                db.delete("source_view_stage", "account=?", new String[]{account});
                db.delete("source_view", "account=?", new String[]{account});
                parts(db).prune(Set.of(),null);
                return new JsonObject();
            });
            default -> throw invalid();
        };
    }

    record Header(String revision, String stamp, String body) {}
    private record Stage(String token, String previous, String stamp, String header) {}
    private interface Write { JsonObject run(SQLiteDatabase db) throws Exception; }

    private NativeIndexHeaderParts parts(SQLiteDatabase db) {
        return new NativeIndexHeaderParts(db,account,guard);
    }

    private static Map<String,Integer> references(Header current) throws Exception {
        return current==null ? Map.of() : NativeIndexHeaderParts.references(JsonParser.parseString(current.body()).getAsJsonObject());
    }

    private JsonObject putHeaderPart(SQLiteDatabase db, JsonObject input) throws Exception {
        Header current = readHeader(db,true);
        String revision = input.has("revision") ? text(input,"revision",80) : null;
        if (!text(input,"stamp",64).equals(legacyStamp(db))
                || !java.util.Objects.equals(revision,current==null ? null : current.revision())) throw changed();
        parts(db).put(input,references(current));
        return new JsonObject();
    }

    private JsonObject readHeaderPart(JsonObject input) throws Exception {
        String revision = text(input,"revision",80);
        SQLiteDatabase db = database.getReadableDatabase();
        Header current = readHeader(db,true);
        if (current==null || !revision.equals(current.revision())) throw changed();
        JsonObject result = parts(db).read(input,references(current));
        Header after = readHeader(db,false);
        if (after==null || !revision.equals(after.revision())) throw changed();
        guard.check();
        return result;
    }

    private JsonObject mutate(Write work) throws Exception {
        SQLiteDatabase db = database.getWritableDatabase();
        db.beginTransactionNonExclusive();
        try {
            guard.check();
            JsonObject result = work.run(db);
            guard.check();
            db.setTransactionSuccessful();
            return result;
        } finally { db.endTransaction(); }
    }

    private String legacyStamp(SQLiteDatabase db) throws Exception {
        String key = NativeLoginFlow.digest("launch\0" + account);
        String[] paths = {"cache/" + key + ".0.json", "cache/" + key + ".1.json"};
        StringBuilder stamp = new StringBuilder();
        try (Cursor cursor = db.rawQuery("SELECT path,revision FROM cache_slot WHERE path IN (?,?) ORDER BY path", paths)) {
            while (cursor.moveToNext()) stamp.append(cursor.getString(0)).append(':').append(cursor.getString(1)).append(';');
        }
        return NativeLoginFlow.digest(stamp.toString());
    }

    Header readHeader(SQLiteDatabase db, boolean includeBody) throws Exception {
        String[] columns = includeBody ? new String[]{"revision","stamp","header"} : new String[]{"revision","stamp"};
        try (Cursor cursor = db.query("source_view",columns,"account=?",new String[]{account},null,null,null)) {
            if (!cursor.moveToFirst()) return null;
            String stamp = cursor.getString(1);
            return stamp.equals(legacyStamp(db)) ? new Header(cursor.getString(0),stamp,includeBody ? cursor.getString(2) : null) : null;
        }
    }

    private JsonObject header(JsonObject input) throws Exception {
        SQLiteDatabase db = database.getReadableDatabase();
        String stamp = legacyStamp(db);
        String cachedRevision = input.has("ifRevision") ? text(input,"ifRevision",80) : null;
        Header header = readHeader(db, cachedRevision == null);
        if (cachedRevision != null && header != null && !cachedRevision.equals(header.revision())) header = readHeader(db,true);
        guard.check();
        JsonObject result = new JsonObject();
        result.addProperty("stamp",stamp);
        if (header != null && stamp.equals(header.stamp())) {
            result.addProperty("revision", header.revision());
            if (header.body() != null) result.add("header", JsonParser.parseString(header.body()));
        }
        return result;
    }

    record RowQuery(String sql, String[] arguments, boolean bounded) {}
    private static final long DAY = 86_400_000L;
    private static final int EDGE_RETRIES = 4;

    record PrefetchWindow(long from,long to,int direction) {
        static PrefetchWindow fromRequest(JsonObject input) throws Exception {
            if (!input.has("edgeDirection")) return null;
            int direction=(int)number(input,"edgeDirection",-1,1);
            if (direction==0 || !input.has("maxRows") || !input.has("maxBytes") || number(input,"after",-1,MAX_POSITION)!=-1)
                throw invalid();
            long from=number(input,"from",-8_640_000_000_000_000L,8_640_000_000_000_000L)+DAY;
            long to=number(input,"to",-8_640_000_000_000_000L,8_640_000_000_000_000L)-DAY;
            if (to<=from) throw invalid();
            return new PrefetchWindow(from,to,direction);
        }

        PrefetchWindow narrower(int retry) {
            long span=to-from;
            if (span<=DAY || retry>EDGE_RETRIES) return null;
            long retained=retry==EDGE_RETRIES ? DAY : Math.max(DAY,span/2);
            return direction>0 ? new PrefetchWindow(from,from+retained,direction) : new PrefetchWindow(to-retained,to,direction);
        }
    }

    static RowQuery rowQuery(String account,JsonObject input) throws Exception {
        long from = number(input,"from",-8_640_000_000_000_000L,8_640_000_000_000_000L);
        long to = number(input,"to",from + 1,8_640_000_000_000_000L);
        long after = number(input,"after",-1,MAX_POSITION);
        boolean includeWork = input.has("includeWork") && input.get("includeWork").getAsBoolean();
        boolean bounded = input.has("maxRows") || input.has("maxBytes");
        // Branch the query so Calendar rows can use the overlap index and
        // unrelated source bodies never cross the bridge while reading dates.
        String match = "account=? AND source='calendar' AND starts<? AND ends>? AND position>?";
        String payload = bounded ? "rowid AS locator" : "body";
        String columns = "SELECT position," + payload + ",id,collection,source FROM source_view_row ";
        boolean allDates=from==-8_640_000_000_000_000L && to==8_640_000_000_000_000L;
        String select = columns + (allDates?"INDEXED BY source_view_order":"INDEXED BY source_view_dates") + " WHERE " + match;
        List<String> args = new ArrayList<>(List.of(account,Long.toString(to),Long.toString(from),Long.toString(after)));
        boolean includeResources = input.has("includeResources") && input.get("includeResources").getAsBoolean();
        if (input.has("notesOnly") && input.get("notesOnly").getAsBoolean()) {
            select = columns + "WHERE account=? AND source='notes' AND position>?";
            args = new ArrayList<>(List.of(account,Long.toString(after)));
        } else if (includeWork) {
            String work = includeResources ? "source<>'calendar'" :
                    input.has("includeNotes") && input.get("includeNotes").getAsBoolean() ? "source IN ('tasks','deck','notes')" : "source IN ('tasks','deck')";
            select += " UNION ALL " + columns + "WHERE account=? AND " + work + " AND position>?";
            args.add(account); args.add(Long.toString(after));
            if(input.has("visibleWork") && input.get("visibleWork").getAsBoolean()){
                select+=" AND ((starts<? AND ends>?)";
                args.add(Long.toString(to));args.add(Long.toString(from));
                select+=inClause("id",input.getAsJsonArray("workIds"),args)+")";
            }
        }
        if (input.has("collectionIds") && !input.get("collectionIds").isJsonNull()) {
            JsonArray collections = input.getAsJsonArray("collectionIds");
            JsonArray ids = input.has("recordIds") ? input.getAsJsonArray("recordIds") : new JsonArray();
            // Older Android releases limit bound variables to 999. Broad
            // scopes use the portable candidate predicate on the same page.
            if (collections.size()+ids.size()+args.size()<=980) {
                String filter = "collection IS NULL"; // old rows are backfilled on their next normal publication
                filter += inClause("collection",collections,args);
                filter += inClause("id",ids,args);
                if (includeResources && input.has("linkedNotes") && input.get("linkedNotes").getAsBoolean()) filter += " OR source='notes'";
                select = "SELECT position," + (bounded ? "locator" : "body") + " FROM (" + select + ") WHERE " + filter;
            }
        }
        if (bounded) {
            long maxRows = input.has("maxRows") ? number(input,"maxRows",0,128) : 128;
            long maxBytes = input.has("maxBytes") ? number(input,"maxBytes",0,196608) : 196608;
            // Count at most one extra locator. SQLite's lazy CASE skips even body-length
            // reads when the row cap fails. All checks and lookups see one snapshot.
            select = "WITH candidates AS (" + select + " LIMIT " + (maxRows + 1) + "),"
                    + " budget AS (SELECT count(*) AS n,CASE WHEN count(*)<=" + maxRows
                    + " THEN COALESCE((SELECT SUM(length(CAST(body AS BLOB))) FROM source_view_row"
                    + " WHERE rowid IN (SELECT locator FROM candidates)),0) ELSE 0 END AS bytes FROM candidates)"
                    + " SELECT r.position AS position,r.body AS body,b.bytes AS bytes FROM budget b CROSS JOIN source_view_row r"
                    + " WHERE b.n<=" + maxRows + " AND b.bytes<=" + maxBytes + " AND r.rowid IN (SELECT locator FROM candidates)"
                    + " UNION ALL SELECT -1,NULL,0 FROM budget WHERE n>" + maxRows + " OR bytes>" + maxBytes + " ORDER BY position";
        } else {
            select += " ORDER BY position LIMIT " + (PAGE_ROWS + 1);
        }
        return new RowQuery(select,args.toArray(new String[0]),bounded);
    }

    private JsonObject rows(JsonObject input) throws Exception {
        String revision = text(input,"revision",80);
        SQLiteDatabase db = database.getReadableDatabase();
        Header header = readHeader(db,false);
        if (header == null || !header.revision().equals(revision)) throw changed();
        PrefetchWindow edge=PrefetchWindow.fromRequest(input);
        JsonObject result=readPage(db,input);
        if (edge!=null && result.has("overBudget")) {
            JsonObject narrowed=input.deepCopy();
            for (int retry=1;result.has("overBudget");retry++) {
                edge=edge.narrower(retry);
                if (edge==null) break;
                guard.check();
                narrowed.addProperty("from",edge.from()-DAY);
                narrowed.addProperty("to",edge.to()+DAY);
                result=readPage(db,narrowed);
                if (!result.has("overBudget")) {
                    result.addProperty("coveredFrom",edge.from());
                    result.addProperty("coveredTo",edge.to());
                }
            }
        }
        header=readHeader(db,false);
        if (header==null || !header.revision().equals(revision)) throw changed();
        guard.check();
        return result;
    }

    private JsonObject readPage(SQLiteDatabase db,JsonObject input) throws Exception {
        RowQuery query=rowQuery(account,input);
        JsonArray values = new JsonArray();
        long last = -1;
        int bytes = 0;
        boolean more = false;
        boolean overBudget = false;
        try (Cursor cursor = db.rawQuery(query.sql(),query.arguments())) {
            while (cursor.moveToNext()) {
                guard.check();
                if (query.bounded()) {
                    if (cursor.isNull(1)) {overBudget = true; break;}
                    bytes = cursor.getInt(2);
                    values.add(JsonParser.parseString(cursor.getString(1)));
                    continue;
                }
                String body = cursor.getString(1);
                int size = size(body);
                if (values.size() >= PAGE_ROWS || values.size() > 0 && bytes + size > PAGE_BYTES) {more = true; break;}
                values.add(JsonParser.parseString(body));
                bytes += size;
                last = cursor.getLong(0);
            }
        }
        JsonObject result = new JsonObject();
        result.add("records", values);
        if (overBudget) result.addProperty("overBudget", true);
        else if (query.bounded() || input.has("reportBytes") && new JsonPrimitive(true).equals(input.get("reportBytes")))
            result.addProperty("bytes", bytes);
        if (more) result.addProperty("after", last);
        return result;
    }

    private static String inClause(String column,JsonArray values,List<String> arguments) throws Exception {
        if (values.size()==0) return "";
        for (JsonElement element : values) {
            if (!element.isJsonPrimitive() || !element.getAsJsonPrimitive().isString()) throw invalid();
            String value = element.getAsString();
            if (value.length()>2048 || value.indexOf('\0')>=0) throw invalid();
            arguments.add(value);
        }
        return " OR " + column + " IN (" + String.join(",",Collections.nCopies(values.size(),"?")) + ")";
    }

    private JsonObject manifest(JsonObject input) throws Exception {
        String revision=text(input,"revision",80);
        long after=number(input,"after",-1,MAX_POSITION);
        SQLiteDatabase db=database.getReadableDatabase();
        Header before=readHeader(db,false);
        if (before==null || !before.revision().equals(revision)) throw changed();
        JsonArray entries=new JsonArray();
        try (Cursor cursor=db.rawQuery("SELECT id,position,digest FROM source_view_row WHERE account=? AND position>? ORDER BY position LIMIT "+(PAGE_ROWS+1),
                new String[]{account,Long.toString(after)})) {
            while (entries.size()<PAGE_ROWS && cursor.moveToNext()) {
                JsonArray entry=new JsonArray();
                entry.add(cursor.getString(0)); entry.add(cursor.getLong(1)); entry.add(cursor.getString(2));
                entries.add(entry);
            }
            Header current=readHeader(db,false);
            if (current==null || !current.revision().equals(revision)) throw changed();
            guard.check();
            JsonObject result=new JsonObject();
            result.add("entries",entries); result.addProperty("more",cursor.moveToNext());
            return result;
        }
    }

    private JsonObject detail(JsonObject input) throws Exception {
        String id=text(input,"id",2048), revision=text(input,"revision",80);
        SQLiteDatabase db=database.getReadableDatabase();
        JsonObject result=new JsonObject();
        try (Cursor cursor=db.rawQuery("SELECT r.detail FROM source_view_row r JOIN source_view v ON r.account=v.account WHERE r.account=? AND r.id=? AND v.revision=? AND v.stamp=?",
                new String[]{account,id,revision,legacyStamp(db)})) {
            if (cursor.moveToFirst() && !cursor.isNull(0)) result.add("record",JsonParser.parseString(cursor.getString(0)));
        }
        Header current=readHeader(db,false);
        if (current==null || !current.revision().equals(revision)) throw changed();
        guard.check();
        return result;
    }

    private String headerBody(SQLiteDatabase db, JsonObject input, Header current) throws Exception {
        JsonElement header = input.get("header");
        if (header == null || !header.isJsonObject() || !account.equals(text(header.getAsJsonObject(),"accountKey",64))) throw invalid();
        String body = header.toString();
        if (size(body) > MAX_HEADER) throw invalid();
        parts(db).verify(header.getAsJsonObject(),references(current));
        return body;
    }

    private JsonObject updateHeader(SQLiteDatabase db, JsonObject input) throws Exception {
        Header old = readHeader(db,true);
        if (old == null || !old.revision().equals(text(input,"revision",80)) || !old.stamp().equals(text(input,"stamp",64))) throw changed();
        String revision = UUID.randomUUID().toString();
        ContentValues update = new ContentValues();
        update.put("revision",revision);
        update.put("header",headerBody(db,input,old));
        db.update("source_view",update,"account=?",new String[]{account});
        // Advancing the revision also invalidates any partially staged row generation.
        db.delete("source_view_stage","account=?",new String[]{account});
        parts(db).prune(NativeIndexHeaderParts.references(input.getAsJsonObject("header")).keySet(),null);
        JsonObject result = new JsonObject();
        result.addProperty("revision",revision);
        return result;
    }

    private JsonObject begin(SQLiteDatabase db, JsonObject input) throws Exception {
        String stamp = legacyStamp(db);
        if (!stamp.equals(text(input,"stamp",64))) throw changed();
        String previous = input.has("revision") ? text(input,"revision",80) : null;
        Header before = readHeader(db,true);
        if (previous == null ? before!=null : before==null || !before.revision().equals(previous)) throw changed();
        String body = headerBody(db,input,before);
        String token = UUID.randomUUID().toString();
        db.delete("source_view_stage","account=?",new String[]{account});
        ContentValues stage = new ContentValues();
        stage.put("account",account);
        stage.put("token",token);
        stage.put("previous",previous);
        stage.put("stamp",stamp);
        stage.put("header",body);
        db.insertOrThrow("source_view_stage",null,stage);
        JsonObject result = new JsonObject();
        result.addProperty("token",token);
        return result;
    }

    private Stage stage(SQLiteDatabase db, JsonObject input) throws Exception {
        String token = text(input,"token",80);
        try (Cursor cursor = db.query("source_view_stage",new String[]{"token","previous","stamp","header"},"account=? AND token=?",new String[]{account,token},null,null,null)) {
            if (!cursor.moveToFirst()) throw changed();
            return new Stage(cursor.getString(0),cursor.getString(1),cursor.getString(2),cursor.getString(3));
        }
    }

    private JsonObject append(SQLiteDatabase db, JsonObject input) throws Exception {
        stage(db,input);
        for (JsonElement item : changes(input)) {
            guard.check();
            JsonObject change = item.getAsJsonObject();
            String id = text(change,"id",2048);
            ContentValues values = row(change,id);
            if (change.has("record")) values.put("position",number(change,"position",0,MAX_POSITION));
            db.insertWithOnConflict("source_view_patch",null,values,SQLiteDatabase.CONFLICT_REPLACE);
        }
        return new JsonObject();
    }

    private static JsonArray changes(JsonObject input) throws Exception {
        JsonElement rows = input.get("changes");
        if (rows == null || !rows.isJsonArray() || rows.getAsJsonArray().size() > PAGE_ROWS || size(rows.toString()) > 2 * PAGE_BYTES) throw invalid();
        JsonArray values = rows.getAsJsonArray();
        for(JsonElement value : values) if(!value.isJsonObject()) throw invalid();
        return values;
    }

    private ContentValues row(JsonObject change,String id) throws Exception {
        ContentValues values = new ContentValues();
        values.put("account",account);
        values.put("id",id);
        if (change.has("record")) {
            JsonObject record = change.getAsJsonObject("record");
            String source = text(record,"source",24);
            if (!id.equals(text(record,"id",2048)) || !SOURCES.contains(source)) throw invalid();
            String body = record.toString();
            if (size(body) > PAGE_BYTES) throw invalid();
            values.put("source",source);
            values.put("collection",record.has("collectionId") && !record.get("collectionId").isJsonNull() ? text(record,"collectionId",2048) : "");
            values.put("digest",text(change,"digest",64));
            if (change.has("detail")) {
                JsonObject detail=change.getAsJsonObject("detail");
                if (!Set.of("tasks","deck","calendar","notes").contains(source) || !id.equals(text(detail,"id",2048)) || !source.equals(text(detail,"source",24))) throw invalid();
                String details=detail.toString();
                if (size(details)>PAGE_BYTES) throw invalid();
                values.put("detail",details);
            }
            values.put("body",body);
            if (List.of("calendar","tasks","deck").contains(source) && change.has("starts") && change.has("ends")) {
                long starts = number(change,"starts",-8_640_000_000_000_000L,8_640_000_000_000_000L);
                values.put("starts",starts);
                values.put("ends",number(change,"ends",starts + 1,8_640_000_000_000_000L));
            }
        }
        return values;
    }

    private JsonObject patchRows(SQLiteDatabase db,JsonObject input) throws Exception {
        Header old = readHeader(db,true);
        JsonObject reply = new JsonObject();
        if (old == null) return reply;
        if(input.has("revision") && !old.revision().equals(text(input,"revision",80)))throw changed();
        long next;
        try (Cursor cursor = db.rawQuery("SELECT COALESCE(MAX(position),-1)+1 FROM source_view_row WHERE account=?",new String[]{account})) {
            if (!cursor.moveToFirst()) throw changed();
            next = cursor.getLong(0);
        }
        for (JsonElement item : changes(input)) {
            guard.check();
            JsonObject change = item.getAsJsonObject();
            String id = text(change,"id",2048);
            String[] rowKey = {account,id};
            if (!change.has("record")) {db.delete("source_view_row","account=? AND id=?",rowKey);continue;}
            long position;
            try (Cursor cursor = db.query("source_view_row",new String[]{"position"},"account=? AND id=?",rowKey,null,null,null)) {
                position = cursor.moveToFirst() ? cursor.getLong(0) : next++;
            }
            if (position > MAX_POSITION) throw invalid();
            ContentValues values = row(change,id);
            values.put("position",position);
            db.insertWithOnConflict("source_view_row",null,values,SQLiteDatabase.CONFLICT_REPLACE);
        }
        String revision = UUID.randomUUID().toString();
        ContentValues header = new ContentValues();
        header.put("revision",revision);
        JsonObject projection=JsonParser.parseString(old.body()).getAsJsonObject();
        projection.remove("rowDigest");
        projection.remove("sourceRevision");
        header.put("header",projection.toString());
        db.update("source_view",header,"account=?",new String[]{account});
        reply.addProperty("revision",revision);
        return reply;
    }

    private JsonObject commit(SQLiteDatabase db, JsonObject input) throws Exception {
        Stage stage = stage(db,input);
        Header old = readHeader(db,false);
        if (!stage.stamp().equals(legacyStamp(db)) || (stage.previous()==null ? old!=null : old==null || !stage.previous().equals(old.revision()))) throw changed();
        if (stage.previous() == null) db.delete("source_view","account=?",new String[]{account});
        ContentValues header = new ContentValues();
        header.put("revision",stage.token());
        header.put("stamp",stage.stamp());
        header.put("header",stage.header());
        if (db.update("source_view",header,"account=?",new String[]{account}) == 0) {
            header.put("account",account);
            db.insertOrThrow("source_view",null,header);
        }
        db.execSQL("DELETE FROM source_view_row WHERE account=? AND id IN (SELECT id FROM source_view_patch WHERE account=? AND body IS NULL)",new Object[]{account,account});
        db.execSQL("INSERT OR REPLACE INTO source_view_row(account,id,source,position,starts,ends,body,collection,digest,detail) SELECT account,id,source,position,starts,ends,body,collection,digest,detail FROM source_view_patch WHERE account=? AND body IS NOT NULL",new Object[]{account});
        db.delete("source_view_stage","account=?",new String[]{account});
        JsonObject result = new JsonObject();
        parts(db).prune(NativeIndexHeaderParts.references(JsonParser.parseString(stage.header()).getAsJsonObject()).keySet(),null);
        result.addProperty("revision",stage.token());
        return result;
    }

    private static int size(String value) { return value.getBytes(StandardCharsets.UTF_8).length; }
    static long number(JsonObject value, String key, long min, long max) throws Exception {
        JsonElement raw = value.get(key);
        if (raw == null || !raw.isJsonPrimitive() || !raw.getAsJsonPrimitive().isNumber()) throw invalid();
        long number;
        try { number = raw.getAsBigDecimal().longValueExact(); }
        catch (ArithmeticException error) { throw invalid(); }
        if (number < min || number > max) throw invalid();
        return number;
    }
    static String text(JsonObject value, String key, int max) throws Exception {
        JsonElement raw = value.get(key);
        if (raw == null || raw == JsonNull.INSTANCE || !raw.isJsonPrimitive() || !raw.getAsJsonPrimitive().isString()) throw invalid();
        String result = raw.getAsString();
        if (result.isEmpty() || result.length() > max || result.indexOf('\0') >= 0) throw invalid();
        return result;
    }
    static NativeLoginFlow.Failure invalid() {return NativeSyncPolicy.failure("CACHE_FORMAT","The saved source view could not be accessed.");}
    private static NativeLoginFlow.Failure changed() {return NativeSyncPolicy.failure("CANCELLED","Saved sources changed while opening this view.");}
}

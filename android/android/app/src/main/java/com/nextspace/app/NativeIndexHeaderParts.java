package com.nextspace.app;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Immutable, content-addressed workspace and appearance fields of the saved index. */
final class NativeIndexHeaderParts {
    private static final Set<String> FIELDS = Set.of("workspace", "theme");
    private static final int MAX_BYTES = 50 * 1024 * 1024;
    private static final int MAX_PART_CHARS = 128000;
    private static final int MAX_PARTS = (MAX_BYTES + MAX_PART_CHARS - 2) / (MAX_PART_CHARS - 1);
    private static final String TABLE = "source_view_header_part";
    private final SQLiteDatabase db;
    private final String account;
    private final NativeCacheFile.Guard guard;

    NativeIndexHeaderParts(SQLiteDatabase db, String account, NativeCacheFile.Guard guard) {
        this.db = db;
        this.account = account;
        this.guard = guard;
    }

    static void createSchema(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE " + TABLE + " (account TEXT NOT NULL, digest TEXT NOT NULL, part INTEGER NOT NULL, field TEXT NOT NULL, count INTEGER NOT NULL, text TEXT NOT NULL, PRIMARY KEY(account,digest,part))");
    }

    static Map<String,Integer> references(JsonObject header) throws Exception {
        Map<String,Integer> refs = new LinkedHashMap<>();
        if (header == null || !header.has("headerParts")) return refs;
        JsonElement props = header.get("headerParts");
        if (!props.isJsonObject()) throw NativeSourceViewStore.invalid();
        for (var entry : props.getAsJsonObject().entrySet()) {
            if (!FIELDS.contains(entry.getKey()) || !entry.getValue().isJsonObject()) throw NativeSourceViewStore.invalid();
            if (header.has("state") && header.get("state").isJsonObject() && header.getAsJsonObject("state").has(entry.getKey()))
                throw NativeSourceViewStore.invalid();
            JsonObject descriptor = entry.getValue().getAsJsonObject();
            String digest = digest(descriptor);
            int count = (int)NativeSourceViewStore.number(descriptor, "parts", 1, MAX_PARTS);
            Integer previous = refs.put(digest, count);
            if (previous != null && previous != count) throw NativeSourceViewStore.invalid();
        }
        return refs;
    }

    private static String digest(JsonObject obj) throws Exception {
        String value = NativeSourceViewStore.text(obj, "digest", 64);
        if (!value.matches("[0-9a-f]{64}")) throw NativeSourceViewStore.invalid();
        return value;
    }

    static String fragment(JsonObject input) throws Exception {
        String text = NativeSourceViewStore.text(input, "text", MAX_PART_CHARS);
        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            if (Character.isHighSurrogate(ch)) {
                if (++i == text.length() || !Character.isLowSurrogate(text.charAt(i))) throw NativeSourceViewStore.invalid();
            } else if (Character.isLowSurrogate(ch)) throw NativeSourceViewStore.invalid();
        }
        return text;
    }

    private Map<String,Integer> staged() throws Exception {
        try (Cursor cursor = db.rawQuery("SELECT header FROM source_view_stage WHERE account=?", new String[]{account})) {
            return cursor.moveToFirst() ? references(JsonParser.parseString(cursor.getString(0)).getAsJsonObject()) : Map.of();
        }
    }

    void put(JsonObject input, Map<String,Integer> active) throws Exception {
        String field = NativeSourceViewStore.text(input,"field",16), digest = digest(input);
        if (!FIELDS.contains(field)) throw NativeSourceViewStore.invalid();
        int count = (int)NativeSourceViewStore.number(input,"count",1,MAX_PARTS);
        int part = (int)NativeSourceViewStore.number(input,"part",0,count - 1);
        String text = fragment(input);
        Map<String,Integer> staged = staged();
        Integer verified = active.containsKey(digest) ? active.get(digest) : staged.get(digest);
        if (verified != null) {
            if (count != verified) throw NativeSourceViewStore.invalid();
            return;
        }
        if (part == 0) {
            Set<String> keep = new HashSet<>(active.keySet());
            keep.addAll(staged.keySet());
            keep.add(digest);
            prune(keep,field);
        }
        db.execSQL("INSERT OR REPLACE INTO " + TABLE + "(account,digest,part,field,count,text) VALUES(?,?,?,?,?,?)",
                new Object[]{account,digest,part,field,count,text});
    }

    void verify(JsonObject header, Map<String,Integer> active) throws Exception {
        for (var ref : references(header).entrySet()) {
            String digest = ref.getKey();
            int count = ref.getValue();
            if (ref.getValue().equals(active.get(digest))) continue;
            MessageDigest hash = MessageDigest.getInstance("SHA-256");
            int next = 0, bytes = 0;
            try (Cursor c = db.rawQuery("SELECT part,count,CAST(text AS BLOB) FROM " + TABLE + " WHERE account=? AND digest=? ORDER BY part",new String[]{account,digest})) {
                while (c.moveToNext()) {
                    guard.check();
                    if (c.getInt(0) != next++ || c.getInt(1) != count || next > count) throw NativeSourceViewStore.invalid();
                    byte[] content = c.getBlob(2);
                    bytes += content.length;
                    if (bytes > MAX_BYTES) throw NativeSourceViewStore.invalid();
                    hash.update(content);
                }
            }
            if (next != count || !matches(hash.digest(),digest)) throw NativeSourceViewStore.invalid();
        }
    }

    static boolean matches(byte[] hash, String expected) {
        if (hash.length*2 != expected.length()) return false;
        for (int i=0; i<hash.length; i++) {
            if (Character.forDigit((hash[i] & 255) >>> 4,16) != expected.charAt(i*2)
                    || Character.forDigit(hash[i] & 15,16) != expected.charAt(i*2+1)) return false;
        }
        return true;
    }

    JsonObject read(JsonObject input, Map<String,Integer> active) throws Exception {
        String digest = digest(input);
        Integer count = active.get(digest);
        if (count == null) throw NativeSourceViewStore.invalid();
        int part = (int)NativeSourceViewStore.number(input,"part",0,count-1);
        try (Cursor c = db.rawQuery("SELECT text FROM " + TABLE + " WHERE account=? AND digest=? AND part=? AND count=?",
                new String[]{account,digest,Integer.toString(part),Integer.toString(count)})) {
            if (!c.moveToFirst()) throw NativeSourceViewStore.invalid();
            JsonObject result = new JsonObject();
            result.addProperty("text",c.getString(0));
            return result;
        }
    }

    void prune(Set<String> keep, String field) {
        List<String> args = new ArrayList<>(List.of(account));
        String where = "account=?";
        if (field != null) {where += " AND field=?";args.add(field);}
        if (!keep.isEmpty()) {
            where += " AND digest NOT IN (" + String.join(",",java.util.Collections.nCopies(keep.size(),"?")) + ")";
            args.addAll(keep);
        }
        db.delete(TABLE,where,args.toArray(new String[0]));
    }
}

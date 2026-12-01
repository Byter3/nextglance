package com.nextspace.app;

import android.content.ContentValues;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

/** Source slot bytes are concatenated JSON fragments. A new generation reuses unchanged
 * fragments of the last verified slot. Existing readers see an ordinary cache envelope. */
final class NativeSourceArchiveStore {
    private static final long LIMIT = 50L * 1024 * 1024;
    private static final int PART_LIMIT = 256 * 1024;

    static void createSchema(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE source_archive_body (id INTEGER PRIMARY KEY, account TEXT NOT NULL, bytes BLOB NOT NULL)");
        db.execSQL("CREATE INDEX source_archive_body_owner ON source_archive_body(account)");
        db.execSQL("CREATE TABLE source_archive_part (path TEXT NOT NULL, ordinal INTEGER NOT NULL, start INTEGER NOT NULL, size INTEGER NOT NULL, body INTEGER NOT NULL REFERENCES source_archive_body(id), PRIMARY KEY(path,ordinal))");
        db.execSQL("CREATE INDEX source_archive_offset ON source_archive_part(path,start)");
        db.execSQL("CREATE INDEX source_archive_reference ON source_archive_part(body)");
        db.execSQL("CREATE TABLE source_archive_stage (account TEXT PRIMARY KEY, token TEXT NOT NULL, target INTEGER NOT NULL, rev0 TEXT NOT NULL, rev1 TEXT NOT NULL, parts INTEGER NOT NULL, size INTEGER NOT NULL)");
    }

    private final String account;
    private final SQLiteDatabase db;
    private final NativeCacheFile.Guard guard;
    NativeSourceArchiveStore(SQLiteDatabase db,String account,NativeCacheFile.Guard guard) {
        this.db=db; this.account=account; this.guard=guard;
    }
    private String path(int slot) { return "cache/"+account+"."+slot+".json"; }
    private String stagePath() { return "stage/"+account; }
    private static Exception invalid() { return NativeSyncPolicy.failure("CACHE_FORMAT","Invalid source archive data."); }
    private static Exception changed() { return NativeSyncPolicy.failure("CANCELLED","The saved source generation changed."); }
    private String revision(int slot) {
        try(Cursor c=db.rawQuery("SELECT revision FROM cache_slot WHERE path=?",new String[]{path(slot)})) {
            return c.moveToFirst()?c.getString(0):"missing";
        }
    }
    private void fence(String rev0,String rev1) throws Exception {
        if(!rev0.equals(revision(0)) || !rev1.equals(revision(1))) throw changed();
    }
    private static String rev(JsonElement value) {return value.isJsonNull()?"missing":value.getAsString();}
    private record Stage(int target,String rev0,String rev1,int parts,long size) {}
    private Stage load(JsonObject input) throws Exception {
        String token=input.get("token").getAsString();
        try(Cursor c=db.rawQuery("SELECT target,rev0,rev1,parts,size FROM source_archive_stage WHERE account=? AND token=?",new String[]{account,token})) {
            if(!c.moveToFirst())throw changed();
            return new Stage(c.getInt(0),c.getString(1),c.getString(2),c.getInt(3),c.getLong(4));
        }
    }
    private void clearStage() {
        db.delete("source_archive_part","path=?",new String[]{stagePath()});
        db.delete("source_archive_stage","account=?",new String[]{account});
    }
    private static void collect(SQLiteDatabase db,String account) {
        db.execSQL("DELETE FROM source_archive_body WHERE account=? AND NOT EXISTS(SELECT 1 FROM source_archive_part WHERE body=source_archive_body.id)",new Object[]{account});
    }
    static void discardPath(SQLiteDatabase db,String path) {
        if(db.delete("source_archive_part","path=?",new String[]{path})>0)collect(db,path.substring(6,70));
    }
    static boolean hasParts(SQLiteDatabase db,String path) {
        try(Cursor c=db.rawQuery("SELECT 1 FROM source_archive_part WHERE path=? LIMIT 1",new String[]{path})) {return c.moveToFirst();}
    }
    /** A single sqlite SELECT fences revision and contents, even with other connections writing. */
    static byte[] read(SQLiteDatabase db,String path,long offset,int length,long expected,String revision) throws Exception {
        byte[] result=new byte[length];int copied=0;
        String query="SELECT p.start,b.bytes FROM source_archive_part p JOIN source_archive_body b ON b.id=p.body JOIN cache_slot s ON s.path=p.path WHERE p.path=? AND s.size=? AND s.revision=? AND p.start>=COALESCE((SELECT MAX(start) FROM source_archive_part WHERE path=? AND start<=?),0) AND p.start<? ORDER BY p.start";
        try(Cursor c=db.rawQuery(query,new String[]{path,Long.toString(expected),revision,path,Long.toString(offset),Long.toString(offset+length)})) {
            while(c.moveToNext()){
                long start=c.getLong(0);byte[] part=c.getBlob(1);
                int begin=(int)Math.max(0,offset-start); int count=Math.min(length-copied,part.length-begin);
                if(start+begin!=offset+copied || count<=0)throw changed();
                System.arraycopy(part,begin,result,copied,count); copied+=count;
            }
        }
        if(copied!=length)throw changed();
        return result;
    }
    JsonObject execute(String operation,JsonObject input) throws Exception {
        JsonObject out=new JsonObject();
        if(operation.equals("archiveBegin")){
            int target=input.get("slot").getAsInt();JsonArray slots=input.getAsJsonArray("slots");
            if((target!=0&&target!=1)||slots.size()!=2)throw invalid();
            String first=rev(slots.get(0)),second=rev(slots.get(1)); fence(first,second);
            clearStage();collect(db,account);
            String token=UUID.randomUUID().toString();
            db.execSQL("INSERT INTO source_archive_stage VALUES(?,?,?,?,?,0,0)",new Object[]{account,token,target,first,second});
            out.addProperty("token",token);out.addProperty("reusable",hasParts(db,path(1-target)));
            return out;
        }
        Stage stage=load(input);
        if(operation.equals("archiveAbort")){clearStage();collect(db,account);return out;}
        fence(stage.rev0,stage.rev1);
        if(operation.equals("archiveAppend")){
            int ordinal=stage.parts;long offset=stage.size; String stagePath=stagePath(),base=path(1-stage.target);
            if(input.get("after").getAsInt()!=ordinal)throw changed();
            for(JsonElement value:input.getAsJsonArray("parts")){
                guard.check();
                if(value.isJsonArray()){
                    JsonArray range=value.getAsJsonArray();int from=range.get(0).getAsInt(),count=range.get(1).getAsInt();
                    if(range.size()!=2 || from<0 || count<=0 || (long)from+count>1_000_000)throw invalid();
                    try(Cursor c=db.rawQuery("SELECT COUNT(*),MIN(start),MAX(start+size) FROM source_archive_part WHERE path=? AND ordinal>=? AND ordinal<?",new String[]{base,Integer.toString(from),Integer.toString(from+count)})){
                        if(!c.moveToFirst()||c.getInt(0)!=count)throw changed();
                        long start=c.getLong(1),end=c.getLong(2);
                        db.execSQL("INSERT INTO source_archive_part SELECT ?,ordinal+?,start+?,size,body FROM source_archive_part WHERE path=? AND ordinal>=? AND ordinal<?",new Object[]{stagePath,ordinal-from,offset-start,base,from,from+count});
                        ordinal+=count;offset+=end-start;
                    }
                }else{
                    byte[] bytes=value.getAsString().getBytes(StandardCharsets.UTF_8);
                    if(bytes.length==0 || bytes.length>PART_LIMIT)throw invalid();
                    ContentValues body=new ContentValues();body.put("account",account);body.put("bytes",bytes);
                    long id=db.insertOrThrow("source_archive_body",null,body);
                    db.execSQL("INSERT INTO source_archive_part VALUES(?,?,?,?,?)",new Object[]{stagePath,ordinal++,offset,bytes.length,id});
                    offset+=bytes.length;
                }
                if(offset>LIMIT || ordinal>1_000_000)throw NativeSyncPolicy.failure("CACHE_LIMIT","The source archive exceeds its size limit.");
            }
            db.execSQL("UPDATE source_archive_stage SET parts=?,size=? WHERE account=?",new Object[]{ordinal,offset,account});
            out.addProperty("parts",ordinal);return out;
        }
        if(!operation.equals("archiveCommit") || stage.parts<=0 || stage.parts!=input.get("parts").getAsInt())throw invalid();
        String target=path(stage.target),revision=UUID.randomUUID().toString();
        db.delete("source_archive_part","path=?",new String[]{target});
        db.delete("cache_chunk","path=?",new String[]{target});
        db.execSQL("INSERT OR REPLACE INTO cache_slot(path,size,revision) VALUES(?,?,?)",new Object[]{target,stage.size,revision});
        db.execSQL("UPDATE source_archive_part SET path=? WHERE path=?",new Object[]{target,stagePath()});
        clearStage();collect(db,account);
        out.addProperty("revision",revision);return out;
    }
}

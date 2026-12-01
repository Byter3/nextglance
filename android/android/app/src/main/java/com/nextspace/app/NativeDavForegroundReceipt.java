package com.nextspace.app;

import android.database.Cursor;
import android.database.DatabaseUtils;
import android.database.sqlite.SQLiteDatabase;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Objects;

/** Reuses a complete direct foreground projection after fresh server discovery. */
final class NativeDavForegroundReceipt {
    private static final long DAY = 86_400_000L;
    private static final long EARLIEST = -62_135_596_800_000L;
    private final NativeSyncDatabase database;
    private final String account, queueAccount;
    private final NativeCacheFile.Guard guard;
    private String reason="not-checked";
    String reason() {return reason;}

    NativeDavForegroundReceipt(NativeSyncDatabase database, String account, String queueAccount, NativeCacheFile.Guard guard) {
        this.database = database;
        this.account = account;
        this.queueAccount = queueAccount;
        this.guard = guard;
    }

    record Environment(long now,String zone,String locale,int widgetRevision) {}
    record Local(String revision,long acknowledged,Integer history,String stamp) {}

    static NativeDavForegroundReceipt store(NativeSyncRuntime.Session session) throws Exception {
        String key = NativeLoginFlow.digest(session.account().serverUrl()+"\0"+session.account().username()+"\0"+session.account().name());
        return new NativeDavForegroundReceipt(NativeSyncDatabase.forContext(session.context()),key,NativeSyncRuntime.key(session),session::checkEpoch);
    }

    Environment environment(NativeSyncRuntime.Session session) throws Exception {
        var widgets = new NativeWidgetStore(session.context()).projectionSettings(account);
        return new Environment(System.currentTimeMillis(),ZoneId.systemDefault().getId(),Locale.getDefault().toLanguageTag(),
                widgets.get("revision").getAsInt());
    }

    static boolean coverage(long now, Integer days, long from, long to) {
        if (days!=null && (days<0 || days>36_500)) return false;
        long start = Math.floorDiv(now,DAY)*DAY;
        return (days==null ? EARLIEST : Math.max(EARLIEST,start-days*DAY))==from && start+91*DAY==to;
    }

    private String receiptKey() { return "foreground-dav-v1:"+account; }

    private Local local(SQLiteDatabase db, Environment env) throws Exception {
        guard.check();
        if (DatabaseUtils.longForQuery(db,"SELECT EXISTS(SELECT 1 FROM outgoing WHERE account=?)",new String[]{queueAccount})!=0) {reason="queued-edits";return null;}
        var header = new NativeSourceViewStore(database,account,guard).readHeader(db,true);
        if (header==null) {reason="missing-index";return null;}
        JsonObject projection = JsonParser.parseString(header.body()).getAsJsonObject();
        if (!projection.has("rowDigest") || !projection.has("sourceRevision") || !projection.has("calendarHistoryDays")) {reason="index-incomplete";return null;}
        String source = NativeSourceViewStore.text(projection,"sourceRevision",80);
        String first = "cache/"+account+".0.json", second = "cache/"+account+".1.json";
        if (!newestSlot(db,first,second,source)) {reason="source-generation";return null;}
        long acknowledged = projection.has("acknowledgedSequence") ? NativeSourceViewStore.number(projection,"acknowledgedSequence",0,Long.MAX_VALUE) : 0;
        Integer days = nullableHistory(projection);
        var fence = new ArrayList<>(List.of("dav-fg-v1",account,source,NativeSourceViewStore.text(projection,"rowDigest",64),
                Long.toString(acknowledged),String.valueOf(days),env.zone(),env.locale(),Integer.toString(env.widgetRevision()),
                Long.toString(Math.floorDiv(env.now(),DAY)),Instant.ofEpochMilli(env.now()).atZone(ZoneId.of(env.zone())).toLocalDate().toString()));
        for (String key : NativeHeadlessProjector.cacheKeys(account)) {
            try (Cursor c=db.rawQuery("SELECT path,revision FROM cache_slot WHERE path IN (?,?) ORDER BY path",
                    new String[]{"cache/"+key+".0.json","cache/"+key+".1.json"})) {
                while(c.moveToNext()) fence.add(c.getString(0)+":"+c.getString(1));
            }
        }
        // A queued operation may have been accepted and removed since the previous check.
        fence.add(Long.toString(DatabaseUtils.longForQuery(db,
                "SELECT coalesce((SELECT seq FROM sqlite_sequence WHERE name='outgoing'),0)",null)));
        return new Local(source,acknowledged,days,NativeLoginFlow.digest(String.join("\n",fence)));
    }

    private static boolean newestSlot(SQLiteDatabase db,String first,String second,String revision) {
        long highest=0;
        String newest=null;
        // Legacy byte-slot updates retain their SQLite rowid. The envelope's
        // monotonic generation, independent of physical encoding, selects the slot.
        try (Cursor slots=db.rawQuery("SELECT path,revision,size FROM cache_slot WHERE path IN (?,?)",new String[]{first,second})) {
            while(slots.moveToNext()) {
                String path=slots.getString(0);
                boolean parts=NativeSourceArchiveStore.hasParts(db,path);
                String prefix=parts
                        ? "SELECT CAST(substr(b.bytes,1,60) AS TEXT) FROM source_archive_part p JOIN source_archive_body b ON b.id=p.body WHERE p.path=? AND p.ordinal=0"
                        : "SELECT CAST(substr(bytes,1,60) AS TEXT) FROM cache_chunk WHERE path=? AND offset=0";
                try(Cursor body=db.rawQuery(prefix,new String[]{path})) {
                    if(!body.moveToFirst())return false;
                    var matcher=GENERATION.matcher(body.getString(0));
                    if(!matcher.find())return false;
                    long generation=Long.parseLong(matcher.group(1));
                    if(generation==highest)return false;
                    if(generation>highest){highest=generation;newest=slots.getString(1);}
                    if(revision.equals(slots.getString(1)) && !completeSlot(db,path,slots.getLong(2)))return false;
                }
            }
        }
        return revision.equals(newest);
    }

    private static final java.util.regex.Pattern GENERATION=java.util.regex.Pattern.compile("^\\{\"version\":1,\"generation\":([1-9][0-9]{0,15}),\"value\":");

    static boolean completeSlot(SQLiteDatabase db,String path,long size) {
        if (size<=0 || size>NativeCacheFile.MAX) return false;
        if (NativeSourceArchiveStore.hasParts(db,path)) return true;
        // SQLite derives length(BLOB) from its field header without reading
        // overflow payload pages. No legacy archive is copied to the JVM.
        try (Cursor chunks=db.rawQuery("SELECT offset,length(bytes) FROM cache_chunk WHERE path=? ORDER BY offset",new String[]{path})) {
            long next=0;
            while(chunks.moveToNext()) {
                long length=chunks.getLong(1);
                if(chunks.getLong(0)!=next || next>=size || length!=Math.min(NativeCacheFile.CHUNK,size-next))return false;
                next+=length;
            }
            return next==size;
        }
    }

    private static Integer nullableHistory(JsonObject value) throws Exception {
        JsonElement days = value.get("calendarHistoryDays");
        if (days==null) throw NativeSourceViewStore.invalid();
        return days.isJsonNull()?null:(int)NativeSourceViewStore.number(value,"calendarHistoryDays",0,36_500);
    }

    private static String remote(String digest,int count) {
        return count>=1 && count<=64 && digest!=null && digest.matches("[0-9a-f]{64}") ? count+":"+digest : null;
    }

    boolean save(JsonObject proof, Environment env, NativeCacheFile.Guard current) throws Exception {
        NativeSourceViewStore.number(proof,"version",1,1);
        String discovery = remote(NativeSourceViewStore.text(proof,"discoveryStamp",64),(int)NativeSourceViewStore.number(proof,"collectionCount",1,64));
        Integer days = nullableHistory(proof);
        if (discovery==null || !coverage(env.now(),days,NativeSourceViewStore.number(proof,"from",EARLIEST,Long.MAX_VALUE),
                NativeSourceViewStore.number(proof,"to",EARLIEST,Long.MAX_VALUE))) {reason="coverage";return false;}
        String source = NativeSourceViewStore.text(proof,"sourceRevision",80);
        long ack = NativeSourceViewStore.number(proof,"acknowledgedSequence",0,Long.MAX_VALUE);
        SQLiteDatabase db = database.getWritableDatabase();
        db.beginTransactionNonExclusive();
        try {
            Local local = local(db,env);
            if (local==null) return false;
            if (!source.equals(local.revision()) || ack!=local.acknowledged() || !Objects.equals(days,local.history())) {reason="local-mismatch";return false;}
            current.check();
            var value = new NativeSyncDatabase.DavProjection(local.stamp(),discovery);
            if (!value.equals(database.readDavProjection(receiptKey()))) database.saveDavProjection(receiptKey(),value);
            guard.check();
            current.check();
            db.setTransactionSuccessful();
            reason="verified";
            return true;
        } finally {db.endTransaction();}
    }

    boolean use(String digest,int count,Environment env,NativeCacheFile.Guard publish) throws Exception {
        String discovery = remote(digest,count);
        if (discovery==null) {reason="discovery-incomplete";return false;}
        SQLiteDatabase db=database.getWritableDatabase();
        db.beginTransactionNonExclusive();
        try {
            var saved=database.readDavProjection(receiptKey());
            if(saved==null) {reason="missing-receipt";return false;}
            if(!discovery.equals(saved.discoveryStamp())) {reason="discovery-changed";return false;}
            Local local=local(db,env);
            if(local==null) return false;
            if(!local.stamp().equals(saved.localStamp())) {reason="local-mismatch";return false;}
            guard.check();
            publish.check();
            db.setTransactionSuccessful();
            reason="verified";
            return true;
        } finally {db.endTransaction();}
    }
}

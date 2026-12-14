package com.nextspace.app;

import org.junit.Test;
import static org.junit.Assert.*;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

public class NativeReadGenerationTest {
    @Test public void widgetQueueReadsUploaderNamespaceAndLoadsBodiesOnlyOnProjection()throws Exception{
        var account=new NativeLoginFlow.Account("fixture","https://cloud.example","alex");
        var session=new NativeSyncRuntime.Session(null,account,"selection",0,0);
        String queueKey=NativeLoginFlow.digest("fixture\0https://cloud.example\0alex");
        String archiveKey=NativeLoginFlow.digest("https://cloud.example\0alex\0fixture");
        assertNotEquals(queueKey,archiveKey);
        var rows=new com.google.gson.JsonArray();rows.add("pending");
        var loaded=new java.util.concurrent.atomic.AtomicInteger();
        NativeReadGeneration.Revision revision=key->{assertEquals(queueKey,key);return "1";};
        NativeReadGeneration.PendingRows bodies=key->{
            assertEquals(queueKey,key);
            loaded.incrementAndGet();
            return new NativeSyncDatabase.QueueRead("1",rows);
        };
        var pending=NativeReadGeneration.PendingWidgets.inspect(session,revision);
        assertTrue(pending.current(revision));
        assertEquals(0,loaded.get());
        assertSame(rows,pending.load(bodies));
        assertEquals(1,loaded.get());
        assertFalse(pending.current(key->"2"));
        var conflict=assertThrows(NativeLoginFlow.Failure.class,()->pending.load(key->new NativeSyncDatabase.QueueRead("2",rows)));
        assertEquals("CONFLICT",conflict.code);
    }

    @Test public void projectionReceiptExpiresOnCoverageAccessOrSettingsChange()throws Exception{
        var input=new com.google.gson.JsonObject();
        input.addProperty("now",java.time.Instant.parse("2026-01-03T22:00:00Z").toEpochMilli());
        input.addProperty("locale","en");input.addProperty("timeZone","Europe/Budapest");input.addProperty("configRevision",3);
        input.add("readDenials",new com.google.gson.JsonArray());
        var slots=Map.of("archive","a","edits","b","settings","c");
        String old=NativeHeadlessProjector.localStamp(slots,input);
        input.addProperty("pendingRevision","pending");
        String pending=NativeHeadlessProjector.localStamp(slots,input);
        assertNotEquals(old,pending);
        input.addProperty("pendingRevision","confirmed");
        assertNotEquals(pending,NativeHeadlessProjector.localStamp(slots,input));
        input.remove("pendingRevision");
        input.addProperty("now",java.time.Instant.parse("2026-01-03T22:01:00Z").toEpochMilli());
        assertEquals(old,NativeHeadlessProjector.localStamp(slots,input));
        assertNotEquals(old,NativeHeadlessProjector.localStamp(Map.of("archive","a","edits","b","settings","changed"),input));
        input.addProperty("now",java.time.Instant.parse("2026-01-03T23:00:00Z").toEpochMilli());
        String localTomorrow=NativeHeadlessProjector.localStamp(slots,input);
        assertNotEquals(old,localTomorrow);
        input.addProperty("now",java.time.Instant.parse("2026-01-04T00:01:00Z").toEpochMilli());
        String utcTomorrow=NativeHeadlessProjector.localStamp(slots,input);
        assertNotEquals(localTomorrow,utcTomorrow);
        input.getAsJsonArray("readDenials").add("denied");
        assertNotEquals(utcTomorrow,NativeHeadlessProjector.localStamp(slots,input));
    }
    @Test public void permissionScopeComesFromTheActualDeniedEndpoint()throws Exception{
        String base="https://cloud.example/nextcloud";
        assertEquals(base+"/remote.php/dav/calendars/user/work/",NativeSyncPolicy.deniedCollection(base,"dav",base+"/remote.php/dav/calendars/user/work/event.ics"));
        assertEquals(base+"/index.php/apps/deck/api/v1.0/boards/12",NativeSyncPolicy.deniedCollection(base,"deck",base+"/index.php/apps/deck/api/v1.0/boards/12/stacks"));
        assertNull(NativeSyncPolicy.deniedCollection(base,"deck",base+"/index.php/apps/deck/api/v1.0/boards?details=true"));
        assertThrows(Exception.class,()->NativeSyncPolicy.deniedCollection(base,"dav","https://other.example/calendars/user/work/"));
    }
    @Test public void changedAcknowledgementOrAccountCannotPublishOldReadGeneration() throws Exception {
        AtomicBoolean committed=new AtomicBoolean();Map<String,String> expected=Map.of("archive","1","acknowledged-edit","2");
        assertThrows(NativeLoginFlow.Failure.class,()->NativeReadGeneration.publish(expected,path->path.equals("acknowledged-edit")?"3":"1",()->{},()->committed.set(true)));
        assertFalse(committed.get());
        assertThrows(NativeLoginFlow.Failure.class,()->NativeReadGeneration.publish(expected,expected::get,()->{throw NativeSyncPolicy.failure("CANCELLED","Account changed");},()->committed.set(true)));
        assertFalse(committed.get());
        NativeReadGeneration.publish(expected,expected::get,()->{},()->committed.set(true));assertTrue(committed.get());
    }
    @Test public void calendarHistorySettingsAreReadOnlyAndFenceOlderBackgroundProjections()throws Exception {
        var keys=NativeHeadlessProjector.cacheKeys("a".repeat(64));assertEquals(5,keys.size());
        String settings="cache/"+keys.get(4)+".0.json";
        assertEquals(NativeLoginFlow.digest("sync-settings\0"+keys.get(0)),keys.get(4));
        assertFalse(NativeHeadlessProjector.writablePath(settings,keys));assertFalse(NativeHeadlessProjector.writablePath("cache/"+keys.get(3)+".1.json",keys));
        for(int index=0;index<3;index++)assertTrue(NativeHeadlessProjector.writablePath("cache/"+keys.get(index)+".1.json",keys));
        AtomicBoolean committed=new AtomicBoolean();Map<String,String> expected=Map.of("archive","one",settings,"old-history");
        assertThrows(NativeLoginFlow.Failure.class,()->NativeReadGeneration.publish(expected,path->path.equals(settings)?"new-history":"one",()->{},()->committed.set(true)));
        assertFalse(committed.get());
        NativeReadGeneration.publish(expected,expected::get,()->{},()->committed.set(true));assertTrue(committed.get());
    }
}

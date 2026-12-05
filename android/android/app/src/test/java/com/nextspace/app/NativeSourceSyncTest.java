package com.nextspace.app;

import static org.junit.Assert.*;
import com.google.gson.JsonParser;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class NativeSourceSyncTest {
    @Test public void boundedBatchCacheKeepsOrderMissingEntriesAndAccountIsolation()throws Exception{
        NativeResourceCache cache=cache();var a=entry("dav",calendar,calendar+"a.ics","\"a\"","a");var b=entry("dav",calendar,calendar+"b.ics","\"b\"","b");cache.put(a);cache.put(b);
        var missing=new NativeSyncPolicy.Locator("dav",calendar,calendar+"missing.ics");
        assertEquals(java.util.Arrays.asList(b,null,a),cache.getMany(List.of(b.locator(),missing,a.locator())));
        assertThrows(Exception.class,()->cache.getMany(java.util.Collections.nCopies(33,a.locator())));
        assertThrows(Exception.class,()->cache.getMany(List.of(new NativeSyncPolicy.Locator("dav",calendar,"https://other.example/a.ics"))));
        var other=new NativeResourceCache(temporary.getRoot(),"other",base,()->{});assertEquals(java.util.Arrays.asList((NativeSyncPolicy.Entry)null),other.getMany(List.of(a.locator())));
    }
    @Test public void batchCacheCapsTotalBodyAndRetainsTruncatedItemsOnDisk()throws Exception{
        NativeResourceCache cache=cache();List<NativeSyncPolicy.Locator> keys=new ArrayList<>();String body="x".repeat(1024*1024);
        for(int i=0;i<6;i++){var item=entry("dav",calendar,calendar+i+".ics","\"a\"",body);cache.put(item);keys.add(item.locator());}
        var result=cache.getMany(keys);assertEquals(4,result.size());assertEquals(4,result.stream().filter(java.util.Objects::nonNull).count());assertNotNull(cache.get(keys.get(5)));
    }
    @Test public void batchRejectsAnEntryWhoseStoredLocatorDoesNotMatchItsFile() throws Exception {
        var cache = cache();
        var first = entry("dav",calendar,calendar+"first.ics","\"first\"","one");
        var second = entry("dav",calendar,calendar+"second.ics","\"second\"","two");
        cache.put(first);
        cache.put(second);
        var directory = temporary.getRoot().toPath().resolve(NativeLoginFlow.digest("account"));
        var prefix = "dav\0" + calendar + "\0";
        var firstFile = directory.resolve(NativeLoginFlow.digest(prefix + first.href()) + ".json");
        var secondFile = directory.resolve(NativeLoginFlow.digest(prefix + second.href()) + ".json");
        Files.copy(secondFile, firstFile, java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        assertEquals(java.util.Arrays.asList(null, second), cache.getMany(List.of(first.locator(),second.locator())));
        assertFalse(Files.exists(firstFile));
    }
    @Rule public TemporaryFolder temporary = new TemporaryFolder();
    final String base = "https://cloud.example/nextcloud", calendar = base + "/remote.php/dav/calendars/user/personal/";
    final String board = base + "/index.php/apps/deck/api/v1.0/boards/12";
    NativeResourceCache cache() throws Exception { return new NativeResourceCache(temporary.getRoot(), "account", base, () -> {},(from,to)->{Files.move(from.toPath(),to.toPath(),java.nio.file.StandardCopyOption.ATOMIC_MOVE,java.nio.file.StandardCopyOption.REPLACE_EXISTING);return true;}); }
    NativeSyncPolicy.Entry entry(String kind, String collection, String href, String etag, String body) { return new NativeSyncPolicy.Entry(1, kind, collection, href, etag, body, body.getBytes(StandardCharsets.UTF_8).length); }
    String row(String href, String properties) {
        if (href.startsWith(calendar) && !properties.contains("resourcetype")) properties += href.equals(calendar) ? "<d:resourcetype><d:collection/></d:resourcetype>" : "<d:resourcetype/>";
        return "<d:response><d:href>" + href + "</d:href><d:propstat><d:prop>" + properties + "</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>";
    }
    String xml(String rows) { return "<d:multistatus xmlns:d='DAV:' xmlns:c='urn:ietf:params:xml:ns:caldav'>" + rows + "</d:multistatus>"; }
    final String calendarType = "<d:resourcetype><d:collection/><c:calendar/></d:resourcetype><c:supported-calendar-component-set><c:comp name='VEVENT'/></c:supported-calendar-component-set>";
    NativeSyncEngine.Reply reply(String body) { return new NativeSyncEngine.Reply(200, Map.of(), body); }
    NativeSyncEngine.Reply discovery(String url) {
        if (url.equals(base + "/remote.php/dav/")) return reply(xml(row(url, "<d:current-user-principal><d:href>/nextcloud/remote.php/dav/principals/users/user/</d:href></d:current-user-principal>")));
        if (url.endsWith("/principals/users/user/")) return reply(xml(row(url, "<c:calendar-home-set><d:href>/nextcloud/remote.php/dav/calendars/user/</d:href></c:calendar-home-set>")));
        if (url.equals(base + "/remote.php/dav/calendars/user/")) return reply(xml(row(url, "<d:resourcetype><d:collection/></d:resourcetype>") + row(calendar, calendarType)));
        return null;
    }
    NativeSyncEngine engine(NativeResourceCache cache, NativeSyncEngine.Network network) { return new NativeSyncEngine(base, network, cache, () -> {}, () -> 0, (s,c,t) -> {}); }

    NativeSyncEngine.Reply tokenDiscovery(String url,String token,String property){
        if(url.equals(base+"/remote.php/dav/calendars/user/"))return reply(xml(row(url,"<d:resourcetype><d:collection/></d:resourcetype>")+row(calendar,calendarType+"<d:sync-token>"+token+"</d:sync-token>"+property)));
        return discovery(url);
    }
    void forgetResourceIndexes()throws Exception{
        for(String name:List.of("INVENTORIES","VALIDATORS","SIZES","MUTATIONS")){var field=NativeResourceCache.class.getDeclaredField(name);field.setAccessible(true);((Map<?,?>)field.get(null)).clear();}
    }
    @Test public void foregroundHandoffUsesFreshDiscoveryWithNoRawInventoryOrBodyReads() throws Exception {
        var resources=cache();
        var listed=new java.util.concurrent.atomic.AtomicInteger();
        var metadata=new java.util.concurrent.atomic.AtomicReference<>("");
        var discovery=new java.util.ArrayList<String>();
        NativeSyncEngine.Network remote=(url,method,headers,body,max,remaining)->{
            var read=tokenDiscovery(url,"stable",metadata.get());
            if(read!=null) {
                discovery.add(NativeLoginFlow.digest(url+"\0"+read.status()+"\0"+read.body()));
                return read;
            }
            listed.incrementAndGet();
            return reply(xml(row(calendar,"")));
        };
        var reader=new NativeSyncEngine(base,remote,resources,()->{},()->0L,(s,n,t)->{},(u,r)->{},true);
        String[] receipt={null};
        assertTrue(reader.run("dav",(proof,n)->{
            assertEquals(1,n);
            java.util.Collections.reverse(discovery);
            receipt[0]=NativeSyncEngine.foregroundDiscoveryStamp(discovery);
            return receipt[0].equals(proof);
        }));
        assertEquals(0,listed.get());
        assertEquals(0,resources.ioCounts().metadataReads());
        assertEquals(0,resources.ioCounts().bodyReads());
        assertNull(resources.verifiedInventory(calendar));
        metadata.set("<d:current-user-privilege-set><d:privilege><d:read/></d:privilege></d:current-user-privilege-set>");
        var changed=new NativeSyncEngine(base,remote,resources,()->{},()->0L,(s,n,t)->{},(u,r)->{},true);
        assertFalse(changed.run("dav",(proof,n)->receipt[0].equals(proof)));
        assertEquals(1,listed.get());
    }
    @Test public void directChangesFetchOnlyChangedMemberAndPublishAfterProjection()throws Exception{
        var resources=cache();
        String old=calendar+"removed.ics", edit=calendar+"edit.ics", same=calendar+"same.ics";
        var version=new java.util.concurrent.atomic.AtomicReference<>("one");
        List<String> operations=new ArrayList<>(), replay=new ArrayList<>();
        NativeSyncEngine.Network network=(url,method,headers,body,max,remaining)->{
            var discovery=tokenDiscovery(url,version.get(),"");
            if(discovery!=null)return discovery;
            operations.add(method+" "+url);
            if(method.equals("REPORT")){
                assertEquals(List.of("0"),headers.get("Depth"));
                assertTrue(body.contains("<d:sync-token>one</d:sync-token>"));
                assertTrue(body.contains("<d:sync-level>1</d:sync-level>"));
                NativeRequestPolicy.checkedRequest("direct",base,"user",url,method,headers,body);
                return reply(xml("<d:sync-token>two</d:sync-token>"+row(edit,"<d:getetag>&quot;two&quot;</d:getetag>")+
                    "<d:response><d:href>"+old+"</d:href><d:status>HTTP/1.1 404 Not Found</d:status></d:response>"));
            }
            if(method.equals("PROPFIND"))return reply(xml(row(calendar,"")+row(old,"<d:getetag>&quot;one&quot;</d:getetag>")+
                row(same,"<d:getetag>&quot;one&quot;</d:getetag>")+row(edit,"<d:getetag>&quot;one&quot;</d:getetag>")));
            return new NativeSyncEngine.Reply(200,Map.of("etag","\""+version.get()+"\""),"BEGIN:VCALENDAR\nEND:VCALENDAR");
        };
        var seeded=engine(resources,network);seeded.run("dav");seeded.projected();
        version.set("two");operations.clear();
        var delta=new NativeSyncEngine(base,network,resources,()->{},()->0,(stage,done,total)->{},
                (url,result)->replay.add(result.body()),true);
        delta.run("dav");
        assertEquals(List.of("REPORT "+calendar,"GET "+edit),operations);
        assertEquals(List.of(new NativeSyncPolicy.Locator("dav",calendar,edit)),delta.changedBodies());
        assertNull(resources.verifiedInventory(calendar));
        assertTrue(replay.isEmpty());
        delta.replayListings();
        var members=NativeSyncEngine.parseDav(replay.get(0));
        assertEquals(Set.of(calendar,same,edit),members.stream().map(NativeSyncEngine.DavRow::href).collect(java.util.stream.Collectors.toSet()));
        delta.projected();
        assertEquals("two",resources.verifiedInventory(calendar).token());
        forgetResourceIndexes();operations.clear();replay.clear();
        var coldCache=cache();
        var unchanged=new NativeSyncEngine(base,network,coldCache,()->{},()->0,(stage,done,total)->{},(url,result)->replay.add(result.body()),true);
        unchanged.run("dav");
        assertTrue(unchanged.reusedAll());assertEquals(delta.discoveryStamp(),unchanged.discoveryStamp());
        assertTrue(operations.isEmpty());assertTrue(replay.isEmpty());assertEquals(new NativeResourceCache.IoCounts(0,0),coldCache.ioCounts());
    }

    @Test public void expiredDeltaUsesListingWhileDeniedDeltaNeverLists()throws Exception{
        var resources=cache();
        var version=new java.util.concurrent.atomic.AtomicInteger(1);
        List<String> methods=new ArrayList<>();
        NativeSyncEngine.Network network=(url,method,headers,body,max,remaining)->{
            var discovery=tokenDiscovery(url,String.valueOf(version.get()),"");if(discovery!=null)return discovery;
            methods.add(method);
            if(method.equals("REPORT"))return new NativeSyncEngine.Reply(403,Map.of(),version.get()==2?
                    "<d:error xmlns:d='DAV:'><d:valid-sync-token/></d:error>":"<d:error xmlns:d='DAV:'><d:need-privileges/></d:error>");
            return reply(xml(row(calendar,"")));
        };
        var initial=engine(resources,network);initial.run("dav");initial.projected();
        version.set(2);methods.clear();
        var expired=new NativeSyncEngine(base,network,resources,()->{},()->0,(s,c,t)->{},(u,r)->{},true);
        expired.run("dav");expired.projected();
        assertEquals(List.of("REPORT","PROPFIND"),methods);assertTrue(expired.changedBodies().isEmpty());
        version.set(3);methods.clear();
        var denied=new NativeSyncEngine(base,network,resources,()->{},()->0,(s,c,t)->{},(u,r)->{},true);
        assertEquals("PERMISSION",assertThrows(NativeLoginFlow.Failure.class,()->denied.run("dav")).code);
        assertEquals(List.of("REPORT"),methods);assertNull(resources.verifiedInventory(calendar));
    }

    @Test public void fullListingWithoutNativeProofSelectsOnlyNewBodiesAndExplicitLocalMisses()throws Exception{
        var resources=cache();
        String old=calendar+"already-saved.ics",other=calendar+"also-saved.ics",fresh=calendar+"new.ics";
        for(var href:List.of(old,other)){
            resources.put(new NativeSyncPolicy.Entry(1,"dav",calendar,href,"\"one\"","abc",3));
        }
        List<String> reads=new ArrayList<>();
        NativeSyncEngine.Network remote=(url,method,headers,body,max,remaining)->{
            var discovery=tokenDiscovery(url,"current","");
            if(discovery!=null)return discovery;
            if(method.equals("PROPFIND"))return reply(xml(row(calendar,"")+row(old,"<d:getetag>&quot;one&quot;</d:getetag>")
                +row(other,"<d:getetag>&quot;one&quot;</d:getetag>")+row(fresh,"<d:getetag>&quot;two&quot;</d:getetag>")));
            reads.add(url);return new NativeSyncEngine.Reply(200,Map.of("etag","\"two\""),"new");
        };
        var run=new NativeSyncEngine(base,remote,resources,()->{},()->0,(s,n,t)->{},(u,r)->{},true);
        run.run("dav");
        var changed=new NativeSyncPolicy.Locator("dav",calendar,fresh);
        assertEquals(List.of(fresh),reads);
        assertEquals(List.of(changed),run.changedBodies());
        assertEquals(List.of(changed,new NativeSyncPolicy.Locator("dav",calendar,old)),run.missingDavBodies(Set.of(old)));
        assertEquals("CONFLICT",assertThrows(NativeLoginFlow.Failure.class,()->run.missingDavBodies(Set.of(calendar+"revoked.ics"))).code);
        assertNull(resources.verifiedInventory(calendar));
        run.projected();
        assertEquals(3,resources.verifiedInventory(calendar).resources().size());
    }

    @Test public void directInitialReadBatchesFourAndFilesUsesIndividualRequests()throws Exception{
        for(boolean direct:List.of(true,false)){
            var resources=cache();resources.clear();
            List<String> reads=new ArrayList<>();
            NativeSyncEngine.Network network=(url,method,headers,body,max,remaining)->{
                var discovery=tokenDiscovery(url,"one","");if(discovery!=null)return discovery;
                if(method.equals("PROPFIND")){
                    StringBuilder listing=new StringBuilder(row(calendar,""));
                    for(int i=1;i<=5;i++)listing.append(row(calendar+i+".ics","<d:getetag>&quot;one&quot;</d:getetag>"));
                    return reply(xml(listing.toString()));
                }
                reads.add(method);
                if(method.equals("GET")){assertEquals(List.of("identity"),headers.get("Accept-Encoding"));return new NativeSyncEngine.Reply(200,Map.of("etag","\"one\""),"BEGIN:VCALENDAR\nEND:VCALENDAR");}
                NativeRequestPolicy.checkedRequest("direct",base,"user",url,method,headers,body);
                StringBuilder rows=new StringBuilder();
                for(int i=1;i<=4;i++){
                    assertTrue(body.contains(i+".ics</d:href>"));
                    rows.append(row(calendar+i+".ics","<d:getetag>&quot;one&quot;</d:getetag><c:calendar-data>BEGIN:VCALENDAR\nEND:VCALENDAR</c:calendar-data>"));
                }
                assertFalse(body.contains("5.ics"));
                return reply(xml(rows.toString()));
            };
            var reader=new NativeSyncEngine(base,network,resources,()->{},()->0,(s,c,t)->{},(u,r)->{},direct);
            reader.run("dav");reader.projected();
            assertEquals(direct?List.of("REPORT","GET"):List.of("GET","GET","GET","GET","GET"),reads);
            assertEquals(5,resources.verifiedInventory(calendar).resources().size());
        }
    }
    @Test public void completedPublishedInventorySkipsUnchangedListingAfterProcessRestart()throws Exception{
        NativeResourceCache cache=cache();cache.put(entry("dav",calendar,calendar+"a.ics","\"a\"","BEGIN:VCALENDAR\nEND:VCALENDAR"));
        List<String> requests=new ArrayList<>();NativeSyncEngine.Network network=(url,m,h,b,max,r)->{requests.add(url);var discovery=tokenDiscovery(url,"one","");return discovery!=null?discovery:reply(xml(row(calendar,"")+row(calendar+"a.ics","<d:getetag>&quot;a&quot;</d:getetag>")));};
        var initial=engine(cache,network);initial.run("dav");assertEquals(4,requests.size());
        // An un-published pass must never certify its token.
        requests.clear();var unpublished=engine(cache,network);unpublished.run("dav");assertEquals(4,requests.size());unpublished.projected();
        forgetResourceIndexes();requests.clear();List<String> replayed=new ArrayList<>();NativeResourceCache cold=cache();
        new NativeSyncEngine(base,network,cold,()->{},()->0,(s,c,t)->{},(url,reply)->{assertEquals(calendar,url);assertEquals(2,NativeSyncEngine.parseDav(reply.body()).size());replayed.add(url);}).run("dav");
        assertEquals(new NativeResourceCache.IoCounts(0,0),cold.ioCounts());
        assertEquals(3,requests.size());assertEquals(List.of(calendar),replayed);assertEquals(1,cache().list("dav",calendar).size());
        List<String> projected=new ArrayList<>();
        cache().visitSnapshot("dav",Set.of(),entry->projected.add(entry.href()));
        assertEquals(List.of(calendar+"a.ics"),projected);
        cache().visitSnapshot("dav",Set.copyOf(projected),entry->fail("Fresh resources must be excluded from the projection"));
    }
    @Test public void emptyCompletedCollectionCanReuseButChangedPropertiesCannot()throws Exception{
        AtomicBoolean changed=new AtomicBoolean();List<String> requests=new ArrayList<>();
        NativeSyncEngine.Network network=(url,m,h,b,max,r)->{requests.add(url);var discovery=tokenDiscovery(url,"one",changed.get()?"<d:displayname>Renamed</d:displayname>":"");return discovery!=null?discovery:reply(xml(row(calendar,"")));};
        var initial=engine(cache(),network);initial.run("dav");initial.projected();requests.clear();engine(cache(),network).run("dav");assertEquals(3,requests.size());
        changed.set(true);requests.clear();engine(cache(),network).run("dav");assertEquals(4,requests.size());
    }
    @Test public void ctagIsRecognizedAndComponentAttributesInvalidateProof()throws Exception{
        AtomicBoolean changed=new AtomicBoolean();List<String> requests=new ArrayList<>();
        NativeSyncEngine.Network network=(url,m,h,b,max,r)->{requests.add(url);if(url.equals(base+"/remote.php/dav/calendars/user/"))return reply(xml(row(url,"<d:resourcetype><d:collection/></d:resourcetype>")+row(calendar,"<d:resourcetype><d:collection/><c:calendar/></d:resourcetype><cs:getctag xmlns:cs='http://calendarserver.org/ns/'>ctag-1</cs:getctag><c:supported-calendar-component-set><c:comp name='"+(changed.get()?"VEVENT":"VTODO")+"'/></c:supported-calendar-component-set>")));var discovery=discovery(url);return discovery!=null?discovery:reply(xml(row(calendar,"")));};
        var initial=engine(cache(),network);initial.run("dav");initial.projected();requests.clear();engine(cache(),network).run("dav");assertEquals(3,requests.size());changed.set(true);requests.clear();engine(cache(),network).run("dav");assertEquals(4,requests.size());
    }
    @Test public void localWritesMissingBodiesAndMalformedProofCannotReuseToken()throws Exception{
        NativeResourceCache cache=cache();var item=entry("dav",calendar,calendar+"a.ics","\"a\"","BEGIN:VCALENDAR\nEND:VCALENDAR");cache.put(item);
        List<String> requests=new ArrayList<>();NativeSyncEngine.Network network=(url,m,h,b,max,r)->{requests.add(m+" "+url);var discovery=tokenDiscovery(url,"one","");if(discovery!=null)return discovery;if(m.equals("GET"))return new NativeSyncEngine.Reply(200,Map.of("etag","\"a\""),item.body());return reply(xml(row(calendar,"")+row(item.href(),"<d:getetag>&quot;a&quot;</d:getetag>")));};
        var initial=engine(cache,network);initial.run("dav");initial.projected();cache.put(item);requests.clear();var afterWrite=engine(cache,network);afterWrite.run("dav");assertEquals(4,requests.size());afterWrite.projected();
        var directory=new java.io.File(temporary.getRoot(),NativeLoginFlow.digest("account"));var resource=new java.io.File(directory,NativeLoginFlow.digest("dav\0"+calendar+"\0"+item.href())+".json");assertTrue(resource.delete());requests.clear();var missing=engine(cache,network);missing.run("dav");assertEquals(5,requests.size());missing.projected();
        var marker=new java.io.File(directory,NativeLoginFlow.digest(calendar)+".inventory.json");Files.write(marker.toPath(),"{}".getBytes(StandardCharsets.UTF_8));requests.clear();engine(cache,network).run("dav");assertEquals(4,requests.size());
    }
    @Test public void failedChangedPassDoesNotRetainPreviousTokenAndDenialNeverReplays()throws Exception{
        AtomicBoolean changed=new AtomicBoolean(),denied=new AtomicBoolean();NativeResourceCache cache=cache();List<String> requests=new ArrayList<>();
        NativeSyncEngine.Network network=(url,m,h,b,max,r)->{requests.add(url);if(denied.get()&&url.equals(base+"/remote.php/dav/calendars/user/"))return new NativeSyncEngine.Reply(403,Map.of(),"");var discovery=tokenDiscovery(url,changed.get()?"two":"one","");if(discovery!=null)return discovery;if(changed.get())throw NativeSyncPolicy.failure("TIMEOUT","fixture");return reply(xml(row(calendar,"")));};
        var initial=engine(cache,network);initial.run("dav");initial.projected();changed.set(true);assertThrows(Exception.class,()->engine(cache,network).run("dav"));changed.set(false);requests.clear();engine(cache,network).run("dav");assertEquals(4,requests.size());denied.set(true);requests.clear();assertEquals("PERMISSION",assertThrows(NativeLoginFlow.Failure.class,()->engine(cache,network).run("dav")).code);assertEquals(3,requests.size());
    }
    @Test public void pendingProofCannotPublishAfterSameSizeSameTimestampWriteOrLateCancellation()throws Exception{
        NativeResourceCache cache=cache();var item=entry("dav",calendar,calendar+"a.ics","\"a\"","one");cache.put(item);
        var proof=cache.prepareInventory(calendar,"a".repeat(64),"sync-token","one",List.of(new NativeResourceCache.Metadata(item.href(),item.etag())));assertNotNull(proof);
        var directory=new java.io.File(temporary.getRoot(),NativeLoginFlow.digest("account"));var resource=new java.io.File(directory,NativeLoginFlow.digest("dav\0"+calendar+"\0"+item.href())+".json");long timestamp=resource.lastModified();
        cache.put(entry("dav",calendar,item.href(),item.etag(),"two"));assertTrue(resource.setLastModified(timestamp));cache.commitInventory(proof);assertNull(cache.reuseInventory(calendar,"a".repeat(64),"sync-token","one"));
        AtomicBoolean permitted=new AtomicBoolean(true);var guarded=new NativeResourceCache(temporary.getRoot(),"guarded",base,()->{if(!permitted.get())throw NativeSyncPolicy.failure("CANCELLED","fixture");});
        var empty=guarded.prepareInventory(calendar,"a".repeat(64),"sync-token","one",List.of());permitted.set(false);assertEquals("CANCELLED",assertThrows(NativeLoginFlow.Failure.class,()->guarded.commitInventory(empty)).code);permitted.set(true);assertNull(guarded.reuseInventory(calendar,"a".repeat(64),"sync-token","one"));
    }
    @Test public void coldWarmStageOpensNoRawFilesFor512PublishedUnchangedResources()throws Exception{
        NativeResourceCache cache=cache();StringBuilder listing=new StringBuilder(row(calendar,""));
        for(int index=0;index<512;index++){String href=calendar+index+".ics",etag="\""+index+"\"";cache.put(entry("dav",calendar,href,etag,"BEGIN:VCALENDAR\nEND:VCALENDAR"));listing.append(row(href,"<d:getetag>&quot;"+index+"&quot;</d:getetag>"));}
        List<String> requests=new ArrayList<>();NativeSyncEngine.Network network=(url,m,h,b,max,r)->{requests.add(url);var discovery=tokenDiscovery(url,"one","");return discovery!=null?discovery:reply(xml(listing.toString()));};
        var initial=engine(cache,network);initial.run("dav");initial.projected();assertEquals(512,cache.ioCounts().metadataReads());
        // One stat pass constructs the proof, and one checks it at publication.
        assertEquals(1024,cache.revisionChecks());
        forgetResourceIndexes();requests.clear();NativeResourceCache cold=cache();engine(cold,network).run("dav");assertEquals(3,requests.size());assertEquals(new NativeResourceCache.IoCounts(0,0),cold.ioCounts());
    }
    @Test public void backgroundWarmsOnlyProjectedCalendarsAndKeepsTasksCollections()throws Exception{
        String home=base+"/remote.php/dav/calendars/user/", deck=home+"app-generated--deck--board/", journal=home+"journal/", tasks=home+"tasks/";
        String type="<d:resourcetype><d:collection/><c:calendar/></d:resourcetype>";
        String components="<c:supported-calendar-component-set><c:comp name='%s'/></c:supported-calendar-component-set>";
        String inventory=row(home,"<d:resourcetype><d:collection/></d:resourcetype>")+row(home+"unknown/",type)+row(deck,type+String.format(components,"VEVENT"))+
                row(journal,type+String.format(components,"VJOURNAL"))+row(tasks,type+String.format(components,"VTODO"))+
                row(calendar,type+String.format(components,"VEVENT"));
        List<String> listed=new ArrayList<>();
        var reader=engine(cache(),(url,method,headers,body,max,remaining)->{
            if(url.equals(home))return reply(xml(inventory));
            var discovery=discovery(url);if(discovery!=null)return discovery;
            listed.add(url);
            return reply(xml(row(url,"<d:resourcetype><d:collection/></d:resourcetype>")));
        });
        reader.run("dav");
        assertEquals(List.of(calendar,tasks),listed);
    }

    @Test public void nativeProofRejectsDifferentRawValidatorEvenWithTheRightFilename()throws Exception{
        var cache=cache();var item=entry("dav",calendar,calendar+"event.ics","\"saved\"","body");cache.put(item);
        assertNull(cache.prepareInventory(calendar,"a".repeat(64),"sync-token","one",List.of(new NativeResourceCache.Metadata(item.href(),"\"other\""))));
        assertNotNull(cache.prepareInventory(calendar,"a".repeat(64),"sync-token","one",List.of(new NativeResourceCache.Metadata(item.href(),item.etag()))));
    }
    @Test public void deadlineWhileVerifyingLocalFilesPreservesTheLastCalendarToken()throws Exception{
        var saved=cache();String properties="a".repeat(64);
        var item=entry("dav",calendar,calendar+"event.ics","\"one\"","body");
        saved.put(item);
        saved.commitInventory(saved.prepareInventory(calendar,properties,"sync-token","token",
                List.of(new NativeResourceCache.Metadata(item.href(),item.etag()))));
        var checks=new AtomicLong();
        var interrupted=new NativeResourceCache(temporary.getRoot(),"account",base,()->{
            if(checks.incrementAndGet()==3)throw NativeSyncPolicy.failure("TIMEOUT","Test deadline.");
        });
        assertEquals("TIMEOUT",assertThrows(NativeLoginFlow.Failure.class,()->interrupted.verifiedInventory(calendar)).code);
        assertNotNull(saved.reuseInventory(calendar,properties,"sync-token","token"));
    }

    @Test public void denialCorruptResourceAndAccountReplacementInvalidateInventoryReuse()throws Exception{
        NativeResourceCache cache=cache();var item=entry("dav",calendar,calendar+"a.ics","\"a\"","body");cache.put(item);String properties="a".repeat(64);
        var proof=cache.prepareInventory(calendar,properties,"sync-token","one",List.of(new NativeResourceCache.Metadata(item.href(),item.etag())));cache.commitInventory(proof);assertNotNull(cache.reuseInventory(calendar,properties,"sync-token","one"));
        var other=new NativeResourceCache(temporary.getRoot(),"another-account",base,()->{});assertNull(other.reuseInventory(calendar,properties,"sync-token","one"));
        cache.invalidateInventories("dav",calendar);assertNull(cache.reuseInventory(calendar,properties,"sync-token","one"));
        proof=cache.prepareInventory(calendar,properties,"sync-token","one",List.of(new NativeResourceCache.Metadata(item.href(),item.etag())));cache.commitInventory(proof);
        var directory=new java.io.File(temporary.getRoot(),NativeLoginFlow.digest("account"));var resource=new java.io.File(directory,NativeLoginFlow.digest("dav\0"+calendar+"\0"+item.href())+".json");Files.write(resource.toPath(),"broken".getBytes(StandardCharsets.UTF_8));assertNull(cache.reuseInventory(calendar,properties,"sync-token","one"));assertNull(cache.get(item.locator()));
        var pending=cache.prepareInventory(calendar,properties,"sync-token","one",List.of());cache.clear();cache.commitInventory(pending);assertNull(cache.reuseInventory(calendar,properties,"sync-token","one"));
    }

    @Test public void settingsAreStrictAndRestorationHasDocumentedDefaults() throws Exception {
        assertEquals(new NativeSyncPolicy.Settings(0, 240, true), NativeSyncPolicy.settings(JsonParser.parseString("{\"caldavMinutes\":0,\"deckMinutes\":240,\"wifiOnly\":true}").getAsJsonObject(), true));
        assertEquals(new NativeSyncPolicy.Settings(360, 60, true), NativeSyncPolicy.settings(JsonParser.parseString("{\"caldavMinutes\":360,\"deckMinutes\":60,\"wifiOnly\":true}").getAsJsonObject(), true));
        assertEquals(NativeSyncPolicy.Settings.defaults(), NativeSyncPolicy.settings(JsonParser.parseString("{\"caldavMinutes\":1}").getAsJsonObject(), false));
        assertThrows(NativeLoginFlow.Failure.class, () -> NativeSyncPolicy.settings(JsonParser.parseString("{\"caldavMinutes\":15.5,\"deckMinutes\":15,\"wifiOnly\":false}").getAsJsonObject(), true));
        assertThrows(NativeLoginFlow.Failure.class, () -> NativeSyncPolicy.settings(JsonParser.parseString("{\"caldavMinutes\":15,\"deckMinutes\":15,\"wifiOnly\":false,\"extra\":true}").getAsJsonObject(), true));
    }
    @Test public void locatorsRejectAnotherServerTraversalAndWrongSource() throws Exception {
        NativeSyncPolicy.locator(base, new NativeSyncPolicy.Locator("dav", calendar, calendar + "a.ics"));
        assertThrows(Exception.class, () -> NativeSyncPolicy.locator(base, new NativeSyncPolicy.Locator("dav", calendar, "https://evil.example/a.ics")));
        assertThrows(Exception.class, () -> NativeSyncPolicy.locator(base, new NativeSyncPolicy.Locator("dav", calendar, calendar + "nested/a.ics")));
        assertThrows(Exception.class, () -> NativeSyncPolicy.locator(base, new NativeSyncPolicy.Locator("dav", calendar, calendar + "%2e%2e/a.ics")));
        assertThrows(Exception.class, () -> NativeSyncPolicy.locator(base, new NativeSyncPolicy.Locator("deck", board, board + "/cards")));
    }
    @Test public void cacheRoundTripIsAccountBoundAndUtf8Validated() throws Exception {
        NativeResourceCache first = cache(); NativeSyncPolicy.Entry value = entry("dav", calendar, calendar + "a.ics", "\"a\"", "ő😀");
        first.put(value); assertEquals(value, first.get(value.locator()));
        NativeResourceCache other = new NativeResourceCache(temporary.getRoot(), "other-account", base, () -> {}); assertNull(other.get(value.locator()));
        assertThrows(Exception.class, () -> first.put(new NativeSyncPolicy.Entry(1, "dav", calendar, calendar + "b.ics", "\"a\"", "ő", 1)));
    }
    @Test public void cacheValidatorsRejectWeakDavBareDeckAndFractionalFields() throws Exception {
        assertThrows(Exception.class, () -> cache().put(entry("dav", calendar, calendar + "a.ics", "W/\"a\"", "body")));
        assertThrows(Exception.class, () -> cache().put(entry("deck", board, board + "/stacks", "bare", "[]")));
        assertFalse(NativeSyncPolicy.cacheEtag("deck", "\"" + "a".repeat(1000) + "\""));
        assertThrows(Exception.class, () -> NativeSyncPolicy.parseEntry(JsonParser.parseString("{\"version\":1.5,\"kind\":\"deck\",\"collection\":\"x\",\"href\":\"x\",\"etag\":\"x\",\"body\":\"[]\",\"bytes\":2}").getAsJsonObject()));
        assertThrows(Exception.class, () -> NativeSyncPolicy.parseEntry(JsonParser.parseString("{\"version\":1,\"kind\":\"deck\",\"collection\":\"x\",\"href\":\"x\",\"etag\":\"x\",\"body\":\"[]\",\"bytes\":2.5}").getAsJsonObject()));
    }
    @Test public void unchangedDavBodyIsReusedOnlyAfterFreshInventory() throws Exception {
        NativeResourceCache cache = cache(); cache.put(entry("dav", calendar, calendar + "a.ics", "\"same\"", "BEGIN:VCALENDAR\nEND:VCALENDAR"));
        List<String> requests = new ArrayList<>();
        engine(cache, (url, method, headers, body, max, remaining) -> {
            requests.add(method + " " + url); NativeSyncEngine.Reply discovery = discovery(url); if (discovery != null) return discovery;
            if (url.equals(calendar)) return reply(xml(row(calendar, "<d:resourcetype><d:collection/></d:resourcetype>") + row(calendar + "a.ics", "<d:getetag>&quot;same&quot;</d:getetag>")));
            fail("Unchanged resource should not download"); return null;
        }).run("dav");
        assertEquals(4, requests.size()); assertTrue(requests.stream().allMatch(request -> request.startsWith("PROPFIND ")));
    }
    @Test public void partialDownloadPersistsCompletedPrefixAndResumeSkipsIt() throws Exception {
        NativeResourceCache cache = cache(); AtomicBoolean failSecond = new AtomicBoolean(true); List<String> gets = new ArrayList<>();
        NativeSyncEngine.Network network = (url, method, headers, body, max, remaining) -> {
            NativeSyncEngine.Reply discovery = discovery(url); if (discovery != null) return discovery;
            if (url.equals(calendar)) return reply(xml(row(calendar, "") + row(calendar + "a.ics", "<d:getetag>&quot;a&quot;</d:getetag>") + row(calendar + "b.ics", "<d:getetag>&quot;b&quot;</d:getetag>")));
            gets.add(url); assertEquals(List.of(url.endsWith("a.ics") ? "\"a\"" : "\"b\""), headers.get("If-Match"));
            if (url.endsWith("b.ics") && failSecond.get()) throw NativeSyncPolicy.failure("TIMEOUT", "fixture");
            return new NativeSyncEngine.Reply(200, Map.of("etag", url.endsWith("a.ics") ? "\"a\"" : "\"b\""), "BEGIN:VCALENDAR\nEND:VCALENDAR");
        };
        assertThrows(Exception.class, () -> engine(cache, network).run("dav")); assertNotNull(cache.get(new NativeSyncPolicy.Locator("dav", calendar, calendar + "a.ics")));
        failSecond.set(false); engine(cache, network).run("dav");
        assertEquals(1, gets.stream().filter(url -> url.endsWith("a.ics")).count()); assertEquals(2, gets.stream().filter(url -> url.endsWith("b.ics")).count());
    }
    @Test public void malformedInventoryNeverPrunesExistingResources() throws Exception {
        NativeResourceCache cache = cache(); NativeSyncPolicy.Entry old = entry("dav", calendar, calendar + "old.ics", "\"old\"", "old"); cache.put(old);
        assertThrows(Exception.class, () -> engine(cache, (url,m,h,b,max,r) -> { var discovery = discovery(url); return discovery != null ? discovery : reply("<d:multistatus"); }).run("dav"));
        assertEquals(old, cache.get(old.locator()));
    }
    @Test public void missingResourceTypeOrCollectionSelfCannotPrune() throws Exception {
        NativeResourceCache cache = cache(); NativeSyncPolicy.Entry old = entry("dav", calendar, calendar + "old.ics", "\"old\"", "old"); cache.put(old);
        String incomplete = xml("<d:response><d:href>" + calendar + "</d:href><d:propstat><d:prop><d:resourcetype/></d:prop><d:status>HTTP/1.1 404 Not Found</d:status></d:propstat></d:response>");
        assertThrows(Exception.class, () -> engine(cache, (url,m,h,b,max,r) -> url.equals(base + "/remote.php/dav/calendars/user/") ? reply(incomplete) : discovery(url)).run("dav"));
        assertEquals(old, cache.get(old.locator()));
        assertThrows(Exception.class, () -> engine(cache, (url,m,h,b,max,r) -> { var discovery = discovery(url); return discovery != null ? discovery : reply(xml(row(calendar + "a.ics", "<d:getetag>&quot;a&quot;</d:getetag>"))); }).run("dav"));
        assertEquals(old, cache.get(old.locator()));
    }
    @Test public void notesPagesFetchOnlyReadablePinnedBodies() throws Exception {
        var requests=new ArrayList<String>();
        engine(cache(),(url,method,headers,body,max,remaining)->{
            requests.add(url);assertEquals("GET",method);
            if(url.endsWith("&exclude=content"))return new NativeSyncEngine.Reply(200,Map.of("x-notes-chunk-cursor","next +"),"[{\"id\":1},{\"id\":2}]");
            if(url.endsWith("&chunkCursor=next+%2B"))return reply("[{\"id\":3}]");
            assertTrue(url.endsWith("/notes/2"));
            return reply("{\"id\":2,\"content\":\"Pinned\"}");
        }).readNotes(Set.of("2","99"));
        assertEquals(3,requests.size());
    }

    @Test public void directWidgetTagProofIsBoundedToAccessibleNoteFileIds() throws Exception {
        var methods=new ArrayList<String>();
        var resource=base+"/remote.php/dav/files/user/";
        String ns=" xmlns:oc='http://owncloud.org/ns'";
        var engine=new NativeSyncEngine(base,(url,method,headers,body,max,remaining)->{
            methods.add(method);
            if(method.equals("GET"))return reply("[{\"id\":1},{\"id\":2}]");
            if(method.equals("PROPFIND"))return reply(xml(row(url+"7","<oc:id"+ns+">7</oc:id><oc:display-name"+ns+">Sprint</oc:display-name>")));
            assertEquals(resource,url);
            NativeRequestPolicy.checkedRequest("direct",base,"user",url,method,headers,body);
            return reply(xml(row(url+"visible","<oc:fileid"+ns+">2</oc:fileid>")+row(url+"other","<oc:fileid"+ns+">75</oc:fileid>")));
        },cache(),()->{},()->0,(stage,done,total)->{},(url,reply)->{},true);
        engine.readNotes(Set.of());
        engine.readNoteMemberships(Set.of("Sprint"),"user");
        assertEquals(List.of("GET","PROPFIND","REPORT"),methods);
        var proof=engine.noteMemberships().get(0).getAsJsonObject();
        assertEquals("Sprint",proof.get("title").getAsString());
        assertEquals("[\"2\"]",proof.getAsJsonArray("fileIds").toString());
    }

    @Test public void failedIfMatchRefreshesInventoryBeforeRetryingOneMember() throws Exception {
        var checks=new java.util.concurrent.atomic.AtomicInteger();
        var seen=new ArrayList<String>();
        var cache=cache();
        engine(cache,(url,method,headers,body,max,r)->{
            var discovery=discovery(url);
            if(discovery!=null)return discovery;
            if(method.equals("PROPFIND")){
                String revision=checks.incrementAndGet()==1?"first":"updated";
                return reply(xml(row(calendar,"<d:resourcetype><d:collection/></d:resourcetype>")+row(calendar+"one.ics","<d:getetag>&quot;"+revision+"&quot;</d:getetag>")));
            }
            seen.add(headers.get("If-Match").get(0));
            assertEquals(List.of("identity"),headers.get("Accept-Encoding"));
            return seen.size()==1?new NativeSyncEngine.Reply(412,Map.of(),""):new NativeSyncEngine.Reply(200,Map.of("etag","\"updated\""),"BEGIN:VCALENDAR\r\nEND:VCALENDAR");
        }).run("dav");
        assertEquals(List.of("\"first\"","\"updated\""),seen);
        assertEquals("\"updated\"",cache.get(new NativeSyncPolicy.Locator("dav",calendar,calendar+"one.ics")).etag());
    }

    @Test public void deckCacheNeedsCompleteUniqueStacksAndCards() throws Exception {
        assertTrue(NativeSyncPolicy.completeDeckStacks(JsonParser.parseString("[{\"id\":1,\"title\":\"Empty\"}]")));
        assertFalse(NativeSyncPolicy.completeDeckStacks(JsonParser.parseString("[{\"id\":1,\"title\":\"Broken\",\"cards\":null}]")));
        assertTrue(NativeSyncPolicy.completeDeckStacks(JsonParser.parseString("[{\"id\":1,\"title\":\"Todo\",\"cards\":[{\"id\":2,\"title\":\"Work\"}]}]")));
        for (String body : List.of("[{\"id\":1}]", "[{\"id\":1,\"title\":\"Todo\",\"cards\":[{\"id\":2}]}]", "[{\"id\":1,\"title\":\"Todo\",\"cards\":[{\"id\":2,\"title\":\"A\"},{\"id\":2,\"title\":\"B\"}]}]")) assertThrows(Exception.class, () -> cache().put(entry("deck", board, board + "/stacks", "\"a\"", body)));
    }
    @Test public void missingValidatorDoesNotFailSuccessfulReadOrCertifyCache() throws Exception {
        NativeResourceCache cache = cache();
        engine(cache, (url,m,h,b,max,r) -> reply(url.endsWith("/boards?details=true") ? "[{\"id\":12}]" : "[]")).run("deck");
        assertNull(cache.get(new NativeSyncPolicy.Locator("deck", board, board + "/stacks")));
    }
    @Test public void completeInventoryRemovesOnlyMissingResources() throws Exception {
        NativeResourceCache cache = cache(); NativeSyncPolicy.Entry old = entry("dav", calendar, calendar + "old.ics", "\"old\"", "old"); cache.put(old);
        engine(cache, (url,m,h,b,max,r) -> { var discovery = discovery(url); return discovery != null ? discovery : reply(xml(row(calendar, "<d:resourcetype><d:collection/></d:resourcetype>"))); }).run("dav");
        assertNull(cache.get(old.locator()));
    }
    @Test public void deckUsesConditionalGetAndValidatedBodyOn304() throws Exception {
        NativeResourceCache cache = cache(); NativeSyncPolicy.Entry old = entry("deck", board, board + "/stacks", "W/\"abc\"", "[]"); cache.put(old);
        List<String> requests = new ArrayList<>();
        engine(cache, (url,m,h,b,max,r) -> { requests.add(url); if (url.endsWith("/boards?details=true")) return reply("[{\"id\":12}]"); assertEquals(List.of("W/\"abc\""), h.get("If-None-Match")); return new NativeSyncEngine.Reply(304, Map.of(), ""); }).run("deck");
        assertEquals(2, requests.size()); assertEquals(old, cache.get(old.locator()));
    }
    @Test public void deckStampVerifiesBoardsAndStacksEvenWithWeakOrMissingValidators() throws Exception {
        var resources=cache();
        var fixture=new Object(){
            String inventory="[{\"id\":12,\"title\":\"Production\"}]";
            String stacks="[{\"id\":2,\"title\":\"First\"}]";
            String etag="W/\"weak\"";
            int status=200;
        };
        NativeSyncEngine.Network remote=(url,m,h,b,max,r)->url.endsWith("/boards?details=true")?reply(fixture.inventory):
                new NativeSyncEngine.Reply(fixture.status,Map.of("etag",fixture.etag),fixture.status==304?"":fixture.stacks);
        var run=engine(resources,remote);
        run.run("deck");String initial=run.deckStamp();
        assertNotNull(initial);var key=run.changedBodies().get(0);
        run.verifyDeckBody(resources.get(key));
        fixture.status=304;run.run("deck");assertEquals(initial,run.deckStamp());
        fixture.inventory="[{\"id\":12,\"title\":\"Review\"}]";
        run.run("deck");String renamed=run.deckStamp();assertNotEquals(initial,renamed);
        fixture.status=200;fixture.stacks="[{\"id\":2,\"title\":\"Second\"}]";
        run.run("deck");assertNotEquals(renamed,run.deckStamp());
        assertThrows(NativeLoginFlow.Failure.class,()->run.verifyDeckBody(null));
        assertThrows(NativeLoginFlow.Failure.class,()->run.verifyDeckBody(entry("deck",board,key.href(),fixture.etag,"[]")));
        fixture.etag="";run.run("deck");String noTag=run.deckStamp();assertNotNull(noTag);assertTrue(run.changedBodies().isEmpty());
        run.run("deck");assertEquals(noTag,run.deckStamp());
        fixture.stacks="[]";run.run("deck");assertNotEquals(noTag,run.deckStamp());
        fixture.stacks="[{\"id\":2}]";assertThrows(Exception.class,()->run.run("deck"));assertNull(run.deckStamp());
        fixture.status=403;assertThrows(Exception.class,()->run.run("deck"));assertNull(run.deckStamp());
        fixture.inventory="[]";run.run("deck");assertNotNull(run.deckStamp());assertTrue(run.changedBodies().isEmpty());
    }
    @Test public void coldDeckPruneAndSnapshotDoNotOpenUnrelatedCalendarMetadata() throws Exception {
        var warm=cache();
        for(int i=0;i<100;i++)warm.put(entry("dav",calendar,calendar+i+".ics","\"rev\"","calendar body"));
        var present=entry("deck",board,board+"/stacks","\"ok\"","[]");
        String oldBoard=board+"3";var revoked=entry("deck",oldBoard,oldBoard+"/stacks","\"old\"","[]");
        warm.put(present);warm.put(revoked);forgetResourceIndexes();
        var cold=cache();cold.retain("deck",Set.of(board));
        var rows=new ArrayList<NativeSyncPolicy.Entry>();cold.visitSnapshot("deck",Set.of(),rows::add);
        assertEquals(List.of(present),rows);assertNull(cold.get(revoked.locator()));
        assertEquals(new NativeResourceCache.IoCounts(0,1),cold.ioCounts());
        var index=temporary.getRoot().toPath().resolve(NativeLoginFlow.digest("account")).resolve("deck-locators-v1.index");
        Files.write(index,"{\"collections\":[],\"checksum\":\"stale\"}".getBytes(StandardCharsets.UTF_8));forgetResourceIndexes();
        var recovery=cache();recovery.retain("deck",Set.of());
        assertNull(recovery.get(present.locator()));
        assertNotNull(recovery.get(new NativeSyncPolicy.Locator("dav",calendar,calendar+"0.ics")));
        assertTrue(recovery.ioCounts().metadataReads()>0);
        forgetResourceIndexes();cold=cache();cold.retain("deck",Set.of());
        assertEquals(new NativeResourceCache.IoCounts(0,0),cold.ioCounts());
    }
    @Test public void corruptCacheForcesReadAnd304CannotInventAResult() throws Exception {
        NativeResourceCache cache = cache();
        assertThrows(Exception.class, () -> engine(cache, (url,m,h,b,max,r) -> { if (url.endsWith("/boards?details=true")) return reply("[{\"id\":12}]"); assertFalse(h.containsKey("If-None-Match")); return new NativeSyncEngine.Reply(304, Map.of(), ""); }).run("deck"));
        assertNull(cache.get(new NativeSyncPolicy.Locator("deck", board, board + "/stacks")));
    }
    @Test public void budgetAndAccountCancellationStopLateWrites() throws Exception {
        AtomicLong now = new AtomicLong(); NativeResourceCache cache = cache();
        NativeSyncEngine engine = new NativeSyncEngine(base, (url,m,h,b,max,r) -> { now.set(90_001); return reply("[]"); }, cache, () -> {}, now::get, (s,c,t) -> {});
        NativeLoginFlow.Failure error = assertThrows(NativeLoginFlow.Failure.class, () -> engine.run("deck")); assertEquals("TIMEOUT", error.code);
        AtomicBoolean valid = new AtomicBoolean(true); NativeResourceCache protectedCache = new NativeResourceCache(temporary.getRoot(), "protected", base, () -> { if (!valid.get()) throw NativeSyncPolicy.failure("CANCELLED", "replaced"); });
        valid.set(false); assertEquals("CANCELLED", assertThrows(NativeLoginFlow.Failure.class, () -> protectedCache.put(entry("deck", board, board + "/stacks", "a", "[]"))).code);
    }
    @Test public void boundedCallerReturnsWhenExternalWorkHangs() throws Exception {
        AtomicBoolean cancelled = new AtomicBoolean(); long began = System.nanoTime();
        NativeLoginFlow.Failure error = assertThrows(NativeLoginFlow.Failure.class, () -> NativeDeadline.run(NativeDeadline.Lane.FOREGROUND, () -> { Thread.sleep(30_000); return 1; }, () -> cancelled.set(true), 25));
        assertEquals("TIMEOUT", error.code); assertTrue(cancelled.get()); assertTrue((System.nanoTime() - began) / 1_000_000 < 2000);
    }
    @Test public void externalEntitiesAndErrorInventoriesAreRejected() throws Exception {
        assertThrows(Exception.class, () -> NativeSyncEngine.parseDav("<!DOCTYPE x [<!ENTITY e SYSTEM 'file:///test'>]><d:multistatus xmlns:d='DAV:'>&e;</d:multistatus>"));
        assertThrows(Exception.class, () -> NativeSyncEngine.parseDav("<html>error</html>"));
        assertEquals(403, NativeSyncEngine.parseDav(xml("<d:response><d:href>" + calendar + "</d:href><d:status>HTTP/1.1 403 Forbidden</d:status></d:response>")).get(0).status());
    }
}

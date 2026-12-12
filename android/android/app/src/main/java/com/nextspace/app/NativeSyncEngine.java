package com.nextspace.app;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.StringReader;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.LongSupplier;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.xml.sax.InputSource;
import org.xml.sax.helpers.DefaultHandler;

/** Read-only native cache warmer. Shared JS remains the only normalized-record projector. */
final class NativeSyncEngine {
    record Reply(int status, Map<String, String> headers, String body) {}
    interface Network { Reply request(String url, String method, Map<String, List<String>> headers, String body, int maxBytes, long remainingMillis) throws Exception; }
    interface Progress { void update(String stage, int completed, int total) throws Exception; }
    interface InventoryReplay { void accept(String url, Reply reply) throws Exception; }
    interface ForegroundReceipt { boolean publish(String discoveryStamp,int collections) throws Exception; }
    private interface Listing { void send() throws Exception; }
    private final String base;
    private final Network network;
    private final NativeResourceCache cache;
    private final NativeResourceCache.Guard guard;
    private final LongSupplier clock;
    private final Progress progress;
    private final long deadline;
    private int completed;
    private final InventoryReplay replay;
    private boolean deferReplay;
    private final List<Listing> pendingListings=new ArrayList<>();
    private final List<NativeResourceCache.InventoryProof> pendingInventories = new ArrayList<>();
    private final boolean direct;
    private final List<String> discovery = new ArrayList<>();
    private boolean discovering, reusedAll, canSelectBodies, discoveryComplete=true;
    private int reusedCollections, deltaReports, fullListings, downloadedBodies;
    private int missingInventory, listingOnly, deltaFallback, unverifiableInventory;
    String readCounts(){
        var local=cache.ioCounts();
        return "reusedCollections="+reusedCollections+" deltaReports="+deltaReports
                +" fullListings="+fullListings+" downloadedBodies="+downloadedBodies
                +" missingInventory="+missingInventory+" listingOnly="+listingOnly
                +" deltaFallback="+deltaFallback+" unverifiableInventory="+unverifiableInventory
                +" cacheMetadataReads="+local.metadataReads()+" cacheBodyReads="+local.bodyReads();
    }
    private String deniedCollection;
    String deniedCollection(){return deniedCollection;}
    private final List<NativeSyncPolicy.Locator> changedBodies = new ArrayList<>();
    private final Map<String,java.util.function.Supplier<java.util.stream.Stream<String>>> davMembers=new LinkedHashMap<>();
    String discoveryStamp() throws Exception {return NativeLoginFlow.digest(String.join("\n",discovery));}
    private String deckStamp;
    private final Map<String,String> deckResourceStamps=new HashMap<>();
    String deckStamp(){return deckStamp;}
    void verifyDeckBody(NativeSyncPolicy.Entry value)throws Exception{
        if(deckStamp==null || value==null || !deckResourceStamp(value).equals(deckResourceStamps.get(value.href())))
            throw NativeSyncPolicy.failure("CONFLICT","Deck data changed before its saved view was ready.");
    }
    boolean reusedAll() {return reusedAll;}
    List<NativeSyncPolicy.Locator> changedBodies() {return canSelectBodies ? List.copyOf(changedBodies) : null;}
    List<NativeSyncPolicy.Locator> missingDavBodies(Set<String> requested)throws Exception{
        // A replay can ask for previously downloaded bodies after an interrupted
        // projection. Only this run's verified discovery and membership may supply them.
        Set<String> missing=new HashSet<>(requested);
        Set<NativeSyncPolicy.Locator> selected=new LinkedHashSet<>();
        for(var collection:davMembers.entrySet()){
            guard.check();
            if(missing.isEmpty())break;
            collection.getValue().get().forEach(href->{
                if(missing.remove(href))selected.add(new NativeSyncPolicy.Locator("dav",collection.getKey(),href));
            });
        }
        if(!missing.isEmpty())throw NativeSyncPolicy.failure("CONFLICT","The requested calendar resource is outside the verified listings.");
        return List.copyOf(selected);
    }
    NativeSyncEngine(String base, Network network, NativeResourceCache cache, NativeResourceCache.Guard guard, LongSupplier clock, Progress progress) {
        this(base,network,cache,guard,clock,progress,(url,reply)->{});
    }
    NativeSyncEngine(String base, Network network, NativeResourceCache cache, NativeResourceCache.Guard guard, LongSupplier clock, Progress progress, InventoryReplay replay) {
        this(base,network,cache,guard,clock,progress,replay,false);
        deferReplay=false;
    }
    NativeSyncEngine(String base, Network network, NativeResourceCache cache, NativeResourceCache.Guard guard, LongSupplier clock, Progress progress, InventoryReplay replay, boolean direct) {
        this.base = base.replaceAll("/+$", ""); this.network = network; this.cache = cache; this.guard = guard; this.clock = clock; this.progress = progress;
        this.replay=replay;this.direct=direct;this.deferReplay=true;
        deadline = clock.getAsLong() + NativeSyncPolicy.JOB_MILLIS;
    }
    void run(String kind) throws Exception {run(kind,null);}
    boolean run(String kind, ForegroundReceipt receipt) throws Exception {
        check();
        if ("dav".equals(kind)) {
            try { return dav(receipt); }
            catch(NativeLoginFlow.Failure changed){
                if(!"CONFLICT".equals(changed.code))throw changed;
                // Re-read discovery and membership before certifying a changed resource.
                // Reuse already verified body versions within the same deadline.
                check();
                changedBodies.clear();davMembers.clear();pendingListings.clear();pendingInventories.clear();discovery.clear();
                completed=0;discoveryComplete=true;discovering=false;
                progress.update("retry-changed-member",0,0);
                return dav(receipt);
            }
        }
        if ("deck".equals(kind)) {deck();return false;}
        throw NativeSyncPolicy.failure("VALIDATION", "Unknown background source.");
    }
    void projected()throws Exception{for(var proof:pendingInventories){guard.check();cache.commitInventory(proof);}pendingInventories.clear();}
    private void listing(String collection, java.util.function.Supplier<String> xml)throws Exception{
        Listing send=()->replay.accept(collection,new Reply(200,Map.of("content-type","application/xml"),xml.get()));
        if(deferReplay)pendingListings.add(send);
        else send.send();
    }
    void replayListings()throws Exception{
        for(var listing:pendingListings){guard.check();listing.send();}
        pendingListings.clear();
    }
    private void check() throws Exception {
        guard.check(); if (clock.getAsLong() >= deadline) throw NativeSyncPolicy.failure("TIMEOUT", "Background source check reached its 90-second budget. Saved downloads will be reused on the next check.");
    }
    private Reply request(String url, String method, Map<String, List<String>> headers, String body, int max) throws Exception {
        check(); NativeRequestPolicy.checkedTarget(base, url);
        Reply result = network.request(url, method, headers, body, max, Math.min(NativeSyncPolicy.REQUEST_MILLIS, deadline - clock.getAsLong()));
        if(discovering)discovery.add(NativeLoginFlow.digest(url+"\0"+result.status()+"\0"+result.body()));
        check(); if (result.status() == 401) throw NativeSyncPolicy.failure("AUTH", "Nextcloud authorization expired. Reconnect to continue background checks.");
        return result;
    }
    private String url(String value) throws Exception {
        URI origin = new URI(base + "/"); URI resolved = origin.resolve(value); NativeRequestPolicy.checkedTarget(base, resolved.toString()); return resolved.toString();
    }
    private static void success(Reply reply) throws Exception {
        if (reply.status() == 403) throw NativeSyncPolicy.failure("PERMISSION", "Nextcloud denied access to this source. Review its permissions.");
        if (reply.status() < 200 || reply.status() >= 300) throw NativeSyncPolicy.failure("NEXTCLOUD", "Nextcloud could not complete the source check (HTTP " + reply.status() + "). Retry later.");
    }
    private List<DavRow> propfind(String url, String properties, int depth) throws Exception {
        Reply reply = request(url, "PROPFIND", Map.of("Depth", List.of(String.valueOf(depth)), "Content-Type", List.of("application/xml; charset=utf-8")),
                "<?xml version=\"1.0\"?><d:propfind xmlns:d=\"DAV:\" xmlns:c=\"urn:ietf:params:xml:ns:caldav\" xmlns:a=\"http://apple.com/ns/ical/\" xmlns:cs=\"http://calendarserver.org/ns/\"><d:prop>" + properties + "</d:prop></d:propfind>", NativeSyncPolicy.RESPONSE_BYTES);
        success(reply); List<DavRow> rows = parseDav(reply.body());
        if (rows.isEmpty()) throw NativeSyncPolicy.failure("FORMAT", "Nextcloud returned an empty calendar listing without its collection resource.");
        return rows;
    }
    private boolean dav(ForegroundReceipt receipt) throws Exception {
        discovering=true;
        progress.update("discovery", 0, 0);
        List<DavRow> principals = propfind(base + "/remote.php/dav/", "<d:current-user-principal/>", 0);
        String principal = propertyHref(principals, "current-user-principal");
        if (principal == null) throw NativeSyncPolicy.failure("FORMAT", "Nextcloud returned no calendar principal.");
        List<DavRow> homes = propfind(url(principal), "<c:calendar-home-set/><c:calendar-user-address-set/><c:schedule-outbox-URL/><d:displayname/>", 0);
        String home = propertyHref(homes, "calendar-home-set");
        if (home == null) throw NativeSyncPolicy.failure("FORMAT", "Nextcloud returned no calendar home.");
        String outbox = propertyHref(homes,"schedule-outbox-URL");
        if(outbox!=null && homes.stream().anyMatch(row->row.props.containsKey("calendar-user-address-set"))) {
            try {propfind(url(outbox),"<d:current-user-privilege-set/>",0);}
            catch(NativeLoginFlow.Failure unavailable) {discoveryComplete=false;if(!Set.of("PERMISSION","NEXTCLOUD").contains(unavailable.code))throw unavailable;}
        }
        List<DavRow> rows = propfind(url(home), "<d:displayname/><d:resourcetype/><d:owner/><c:supported-calendar-component-set/><d:current-user-privilege-set/><a:calendar-color/><d:sync-token/><cs:getctag/>", 1);
        requireCompleteInventory(rows, url(home));
        Set<String> collections = new HashSet<>(); Map<String,DavRow> collectionRows=new HashMap<>();
        for (DavRow row : rows) {
            if (row.status >= 400) throw NativeSyncPolicy.failure("PERMISSION", "Calendar discovery was incomplete. Existing cached sources were retained.");
            Element type = row.props.get("resourcetype");
            if (type == null || type.getElementsByTagNameNS("urn:ietf:params:xml:ns:caldav", "calendar").getLength() == 0) continue;
            String collection = url(row.href); if (!collection.endsWith("/")) collection += "/";
            if (!projectedCalendar(collection,row.props.get("supported-calendar-component-set"))) continue;
            NativeSyncPolicy.locator(base, new NativeSyncPolicy.Locator("dav", collection, collection + "validation.ics")); collections.add(collection);
            if(collectionRows.put(collection,row)!=null)discoveryComplete=false;
            boolean token=List.of("sync-token","getctag").stream().anyMatch(name->row.props.containsKey(name)&&!row.props.get(name).getTextContent().isBlank());
            if(!token)discoveryComplete=false;
        }
        discovering=false;reusedAll=true;canSelectBodies=true;
        // The foreground receipt certifies the displayed rows, not a local raw-file
        // inventory. Preserve the existing warmer on a missing or changed proof.
        if (direct && receipt!=null && discoveryComplete && !collections.isEmpty()
                && receipt.publish(foregroundDiscoveryStamp(discovery),collections.size())) return true;
        check(); cache.retain("dav", collections);
        for (String collection : collections.stream().sorted().toList()) {
            check();
            DavRow discovered=collectionRows.get(collection);String properties=properties(discovered);
            String tokenKind=discovered.props.containsKey("sync-token")&&!discovered.props.get("sync-token").getTextContent().isBlank()?"sync-token":discovered.props.containsKey("getctag")?"ctag":null;
            String token=tokenKind==null?null:discovered.props.get("sync-token".equals(tokenKind)?"sync-token":"getctag").getTextContent();
            var prior=cache.verifiedInventory(collection);
            if(prior!=null && prior.properties().equals(properties)&&prior.tokenKind().equals(tokenKind)&&prior.token().equals(token)){
                reusedCollections++;
                davMembers.put(collection,()->prior.resources().stream().map(NativeResourceCache.ResourceProof::href));
                completed+=prior.resources().size();progress.update("source-read",completed,completed);
                listing(collection,()->inventoryXml(prior));continue;
            }
            reusedAll=false;
            // A changed/absent token cannot leave an old completed token eligible after interruption.
            cache.invalidateInventory(collection);
            List<DavResource> inventory;
            Delta delta;
            try { boolean canReadDelta=direct && prior!=null && "sync-token".equals(tokenKind) && tokenKind.equals(prior.tokenKind());
                delta=canReadDelta?readDelta(collection,prior,token):null;
                if(delta==null){
                    if(prior==null)missingInventory++;
                    else if(canReadDelta)deltaFallback++;
                    else listingOnly++;
                    inventory=listResources(collection);
                }
                else inventory=delta.members;
            }
            catch (NativeLoginFlow.Failure error) {
                if ("PERMISSION".equals(error.code)) {deniedCollection=collection;cache.prune("dav", collection, Set.of());}
                throw error;
            }
            List<DavResource> reads;
            davMembers.put(collection,()->inventory.stream().map(item->item.locator.href()));
            int total = completed + inventory.size();
            Map<String, String> savedEtags = new HashMap<>();
            if(delta==null){
                Set<String> hrefs = new HashSet<>();
                for(var item:inventory)hrefs.add(item.locator.href());
                check();cache.prune("dav",collection,hrefs);
                for(var saved:cache.list("dav",collection))savedEtags.put(saved.href(),saved.etag());
                reads=inventory;
            }else{
                for(var removed:delta.removed){check();cache.remove(removed);}
                reads=delta.changed;
                completed+=inventory.size()-reads.size();
            }
            List<DavResource> needed=new ArrayList<>();
            for(var item:reads){
                if(NativeSyncPolicy.strongEtag(item.etag)&&item.etag.equals(savedEtags.get(item.locator.href())))completed++;
                else {needed.add(item);changedBodies.add(item.locator);}
            }
            boolean batchSupported=direct;
            for(int offset=0;offset<needed.size();){
                check();progress.update("source-read",completed,total);
                int end=offset;
                while(batchSupported&&end<needed.size()&&end-offset<4&&NativeSyncPolicy.strongEtag(needed.get(end).etag))end++;
                if(end-offset>1){
                    batchSupported=readBatch(collection,needed.subList(offset,end));
                    if(batchSupported){offset=end;continue;}
                }
                var resource=needed.get(offset++);
                var headers=new HashMap<String,List<String>>();
                headers.put("Accept-Encoding",List.of("identity"));
                if(NativeSyncPolicy.strongEtag(resource.etag))headers.put("If-Match",List.of(resource.etag));
                saveBody(resource,request(resource.locator.href(),"GET",headers,null,NativeSyncPolicy.DAV_BYTES));
            }
            var proof=cache.prepareInventory(collection,properties,tokenKind,token,inventory.stream().map(item->new NativeResourceCache.Metadata(item.locator.href(),item.etag)).toList());
            if(proof!=null)pendingInventories.add(proof);
            else unverifiableInventory++;
        }
        return false;
    }
    static String foregroundDiscoveryStamp(List<String> discovery) throws Exception {
        return NativeLoginFlow.digest(String.join("\n",discovery.stream().sorted().toList()));
    }
    private static boolean projectedCalendar(String collection, Element supported) throws Exception {
        // Deck's generated calendar duplicates the native board source. The foreground
        // excludes it, so it has neither a display projection nor a reusable bookmark.
        String path = new URI(collection).getPath();
        if (path.matches("(?i).*/app-generated--deck--[^/]+/?$")) return false;
        if (supported == null) return false;
        var components = supported.getElementsByTagNameNS("urn:ietf:params:xml:ns:caldav","comp");
        for (int i=0; i<components.getLength(); i++) {
            String name = ((Element)components.item(i)).getAttribute("name");
            if ("VEVENT".equals(name) || "VTODO".equals(name)) return true;
        }
        return false;
    }
    private void saveBody(DavResource resource,Reply reply)throws Exception {
        if(reply.status()==403){deniedCollection=resource.locator.collection();cache.remove(resource.locator);}
        if(reply.status()==412)throw NativeSyncPolicy.failure("CONFLICT","A calendar resource changed during the check. Retry to read its current version.");
        success(reply);
        String etag=reply.headers().getOrDefault("etag","");
        if(NativeSyncPolicy.strongEtag(resource.etag)&&!etag.isEmpty()&&!etag.equals(resource.etag))throw NativeSyncPolicy.failure("CONFLICT","A calendar resource changed during the check. Retry to read its current version.");
        if(reply.body().isEmpty())throw NativeSyncPolicy.failure("FORMAT","Nextcloud returned an empty calendar resource.");
        check();
        String cacheEtag=etag.isEmpty()?resource.etag:etag;
        if(NativeSyncPolicy.cacheEtag("dav",cacheEtag))cache.put(new NativeSyncPolicy.Entry(1,"dav",resource.locator.collection(),resource.locator.href(),cacheEtag,reply.body(),reply.body().getBytes(StandardCharsets.UTF_8).length));
        else cache.remove(resource.locator);
        downloadedBodies++;completed++;
    }

    private boolean readBatch(String collection,List<DavResource> requested)throws Exception{
        StringBuilder query=new StringBuilder("<c:calendar-multiget xmlns:d=\"DAV:\" xmlns:c=\"urn:ietf:params:xml:ns:caldav\"><d:prop><d:getetag/><c:calendar-data/></d:prop>");
        for(var item:requested)query.append("<d:href>").append(escaped(new URI(item.locator.href()).getRawPath())).append("</d:href>");
        query.append("</c:calendar-multiget>");
        var reply=request(collection,"REPORT",Map.of("Depth",List.of("1"),"Content-Type",List.of("application/xml; charset=utf-8")),query.toString(),NativeSyncPolicy.RESPONSE_BYTES);
        if(reply.status()==405||reply.status()==501)return false;
        if(reply.status()==403)deniedCollection=collection;
        success(reply);
        Map<String,DavRow> rows=new HashMap<>();
        for(var row:parseDav(reply.body())){
            String href=url(row.href);
            if(rows.put(href,row)!=null)throw NativeSyncPolicy.failure("FORMAT","Calendar multiget returned duplicate members.");
        }
        if(rows.size()!=requested.size())throw NativeSyncPolicy.failure("FORMAT","Calendar multiget returned an incomplete result.");
        for(var item:requested){
            var row=rows.get(item.locator.href());
            if(row==null)throw NativeSyncPolicy.failure("FORMAT","Calendar multiget returned unexpected members.");
            if(row.status==401)throw NativeSyncPolicy.failure("AUTH","Nextcloud authorization expired.");
            if(row.status!=200){if(row.status==403)deniedCollection=collection;success(new Reply(row.status,Map.of(),""));throw NativeSyncPolicy.failure("FORMAT","Calendar multiget returned an incomplete resource.");}
            var tag=row.props.get("getetag");var data=row.props.get("calendar-data");
            if(tag==null||!NativeSyncPolicy.strongEtag(tag.getTextContent())||data==null||!"urn:ietf:params:xml:ns:caldav".equals(data.getNamespaceURI()))throw NativeSyncPolicy.failure("FORMAT","Calendar multiget returned an incomplete resource.");
            saveBody(item,new Reply(200,Map.of("etag",tag.getTextContent()),data.getTextContent()));
        }
        return true;
    }
    private List<DavResource> listResources(String collection)throws Exception{
        fullListings++;
        var resources=propfind(collection, "<d:getetag/><d:resourcetype/>", 1);
        requireCompleteInventory(resources, collection);
        List<DavResource> inventory=new ArrayList<>();Set<String> hrefs=new HashSet<>();
        for(var row:resources) {
            String href=url(row.href);
            if(href.equals(collection)||(href+"/").equals(collection))continue;
            if(row.props.get("resourcetype").getElementsByTagNameNS("DAV:","collection").getLength()>0)throw NativeSyncPolicy.failure("FORMAT","A calendar listing unexpectedly contained a nested collection.");
            var locator=new NativeSyncPolicy.Locator("dav",collection,href);NativeSyncPolicy.locator(base,locator);
            if(!hrefs.add(href))throw NativeSyncPolicy.failure("FORMAT","Nextcloud returned duplicate calendar resources.");
            var etag=row.props.get("getetag");inventory.add(new DavResource(locator,etag==null?"":etag.getTextContent()));
        }
        return inventory;
    }
    private record Delta(List<DavResource> members,List<DavResource> changed,List<NativeSyncPolicy.Locator> removed) {}
    private Delta readDelta(String collection,NativeResourceCache.InventoryProof previous,String discoveredToken)throws Exception{
        deltaReports++;
        String query="<d:sync-collection xmlns:d=\"DAV:\"><d:sync-token>"+escaped(previous.token())+
                "</d:sync-token><d:sync-level>1</d:sync-level><d:prop><d:getetag/></d:prop></d:sync-collection>";
        Reply reply=request(collection,"REPORT",Map.of("Depth",List.of("0"),"Content-Type",List.of("application/xml; charset=utf-8")),query,NativeSyncPolicy.RESPONSE_BYTES);
        if(Set.of(404,405,501).contains(reply.status()))return null;
        if(reply.status()==403){
            Element error=null;
            try{error=parseRoot(reply.body());}catch(Exception malformed){/* An unrecognized denial is an access failure. */}
            if(error!=null && "DAV:".equals(error.getNamespaceURI()) && "error".equals(error.getLocalName()) && children(error,"valid-sync-token").size()==1)return null;
        }
        success(reply);
        Element document=parseRoot(reply.body());
        var changes=parseRows(document);var tokens=children(document,"sync-token");
        if(tokens.size()!=1||!discoveredToken.equals(tokens.get(0).getTextContent()))return null;
        Map<String,DavResource> merged=new LinkedHashMap<>();
        for(var resource:previous.resources())merged.put(resource.href(),new DavResource(new NativeSyncPolicy.Locator("dav",collection,resource.href()),resource.etag()));
        Set<String> seen=new HashSet<>();
        List<DavResource> changed=new ArrayList<>();
        List<NativeSyncPolicy.Locator> removed=new ArrayList<>();
        for(var row:changes){
            if(row.status==403||row.status==401)throw NativeSyncPolicy.failure(row.status==401?"AUTH":"PERMISSION","Nextcloud rejected access to this calendar.");
            String href=url(row.href);
            if(href.replaceAll("/+$","").equals(collection.replaceAll("/+$","")))return null;
            var locator=new NativeSyncPolicy.Locator("dav",collection,href);NativeSyncPolicy.locator(base,locator);
            if(!seen.add(href))throw NativeSyncPolicy.failure("FORMAT","Calendar changes contained duplicate members.");
            if(row.status==404){if(merged.remove(href)!=null)removed.add(locator);continue;}
            var tag=row.props.get("getetag");
            if(row.status!=200||tag==null||!NativeSyncPolicy.strongEtag(tag.getTextContent()))return null;
            var item=new DavResource(locator,tag.getTextContent());
            var old=merged.put(href,item);
            if(old==null||!old.etag.equals(item.etag))changed.add(item);
        }
        if(merged.size()>10000)throw NativeSyncPolicy.failure("LIMIT","Calendar inventory exceeds the background limit.");
        // The shared projector consumes the same verified membership as a Files listing.
        var members=new ArrayList<>(merged.values());
        listing(collection,()->inventoryXml(collection,members));
        return new Delta(members,changed,removed);
    }
    private static String escaped(String value){return value.replace("&","&amp;").replace("<","&lt;").replace(">","&gt;").replace("\"","&quot;");}
    private static String inventoryXml(NativeResourceCache.InventoryProof proof){
        return inventoryXml(proof.collection(),proof.resources().stream().map(r->new DavResource(new NativeSyncPolicy.Locator("dav",proof.collection(),r.href()),r.etag())).toList());
    }
    private static String inventoryXml(String collection,Iterable<DavResource> resources){
        StringBuilder xml=new StringBuilder("<d:multistatus xmlns:d=\"DAV:\"><d:response><d:href>").append(escaped(collection)).append("</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>");
        for(var resource:resources)xml.append("<d:response><d:href>").append(escaped(resource.locator.href())).append("</d:href><d:propstat><d:prop><d:resourcetype/><d:getetag>").append(escaped(resource.etag())).append("</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>");
        return xml.append("</d:multistatus>").toString();
    }
    private static String properties(DavRow row)throws Exception{
        StringBuilder value=new StringBuilder();for(String key:row.props.keySet().stream().sorted().toList()){value.append(key).append(':');canonical(row.props.get(key),value);}return NativeLoginFlow.digest(value.toString());
    }
    private static void canonical(Element element,StringBuilder value){
        value.append('{').append(element.getNamespaceURI()).append('}').append(element.getLocalName()).append('[');
        List<String> attributes=new ArrayList<>();for(int index=0;index<element.getAttributes().getLength();index++){Node attribute=element.getAttributes().item(index);if(!"http://www.w3.org/2000/xmlns/".equals(attribute.getNamespaceURI()))attributes.add("{"+attribute.getNamespaceURI()+"}"+attribute.getLocalName()+"="+attribute.getNodeValue());}
        attributes.stream().sorted().forEach(attribute->value.append(attribute.length()).append(':').append(attribute));value.append(']');
        for(Node node=element.getFirstChild();node!=null;node=node.getNextSibling()){if(node instanceof Element child)canonical(child,value);else if(node.getNodeValue()!=null&&!node.getNodeValue().isBlank())value.append(node.getNodeValue().length()).append(':').append(node.getNodeValue());}value.append('/');
    }
    private void deck() throws Exception {
        deckStamp=null;
        deckResourceStamps.clear();
        changedBodies.clear();
        canSelectBodies=false;
        progress.update("discovery", 0, 0);
        Reply boardsReply = request(base + "/index.php/apps/deck/api/v1.0/boards?details=true", "GET", Map.of(), null, NativeSyncPolicy.RESPONSE_BYTES); success(boardsReply);
        JsonElement parsed;
        try { parsed = JsonParser.parseString(boardsReply.body()); } catch (Exception malformed) { throw NativeSyncPolicy.failure("FORMAT", "Nextcloud returned an invalid Deck inventory."); }
        if (!parsed.isJsonArray()) throw NativeSyncPolicy.failure("FORMAT", "Nextcloud returned an incomplete Deck inventory.");
        Set<String> collections = new HashSet<>();
        for (JsonElement element : parsed.getAsJsonArray()) {
            if (!element.isJsonObject() || !element.getAsJsonObject().has("id")) throw NativeSyncPolicy.failure("FORMAT", "Nextcloud returned an invalid Deck board.");
            JsonObject board = element.getAsJsonObject(); String id = NativeSyncPolicy.nativeId(board.get("id"));
            if (id == null) throw NativeSyncPolicy.failure("FORMAT", "Nextcloud returned an invalid Deck board identity.");
            String collection = base + "/index.php/apps/deck/api/v1.0/boards/" + id;
            if (!collections.add(collection)) throw NativeSyncPolicy.failure("FORMAT", "Nextcloud returned duplicate Deck boards.");
        }
        check(); cache.retain("deck", collections);
        // Include board attributes, ordering, and the actual complete stack bodies.
        // An ETag alone cannot establish what an earlier local projection contained.
        List<String> contents=new ArrayList<>();
        contents.add(NativeLoginFlow.digest(boardsReply.body()));
        for (String collection : collections.stream().sorted().toList()) {
            check(); progress.update("source-read", completed, collections.size());
            NativeSyncPolicy.Locator key = new NativeSyncPolicy.Locator("deck", collection, collection + "/stacks");
            NativeSyncPolicy.Entry existing = cache.get(key);
            Map<String, List<String>> headers = existing != null && !existing.etag().isEmpty() ? Map.of("If-None-Match", List.of(existing.etag())) : Map.of();
            Reply reply = request(key.href(), "GET", headers, null, NativeSyncPolicy.RESPONSE_BYTES);
            if (reply.status() == 304 && existing != null && !existing.etag().isEmpty()) {
                String stamp=deckResourceStamp(existing);
                contents.add(stamp);deckResourceStamps.put(key.href(),stamp);
                changedBodies.add(key); completed++; continue;
            }
            if (reply.status() == 403) cache.remove(key);
            success(reply);
            NativeSyncPolicy.Entry entry = new NativeSyncPolicy.Entry(1, "deck", collection, key.href(), reply.headers().getOrDefault("etag", ""), reply.body(), reply.body().getBytes(StandardCharsets.UTF_8).length);
            check();
            if (NativeSyncPolicy.cacheEtag("deck", entry.etag())) {
                if (!entry.equals(existing)) cache.put(entry);
                changedBodies.add(key);
            }
            else { if (!NativeSyncPolicy.completeDeckStacks(JsonParser.parseString(reply.body()))) throw NativeSyncPolicy.failure("FORMAT", "Nextcloud returned invalid Deck stacks."); cache.remove(key); }
            String stamp=deckResourceStamp(entry);
            contents.add(stamp);
            if (NativeSyncPolicy.cacheEtag("deck", entry.etag())) deckResourceStamps.put(key.href(),stamp);
            completed++;
        }
        check();
        canSelectBodies=true;
        deckStamp=NativeLoginFlow.digest(String.join("\n",contents));
    }
    private static String deckResourceStamp(NativeSyncPolicy.Entry value)throws Exception{
        return NativeLoginFlow.digest(value.collection()+"\0"+value.etag()+"\0"+value.body());
    }
    private final Set<String> readableNotes=new HashSet<>();
    private JsonArray membershipProofs=new JsonArray();
    JsonArray noteMemberships(){return membershipProofs;}
    void readNotes(Set<String> pins) throws Exception {
        String endpoint=base+"/index.php/apps/notes/api/v1/notes";
        String cursor="", first=endpoint+"?chunkSize=200&exclude=content";
        Set<String> cursors=new HashSet<>(), matched=new HashSet<>();
        do {
            if(cursors.size()>=1000 || cursor.length()>2048 || !cursors.add(cursor))throw NativeSyncPolicy.failure("FORMAT","Invalid Notes continuation.");
            String target=cursor.isEmpty()?first:first+"&chunkCursor="+java.net.URLEncoder.encode(cursor,"UTF-8");
            Reply page=request(target,"GET",Map.of(),null,NativeSyncPolicy.RESPONSE_BYTES);
            success(page);
            JsonElement value=JsonParser.parseString(page.body());
            if(!value.isJsonArray())throw NativeSyncPolicy.failure("FORMAT","Invalid Notes inventory.");
            for(var item:value.getAsJsonArray()){
                if(!item.isJsonObject())throw NativeSyncPolicy.failure("FORMAT","Invalid Notes inventory member.");
                String id=NativeSyncPolicy.nativeId(item.getAsJsonObject().get("id"));
                if(id==null)throw NativeSyncPolicy.failure("FORMAT","Invalid Notes inventory member.");
                if(!readableNotes.add(id))throw NativeSyncPolicy.failure("FORMAT","Duplicate Notes inventory member.");
                if(pins.contains(id))matched.add(id);
            }
            completed+=value.getAsJsonArray().size();
            progress.update("source-read",completed,completed);
            cursor=page.headers().getOrDefault("x-notes-chunk-cursor","");
        }while(!cursor.isEmpty());
        noteDetails(matched);
    }

    void noteDetails(Set<String> noteIds)throws Exception{
        String endpoint=base+"/index.php/apps/notes/api/v1/notes";
        for(String id:noteIds) {
            if(!readableNotes.contains(id))continue;
            Reply detail=request(endpoint+"/"+id,"GET",Map.of(),null,NativeSyncPolicy.RESPONSE_BYTES);
            if(detail.status()==404 || detail.status()==403)throw NativeSyncPolicy.failure("CONFLICT","A visible note changed during the read.");
            success(detail);
        }
    }

    private List<DavRow> noteTagProperties(String endpoint,String properties)throws Exception{
        String body="<d:propfind xmlns:d='DAV:'><d:prop>"+properties+"</d:prop></d:propfind>";
        Reply reply=request(endpoint,"PROPFIND",Map.of("Depth",List.of("1"),"Content-Type",List.of("application/xml")),body,NativeSyncPolicy.RESPONSE_BYTES);
        success(reply);
        return parseDav(reply.body());
    }

    void readNoteMemberships(Set<String> filterNames,String username)throws Exception{
        if(filterNames.isEmpty()||readableNotes.isEmpty()||!direct)return;
        String dav=base+"/remote.php/dav/";
        var filterIds=new LinkedHashMap<String,JsonObject>();
        String tagProps="<oc:id xmlns:oc='http://owncloud.org/ns'/><oc:display-name xmlns:oc='http://owncloud.org/ns'/><oc:user-visible xmlns:oc='http://owncloud.org/ns'/><oc:user-assignable xmlns:oc='http://owncloud.org/ns'/><oc:can-assign xmlns:oc='http://owncloud.org/ns'/>";
        var missing=new java.util.LinkedHashMap<String,String>();
        for(String name:filterNames)missing.put(name.trim().toLowerCase(java.util.Locale.ROOT),name);
        List<DavRow> catalog;
        try {catalog=noteTagProperties(dav+"systemtags/",tagProps);}
        catch(NativeLoginFlow.Failure failure){
            if(!"PERMISSION".equals(failure.code))throw failure;
            catalog=List.of(); // Files tag access can be revoked while Notes remains readable.
        }
        for(var row:catalog){
            var id=row.props.get("id");var name=row.props.get("display-name");var visible=row.props.get("user-visible");
            if(row.status>=300||id==null||name==null||!id.getTextContent().matches("[1-9][0-9]{0,15}")||
                    visible!=null&&!Set.of("true","1").contains(visible.getTextContent())||!missing.containsKey(name.getTextContent().toLowerCase(java.util.Locale.ROOT)))continue;
            missing.remove(name.getTextContent().toLowerCase(java.util.Locale.ROOT));
            var proof=new JsonObject();proof.addProperty("id",id.getTextContent());proof.addProperty("title",name.getTextContent());
            var assign=row.props.getOrDefault("can-assign",row.props.get("user-assignable"));
            proof.addProperty("assignable",assign!=null && Set.of("true","1").contains(assign.getTextContent()));
            proof.add("fileIds",new JsonArray());filterIds.put(id.getTextContent(),proof);
        }
        // A proof covers the complete membership. Without bulk REPORT support,
        // keep the previous verified tags and continue loading visible excerpts.
        membershipProofs=new JsonArray();
        String files=dav+"files/"+java.net.URLEncoder.encode(username,"UTF-8").replace("+","%20")+"/";
        for(var entry:filterIds.entrySet()){
            Set<String> seen=new HashSet<>(), matches=new LinkedHashSet<>();
            for(int offset=0;offset<100000;offset+=500){
                String body=NativeRequestPolicy.noteTagReport(entry.getKey(),offset);
                Reply result=request(files,"REPORT",Map.of("Content-Type",List.of("application/xml")),body,NativeSyncPolicy.RESPONSE_BYTES);
                if(result.status()==405 || result.status()==501)break;
                if(result.status()==403){membershipProofs.add(entry.getValue());break;}
                success(result);
                var rows=parseDav(result.body());
                int previous=seen.size();
                for(var row:rows){
                    var file=row.props.get("fileid");
                    if(row.status<300 && file!=null){
                        String id=file.getTextContent();
                        seen.add(id);
                        if(readableNotes.contains(id))matches.add(id);
                    }
                }
                if(rows.size()<500 || matches.size()==readableNotes.size()){
                    matches.forEach(entry.getValue().getAsJsonArray("fileIds")::add);
                    membershipProofs.add(entry.getValue());
                    break;
                }
                if(previous==seen.size())break;
            }
        }
        for(String title:missing.values()){
            var missingTag=new JsonObject();missingTag.add("id",com.google.gson.JsonNull.INSTANCE);missingTag.addProperty("title",title);missingTag.add("fileIds",new JsonArray());
            membershipProofs.add(missingTag);
        }
    }

    record DavResource(NativeSyncPolicy.Locator locator, String etag) {}
    record DavRow(String href, int status, Map<String, Element> props) {}
    private void requireCompleteInventory(List<DavRow> rows, String collection) throws Exception {
        boolean self = false; Set<String> hrefs = new HashSet<>();
        for (DavRow row : rows) {
            String href = url(row.href); Element type = row.props.get("resourcetype");
            if (row.status >= 400 || type == null || !hrefs.add(href)) throw NativeSyncPolicy.failure("FORMAT", "Calendar inventory was incomplete. Existing cached resources were retained.");
            if (href.replaceAll("/+$", "").equals(collection.replaceAll("/+$", ""))) {
                if (self || type.getElementsByTagNameNS("DAV:", "collection").getLength() == 0) throw NativeSyncPolicy.failure("FORMAT", "Nextcloud returned an invalid calendar collection resource.");
                self = true;
            }
        }
        if (!self) throw NativeSyncPolicy.failure("FORMAT", "Calendar inventory omitted its collection resource. Existing cached resources were retained.");
    }
    static List<DavRow> parseDav(String xml) throws Exception {
        return parseRows(parseRoot(xml));
    }
    private static Element parseRoot(String xml) throws Exception {
        try {
            if (xml == null || xml.contains("<!DOCTYPE") || xml.contains("<!ENTITY")) throw new IllegalArgumentException();
            DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance(); factory.setNamespaceAware(true);
            factory.setExpandEntityReferences(false);
            var builder = factory.newDocumentBuilder();
            builder.setEntityResolver((publicId,systemId)->{throw new org.xml.sax.SAXException("External XML entities are unavailable.");});
            builder.setErrorHandler(new DefaultHandler());
            return builder.parse(new InputSource(new StringReader(xml))).getDocumentElement();
        } catch (Exception error) { throw NativeSyncPolicy.failure("FORMAT", "Nextcloud returned malformed calendar XML."); }
    }
    private static List<DavRow> parseRows(Element root)throws Exception {
        try {
            if (!"multistatus".equals(root.getLocalName()) || !"DAV:".equals(root.getNamespaceURI())) throw new IllegalArgumentException();
            List<DavRow> result = new ArrayList<>();
            for (Element response : children(root, "response")) {
                List<Element> hrefs = children(response, "href"); if (hrefs.size() != 1 || hrefs.get(0).getTextContent().isEmpty()) throw new IllegalArgumentException();
                Map<String, Element> props = new HashMap<>(); int status = 200;
                for (Element direct : children(response, "status")) status = status(direct.getTextContent());
                for (Element propstat : children(response, "propstat")) {
                    List<Element> statuses = children(propstat, "status"); if (statuses.size() != 1) throw new IllegalArgumentException();
                    int code = status(statuses.get(0).getTextContent());
                    if (code == 200) {
                        for (Element prop : children(propstat, "prop")) for (Node node = prop.getFirstChild(); node != null; node = node.getNextSibling()) if (node instanceof Element && (List.of("DAV:", "urn:ietf:params:xml:ns:caldav", "http://calendarserver.org/ns/", "http://apple.com/ns/ical/").contains(node.getNamespaceURI()) || "http://owncloud.org/ns".equals(node.getNamespaceURI()) && Set.of("id","display-name","fileid","user-visible","user-assignable","can-assign").contains(node.getLocalName()))) props.put(node.getLocalName(), (Element) node);
                    } else if (code != 404) status = code;
                }
                result.add(new DavRow(hrefs.get(0).getTextContent(), status, props));
            }
            return result;
        } catch (Exception error) { throw NativeSyncPolicy.failure("FORMAT", "Nextcloud returned a malformed or incomplete calendar listing."); }
    }
    private static int status(String value) { var match = java.util.regex.Pattern.compile("^HTTP/[^ ]+ ([1-5][0-9]{2})(?: .*|)$").matcher(value.trim()); if (!match.matches()) throw new IllegalArgumentException(); return Integer.parseInt(match.group(1)); }
    private static List<Element> children(Element parent, String name) { List<Element> result = new ArrayList<>(); for (Node node = parent.getFirstChild(); node != null; node = node.getNextSibling()) if (node instanceof Element && name.equals(node.getLocalName()) && "DAV:".equals(node.getNamespaceURI())) result.add((Element) node); return result; }
    private static String propertyHref(List<DavRow> rows, String name) { for (DavRow row : rows) { Element prop = row.props.get(name); if (prop != null) { var hrefs = prop.getElementsByTagNameNS("DAV:", "href"); if (hrefs.getLength() > 0) return hrefs.item(0).getTextContent(); } } return null; }
}

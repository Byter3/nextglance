package com.nextspace.app;

import com.google.gson.Gson;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileInputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

/** Device-private, per-resource atomic files. No source projection or cloud metadata is stored here. */
final class NativeResourceCache {
    interface Guard { void check() throws Exception; }
    interface AtomicReplace { boolean replace(File from, File to) throws Exception; }
    private static final java.util.concurrent.locks.ReentrantLock LOCK = new java.util.concurrent.locks.ReentrantLock();
    private static final Map<String, Map<String, NativeSyncPolicy.Locator>> INVENTORIES = new HashMap<>();
    private static final Map<String, Map<String, String>> VALIDATORS = new HashMap<>();
    record Metadata(String href, String etag) {}
    record ResourceProof(String href, String etag, String revision) {}
    record InventoryProof(int version, String collection, String properties, String tokenKind, String token, List<ResourceProof> resources, boolean complete, long mutation) {}
    private record DeckLocators(List<String> collections,String checksum) {}
    private static final int DECK_LOCATOR_BYTES=1024*1024;
    private static final Map<String,Long> MUTATIONS=new HashMap<>();
    private static final int INVENTORY_BYTES = 4 * 1024 * 1024;
    private static final class SizeIndex {final Map<String,Long> files=new HashMap<>();long bytes;}
    private static final Map<String, SizeIndex> SIZES = new HashMap<>();
    private final File root, directory;
    private final String base;
    private final Guard guard;
    private final AtomicReplace replace;
    private final Gson gson = new Gson();
    private boolean directoryReady;
    private int rawMetadataReads, rawBodyReads;
    record IoCounts(int metadataReads,int bodyReads){}
    IoCounts ioCounts(){return new IoCounts(rawMetadataReads,rawBodyReads);}
    NativeResourceCache(File root, String accountKey, String base, Guard guard) throws Exception {
        this(root,accountKey,base,guard,File::renameTo);
    }
    NativeResourceCache(File root, String accountKey, String base, Guard guard, AtomicReplace replace) throws Exception {
        this.root = root; this.base = base; this.guard = guard; this.replace = replace;
        directory = new File(root, NativeLoginFlow.digest(accountKey));
    }
    private File file(NativeSyncPolicy.Locator key) throws Exception {
        NativeSyncPolicy.locator(base, key);
        return validatedFile(key);
    }
    // Call only for locators already validated in this account's private index.
    private File validatedFile(NativeSyncPolicy.Locator key) throws Exception {
        return new File(directory, NativeLoginFlow.digest(key.kind() + "\0" + key.collection() + "\0" + key.href()) + ".json");
    }
    NativeSyncPolicy.Entry get(NativeSyncPolicy.Locator key) throws Exception {
        return locked(() -> readEntry(key, file(key)));
    }
    // file(key) validates the locator before deriving its private filename.
    // Comparing the stored locator to that exact key avoids reparsing both URLs.
    private NativeSyncPolicy.Entry readEntry(NativeSyncPolicy.Locator key, File file) throws Exception {
        guard.check();
        if (!file.isFile()) return null;
        NativeSyncPolicy.Entry entry;
        try {
            if (file.length() > NativeSyncPolicy.RESPONSE_BYTES * 6L + 65536) throw new IllegalArgumentException();
            rawBodyReads++;
            try (var reader = new InputStreamReader(new FileInputStream(file), StandardCharsets.UTF_8)) {
                entry = NativeSyncPolicy.parseEntry(com.google.gson.JsonParser.parseReader(reader).getAsJsonObject());
            }
            if (!entry.locator().equals(key)) throw new IllegalArgumentException();
            NativeSyncPolicy.checkBody(entry);
        } catch (NativeLoginFlow.Failure error) {
            if ("CANCELLED".equals(error.code)) throw error;
            delete(file); return null;
        } catch (Exception corrupt) { delete(file); return null; }
        guard.check();
        return entry;
    }
    List<NativeSyncPolicy.Entry> getMany(List<NativeSyncPolicy.Locator> keys) throws Exception {
        if(keys==null||keys.size()>32)throw NativeSyncPolicy.failure("VALIDATION","A cache lookup may contain at most 32 resources.");
        List<File> files=new ArrayList<>(keys.size());
        for (var key : keys) files.add(file(key));
        return locked(()->{
            List<NativeSyncPolicy.Entry> result=new ArrayList<>();long bytes=0;
            for (int index=0; index<keys.size(); index++) {
                var entry=readEntry(keys.get(index), files.get(index));
                if(entry!=null&&bytes+entry.bytes()>4*1024*1024)break;
                result.add(entry);if(entry!=null)bytes+=entry.bytes();
            }
            return result;
        });
    }
    List<Metadata> list(String kind, String collection) throws Exception {
        if(!"dav".equals(kind))throw NativeSyncPolicy.failure("VALIDATION","Only calendar metadata may be listed.");
        NativeSyncPolicy.locator(base,new NativeSyncPolicy.Locator(kind,collection,collection+"validation.ics"));
        return locked(()->{
            List<Metadata> result=new ArrayList<>();
            for(var indexed : new ArrayList<>(entries().entrySet())){
                var entry=indexed.getValue();
                guard.check();if(!kind.equals(entry.kind())||!collection.equals(entry.collection()))continue;
                File source=new File(indexed.getKey());if(!source.isFile()){delete(source);continue;}
                String etag=VALIDATORS.getOrDefault(directory.getAbsolutePath(),Map.of()).get(source.getAbsolutePath());
                if(NativeSyncPolicy.strongEtag(etag)){if(result.size()>=10000)throw NativeSyncPolicy.failure("LIMIT","The calendar cache inventory exceeds its limit.");result.add(new Metadata(entry.href(),etag));}
            }
            return result;
        });
    }
    interface SnapshotEntry { void accept(NativeSyncPolicy.Entry entry) throws Exception; }
    void visitSnapshot(String kind, Set<String> freshUrls, SnapshotEntry visitor) throws Exception {
        locked(() -> {
            long bytes = 0;
            int count = 0;
            Map<String,NativeSyncPolicy.Locator> candidates;
            if ("deck".equals(kind)) {
                candidates=new HashMap<>();
                for(String collection:deckCollections()){
                    var locator=deckLocator(collection);
                    candidates.put(validatedFile(locator).getAbsolutePath(),locator);
                }
            } else candidates=entries();
            for (var indexed : new ArrayList<>(candidates.entrySet())) {
                var locator = indexed.getValue();
                guard.check(); if (!kind.equals(locator.kind()) || freshUrls.contains(locator.href())) continue;
                var entry = readEntry(locator,new File(indexed.getKey())); if (entry == null) continue;
                bytes += entry.bytes();
                if (bytes > 64 * 1024 * 1024 || ++count > 10000) throw NativeSyncPolicy.failure("LIMIT", "Background projection reached its bounded resource limit.");
                visitor.accept(entry);
            }
            return null;
        });
    }
    void put(NativeSyncPolicy.Entry entry) throws Exception {
        locked(() -> {
            guard.check(); NativeSyncPolicy.entry(base, entry); File target = file(entry.locator());
            if ("dav".equals(entry.kind())) invalidateInventory(entry.collection());
            else {
                // Register before publishing the resource. Interrupted writes can leave an
                // extra candidate, but cannot leave a readable Deck body out of a purge.
                var known=deckCollections();
                if(known.add(entry.collection()))writeDeckCollections(known);
            }
            // Metadata comes before body, allowing prune/eviction to inspect only a tiny file prefix.
            com.google.gson.JsonObject object = new com.google.gson.JsonObject(); object.addProperty("version", 1); object.addProperty("kind", entry.kind()); object.addProperty("collection", entry.collection());
            object.addProperty("href", entry.href()); object.addProperty("etag", entry.etag()); object.addProperty("bytes", entry.bytes()); object.addProperty("body", entry.body());
            byte[] content = gson.toJson(object).getBytes(StandardCharsets.UTF_8);
            SizeIndex index=sizes();Map<String, Long> sizes=index.files;
            long total = index.bytes - sizes.getOrDefault(target.getAbsolutePath(), 0L) + content.length;
            if (content.length > NativeSyncPolicy.CACHE_BYTES) throw NativeSyncPolicy.failure("LIMIT", "The source cache resource is too large.");
            if (total > NativeSyncPolicy.CACHE_BYTES) {
                List<File> candidates = sizes.keySet().stream().filter(path -> !path.equals(target.getAbsolutePath())).map(File::new).sorted(Comparator.comparingLong(File::lastModified)).toList();
                for (File candidate : candidates) { long size = sizes.getOrDefault(candidate.getAbsolutePath(), 0L); delete(candidate); total -= size; if (total <= NativeSyncPolicy.CACHE_BYTES) break; }
            }
            File temporary = new File(directory, target.getName() + ".tmp");
            try {
                try (FileOutputStream output = new FileOutputStream(temporary)) { output.write(content); output.getFD().sync(); }
                guard.check();
                // rename(2) atomically replaces the old entry in the same private directory.
                if (!replace.replace(temporary,target)) throw NativeSyncPolicy.failure("CACHE_WRITE", "The source cache could not be saved.");
                index.bytes+=content.length-sizes.getOrDefault(target.getAbsolutePath(),0L);sizes.put(target.getAbsolutePath(), (long) content.length);
                Map<String, NativeSyncPolicy.Locator> inventory = INVENTORIES.get(directory.getAbsolutePath());
                if (inventory != null) inventory.put(target.getAbsolutePath(), entry.locator());
                Map<String,String> validators=VALIDATORS.get(directory.getAbsolutePath());if(validators!=null)validators.put(target.getAbsolutePath(),entry.etag());
            } finally { if (temporary.exists()) temporary.delete(); }
            return null;
        });
    }
    void remove(NativeSyncPolicy.Locator key) throws Exception { locked(() -> { guard.check(); if("dav".equals(key.kind()))invalidateInventory(key.collection());delete(file(key)); return null; }); }
    void prune(String kind, String collection, Set<String> hrefs) throws Exception {
        if("deck".equals(kind)){
            var key=new NativeSyncPolicy.Locator(kind,collection,collection+"/stacks");
            if(!hrefs.contains(key.href()))remove(key);
            return;
        }
        locked(() -> { for (var indexed : new ArrayList<>(entries().entrySet())) { guard.check(); var entry=indexed.getValue(); if (kind.equals(entry.kind()) && collection.equals(entry.collection()) && !hrefs.contains(entry.href())) delete(new File(indexed.getKey())); } return null; });
    }
    void retain(String kind, Set<String> collections) throws Exception {
        if("deck".equals(kind)){
            locked(()->{
                var known=deckCollections();
                Set<String> kept=new TreeSet<>();
                for(String collection:known){
                    guard.check();
                    var key=deckLocator(collection);
                    File target=validatedFile(key);
                    if(!collections.contains(key.collection()))delete(target);
                    else if(target.isFile())kept.add(collection);
                }
                if(!known.equals(kept))writeDeckCollections(kept);
                return null;
            });
            return;
        }
        locked(() -> { for (var indexed : new ArrayList<>(entries().entrySet())) { guard.check(); var entry=indexed.getValue(); if (kind.equals(entry.kind()) && !collections.contains(entry.collection())) delete(new File(indexed.getKey())); }
            if("dav".equals(kind)){
                Set<File> allowed=new java.util.HashSet<>();
                for(String collection:collections)allowed.add(inventoryFile(collection));
                File[] proofs=directory.listFiles(value->value.getName().endsWith(".inventory.json"));
                if(proofs!=null)for(File proof:proofs){guard.check();if(!allowed.contains(proof))delete(proof);}
            }
            return null; });
    }
    private NativeSyncPolicy.Locator deckLocator(String collection){
        return new NativeSyncPolicy.Locator("deck",collection,collection+"/stacks");
    }
    private File deckIndex(){return new File(directory,"deck-locators-v1.index");}
    private String deckChecksum(Set<String> collections)throws Exception{
        return NativeLoginFlow.digest(directory.getName()+"\n"+String.join("\n",collections));
    }
    // This index is only a locator for cache maintenance. Current access, server
    // membership, ETags and actual content are always verified independently.
    private Set<String> deckCollections()throws Exception{
        guard.check();
        File index=deckIndex();
        if(index.isFile() && index.length()<=DECK_LOCATOR_BYTES){
            try(var reader=new InputStreamReader(new FileInputStream(index),StandardCharsets.UTF_8)){
                var value=gson.fromJson(reader,DeckLocators.class);
                if(value!=null && value.collections()!=null && value.collections().size()<=10000){
                    Set<String> collections=new TreeSet<>();
                    for(String collection:value.collections()){
                        NativeSyncPolicy.locator(base,deckLocator(collection));
                        if(!collections.add(collection))throw new IllegalArgumentException();
                    }
                    if(deckChecksum(collections).equals(value.checksum()))return collections;
                }
            }catch(Exception invalid){
                if(invalid instanceof NativeLoginFlow.Failure known && "CANCELLED".equals(known.code))throw invalid;
            }
        }
        Set<String> collections=deckCollectionsFrom(entries());
        writeDeckCollections(collections);
        return collections;
    }
    private Set<String> deckCollectionsFrom(Map<String,NativeSyncPolicy.Locator> entries){
        Set<String> collections=new TreeSet<>();
        for(var entry:entries.values())if("deck".equals(entry.kind()))collections.add(entry.collection());
        return collections;
    }
    private void writeDeckCollections(Set<String> collections)throws Exception{
        File target=deckIndex();
        byte[] bytes=gson.toJson(new DeckLocators(List.copyOf(collections),deckChecksum(collections))).getBytes(StandardCharsets.UTF_8);
        if(collections.size()>10000 || bytes.length>DECK_LOCATOR_BYTES){delete(target);return;}
        File temporary=new File(directory,target.getName()+".tmp");
        try {
            try(var output=new FileOutputStream(temporary)){output.write(bytes);output.getFD().sync();}
            guard.check();
            if(!replace.replace(temporary,target))delete(target);
        }catch(java.io.IOException unavailable){
            // After a failed index expansion, a later prune must rediscover every candidate.
            delete(target);
        }finally{if(temporary.exists())temporary.delete();}
    }
    private File inventoryFile(String collection)throws Exception{
        NativeSyncPolicy.locator(base,new NativeSyncPolicy.Locator("dav",collection,collection+"validation.ics"));
        return new File(directory,NativeLoginFlow.digest(collection)+".inventory.json");
    }
    private String mutationKey(String collection){return directory.getAbsolutePath()+"\0"+collection;}
    void invalidateInventory(String collection)throws Exception{locked(()->{guard.check();MUTATIONS.merge(mutationKey(collection),1L,Long::sum);delete(inventoryFile(collection));return null;});}
    void invalidateInventories(String kind,String collection)throws Exception{
        if(!"dav".equals(kind))return;
        if(collection!=null){invalidateInventory(collection);return;}
        locked(()->{guard.check();String prefix=directory.getAbsolutePath()+"\0";for(String key:new ArrayList<>(MUTATIONS.keySet()))if(key.startsWith(prefix))MUTATIONS.merge(key,1L,Long::sum);
            File[] proofs=directory.listFiles(file->file.getName().endsWith(".inventory.json"));if(proofs!=null)for(File proof:proofs)delete(proof);return null;});
    }
    private int revisionChecks;
    int revisionChecks(){return revisionChecks;}
    private String resourceRevision(File value)throws java.io.IOException{
        revisionChecks++;
        if(android.os.Build.VERSION.SDK_INT < 26)return value.isFile()?value.lastModified()+":"+value.length():"missing";
        try {
            var file=java.nio.file.Files.readAttributes(value.toPath(), java.nio.file.attribute.BasicFileAttributes.class);
            return file.isRegularFile()?file.lastModifiedTime().toMillis()+":"+file.size():"missing";
        }catch(java.nio.file.NoSuchFileException absent){return "missing";}
    }
    private static final java.util.regex.Pattern FILE_REVISION=java.util.regex.Pattern.compile("[0-9]+:[0-9]+");
    private InventoryProof readInventory(File source)throws Exception{
        if(!source.isFile()||source.length()>INVENTORY_BYTES)throw new IllegalArgumentException();
        InventoryProof value;try(InputStreamReader reader=new InputStreamReader(new FileInputStream(source),StandardCharsets.UTF_8)){value=gson.fromJson(reader,InventoryProof.class);}
        if(value==null||value.version()!=1||!value.complete()||value.properties()==null||!value.properties().matches("[a-f0-9]{64}")||!Set.of("sync-token","ctag").contains(value.tokenKind())||value.token()==null||value.token().isBlank()||value.token().length()>4096||value.resources()==null||value.resources().size()>10000||!source.equals(inventoryFile(value.collection())))throw new IllegalArgumentException();
        String collectionPath=new java.net.URI(value.collection()).getRawPath(); // inventoryFile validated the collection above
        Set<String> seen=new java.util.HashSet<>();for(var resource:value.resources()){
            NativeSyncPolicy.checkDavMember(collectionPath,NativeRequestPolicy.checkedTarget(base,resource.href()));
            if(!seen.add(resource.href())||!NativeSyncPolicy.strongEtag(resource.etag())||resource.revision()==null||!FILE_REVISION.matcher(resource.revision()).matches())throw new IllegalArgumentException();
        }
        return value;
    }
    private boolean exactResources(InventoryProof value)throws Exception{
        // All legitimate writes/removals invalidate this collection's marker before
        // changing a resource. A certified inventory can therefore check exact file
        // revisions without opening every resource's JSON prefix in a cold process.
        for(var resource:value.resources()){
            guard.check();File source=validatedFile(new NativeSyncPolicy.Locator("dav",value.collection(),resource.href()));
            if(!resource.revision().equals(resourceRevision(source)))return false;
        }
        return true;
    }
    InventoryProof verifiedInventory(String collection)throws Exception{
        return locked(()->{
            guard.check();File source=inventoryFile(collection);if(!source.exists())return null;
              InventoryProof value;
              try { value=readInventory(source); }
              catch (RuntimeException | java.net.URISyntaxException invalid) {delete(source);return null;}
              catch (NativeLoginFlow.Failure invalid) {
                  if(!Set.of("SECURITY","VALIDATION","FORMAT").contains(invalid.code))throw invalid;
                  delete(source);return null;
              }
              // A deadline or interruption during file checks says nothing about the
              // proof's validity. Leave it available for the next scheduled attempt.
              if(exactResources(value))return value;
            delete(source);return null;
        });
    }
    InventoryProof reuseInventory(String collection,String properties,String tokenKind,String token)throws Exception{
        InventoryProof value=verifiedInventory(collection);
        return value!=null&&value.properties().equals(properties)&&value.tokenKind().equals(tokenKind)&&value.token().equals(token)?value:null;
    }
    InventoryProof prepareInventory(String collection,String properties,String tokenKind,String token,List<Metadata> inventory)throws Exception{
        return locked(()->{
            if(tokenKind==null||token==null||token.isBlank()||token.length()>4096||inventory.size()>10000)return null;
            List<ResourceProof> resources=new ArrayList<>();Set<String> seen=new java.util.HashSet<>();
            // This is only a pending proof. Shared headless publication must validate the
            // actual bodies before commit; do not parse every raw body twice here.
            var knownFiles=entries();
            var validators=VALIDATORS.getOrDefault(directory.getAbsolutePath(),Map.of());
            for(var item:inventory){guard.check();var key=new NativeSyncPolicy.Locator("dav",collection,item.href());File stored=validatedFile(key);
                if(!key.equals(knownFiles.get(stored.getAbsolutePath()))||!seen.add(item.href())||!NativeSyncPolicy.strongEtag(item.etag())||!item.etag().equals(validators.get(stored.getAbsolutePath())))return null;
                String revision=resourceRevision(stored);if("missing".equals(revision))return null;
                resources.add(new ResourceProof(item.href(),item.etag(),revision));
            }
            MUTATIONS.putIfAbsent(mutationKey(collection),0L);
            return new InventoryProof(1,collection,properties,tokenKind,token,List.copyOf(resources),true,MUTATIONS.getOrDefault(mutationKey(collection),0L));
        });
    }
    /** Called only after the shared headless projector has successfully published this pass. */
    void commitInventory(InventoryProof proof)throws Exception{
        locked(()->{
            guard.check();if(proof==null||proof.mutation()!=MUTATIONS.getOrDefault(mutationKey(proof.collection()),0L))return null;
            byte[] content=gson.toJson(proof).getBytes(StandardCharsets.UTF_8);if(content.length>INVENTORY_BYTES)return null;
            File target=inventoryFile(proof.collection());SizeIndex index=sizes();long old=index.files.getOrDefault(target.getAbsolutePath(),0L);
            if(index.bytes-old+content.length>NativeSyncPolicy.CACHE_BYTES)return null;
            File temporary=new File(directory,target.getName()+".tmp");
            try{try(FileOutputStream output=new FileOutputStream(temporary)){output.write(content);output.getFD().sync();}guard.check();if(!exactResources(proof))return null;
                if(!replace.replace(temporary,target))throw NativeSyncPolicy.failure("CACHE_WRITE","The calendar inventory checkpoint could not be saved.");
                index.bytes+=content.length-old;index.files.put(target.getAbsolutePath(),(long)content.length);
            }finally{if(temporary.exists())temporary.delete();}
            return null;
        });
    }
    void clear() throws Exception { locked(() -> { guard.check();invalidateInventories("dav",null); File[] files = directory.listFiles(); if (files != null) for (File file : files) { guard.check(); if (file.isFile()) delete(file); } INVENTORIES.remove(directory.getAbsolutePath()); VALIDATORS.remove(directory.getAbsolutePath()); return null; }); }
    private Map<String,NativeSyncPolicy.Locator> entries() throws Exception {
        guard.check();
        Map<String, NativeSyncPolicy.Locator> indexed = INVENTORIES.get(directory.getAbsolutePath());
        if (indexed != null) return indexed;
        // Files are exclusively owned by this cache. Scan prefixes once per process, then update
        // the index on atomic puts/deletes rather than reopening every resource for each calendar.
        Map<String, NativeSyncPolicy.Locator> result = new HashMap<>(); Map<String,String> validators=new HashMap<>(); File[] files = directory.listFiles();
        if (files == null) throw NativeSyncPolicy.failure("CACHE_READ","Source cache storage could not be listed.");
        for(File proofFile:files){
            guard.check();if(!proofFile.getName().matches("[a-f0-9]{64}\\.inventory\\.json"))continue;
            try{var proof=readInventory(proofFile);if(!exactResources(proof)){delete(proofFile);continue;}
                for(var resource:proof.resources()){var locator=new NativeSyncPolicy.Locator("dav",proof.collection(),resource.href());String path=validatedFile(locator).getAbsolutePath();result.put(path,locator);validators.put(path,resource.etag());}
            }catch(Exception invalid){if(invalid instanceof NativeLoginFlow.Failure known&&"CANCELLED".equals(known.code))throw invalid;delete(proofFile);}
        }
        for (File file : files) {
            guard.check(); if (!file.getName().matches("[a-f0-9]{64}\\.json")||result.containsKey(file.getAbsolutePath())) continue;
            try {
                if (file.length() > NativeSyncPolicy.RESPONSE_BYTES * 6L + 65536) throw new IllegalArgumentException();
                String kind = null, collection = null, href = null, etag = null;
                rawMetadataReads++;try (com.google.gson.stream.JsonReader reader = new com.google.gson.stream.JsonReader(new InputStreamReader(new FileInputStream(file), StandardCharsets.UTF_8))) {
                    reader.beginObject(); int fields = 0;
                    while (reader.hasNext() && ++fields <= 10) {
                        String name = reader.nextName(); if ("body".equals(name)) break;
                        switch (name) { case "kind": kind = reader.nextString(); break; case "collection": collection = reader.nextString(); break; case "href": href = reader.nextString(); break; case "etag": etag = reader.nextString(); break; default: reader.skipValue(); }
                    }
                }
                NativeSyncPolicy.Locator locator = new NativeSyncPolicy.Locator(kind, collection, href);
                NativeSyncPolicy.locator(base, locator); if (!file(locator).equals(file)) throw new IllegalArgumentException(); result.put(file.getAbsolutePath(), locator); if(NativeSyncPolicy.cacheEtag(kind,etag))validators.put(file.getAbsolutePath(),etag);
            } catch (Exception corrupt) { delete(file); }
        }
        guard.check(); INVENTORIES.put(directory.getAbsolutePath(), result); VALIDATORS.put(directory.getAbsolutePath(),validators);
        if(!deckIndex().exists())writeDeckCollections(deckCollectionsFrom(result));
        return result;
    }
    private <T> T locked(java.util.concurrent.Callable<T> work) throws Exception {
        try { LOCK.lockInterruptibly(); }
        catch (InterruptedException stopped) { Thread.currentThread().interrupt(); throw NativeSyncPolicy.failure("CANCELLED", "Local source cache work was stopped. Saved entries are preserved."); }
        try {
            guard.check();
            if (!directoryReady) {
                if (!directory.isDirectory()) {
                    if (!directory.mkdirs()) throw NativeSyncPolicy.failure("CACHE_WRITE", "Source cache storage is unavailable.");
                    writeDeckCollections(Set.of());
                }
                directoryReady=true;
            }
            return work.call();
        } finally { LOCK.unlock(); }
    }
    private SizeIndex sizes() {
        return SIZES.computeIfAbsent(root.getAbsolutePath(), ignored -> {
            SizeIndex found = new SizeIndex(); File[] accounts = root.listFiles();
            if (accounts != null) for (File account : accounts) { File[] files = account.listFiles(); if (files != null) for (File file : files) if (file.isFile() && file.getName().endsWith(".json")) {long size=file.length();found.files.put(file.getAbsolutePath(),size);found.bytes+=size;} }
            return found;
        });
    }
    private void delete(File file) throws Exception {
        guard.check();
        if(file.exists()&&file.getName().matches("[a-f0-9]{64}\\.json")){
            // Eviction may target another account's file. Invalidate its marker in
            // that same private directory before the resource disappears.
            NativeSyncPolicy.Locator locator=INVENTORIES.getOrDefault(file.getParentFile().getAbsolutePath(),Map.of()).get(file.getAbsolutePath());
            String kind=locator==null?null:locator.kind(),collection=locator==null?null:locator.collection();
            if(locator==null)try(com.google.gson.stream.JsonReader reader=new com.google.gson.stream.JsonReader(new InputStreamReader(new FileInputStream(file),StandardCharsets.UTF_8))){
                reader.beginObject();int fields=0;while(reader.hasNext()&&++fields<=10){String name=reader.nextName();if("body".equals(name))break;if("kind".equals(name))kind=reader.nextString();else if("collection".equals(name))collection=reader.nextString();else reader.skipValue();}
            }catch(Exception corrupt){kind=null;}
            if("dav".equals(kind)&&collection!=null){MUTATIONS.merge(file.getParentFile().getAbsolutePath()+"\0"+collection,1L,Long::sum);delete(new File(file.getParentFile(),NativeLoginFlow.digest(collection)+".inventory.json"));}
            else if(kind==null){File[] proofs=file.getParentFile().listFiles(value->value.getName().matches("[a-f0-9]{64}\\.inventory\\.json"));if(proofs!=null)for(File proof:proofs)delete(proof);}
        }
        if (file.exists() && !file.delete()) throw NativeSyncPolicy.failure("CACHE_WRITE", "A source cache entry could not be removed.");
        SizeIndex sizes = SIZES.get(root.getAbsolutePath()); if (sizes != null) {Long removed=sizes.files.remove(file.getAbsolutePath());if(removed!=null)sizes.bytes-=removed;}
        Map<String, NativeSyncPolicy.Locator> inventory = INVENTORIES.get(file.getParentFile().getAbsolutePath()); if (inventory != null) inventory.remove(file.getAbsolutePath());
        Map<String,String> validators=VALIDATORS.get(file.getParentFile().getAbsolutePath());if(validators!=null)validators.remove(file.getAbsolutePath());
    }
}

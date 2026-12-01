package com.nextspace.app;
import org.junit.Test;
import static org.junit.Assert.*;
import java.nio.file.Files;
import java.io.File;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
public class NativeCacheFileTest {
    @Test public void boundedCompressedTransferProducesOrdinarySlotAndRejectsBadLength()throws Exception{
        NativeCacheFile cache=cache(Files.createTempDirectory("compressed-cache").toFile());
        byte[] source="Fictional recurring event 😀".repeat(22000).getBytes(java.nio.charset.StandardCharsets.UTF_8);
        var buffer=new java.io.ByteArrayOutputStream();
        try(var gzip=new java.util.zip.GZIPOutputStream(buffer)){gzip.write(source);}
        byte[] compressed=buffer.toByteArray();
        String token=cache.begin(path,source.length,0,owner,guard);
        assertThrows(Exception.class,()->cache.appendGzip(path,token,0,owner,0,source.length-1,compressed,guard));
        assertThrows(Exception.class,()->cache.appendGzip(path,token,0,owner,0,source.length,new byte[]{1,2},guard));
        assertThrows(Exception.class,()->cache.appendGzip(path,token,0,owner,1,source.length,compressed,guard));
        cache.appendGzip(path,token,0,owner,0,source.length,compressed,guard);
        cache.commit(path,token,0,owner,guard);
        for(int i=0;i<source.length;i+=NativeCacheFile.CHUNK){
            int n=Math.min(NativeCacheFile.CHUNK,source.length-i);
            assertArrayEquals(Arrays.copyOfRange(source,i,i+n),cache.read(path,i,n,source.length,cache.revision(path),guard));
        }
    }
    @Test public void slotStatReturnsBoundedRevisionMatchedPrefixWithoutInterpretingEnvelope()throws Exception{
        File root=Files.createTempDirectory("cache-fixture").toFile();NativeCacheFile cache=cache(root);
        assertNull(cache.stat(path,guard).size());
        byte[] bytes=("{\"version\":1,\"generation\":27,\"value\":\""+"x".repeat(4096)+"\"}").getBytes(java.nio.charset.StandardCharsets.UTF_8);
        String token=cache.begin(path,bytes.length,0,owner,guard);cache.append(path,token,0,owner,0,bytes,guard);cache.commit(path,token,0,owner,guard);
        var stat=cache.stat(path,guard);assertEquals(Long.valueOf(bytes.length),stat.size());assertEquals(256,stat.prefix().length());assertTrue(stat.prefix().startsWith("{\"version\":1,\"generation\":27,"));
        assertEquals(cache.revision(path),stat.revision());assertArrayEquals(bytes,cache.read(path,0,bytes.length,stat.size(),stat.revision(),guard));
        cache.remove(path,guard);assertNotEquals(stat.revision(),cache.stat(path,guard).revision());
    }
    @Test public void slotStatStopsAtNonAsciiAndRejectsCancellation()throws Exception{
        NativeCacheFile cache=cache(Files.createTempDirectory("cache-fixture").toFile());byte[] bytes="headerőtail".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        String token=cache.begin(path,bytes.length,0,owner,guard);cache.append(path,token,0,owner,0,bytes,guard);cache.commit(path,token,0,owner,guard);
        assertEquals("header",cache.stat(path,guard).prefix());assertThrows(Exception.class,()->cache.stat(path,()->{throw new Exception("cancelled");}));
    }
    private final String path="cache/"+"a".repeat(64)+".0.json",owner="a".repeat(32);
    private final NativeCacheFile.Guard guard=()->{};
    private NativeCacheFile cache(File root){return new NativeCacheFile(root,new MemorySlots());}
    @Test public void commitRevisionAndSequentialBounds()throws Exception{
        File root=Files.createTempDirectory("cache-fixture").toFile();NativeCacheFile cache=cache(root);cache.owner(owner,1);
        String token=cache.begin(path,3,0,owner,guard);cache.append(path,token,0,owner,0,new byte[]{1,2,3},guard);cache.commit(path,token,0,owner,guard);
        String revision=cache.revision(path);assertArrayEquals(new byte[]{1,2,3},cache.read(path,0,3,3,revision,guard));
        token=cache.begin(path,3,0,owner,guard);cache.append(path,token,0,owner,0,new byte[]{4,5,6},guard);cache.commit(path,token,0,owner,guard);
        try{cache.read(path,0,3,3,revision,guard);fail();}catch(NativeLoginFlow.Failure expected){assertEquals("CACHE_FORMAT",expected.code);}
    }
    @Test public void removalAndWorkerReplacementRejectOldStage()throws Exception{
        NativeCacheFile cache=cache(Files.createTempDirectory("cache-fixture").toFile());cache.owner(owner,1);
        String token=cache.begin(path,1,0,owner,guard);cache.append(path,token,0,owner,0,new byte[]{1},guard);cache.remove(path,guard);
        try{cache.commit(path,token,0,owner,guard);fail();}catch(NativeLoginFlow.Failure expected){assertEquals("CANCELLED",expected.code);}
        cache.owner("b".repeat(32),2);try{cache.owner(owner,1);fail();}catch(NativeLoginFlow.Failure expected){assertEquals("CANCELLED",expected.code);}
    }
    @Test public void backgroundAndForegroundInstancesShareRevisionEvenAtEqualLengthAndTimestamp()throws Exception{
        File root=Files.createTempDirectory("cache-fixture").toFile();MemorySlots slots=new MemorySlots();NativeCacheFile first=new NativeCacheFile(root,slots),background=new NativeCacheFile(root,slots);
        String token=first.begin(path,1,0,owner,guard);first.append(path,token,0,owner,0,new byte[]{1},guard);first.commit(path,token,0,owner,guard);
        String before=first.revision(path);
        token=background.begin(path,1,0,owner,guard);background.append(path,token,0,owner,0,new byte[]{2},guard);background.commit(path,token,0,owner,guard);
        assertNotEquals(before,first.revision(path));assertEquals(background.revision(path),first.revision(path));
    }
    @Test public void freshStoreIgnoresLegacyFilesAndCleansOnlyNewOrphanStages()throws Exception{
        File root=Files.createTempDirectory("cache-fixture").toFile(),dir=new File(root,"nextglance-slot-staging");dir.mkdirs();
        File orphan=new File(dir,"stage-11111111-1111-4111-8111-111111111111"),slot=new File(root,path);
        Files.write(orphan.toPath(),new byte[]{1});orphan.setLastModified(System.currentTimeMillis()-200000);
        Files.createDirectories(slot.toPath().getParent());Files.write(slot.toPath(),new byte[]{2});
        NativeCacheFile cache=cache(root);assertNull(cache.size(path));assertFalse(orphan.exists());assertTrue(slot.exists());
        try{cache.size("../private");fail();}catch(NativeLoginFlow.Failure expected){assertEquals("SECURITY",expected.code);}
    }
    @Test public void incompleteAndOutOfOrderWritesNeverReplaceCommittedFile()throws Exception{
        NativeCacheFile cache=cache(Files.createTempDirectory("cache-fixture").toFile());String token=cache.begin(path,3,0,owner,guard);
        try{cache.append(path,token,0,owner,1,new byte[]{1},guard);fail();}catch(NativeLoginFlow.Failure expected){assertEquals("CACHE_FORMAT",expected.code);}
        try{cache.commit(path,token,0,owner,guard);fail();}catch(NativeLoginFlow.Failure expected){assertEquals("CACHE_FORMAT",expected.code);}
        assertNull(cache.size(path));cache.abort(path,token,0,owner);
    }
    @Test public void aCancelledCommitDoesNotPublishItsStagedPayload() throws Exception{
        NativeCacheFile cache=cache(Files.createTempDirectory("cache-fixture").toFile());
        String token=cache.begin(path,1,0,owner,guard);cache.append(path,token,0,owner,0,new byte[]{1},guard);cache.commit(path,token,0,owner,guard);
        String revision=cache.revision(path);
        String incomplete=cache.begin(path,1,0,owner,guard);cache.append(path,incomplete,0,owner,0,new byte[]{2},guard);
        int[] guards={0};
        assertThrows(Exception.class,()->cache.commit(path,incomplete,0,owner,()->{if(++guards[0]>=2)throw new Exception("cancelled");}));
        assertArrayEquals(new byte[]{1},cache.read(path,0,1,1,revision,guard));
    }

    /** Storage-port fixture for the staging protocol. SQLite integration is exercised by the Android host. */
    static final class MemorySlots implements NativeCacheFile.SlotStore {
        private record Slot(byte[] bytes,String revision){}
        private final Map<String,Slot> slots=new HashMap<>();
        @Override public NativeCacheFile.Header header(String path){
            Slot slot=slots.get(path);
            return slot==null?new NativeCacheFile.Header(null,"missing"):new NativeCacheFile.Header((long)slot.bytes.length,slot.revision);
        }
        @Override public byte[] read(String path,long offset,int length,long expected,String revision)throws Exception{
            Slot slot=slots.get(path);
            if(slot==null||slot.bytes.length!=expected||!slot.revision.equals(revision))
                throw new NativeLoginFlow.Failure("CACHE_FORMAT","Saved cache changed while being read.");
            return Arrays.copyOfRange(slot.bytes,(int)offset,(int)offset+length);
        }
        @Override public void write(String path,File stage,long length,NativeCacheFile.Guard guard)throws Exception{
            byte[] bytes=Files.readAllBytes(stage.toPath());
            guard.check();
            slots.put(path,new Slot(bytes,UUID.randomUUID().toString()));
        }
        @Override public void remove(String path){ slots.remove(path); }
    }
}

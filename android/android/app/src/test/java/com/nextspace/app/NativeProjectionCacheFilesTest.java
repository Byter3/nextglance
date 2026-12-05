package com.nextspace.app;

import com.google.gson.JsonObject;
import java.util.*;
import org.junit.Test;
import static org.junit.Assert.*;

public class NativeProjectionCacheFilesTest {
    private static String slot(String family,int index){return "cache/"+family+"."+index+".json";}
    private static final String[] FAMILIES={"source","launch","journal","metadata"};
    private static Map<String,String> revisions(){
        var result=new LinkedHashMap<String,String>();
        for(String family:FAMILIES)for(int slot=0;slot<2;slot++)result.put(slot(family,slot),"r"+slot);
        return result;
    }
    private static NativeCacheFile.Stat stat(String path){
        boolean older=path.endsWith(".0.json");
        long length=path.contains("/source.")?33L<<20:path.contains("/launch.")?8L<<20:50L;
        return new NativeCacheFile.Stat(length,older?"r0":"r1","{\"version\":1,\"generation\":"+(older?11:12)+",\"value\":{");
    }
    @Test public void oversizedCombinedWorkspaceTransfersOneSourceAndBothEditHistories()throws Exception{
        JsonObject input=new JsonObject();var all=revisions();long limit=64L<<20;
        assertTrue(all.keySet().stream().mapToLong(path->stat(path).size()).sum()>limit);
        NativeProjectionCacheFiles.evaluate(input,all,"source","launch","metadata",NativeProjectionCacheFilesTest::stat,chosen->{
            assertTrue(chosen.keySet().stream().mapToLong(path->stat(path).size()).sum()<limit);
            assertEquals(Set.of(slot("source",1),slot("journal",0),slot("journal",1),slot("metadata",1)),chosen.keySet());
            assertEquals("[11,12]",input.get("launchRotation").toString());
            return new JsonObject();
        });
        assertEquals(8,all.size());
    }
    @Test public void rejectedSourceTriesExactlyItsOtherGenerationAndKeepsTheOriginalFence()throws Exception{
        var passes=new ArrayList<Set<String>>();var all=revisions();JsonObject input=new JsonObject();
        NativeProjectionCacheFiles.evaluate(input,all,"source","launch","metadata",NativeProjectionCacheFilesTest::stat,chosen->{
            passes.add(Set.copyOf(chosen.keySet()));
            JsonObject result=new JsonObject();
            if(passes.size()==1){assertTrue(input.get("sourceFallbackAvailable").getAsBoolean());result.addProperty("code","SOURCE_SLOT_REJECTED");}
            else assertFalse(input.has("sourceFallbackAvailable"));
            return result;
        });
        assertEquals(2,passes.size());assertTrue(passes.get(0).contains(slot("source",1)));assertFalse(passes.get(1).contains(slot("source",1)));
        assertTrue(passes.get(1).contains(slot("source",0)));assertEquals(8,all.size());
    }
    @Test public void metadataFallbackKeepsTheSelectedSourceAndBothAcknowledgedEditSlots()throws Exception{
        var all=revisions();var input=new JsonObject();var passes=new ArrayList<Set<String>>();
        NativeProjectionCacheFiles.evaluate(input,all,"source","launch","metadata",NativeProjectionCacheFilesTest::stat,chosen->{
            passes.add(Set.copyOf(chosen.keySet()));
            var result=new JsonObject();
            if(passes.size()==1)result.addProperty("code","METADATA_SLOT_REJECTED");
            return result;
        });
        assertEquals(2,passes.size());
        assertTrue(passes.get(0).contains(slot("metadata",1)));
        assertEquals(Set.of(slot("source",1),slot("journal",0),slot("journal",1),slot("metadata",0)),passes.get(1));
        assertFalse(input.has("metadataFallbackAvailable"));
        assertEquals(8,all.size());
    }
    @Test public void ambiguousGenerationRequiresBothBodiesAndRacedHeaderStopsBeforeProjection()throws Exception{
        var all=revisions();
        NativeProjectionCacheFiles.evaluate(new JsonObject(),all,"source",null,null,path->new NativeCacheFile.Stat(100L,all.get(path),"{\"version\":1,\"generation\":12,\"value\":{}"),chosen->{
            assertEquals(all,chosen);return new JsonObject();
        });
        assertThrows(NativeLoginFlow.Failure.class,()->NativeProjectionCacheFiles.evaluate(new JsonObject(),all,"source",null,null,
                path->new NativeCacheFile.Stat(100L,"changed","{}"),chosen->{fail();return null;}));
    }
}

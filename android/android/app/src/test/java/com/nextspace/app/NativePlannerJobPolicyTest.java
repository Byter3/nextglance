package com.nextspace.app;

import com.google.gson.JsonObject;
import org.junit.Test;
import static org.junit.Assert.*;

public class NativePlannerJobPolicyTest {
    private static final String BASE="https://example.invalid/nextcloud";
    private static final String FILES="/remote.php/dav/files/demo/Workspace";

    private static JsonObject request(String method,String path) {
        var call=new JsonObject();
        call.addProperty("url",BASE+path);
        call.addProperty("method",method);
        call.addProperty("maxBytes",1024);
        var headers=new JsonObject();
        if("PUT".equals(method)){
            headers.addProperty("Content-Type","application/json");
            headers.addProperty("If-Match","\"planner-previous\"");
            call.addProperty("body","{\"format\":\"nextspace-planner-document\"}");
        }
        call.add("headers",headers);
        return call;
    }

    @Test public void plannerWriteRequiresDurableReceiptAndStrongCondition() throws Exception {
        var call=request("PUT",FILES+"/Nextspace/manifest.json");
        assertThrows(NativeLoginFlow.Failure.class,()->NativePlannerJobPolicy.request(BASE,"demo",call,false));
        assertEquals("PUT",NativePlannerJobPolicy.request(BASE,"demo",call,true).method());
        call.getAsJsonObject("headers").remove("If-Match");
        assertThrows(NativeLoginFlow.Failure.class,()->NativePlannerJobPolicy.request(BASE,"demo",call,true));
        assertThrows(NativeLoginFlow.Failure.class,()->NativePlannerJobPolicy.request(BASE,"demo",request("MKCOL",FILES+"/Nextspace"),false));
        assertEquals("MKCOL",NativePlannerJobPolicy.request(BASE,"demo",request("MKCOL",FILES+"/Nextspace"),true).method());
    }

    @Test public void schedulerTargetsOnlySelectedPlannerAndIdentityDiscovery() throws Exception {
        assertEquals("GET",NativePlannerJobPolicy.request(BASE,"demo",request("GET","/ocs/v2.php/cloud/user?format=json"),false).method());
        assertEquals("GET",NativePlannerJobPolicy.request(BASE,"demo",request("GET",FILES+"/planner.json"),false).method());
        for(String path:new String[]{FILES+"/planner.json",FILES+"/Nextspace/view-preferences.json",
                FILES+"/Other.json","/remote.php/dav/files/other/Workspace/Nextspace/manifest.json",
                "/remote.php/dav/calendars/demo/inbox/work.ics","/ocs/v2.php/cloud/user?format=json"}) {
            assertThrows(NativeLoginFlow.Failure.class,()->NativePlannerJobPolicy.request(BASE,"demo",request("PUT",path),true));
        }
        assertThrows(NativeLoginFlow.Failure.class,()->NativePlannerJobPolicy.request(BASE,"demo",request("GET","/ocs/v2.php/cloud/user?format=xml"),false));
        var query=request("PROPFIND",FILES);
        query.getAsJsonObject("headers").addProperty("Depth","infinity");
        query.addProperty("body","<d:propfind xmlns:d=\"DAV:\"><d:allprop/></d:propfind>");
        assertThrows(NativeLoginFlow.Failure.class,()->NativePlannerJobPolicy.request(BASE,"demo",query,false));
    }

    @Test public void plannerJobIsDistinctFromSourceAndWidgetJobs() {
        assertNotEquals(NativeSyncRuntime.DAV_JOB,NativePlannerUploads.JOB);
        assertNotEquals(NativeSyncRuntime.DECK_JOB,NativePlannerUploads.JOB);
        assertNotEquals(671203,NativePlannerUploads.JOB);
        assertNotEquals(NativeWidgetRollover.JOB_ID,NativePlannerUploads.JOB);
    }

    @Test public void receiptMustBelongToThisAccount() throws Exception {
        String key="a".repeat(64);
        String envelope="{\"version\":1,\"value\":{\"version\":1,\"accountKey\":\""+key+"\"";
        assertFalse(NativePlannerJobPolicy.receipt(envelope+"}}",key));
        String receipt=envelope+",\"publication\":{\"hash\":\""+"b".repeat(64)+"\"}}}";
        assertTrue(NativePlannerJobPolicy.receipt(receipt,key));
        assertThrows(NativeLoginFlow.Failure.class,()->NativePlannerJobPolicy.receipt(receipt,"c".repeat(64)));
        assertTrue(NativePlannerJobPolicy.retry("PLANNER_WRITE_CHANGED"));
        assertFalse(NativePlannerJobPolicy.retry("PLANNER_OVERLAP"));
        assertFalse(NativePlannerJobPolicy.retry(null));
    }
}

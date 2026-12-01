package com.nextspace.app;
import static org.junit.Assert.*;
import com.google.gson.*;
import org.junit.Test;
public class NativeDiagnosticsTest {
    String report(){return "{\"format\":\"nextglance-diagnostics\",\"version\":1,\"platform\":\"android\",\"appVersion\":\"0.6.4\",\"summary\":{\"recording\":false,\"elapsedMs\":12,\"eventCount\":1,\"dropped\":0,\"canSaveFile\":true,\"stopReason\":\"manual\"},\"events\":[{\"atMs\":10,\"kind\":\"request\",\"method\":\"GET\",\"status\":200,\"durationMs\":8,\"success\":true}]}";}
    @Test public void onlyStrictBoundedEvidenceCanCrossExportBoundary()throws Exception{assertEquals(JsonParser.parseString(report()),JsonParser.parseString(NativeDiagnostics.checked(report())));}
    @Test public void acceptsPlannerFailureCodes() throws Exception {
        for (String code : new String[]{"PLANNER_READ_CHANGED", "PLANNER_WRITE_CHANGED", "PLANNER_OVERLAP"}) {
            JsonObject value = JsonParser.parseString(report()).getAsJsonObject();
            JsonObject event = value.getAsJsonArray("events").get(0).getAsJsonObject();
            event.addProperty("kind", "planner");
            event.addProperty("stage", "error");
            event.addProperty("code", code);
            assertEquals(value, JsonParser.parseString(NativeDiagnostics.checked(value.toString())));
        }
    }
    @Test public void acceptsFilesTransportCodeWithoutProviderText() throws Exception {
        JsonObject value = JsonParser.parseString(report()).getAsJsonObject();
        JsonObject event = value.getAsJsonArray("events").get(0).getAsJsonObject();
        event.remove("status");
        event.addProperty("stage", "error");
        event.addProperty("success", false);
        event.addProperty("code", "FILES_TRANSPORT");
        assertEquals(value, JsonParser.parseString(NativeDiagnostics.checked(value.toString())));
    }
    @Test public void onlyDocumentedRefreshTriggersAndCheckpointReasonsCanBeExported()throws Exception{
        JsonObject value=JsonParser.parseString(report()).getAsJsonObject();
        JsonObject event=value.getAsJsonArray("events").get(0).getAsJsonObject();
        event.addProperty("kind","source");
        event.addProperty("source","caldav");
        event.addProperty("stage","discovery");
        for(String trigger:new String[]{"manual","open","resume","timer","online","continuation","background"}){
            event.addProperty("trigger",trigger);
            assertEquals(value,NativeDiagnostics.report(value.toString()));
        }
        for(String reason:new String[]{"missing","rejected","access-changed","restored","membership-checked","revision-changed","expired-token","unsupported-report","change-report","coverage-changed","inventory-list"}){
            event.addProperty("checkpointReason",reason);
            assertEquals(value,NativeDiagnostics.report(value.toString()));
        }
        for(String field:new String[]{"trigger","checkpointReason"}){
            JsonObject invalid=value.deepCopy();
            invalid.getAsJsonArray("events").get(0).getAsJsonObject().addProperty(field,"https://calendar.example/private");
            assertThrows(Exception.class,()->NativeDiagnostics.report(invalid.toString()));
        }
    }
    @Test public void acceptsBoundedAndroidLifecycleAndMutationEvidence() throws Exception {
        JsonObject value = JsonParser.parseString(report()).getAsJsonObject();
        value.getAsJsonObject("summary").addProperty("elapsedMs", 86_400_000);
        JsonObject event = value.getAsJsonArray("events").get(0).getAsJsonObject();
        event.addProperty("atMs", 86_390_000);
        for (String stage : new String[]{"lifecycle-resume", "lifecycle-background", "mutation-queue", "native-write", "confirmation", "local-adopt", "attachment-picker", "attachment-share", "attachment-upload", "attachment-verify", "attachment-adopt", "process-restart", "activity-start", "bridge-ready", "worker-crash", "request-queue", "recording-checkpoint", "planner-restore", "source-restore", "resume-decision", "job-start", "job-finish"}) {
            event.addProperty("stage", stage);
            assertEquals(value, JsonParser.parseString(NativeDiagnostics.checked(value.toString())));
        }
        value.addProperty("platform", "preview");
        assertThrows(Exception.class, () -> NativeDiagnostics.checked(value.toString()));
        value.addProperty("platform", "android");
        value.getAsJsonObject("summary").addProperty("elapsedMs", 86_400_001);
        assertThrows(Exception.class, () -> NativeDiagnostics.checked(value.toString()));
    }
    @Test public void privateTextAndUnknownKeysAreRejected(){for(String key:new String[]{"url","headers","body","title","account","stack","message","tag"}){JsonObject value=JsonParser.parseString(report()).getAsJsonObject();value.getAsJsonArray("events").get(0).getAsJsonObject().addProperty(key,"private");assertThrows(Exception.class,()->NativeDiagnostics.checked(value.toString()));}}
    @Test public void untrustedEnumsAndNumbersAreRejected(){for(String field:new String[]{"source","kind","method","stage","page","code"}){JsonObject value=JsonParser.parseString(report()).getAsJsonObject();value.getAsJsonArray("events").get(0).getAsJsonObject().addProperty(field,"private");assertThrows(Exception.class,()->NativeDiagnostics.checked(value.toString()));}assertThrows(Exception.class,()->NativeDiagnostics.checked(report().replace("\"durationMs\":8","\"durationMs\":-1")));}
    @Test public void countsTimesMetadataAndBodyAreBounded(){assertThrows(Exception.class,()->NativeDiagnostics.checked(report().replace("\"eventCount\":1","\"eventCount\":2")));assertThrows(Exception.class,()->NativeDiagnostics.checked(report().replace("\"atMs\":10","\"atMs\":20")));assertThrows(Exception.class,()->NativeDiagnostics.checked(report().replace("0.6.4","account@example.invalid")));assertThrows(Exception.class,()->NativeDiagnostics.checked("x".repeat(NativeDiagnostics.MAX_BYTES+1)));}
}

package com.nextspace.app;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import org.junit.Test;
import static org.junit.Assert.*;

public class NativeDurableEditPolicyTest {
    private static final String SERVER = "https://cloud.example.test/nextcloud";
    private static final String TASKS = SERVER + "/remote.php/dav/calendars/team/tasks/";
    private static final String DECK = SERVER + "/index.php/apps/deck/api/v1.0/boards/";
    private static final String NOTES = SERVER + "/index.php/apps/notes/api/v1/notes";
    private static final String ID = "8f1adf08-1798-4784-b8b6-22f3d8ecf599";
    private static final NativeLoginFlow.Account ACCOUNT = new NativeLoginFlow.Account("fixture", SERVER, "team");

    private static JsonObject json(String text) { return JsonParser.parseString(text).getAsJsonObject(); }

    @Test public void completedPlannerPagesContinueWithoutAccumulatingNetworkBackoff() {
        assertEquals(1000, NativeDurableEdits.retryDelay(20, true));
        assertEquals(15000, NativeDurableEdits.retryDelay(1, false));
        assertEquals(60000, NativeDurableEdits.retryDelay(3, false));
    }

    private static JsonObject entry(String source, String operation, String collection, String input,
                                    String record) throws Exception {
        JsonObject entry = new JsonObject();
        entry.addProperty("version", 1);
        entry.addProperty("id", ID);
        entry.addProperty("operation", operation);
        entry.addProperty("accountKey", NativeLoginFlow.digest(SERVER + "\0team\0fixture"));
        entry.add("input", json(input));
        entry.add("collection", json(collection));
        entry.getAsJsonObject("collection").addProperty("source", source);
        entry.add("optimistic", new JsonObject());
        if (record != null) {
            entry.add("record", json(record));
            entry.getAsJsonObject("record").addProperty("source", source);
        }
        entry.addProperty("targetKey", NativeLoginFlow.digest(record == null ? source + "\0create\0" + ID : "item"));
        return entry;
    }

    private static JsonObject effect(String url, String method, String headers, String body) {
        JsonObject effect = new JsonObject();
        effect.addProperty("url", url);
        effect.addProperty("method", method);
        effect.add("headers", json(headers));
        effect.addProperty("maxBytes", 2048);
        if (body != null) effect.addProperty("body", body);
        return effect;
    }

    private static NativeSourceTransport.Reply response(String body) {
        return new NativeSourceTransport.Reply(200, "test", Map.of(), body.getBytes(StandardCharsets.UTF_8));
    }

    private static JsonObject deletion(String source) throws Exception {
        var task = "tasks".equals(source);
        var job = entry(source,task?"deleteTask":"deleteEvent",
                "{\"id\":\"list\",\"remote\":{\"href\":\""+TASKS+"\"}}",
                "{\"id\":\"item\",\"etag\":\"\\\"original\\\"\"}",
                "{\"id\":\"item\",\"kind\":\""+(task?"task":"event")+"\",\"collectionId\":\"list\",\"etag\":\"\\\"original\\\"\"," +
                "\"identity\":{\"key\":\"key\",\"source\":\""+source+"\"},\"remote\":{\"uid\":\"a\",\"raw\":\"BEGIN:VCALENDAR\\nBEGIN:" +
                (task?"VTODO":"VEVENT")+"\\nUID:a\",\"href\":\""+TASKS+"a.ics\"}}");
        job.addProperty("targetKey",NativeLoginFlow.digest(source+"\0key"));
        return job;
    }

    @Test public void reviewedDeletionAllowsOnlyOneMatchingConditionalRequestAfterPreflight() throws Exception {
        for (String transport : java.util.List.of("direct","sso")) for(String source:java.util.List.of("tasks","calendar")) {
            var job = deletion(source);
            var policy = new NativeDurableEditPolicy(ACCOUNT,job,false);
            String url=TASKS+"a.ics",headers="{\"If-Match\":\"\\\"original\\\"\"}";
            var remove=effect(url,"DELETE",headers,null);
            assertThrows(NativeLoginFlow.Failure.class,()->policy.request(transport,remove));
            policy.marked();
            assertThrows(NativeLoginFlow.Failure.class,()->policy.request(transport,remove));
            assertFalse(policy.request(transport,effect(url,"GET",headers,null)).writes());
            assertThrows(NativeLoginFlow.Failure.class,()->policy.request(transport,effect(TASKS+"other.ics","DELETE",headers,null)));
            assertThrows(NativeLoginFlow.Failure.class,()->policy.request(transport,effect(url,"DELETE","{\"If-Match\":\"*\"}",null)));
            assertThrows(NativeLoginFlow.Failure.class,()->policy.request(transport,effect(url,"PUT",headers,"body")));
            assertTrue(policy.request(transport,remove).writes());
            assertThrows(NativeLoginFlow.Failure.class,()->policy.request(transport,remove));
            assertFalse(policy.request(transport,effect(url,"GET","{}",null)).writes());
        }
    }

    @Test public void predecessorOnlyAdvancesToVerifiedTargetAndAccountReceipt() throws Exception {
        var job=deletion("calendar");
        String prior="8f1adf08-1798-4784-b8b6-22f3d8ecf598";
        job.getAsJsonObject("input").addProperty("predecessorId",prior);
        String url=TASKS+"a.ics",headers="{\"If-Match\":\"\\\"confirmed\\\"\"}";
        var read=effect(url,"GET",headers,null);
        var proof=json("{\"outcome\":{\"status\":\"confirmed\"}}");
        proof.addProperty("id",prior);
        proof.add("accountKey",job.get("accountKey"));
        proof.add("targetKey",job.get("targetKey"));
        var result=job.getAsJsonObject("record").deepCopy();
        result.addProperty("etag","\"confirmed\"");
        proof.getAsJsonObject("outcome").add("record",result);
        var policy=new NativeDurableEditPolicy(ACCOUNT,job,true);
        policy.bindPredecessor(job,proof);
        assertThrows(NativeLoginFlow.Failure.class,()->policy.request("direct",read));
        proof.getAsJsonObject("outcome").addProperty("verifiedWrite",true);
        for(String key:java.util.List.of("accountKey","targetKey","id")){
            var other=proof.deepCopy();
            other.addProperty(key,ID);
            policy.bindPredecessor(job,other);
            assertThrows(NativeLoginFlow.Failure.class,()->policy.request("direct",read));
        }
        policy.bindPredecessor(job,proof);
        policy.request("direct",read);
        policy.marked();
        assertThrows(NativeLoginFlow.Failure.class,()->policy.request("direct",effect(url,"DELETE","{\"If-Match\":\"\\\"original\\\"\"}",null)));
        assertTrue(policy.request("direct",effect(url,"DELETE",headers,null)).writes());
    }

    @Test public void confirmedNoteRetriesOnlySelectedTagsOnItsOwnFile()throws Exception{
        var entry=entry("notes","createNote","{\"id\":\"folder\",\"remote\":{\"category\":\"\"}}","{\"tagIds\":[\"12\"]}",null);
        var policy=new NativeDurableEditPolicy(ACCOUNT,entry,true);
        policy.restoreCreatedNote("17");policy.marked();
        String root=SERVER+"/remote.php/dav/systemtags-relations/files/";
        assertTrue(policy.request("direct",effect(root+"17/12","PUT","{}","")).writes());
        assertThrows(NativeLoginFlow.Failure.class,()->policy.request("direct",effect(root+"19/12","PUT","{}","")));
        assertThrows(NativeLoginFlow.Failure.class,()->policy.request("direct",effect(root+"17/91","PUT","{}","")));
        assertThrows(NativeLoginFlow.Failure.class,()->policy.request("direct",effect(root+"17/12","DELETE","{}",null)));
        assertThrows(NativeLoginFlow.Failure.class,()->policy.request("direct",effect(SERVER+"/index.php/apps/notes/api/v1/notes","POST","{}","{}")));
    }

    @Test public void scopedFolderArchiveAndDeleteWrites() throws Exception {
        var exact=Map.of("If-Match",java.util.List.of("\"n1\""));
        var create=Map.of("If-None-Match",java.util.List.of("*"));
        String root=NativeRequestPolicy.notesRoot(200,response("{\"notesPath\":\"/My Notes/\"}").body());
        assertEquals("My Notes",root);
        assertNull(NativeRequestPolicy.notesRoot(200,response("{\"notesPath\":\"../Private\"}").body()));
        assertNull(NativeRequestPolicy.notesRoot(403,response("{\"notesPath\":\"/Private/\"}").body()));
        String path=SERVER+"/remote.php/dav/files/team/My%20Notes/Studio/New";
        String card=DECK+"7/stacks/4/cards/10/archive";
        for(String transport:java.util.List.of("direct","sso")){
            NativeRequestPolicy.checkedNoteFolder(transport,SERVER,"team",path,root,create,null);
            NativeRequestPolicy.checkedRequest(transport,SERVER,"team",NOTES+"/22","DELETE",exact,null);
            NativeRequestPolicy.checkedRequest(transport,SERVER,"team",card,"PUT",exact,null);
            assertThrows(NativeLoginFlow.Failure.class,()->NativeRequestPolicy.checkedRequest(transport,SERVER,"team",NOTES+"/22","DELETE",Map.of(),null));
            assertThrows(NativeLoginFlow.Failure.class,()->NativeRequestPolicy.checkedRequest(transport,SERVER,"team",card,"PUT",exact,"{}"));
            assertThrows(NativeLoginFlow.Failure.class,()->NativeRequestPolicy.checkedNoteFolder(transport,SERVER,"other",path,root,create,null));
            assertThrows(NativeLoginFlow.Failure.class,()->NativeRequestPolicy.checkedNoteFolder(transport,SERVER,"team",path,"Notes",create,null));
            assertThrows(NativeLoginFlow.Failure.class,()->NativeRequestPolicy.checkedNoteFolder(transport,SERVER,"team",path,null,create,null));
            assertThrows(NativeLoginFlow.Failure.class,()->NativeRequestPolicy.checkedNoteFolder(transport,SERVER,"team",path,root,exact,null));
        }
    }

    @Test public void creationPriorityOnlyTargetsConfirmedCardAndVerifiedBoardLabel() throws Exception {
        var row=entry("deck","createCard","{\"id\":\"board\",\"remote\":{\"nativeId\":7}}","{\"stackId\":\"4\",\"highPriority\":true}",null);
        var policy=new NativeDurableEditPolicy(ACCOUNT,row,false);
        policy.marked();
        String header="{\"Content-Type\":\"application/json\"}";
        String cards=DECK+"7/stacks/4/cards", target=cards+"/10/assignLabel";
        var post=policy.request("direct",effect(cards,"POST",header,"{\"title\":\"A\",\"type\":\"plain\",\"order\":99999,\"description\":\"\",\"startdate\":null,\"duedate\":null,\"users\":[]}"));
        var assign=effect(target,"PUT",header,"{\"labelId\":9}");
        assertThrows(NativeLoginFlow.Failure.class,()->policy.request("direct",assign));
        policy.received(post,response("{\"id\":10,\"stackId\":4}"));
        assertThrows(NativeLoginFlow.Failure.class,()->policy.request("direct",assign));
        var read=policy.request("direct",effect(DECK+"7","GET","{}",null));
        policy.received(read,response("{\"id\":7,\"labels\":[{\"id\":9,\"title\":\"High Priority\"},{\"id\":8,\"title\":\"Other\"}]}"));
        assertThrows(NativeLoginFlow.Failure.class,()->policy.request("direct",effect(target,"PUT",header,"{\"labelId\":8}")));
        assertThrows(NativeLoginFlow.Failure.class,()->policy.request("direct",effect(cards+"/11/assignLabel","PUT",header,"{\"labelId\":9}")));
        assertTrue(policy.request("direct",assign).writes());
        assertThrows(NativeLoginFlow.Failure.class,()->policy.request("direct",assign));
    }

    @Test public void stableCalDavCreationNeedsDurableMarkerAndCreateCondition() throws Exception {
        String href = TASKS + ID + ".ics";
        JsonObject row = entry("tasks", "createTask", "{\"id\":\"list\",\"remote\":{\"href\":\"" + TASKS + "\"}}",
                "{\"requestId\":\"" + ID + "\"}", null);
        row.addProperty("href", href);
        var policy = new NativeDurableEditPolicy(ACCOUNT, row, true);
        String ics = "BEGIN:VCALENDAR\nBEGIN:VTODO\nUID:" + ID + "\nEND:VTODO\nEND:VCALENDAR";
        var put = effect(href, "PUT", "{\"If-None-Match\":\"*\",\"Content-Type\":\"text/calendar\"}", ics);
        assertThrows(NativeLoginFlow.Failure.class, () -> policy.request("direct", put));
        policy.marked();
        assertTrue(policy.request("direct", put).writes());
        assertThrows(NativeLoginFlow.Failure.class, () -> policy.request("direct",
                effect(TASKS + "sibling.ics", "PUT", "{\"If-None-Match\":\"*\",\"Content-Type\":\"text/calendar\"}", ics)));
        assertThrows(NativeLoginFlow.Failure.class, () -> policy.request("direct",
                effect(href, "PUT", "{\"If-Match\":\"\\\"old\\\"\",\"Content-Type\":\"text/calendar\"}", ics)));
        assertFalse(policy.request("direct", effect(TASKS, "PROPFIND", "{\"Depth\":\"0\"}", "<propfind/>")).writes());
        assertThrows(NativeLoginFlow.Failure.class, () -> policy.request("direct", effect(TASKS, "PROPFIND", "{\"Depth\":\"1\"}", null)));
    }

    @Test public void checklistWritesRequireTheExactCardAndAnUnfinishedDurableReservation() throws Exception {
        String href = TASKS + ID + ".ics";
        JsonObject row = entry("tasks", "createTask", "{\"id\":\"list\",\"remote\":{\"href\":\"" + TASKS + "\"}}",
                "{\"requestId\":\"" + ID + "\"}", null);
        row.addProperty("href", href);
        JsonObject job = json("{\"card\":{\"source\":\"deck\",\"kind\":\"card\",\"identity\":{\"key\":\"board-card\"},\"remote\":{\"boardId\":1,\"stackId\":2,\"nativeId\":3}}}");
        var request = json("{\"key\":\"checklist-" + "a".repeat(64) + "\",\"receipt\":{\"requestId\":\"" + ID + "\",\"collectionId\":\"list\",\"checklist\":{}}}");
        job.add("entry", request);
        row.add("checklist", job);
        var policy = new NativeDurableEditPolicy(ACCOUNT, row, false);
        request.addProperty("subtask", "true");
        assertThrows(NativeLoginFlow.Failure.class, () -> new NativeDurableEditPolicy(ACCOUNT, row, false));
        request.addProperty("subtask", false);
        assertThrows(NativeLoginFlow.Failure.class, () -> new NativeDurableEditPolicy(ACCOUNT, row, false));
        request.addProperty("subtask", true);
        var subtaskPolicy = new NativeDurableEditPolicy(ACCOUNT, row, false);
        String card = DECK + "1/stacks/2/cards/3";
        assertFalse(policy.request("direct", effect(card, "GET", "{}", null)).writes());
        assertFalse(subtaskPolicy.request("direct", effect(card, "GET", "{}", null)).writes());
        assertThrows(NativeLoginFlow.Failure.class, () -> policy.request("direct", effect(DECK + "1/stacks/2/cards/4", "GET", "{}", null)));
        assertThrows(NativeLoginFlow.Failure.class, () -> policy.request("sso", effect(card, "GET", "{}", null)));
        var put = effect(href, "PUT", "{\"If-None-Match\":\"*\",\"Content-Type\":\"text/calendar\"}", "BEGIN:VCALENDAR\nBEGIN:VTODO\nUID:" + ID + "\nEND:VTODO\nEND:VCALENDAR");
        policy.marked();
        assertThrows(NativeLoginFlow.Failure.class, () -> policy.request("direct", put));
        policy.checklistStage(json("{\"phase\":\"reserved\"}"));
        assertTrue(policy.request("direct", put).writes());
        policy.checklistStage(json("{\"phase\":\"created\"}"));
        assertThrows(NativeLoginFlow.Failure.class, () -> policy.request("direct", put));
        assertFalse(policy.request("direct", effect(href, "GET", "{}", null)).writes());
    }

    @Test public void unknownNotesCreationIsNeverReplayedAndReadbackIsExact() throws Exception {
        JsonObject entry = entry("notes", "createNote", "{\"id\":\"inbox\"}", "{}", null);
        var pending = new NativeDurableEditPolicy(ACCOUNT, entry, false);
        var interrupted = new NativeDurableEditPolicy(ACCOUNT, entry, true);
        var effect = effect(NOTES, "POST", "{\"Content-Type\":\"application/json\"}", "{\"title\":\"Example\",\"content\":\"\",\"category\":\"\"}");
        pending.marked();
        interrupted.marked();
        assertThrows(NativeLoginFlow.Failure.class, () -> interrupted.request("direct", effect));
        var first = pending.request("direct", effect);
        assertTrue(first.writes());
        assertThrows(NativeLoginFlow.Failure.class, () -> pending.request("direct", effect));
        assertThrows(NativeLoginFlow.Failure.class, () -> pending.request("direct", effect(NOTES + "/42", "GET", "{}", null)));
        pending.received(first, response("{\"id\":42}"));
        assertFalse(pending.request("direct", effect(NOTES + "/42", "GET", "{}", null)).writes());
        assertThrows(NativeLoginFlow.Failure.class, () -> pending.request("direct", effect(NOTES + "/43", "GET", "{}", null)));
        JsonObject review = new JsonObject();
        review.add("entry", entry);
        review.addProperty("mayHaveSent", true);
        assertFalse(NativeDurableEditPolicy.canRetry(review));
    }

    @Test public void deckMoveRequiresTheSameVerifiedCardAndExactRequestedStack() throws Exception {
        var entry = entry("deck", "moveCard", "{\"id\":\"board\",\"remote\":{\"nativeId\":5}}", "{\"id\":\"item\",\"stackId\":\"8\"}",
                "{\"id\":\"item\",\"collectionId\":\"board\",\"remote\":{\"nativeId\":42,\"boardId\":5,\"stackId\":6}}");
        var policy = new NativeDurableEditPolicy(ACCOUNT, entry, false);
        policy.marked();
        String oldCard = DECK + "5/stacks/6/cards/42", destination = DECK + "5/stacks/8/cards/42/reorder";
        var move = effect(destination, "PUT", "{\"Content-Type\":\"application/json\"}", "{\"stackId\":8,\"order\":99999}");
        assertThrows(NativeLoginFlow.Failure.class, () -> policy.request("direct", move));
        var read = policy.request("direct", effect(oldCard, "GET", "{}", null));
        policy.received(read, response("{\"id\":42,\"stackId\":6}"));
        assertTrue(policy.request("direct", move).writes());
        assertThrows(NativeLoginFlow.Failure.class, () -> policy.request("direct",
                effect(destination.replace("/42/", "/43/"), "PUT", "{\"Content-Type\":\"application/json\"}", "{\"stackId\":8,\"order\":99999}")));
        assertThrows(NativeLoginFlow.Failure.class, () -> policy.request("direct", effect(oldCard.replace("boards/5/", "boards/6/"), "GET", "{}", null)));
    }

    @Test public void deniesBadSelectionAndTransportOwnedHeaders() throws Exception {
        var entry = entry("notes", "updateNote", "{\"id\":\"folder\"}", "{\"id\":\"item\"}",
                "{\"id\":\"item\",\"collectionId\":\"folder\",\"remote\":{\"nativeId\":42}}");
        var invalid = new NativeLoginFlow.Account("another", SERVER, "team");
        assertThrows(NativeLoginFlow.Failure.class, () -> new NativeDurableEditPolicy(invalid, entry, false));
        var policy = new NativeDurableEditPolicy(ACCOUNT, entry, false);
        assertThrows(NativeLoginFlow.Failure.class, () -> policy.request("direct", effect(NOTES + "/42", "GET", "{\"Cookie\":\"x\"}", null)));
        var nativeHeaders = policy.request("sso", effect(NOTES + "/42", "GET", "{\"OCS-APIRequest\":\"true\"}", null)).headers();
        assertFalse(nativeHeaders.containsKey("ocs-apirequest"));
        policy.marked();
        assertThrows(NativeLoginFlow.Failure.class, () -> policy.request("direct",
                effect(NOTES + "/42", "PUT", "{\"Content-Type\":\"application/json\"}", "{\"title\":\"Draft\"}")));
        assertTrue(policy.request("direct",
                effect(NOTES + "/42", "PUT", "{\"Content-Type\":\"application/json\",\"If-Match\":\"\\\"old\\\"\"}", "{\"title\":\"Draft\"}")).writes());
    }
}

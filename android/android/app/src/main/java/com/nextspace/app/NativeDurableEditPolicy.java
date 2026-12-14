package com.nextspace.app;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** The headless isolate only receives one queued edit's account-bound authority. */
final class NativeDurableEditPolicy {
    private static final Set<String> HEADERS = Set.of("accept", "accept-encoding", "cache-control",
            "content-type", "ocs-apirequest", "depth", "if-match", "if-none-match");
    private static final String DECK = "index.php/apps/deck/api/v1.0/boards/";
    private static final String NOTES = "index.php/apps/notes/api/v1/notes";
    private static final Map<String, Set<String>> OPERATIONS = Map.of(
            "tasks", Set.of("createTask", "deleteTask", "setTaskCompleted", "updateTaskStatus", "updateDescription", "updateRecordDates"),
            "calendar", Set.of("createEvent", "deleteEvent", "updateEvent", "updateRecordDates"),
            "deck", Set.of("createCard", "setCardCompleted", "moveCard", "updateDescription", "updateRecordDates"),
            "notes", Set.of("createNote", "updateNote"));

    record Request(String url, String method, Map<String, List<String>> headers, String body, int limit) {
        boolean writes() { return "POST".equals(method) || "PUT".equals(method) || "DELETE".equals(method); }
    }

    private final NativeLoginFlow.Account account;
    private final String source, operation, id, member, collectionPath, board, item, requestedStack;
    private final boolean creation, mayHaveSent, priorityRequested;
    private boolean labelAttempted, assigned;
    private final Set<String> priorityLabels = new java.util.HashSet<>();
    private boolean marked, posted;
    private final boolean deletion;
    private String deleteEtag;
    private boolean deletePreflight, deleted;
    private String createdItem;
    private static final String TAGS="remote.php/dav/systemtags";
    private static final String MEMBERS="remote.php/dav/systemtags-relations/files/";
    private final Set<String> selectedTags=new java.util.HashSet<>(), namedTags=new java.util.HashSet<>();
    private String verifiedStack;
    private String checklistCard, checklistKey;
    private boolean reservationConfirmed, taskConfirmed;

    NativeDurableEditPolicy(NativeLoginFlow.Account account, JsonObject entry, boolean mayHaveSent) throws Exception {
        this.account = account;
        this.mayHaveSent = mayHaveSent;
        if (entry == null || number(entry, "version") != 1 ||
                !Set.of("version", "id", "accountKey", "operation", "targetKey", "record", "collection", "input",
                        "optimistic", "base", "desired", "href", "checklist").containsAll(entry.keySet()))
            throw invalid();
        id = editId(entry);
        operation = text(entry, "operation");
        creation = operation.startsWith("create");
        deletion = "deleteTask".equals(operation) || "deleteEvent".equals(operation);
        JsonObject collection = object(entry, "collection");
        source = text(collection, "source");
        if (!OPERATIONS.getOrDefault(source, Set.of()).contains(operation)) throw invalid();
        JsonObject input = object(entry, "input");
        priorityRequested = "createCard".equals(operation) && bool(input,"highPriority");
        if ("createNote".equals(operation)) {
            if(input.has("tagIds"))for(var tag:input.getAsJsonArray("tagIds")){
                String tagId=tag.getAsString();if(!tagId.matches("[1-9][0-9]{0,15}"))throw invalid();selectedTags.add(tagId);
            }
            if(input.has("newTags"))for(var tag:input.getAsJsonArray("newTags"))namedTags.add(tag.getAsString().trim().toLowerCase(Locale.ROOT));
        }
        JsonObject record = creation ? null : object(entry, "record");
        if (record != null && (!source.equals(text(record, "source")) ||
                !text(collection, "id").equals(text(record, "collectionId")))) throw invalid();
        String accountKey = NativeLoginFlow.digest(account.serverUrl() + "\0" + account.username() + "\0" + account.name());
        if (!accountKey.equals(text(entry, "accountKey"))) throw denied();
        String target = creation ? source + "\0create\0" + id : text(record, "id");
        if (record != null && record.has("identity") && record.get("identity").isJsonObject()) {
            JsonObject identity = object(record, "identity");
            if (identity.has("key")) target = source + "\0" + text(identity, "key");
        }
        if (!NativeLoginFlow.digest(target).equals(text(entry, "targetKey"))) throw invalid();
        if (bool(collection, "readonly") || record != null && bool(record, "readonly")) throw denied();
        if (entry.has("checklist")) {
            var job=object(entry,"checklist");
            var card=object(job,"card");
            var cardRef=object(card,"remote");
            var intent=object(job,"entry");
            var receipt=object(intent,"receipt");
            if (!"createTask".equals(operation) || !"deck".equals(text(card,"source")) || !"card".equals(text(card,"kind")) ||
                    !text(intent,"key").matches("checklist-[a-f0-9]{64}") || !id.equals(text(receipt,"requestId")) ||
                    !text(collection,"id").equals(text(receipt,"collectionId")) || !receipt.has("checklist") || receipt.has("taskIdentityKey") ||
                    (intent.has("subtask") && !bool(intent,"subtask"))) throw invalid();
            checklistKey=text(object(card,"identity"),"key");
            if (checklistKey.isBlank() || checklistKey.length()>4096) throw invalid();
            checklistCard=DECK+positiveId(cardRef,"boardId")+"/stacks/"+positiveId(cardRef,"stackId")+"/cards/"+positiveId(cardRef,"nativeId");
        }
        JsonObject remote = record == null ? null : object(record, "remote");
        if (isDav()) {
            String href = text(object(collection, "remote"), "href");
            String expectedMember = creation ? (href.endsWith("/") ? href : href + "/") +
                    ("calendar".equals(source) ? "nextspace-" : "") + id + ".ics" : text(remote, "href");
            NativeSyncPolicy.locator(account.serverUrl(), new NativeSyncPolicy.Locator("dav", href, expectedMember));
            collectionPath = relative(account, href);
            member = relative(account, expectedMember);
            if (deletion) {
                if (!Set.of("id","etag","predecessorId").containsAll(input.keySet()) ||
                        !text(record,"id").equals(text(input,"id")) || text(record,"id").startsWith("pending:") ||
                        !text(record,"etag").equals(text(input,"etag")) || !strongTag(text(record,"etag")) ||
                        !("tasks".equals(source) ? "task" : "event").equals(text(record,"kind")) ||
                        !source.equals(text(object(record,"identity"),"source")) ||
                        text(remote,"uid").isBlank() || !text(remote,"raw").startsWith("BEGIN:VCALENDAR") ||
                        bool(record,"eventSeries") || bool(remote,"invalidScheduling")) throw invalid();
                if (!input.has("predecessorId")) deleteEtag = text(record,"etag");
            }
            if (creation && (!expectedMember.equals(text(entry, "href")) || !id.equals(text(input, "requestId"))))
                throw invalid();
            board = item = requestedStack = null;
        } else if ("deck".equals(source)) {
            board = positiveId(object(collection, "remote"), "nativeId");
            item = creation ? null : positiveId(remote, "nativeId");
            if (!creation && !board.equals(positiveId(remote, "boardId"))) throw invalid();
            requestedStack = creation || "moveCard".equals(operation) ? positiveId(input, "stackId") : null;
            member = collectionPath = null;
        } else {
            item = creation ? null : positiveId(remote, "nativeId");
            board = requestedStack = member = collectionPath = null;
        }
    }

    private static boolean strongTag(String tag) {
        return tag.matches("\"[\\x21\\x23-\\x7e\\x80-\\xff]{1,998}\"");
    }

    // Called only with the copy made by the SQLite transaction. Input from
    // the Activity cannot supply its own replacement ETag.
    void bindPredecessor(JsonObject entry, JsonObject proof) throws Exception {
        var outcome = object(proof,"outcome");
        if (!deletion || !bool(outcome,"verifiedWrite") || bool(outcome,"deleted") ||
                !"confirmed".equals(text(outcome,"status"))) return;
        var record = object(entry,"record");
        var next = object(outcome,"record");
        if (text(object(entry,"input"),"predecessorId").equals(editId(proof)) &&
                text(entry,"accountKey").equals(text(proof,"accountKey")) &&
                text(entry,"targetKey").equals(text(proof,"targetKey")) &&
                source.equals(text(next,"source")) && text(record,"id").equals(text(next,"id")) &&
                text(record,"collectionId").equals(text(next,"collectionId")) &&
                text(object(record,"remote"),"href").equals(text(object(next,"remote"),"href")) &&
                text(object(record,"remote"),"uid").equals(text(object(next,"remote"),"uid")) &&
                strongTag(text(next,"etag"))) deleteEtag=text(next,"etag");
    }

    static String editId(JsonObject entry) throws Exception {
        String id = text(entry, "id");
        if (!id.matches("[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")) throw invalid();
        return id;
    }

    static boolean canRetry(JsonObject row) throws Exception {
        String operation = text(object(row, "entry"), "operation");
        return !bool(row, "mayHaveSent") || !Set.of("createCard", "createNote").contains(operation);
    }

    void restoreCreatedNote(String fileId)throws Exception{
        if(fileId==null)return;
        if(!"createNote".equals(operation) || !fileId.matches("[1-9][0-9]{0,15}"))throw invalid();
        createdItem=fileId;
    }

    String noteReceipt(Request request)throws Exception{
        return "createNote".equals(operation) && "POST".equals(request.method) && NOTES.equals(relative(account,request.url)) ?createdItem:null;
    }

    void marked() { marked = true; }
    String checklistCardKey() {return checklistKey;}
    void checklistStage(JsonObject stage) throws Exception {
        if(stage!=null) {
            reservationConfirmed=true;
            taskConfirmed=!"reserved".equals(text(stage,"phase"));
        }
    }

    Request request(String transport, JsonObject effect) throws Exception {
        if (checklistCard != null && !"direct".equals(transport)) throw denied();
        String url = text(effect, "url"), method = text(effect, "method");
        String path = relative(account, url);
        String body = effect.has("body") ? text(effect, "body") : null;
        boolean writing = Set.of("POST", "PUT", "DELETE").contains(method);
        if (writing && (!marked || checklistCard!=null && (!reservationConfirmed || taskConfirmed))) throw denied();
        int limit = number(effect, "maxBytes");
        if (limit < 1 || limit > NativeSyncPolicy.RESPONSE_BYTES) throw invalid();
        Map<String, List<String>> headers = headers(object(effect, "headers"));
        boolean granted = checklistCard!=null && "direct".equals(transport) && "GET".equals(method) && path.equals(checklistCard) || (isDav() ? permitsDav(method, path, headers)
                : "deck".equals(source) ? permitsDeck(method, path, body) : permitsNotes(method, path, headers, body));
        if (!granted) throw denied();
        NativeRequestPolicy.checkedRequest(transport, account.serverUrl(), account.username(), url, method, headers, body);
        if ("DELETE".equals(method)) {
            if (body != null) throw denied();
            deleted = true;
        }
        if (priorityRequested && createdItem!=null) {
            if ("POST".equals(method)) labelAttempted=true;
            if ("PUT".equals(method)) assigned=true;
        }
        if ("POST".equals(method)) posted = true;
        // The two native transports both supply this header on their own.
        headers.remove("ocs-apirequest");
        return new Request(url, method, headers, body, limit);
    }

    void received(Request request, NativeSourceTransport.Reply reply) {
        if("createNote".equals(operation) && createdItem!=null && !namedTags.isEmpty() && reply.status()>=200 && reply.status()<300){
            try{
                String path=relative(account,request.url);
                if("POST".equals(request.method) && TAGS.equals(path)){
                    String location=reply.headers().getOrDefault("content-location",reply.headers().get("location"));
                    if(location!=null){
                        String resolved=relative(account,URI.create(request.url).resolve(location).toString());
                        if(resolved.matches(TAGS+"/[1-9][0-9]{0,15}"))selectedTags.add(resolved.substring(TAGS.length()+1));
                    }
                } else if("PROPFIND".equals(request.method) && TAGS.equals(path)){
                    for(var row:NativeSyncEngine.parseDav(new String(reply.body(),StandardCharsets.UTF_8))){
                        var name=row.props().get("display-name");var tag=row.props().get("id");
                        if(row.status()<300 && name!=null && tag!=null && namedTags.contains(name.getTextContent().toLowerCase(Locale.ROOT)) &&
                                tag.getTextContent().matches("[1-9][0-9]{0,15}"))selectedTags.add(tag.getTextContent());
                    }
                }
                return;
            }catch(Exception invalid){return;}
        }
        if (reply.status() < 200 || reply.status() >= 300 || reply.body().length > 2 * 1024 * 1024 ||
                !(request.method.equals("POST") || request.method.equals("GET") && "deck".equals(source))) return;
        try {
            JsonObject object = JsonParser.parseString(new String(reply.body(), StandardCharsets.UTF_8)).getAsJsonObject();
            String remoteId = positiveId(object, "id");
            if(priorityRequested && createdItem!=null) {
                String path=relative(account,request.url);
                if(path.equals(DECK+board) && remoteId.equals(board) && object.has("labels")){
                    priorityLabels.clear();
                    for(JsonElement label:object.getAsJsonArray("labels"))rememberPriority(label.getAsJsonObject());
                }else if(path.equals(DECK+board+"/labels"))rememberPriority(object);
                return;
            }
            if (request.method.equals("POST")) {
                if (!"deck".equals(source) || requestedStack.equals(positiveId(object, "stackId"))) createdItem = remoteId;
            } else if (remoteId.equals(item)) {
                String stack = positiveId(object, "stackId");
                if (relative(account, request.url).equals(deckCard(stack, item))) verifiedStack = stack;
            }
        } catch (Exception ignored) {
            // An unparseable response cannot authorize a different URL.
        }
    }

    private boolean isDav() { return "tasks".equals(source) || "calendar".equals(source); }

    private boolean permitsDav(String method, String path, Map<String, List<String>> headers) {
        if ("PROPFIND".equals(method)) return (path.equals(collectionPath) || deletion && path.equals(member)) && List.of("0").equals(headers.get("depth"));
        if (!path.equals(member)) return false;
        if (deletion) {
            if (deleteEtag == null || headers.containsKey("if-none-match")) return false;
            boolean exact = List.of(deleteEtag).equals(headers.get("if-match"));
            if ("GET".equals(method)) {
                if (exact) deletePreflight = true;
                return exact || deleted && !headers.containsKey("if-match");
            }
            return "DELETE".equals(method) && exact && deletePreflight && !deleted;
        }
        if ("GET".equals(method)) return true;
        return "PUT".equals(method) && (creation
                ? List.of("*").equals(headers.get("if-none-match")) && !headers.containsKey("if-match")
                : !headers.containsKey("if-none-match") && headers.containsKey("if-match"));
    }

    private void rememberPriority(JsonObject label) throws Exception {
        if ("High Priority".equals(text(label,"title")) &&
                (!label.has("boardId") || label.get("boardId").isJsonNull() || board.equals(positiveId(label,"boardId"))))
            priorityLabels.add(positiveId(label,"id"));
    }

    private boolean permitsDeck(String method, String path, String body) throws Exception {
        String root = DECK + board, stacks = root + "/stacks";
        if ("GET".equals(method) && (path.equals(root) ||
                !creation && path.equals(stacks) ||
                requestedStack != null && path.equals(stacks + "/" + requestedStack))) return true;
        if (creation) {
            if (priorityRequested && createdItem!=null && body!=null && !assigned) {
                if ("POST".equals(method) && path.equals(root+"/labels") && !labelAttempted && priorityLabels.isEmpty())
                    return "High Priority".equals(text(JsonParser.parseString(body).getAsJsonObject(),"title"));
                if ("PUT".equals(method) && path.equals(deckCard(requestedStack,createdItem)+"/assignLabel"))
                    return priorityLabels.contains(positiveId(JsonParser.parseString(body).getAsJsonObject(),"labelId"));
            }
            if ("POST".equals(method)) return !mayHaveSent && !posted && path.equals(stacks + "/" + requestedStack + "/cards");
            return createdItem != null && "GET".equals(method) && path.equals(deckCard(requestedStack, createdItem));
        }
        if ("GET".equals(method)) return path.matches(java.util.regex.Pattern.quote(stacks) + "/[1-9][0-9]{0,15}/cards/" + item);
        if (!"PUT".equals(method) || verifiedStack == null) return false;
        return "moveCard".equals(operation) ? path.equals(deckCard(requestedStack, item) + "/reorder")
                : path.equals(deckCard(verifiedStack, item));
    }

    private String deckCard(String stack, String card) {
        return DECK + board + "/stacks/" + stack + "/cards/" + card;
    }

    private boolean permitsNotes(String method, String path, Map<String, List<String>> headers,String body) throws Exception {
        if(creation && createdItem!=null && (!selectedTags.isEmpty()||!namedTags.isEmpty())){
            String membership=MEMBERS+createdItem;
            if("PROPFIND".equals(method) && (path.equals(membership) || path.equals(TAGS) && !namedTags.isEmpty() ||
                    path.startsWith(TAGS+"/") && selectedTags.contains(path.substring(TAGS.length()+1))))return true;
            if("POST".equals(method) && path.equals(TAGS) && body!=null){
                var tag=JsonParser.parseString(body).getAsJsonObject();
                return namedTags.contains(text(tag,"name").toLowerCase(Locale.ROOT));
            }
            if("PUT".equals(method) && path.startsWith(membership+"/"))return selectedTags.contains(path.substring(membership.length()+1));
        }
        if (creation) return "POST".equals(method) && !mayHaveSent && !posted && createdItem==null && path.equals(NOTES)
                || "GET".equals(method) && createdItem != null && path.equals(NOTES + "/" + createdItem);
        return path.equals(NOTES + "/" + item) && ("GET".equals(method)
                || "PUT".equals(method) && headers.containsKey("if-match") && !headers.containsKey("if-none-match"));
    }

    private static String relative(NativeLoginFlow.Account account, String url) throws Exception {
        URI uri = NativeRequestPolicy.checkedTarget(account.serverUrl(), url);
        String base = new URI(account.serverUrl()).getRawPath().replaceAll("/+$", "");
        if (uri.getRawQuery() != null || uri.getRawPath().length() <= base.length()) throw denied();
        return uri.getRawPath().substring(base.length() + 1).replaceAll("/+$", "");
    }

    private static Map<String, List<String>> headers(JsonObject object) throws Exception {
        Map<String, List<String>> result = new LinkedHashMap<>();
        int size = 0;
        for (String key : object.keySet()) {
            String lower = key.toLowerCase(Locale.ROOT), value = text(object, key);
            size += key.length() + value.length();
            if (size > 16_384 || !HEADERS.contains(lower) || result.containsKey(lower) ||
                    value.chars().anyMatch(c -> c == '\r' || c == '\n' || c == 0)) throw denied();
            result.put(lower, List.of(value));
        }
        return result;
    }

    static JsonObject object(JsonObject owner, String key) throws Exception {
        JsonElement value = owner.get(key);
        if (value == null || !value.isJsonObject()) throw invalid();
        return value.getAsJsonObject();
    }

    static String text(JsonObject owner, String key) throws Exception {
        JsonElement value = owner.get(key);
        if (value == null || !value.isJsonPrimitive() || !value.getAsJsonPrimitive().isString()) throw invalid();
        return value.getAsString();
    }

    static int number(JsonObject owner, String key) throws Exception {
        JsonElement value = owner.get(key);
        if (value == null || !value.isJsonPrimitive() || !value.getAsJsonPrimitive().isNumber()) throw invalid();
        double n = value.getAsDouble();
        if (n < 0 || n > Integer.MAX_VALUE || Math.rint(n) != n) throw invalid();
        return (int) n;
    }

    static boolean bool(JsonObject owner, String key) {
        JsonElement value = owner.get(key);
        return value != null && value.isJsonPrimitive() && value.getAsJsonPrimitive().isBoolean() && value.getAsBoolean();
    }

    private static String positiveId(JsonObject owner, String key) throws Exception {
        JsonElement value = owner.get(key);
        if (value == null || !value.isJsonPrimitive()) throw invalid();
        String id = value.getAsString();
        if (!id.matches("[1-9][0-9]{0,15}") || Long.parseLong(id) > 9007199254740991L) throw invalid();
        return id;
    }

    private static NativeLoginFlow.Failure invalid() {
        return NativeSyncPolicy.failure("VALIDATION", "The saved edit could not be verified.");
    }

    private static NativeLoginFlow.Failure denied() {
        return NativeSyncPolicy.failure("SECURITY", "The background request exceeds the saved edit's scope.");
    }
}

package com.nextspace.app;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.List;

/** Pure validation shared by the scheduled reader and foreground resource-cache port. */
final class NativeSyncPolicy {
    static final long CACHE_BYTES = 256L * 1024 * 1024;
    static final int DAV_BYTES = 2 * 1024 * 1024, RESPONSE_BYTES = 24 * 1024 * 1024;
    static final long REQUEST_MILLIS = 45_000, JOB_MILLIS = 90_000;
    /** One scheduler-backoff retry per reader per interruption. A long
     * foreground session or burst of uploads cannot spin the periodic job. */
    static final class ReadRetries {
        private final java.util.Set<Integer> foreground = new java.util.HashSet<>();
        private final java.util.Set<Integer> upload = new java.util.HashSet<>();
        synchronized boolean allow(int job,boolean visible) {
            if(visible)return foreground.add(job);
            if(upload.add(job))return true;
            // A second interruption consumes this retry. A later regular
            // dispatch is once again eligible, even if this process survives.
            upload.remove(job);
            return false;
        }
        synchronized void returnedToBackground(){foreground.clear();}
        synchronized void finished(int job){upload.remove(job);}
    }
    static long publicationDeadline(String kind,long started,long downloaded) {
        return "dav".equals(kind)
                ? Math.min(started + 2 * JOB_MILLIS, downloaded + JOB_MILLIS)
                : started + JOB_MILLIS;
    }
    private static final List<Double> SYNC_INTERVALS = List.of(0d, 15d, 30d, 60d, 240d, 360d);
    record Settings(int caldavMinutes, int deckMinutes, boolean wifiOnly) {
        static Settings defaults() { return new Settings(360, 360, false); }
    }
    record Locator(String kind, String collection, String href) {}
    record Entry(int version, String kind, String collection, String href, String etag, String body, long bytes) {
        Locator locator() { return new Locator(kind, collection, href); }
    }
    static String deniedCollection(String base,String kind,String target)throws Exception{
        NativeRequestPolicy.checkedTarget(base,target);
        String suffix="dav".equals(kind)?"/remote\\.php/dav/calendars/[^/]+/[^/]+/":"/index\\.php/apps/deck/api/v1\\.0/boards/[1-9]\\d*(?=/|$)";
        var matcher=java.util.regex.Pattern.compile("^"+java.util.regex.Pattern.quote(base.replaceAll("/+$",""))+suffix).matcher(target);
        return matcher.find()?matcher.group():null;
    }
    static Settings settings(JsonObject value, boolean strict) throws Exception {
        try {
            if (value == null || !value.keySet().equals(java.util.Set.of("caldavMinutes", "deckMinutes", "wifiOnly"))) throw new IllegalArgumentException();
            if (value == null || !value.has("caldavMinutes") || !value.has("deckMinutes") || !value.has("wifiOnly") ||
                    !value.get("caldavMinutes").isJsonPrimitive() || !value.getAsJsonPrimitive("caldavMinutes").isNumber() ||
                    !value.get("deckMinutes").isJsonPrimitive() || !value.getAsJsonPrimitive("deckMinutes").isNumber() ||
                    !value.get("wifiOnly").isJsonPrimitive() || !value.getAsJsonPrimitive("wifiOnly").isBoolean()) throw new IllegalArgumentException();
            double caldav = value.get("caldavMinutes").getAsDouble(), deck = value.get("deckMinutes").getAsDouble();
            if (!SYNC_INTERVALS.contains(caldav) || !SYNC_INTERVALS.contains(deck)) throw new IllegalArgumentException();
            return new Settings((int) caldav, (int) deck, value.get("wifiOnly").getAsBoolean());
        } catch (Exception error) {
            if (strict) throw failure("VALIDATION", "Choose Off, 15, 30, 60, 240 or 360 minutes for each source.");
            return Settings.defaults();
        }
    }
    static void locator(String base, Locator value) throws Exception {
        if (value == null || value.kind() == null || !List.of("dav", "deck").contains(value.kind())) throw failure("VALIDATION", "Invalid source cache kind.");
        URI collection = NativeRequestPolicy.checkedTarget(base, value.collection());
        URI href = NativeRequestPolicy.checkedTarget(base, value.href());
        if (collection.getRawQuery() != null || href.getRawQuery() != null) throw failure("VALIDATION", "Source cache locators cannot contain a query.");
        String prefix = new URI(base).getRawPath().replaceAll("/+$", "");
        String path = collection.getRawPath();
        if ("dav".equals(value.kind())) {
            if (!path.matches(java.util.regex.Pattern.quote(prefix) + "/remote\\.php/dav/calendars/[^/]+/[^/]+/"))
                throw failure("VALIDATION","Invalid calendar collection.");
            checkDavMember(path,href);
        } else if (!path.matches(java.util.regex.Pattern.quote(prefix) + "/index\\.php/apps/deck/api/v1\\.0/boards/[1-9]\\d*") ||
                !value.href().equals(value.collection() + "/stacks")) throw failure("VALIDATION", "Invalid Deck source cache endpoint.");
    }
    /** The caller validated the collection URL once for this inventory and the member against the account. */
    static void checkDavMember(String collectionPath, URI href) throws Exception {
        String path=href.getRawPath();
        if(href.getRawQuery()!=null || path==null || !path.startsWith(collectionPath) || path.length()==collectionPath.length() ||
                path.indexOf('/',collectionPath.length())>=0)
            throw failure("VALIDATION","A calendar cache resource must be a direct child of its collection.");
    }
    static void entry(String base, Entry value) throws Exception {
        if (value == null || value.version() != 1) throw failure("FORMAT", "Invalid source cache format.");
        locator(base, value.locator());
        checkBody(value);
    }
    static void checkBody(Entry value) throws Exception {
        if (value.body() == null || !cacheEtag(value.kind(), value.etag()) ||
                value.bytes() != value.body().getBytes(StandardCharsets.UTF_8).length || value.bytes() < 0 ||
                value.bytes() > ("dav".equals(value.kind()) ? DAV_BYTES : RESPONSE_BYTES)) throw failure("FORMAT", "Invalid source cache resource.");
        if ("deck".equals(value.kind()) && !completeDeckStacks(JsonParser.parseString(value.body()))) throw failure("FORMAT", "Deck cache must contain complete, uniquely identified stacks and cards.");
    }
    static Entry parseEntry(JsonObject object) throws Exception {
        try {
            for (String name : List.of("kind", "collection", "href", "etag", "body")) if (!object.has(name) || !object.get(name).isJsonPrimitive() || !object.getAsJsonPrimitive(name).isString()) throw new IllegalArgumentException();
            for (String name : List.of("version", "bytes")) if (!object.has(name) || !object.get(name).isJsonPrimitive() || !object.getAsJsonPrimitive(name).isNumber()) throw new IllegalArgumentException();
            double version = object.get("version").getAsDouble(), bytes = object.get("bytes").getAsDouble();
            if (version != 1 || !Double.isFinite(bytes) || bytes < 0 || bytes != Math.floor(bytes) || bytes > RESPONSE_BYTES) throw new IllegalArgumentException();
            return new Entry(1, object.get("kind").getAsString(), object.get("collection").getAsString(), object.get("href").getAsString(), object.get("etag").getAsString(), object.get("body").getAsString(), (long) bytes);
        } catch (Exception invalid) { throw failure("FORMAT", "Invalid source cache fields."); }
    }
    private static final java.util.regex.Pattern STRONG_ETAG=java.util.regex.Pattern.compile("\"[\\x21\\x23-\\x7e\\x80-\\xff]*\"");
    static boolean strongEtag(String value) { return value != null && value.length() <= 1000 && STRONG_ETAG.matcher(value).matches(); }
    static boolean cacheEtag(String kind, String value) { return strongEtag(value) || "deck".equals(kind) && value != null && value.length() <= 1000 && value.startsWith("W/") && strongEtag(value.substring(2)); }
    static boolean completeDeckStacks(com.google.gson.JsonElement value) {
        if (value == null || !value.isJsonArray()) return false;
        java.util.Set<String> stacks = new java.util.HashSet<>(), cards = new java.util.HashSet<>();
        for (var element : value.getAsJsonArray()) {
            if (!element.isJsonObject()) return false; JsonObject stack = element.getAsJsonObject();
            String stackId = nativeId(stack.get("id"));
            if (stackId == null || !stacks.add(stackId) || !stringField(stack, "title")) return false;
            // Deck's complete stacks endpoint omits cards on an empty stack.
            if (!stack.has("cards")) continue;
            if (!stack.get("cards").isJsonArray()) return false;
            for (var item : stack.getAsJsonArray("cards")) {
                if (!item.isJsonObject()) return false; JsonObject card = item.getAsJsonObject(); String cardId = nativeId(card.get("id"));
                if (cardId == null || !cards.add(cardId) || !stringField(card, "title")) return false;
            }
        }
        return true;
    }
    private static boolean stringField(JsonObject value, String key) { return value.has(key) && value.get(key).isJsonPrimitive() && value.getAsJsonPrimitive(key).isString(); }
    static String nativeId(com.google.gson.JsonElement value) {
        if (value == null || !value.isJsonPrimitive()) return null;
        String id;
        if (value.getAsJsonPrimitive().isString()) id = value.getAsString();
        else if (value.getAsJsonPrimitive().isNumber()) try { id = value.getAsBigDecimal().stripTrailingZeros().toPlainString(); } catch (Exception invalid) { return null; }
        else return null;
        return id.matches("[1-9]\\d*") ? id : null;
    }
    static NativeLoginFlow.Failure failure(String code, String message) { return new NativeLoginFlow.Failure(code, message); }
}

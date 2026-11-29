package com.nextspace.app;

import android.os.SystemClock;
import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.concurrent.TimeoutException;

/** One app-context executor for both the immediate attempt and JobScheduler. */
final class NativeDurableEditRunner implements AutoCloseable {
    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();
    private static final int MAX_EFFECTS = 40;
    private static final int MAX_PACKET = NativeSyncPolicy.RESPONSE_BYTES + 256 * 1024;
    private final NativeSyncRuntime.Session session;
    private final NativeSyncDatabase database;
    private final String accountKey, drainer;
    private final NativeResourceCache.Guard guard;
    private final long deadline;
    private final NativeSourceTransport transport;
    private NativeJavascriptRuntime runtime;

    NativeDurableEditRunner(NativeSyncRuntime.Session session, NativeSyncDatabase database,
                            String accountKey, String drainer, NativeResourceCache.Guard guard, long deadline) {
        this.session = session;
        this.database = database;
        this.accountKey = accountKey;
        this.drainer = drainer;
        this.guard = guard;
        this.deadline = deadline;
        // A queued user edit keeps interactive capacity even when its Activity has closed.
        transport = new NativeSourceTransport(session.context(), session.account(), this::remaining, NativeDeadline.Lane.FOREGROUND);
    }

    private long remaining() throws Exception {
        guard.check();
        long remaining = deadline - SystemClock.elapsedRealtime();
        if (remaining <= 0) throw NativeSyncPolicy.failure("TIMEOUT", "The edit sync reached its Android time budget.");
        return remaining;
    }

    JsonObject run(JsonObject row) throws Exception {
        remaining();
        var entry = NativeDurableEditPolicy.object(row, "entry");
        boolean mayHaveSent = NativeDurableEditPolicy.bool(row, "mayHaveSent");
        var policy = new NativeDurableEditPolicy(session.account(), entry, mayHaveSent);
        if (runtime == null) {
            runtime = new NativeJavascriptRuntime(session.context(), this::remaining, MAX_PACKET);
            runtime.load(script(), this::remaining);
        }
        boolean direct = NativeSyncRuntime.isDirect(session.context());
        JsonObject start = new JsonObject();
        start.add("account", GSON.toJsonTree(session.account()));
        start.add("entry", entry);
        start.addProperty("mayHaveSent", mayHaveSent);
        start.addProperty("authorizationMethod", direct ? "direct" : "files");
        start.addProperty("now", System.currentTimeMillis());
        JsonObject message = new JsonObject();
        message.add("start", start);
        for (int sequence = 1; sequence <= MAX_EFFECTS + 1; sequence++) {
            remaining();
            byte[] input = GSON.toJson(message).getBytes(StandardCharsets.UTF_8);
            if (input.length > MAX_PACKET) throw limit();
            JsonObject reply = JsonParser.parseString(runtime.nativeEditStep(input, this::remaining)).getAsJsonObject();
            if (reply.has("done")) return outcome(NativeDurableEditPolicy.object(reply, "done"));
            if (sequence > MAX_EFFECTS) throw limit();
            JsonObject call = NativeDurableEditPolicy.object(reply, "call");
            if (sequence != NativeDurableEditPolicy.number(call, "id"))
                throw NativeSyncPolicy.failure("SECURITY", "The edit sync returned an invalid effect order.");
            JsonObject response = new JsonObject();
            response.addProperty("id", sequence);
            try {
                JsonObject value = switch (NativeDurableEditPolicy.text(call, "kind")) {
                    case "request" -> request(policy, entry, call, direct);
                    case "intent-to-send" -> {
                        policy.marked();
                        JsonObject accepted = new JsonObject();
                        accepted.addProperty("sent", true);
                        yield accepted;
                    }
                    default -> throw NativeSyncPolicy.failure("SECURITY", "The saved edit requested an unrecognized effect.");
                };
                response.add("value", value);
            } catch (Exception failure) {
                remaining();
                String code = failureCode(failure);
                if ("AUTH".equals(code) || "PERMISSION".equals(code)) {
                    response.add("value", response("AUTH".equals(code) ? 401 : 403, new JsonObject(), ""));
                } else {
                    JsonObject wireError = new JsonObject();
                    wireError.addProperty("code", code);
                    response.add("error", wireError);
                }
            }
            message = new JsonObject();
            message.add("response", response);
        }
        throw limit();
    }

    private JsonObject request(NativeDurableEditPolicy policy, JsonObject entry, JsonObject call, boolean direct) throws Exception {
        var request = policy.request(direct ? "direct" : "sso", call);
        remaining();
        if (!NativeDurableEdits.eligible(session))
            throw NativeSyncPolicy.failure("NETWORK", "The edit sync is waiting for an eligible network.");
        if (request.writes()) {
            // A crash anywhere after this transaction is an unverified send.
            database.markSent(accountKey, NativeDurableEditPolicy.editId(entry), drainer);
            remaining();
        }
        var reply = transport.request(request.url(), request.method(), request.headers(), request.body(),
                request.limit(), Math.min(25_000, remaining()));
        remaining();
        policy.received(request, reply);
        if (request.writes() && reply.status() >= 200 && reply.status() < 300) {
            try {
                NativeSyncRuntime.mutated(session.context(), session.account().name(), request.url());
            } catch (Exception invalidation) {
                remaining();
                // A failed cache hint cannot erase proof of the accepted write.
            }
        }
        return response(reply.status(), GSON.toJsonTree(reply.headers()).getAsJsonObject(),
                new String(reply.body(), StandardCharsets.UTF_8));
    }

    private static JsonObject response(int status, JsonObject headers, String body) {
        JsonObject value = new JsonObject();
        value.addProperty("status", status);
        value.add("headers", headers);
        value.addProperty("body", body);
        return value;
    }

    static String failureCode(Exception error) {
        if (error instanceof NativeLoginFlow.Failure known && known.code.matches("[A-Z_]{1,64}")) return known.code;
        if (error instanceof TimeoutException) return "TIMEOUT";
        if (error instanceof InterruptedException) return "CANCELLED";
        return "NETWORK";
    }

    private static JsonObject outcome(JsonObject result) throws Exception {
        String status = NativeDurableEditPolicy.text(result, "status");
        if (!Set.of("confirmed", "waiting", "review").contains(status) ||
                result.has("code") && !NativeDurableEditPolicy.text(result, "code").matches("[A-Z_]{1,64}"))
            throw NativeSyncPolicy.failure("SECURITY", "The edit sync returned an invalid outcome.");
        return result;
    }

    private String script() throws Exception {
        try (var source = session.context().getAssets().open("headless/projector.js");
             var bytes = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[16 * 1024];
            for (int count; (count = source.read(buffer)) != -1;) {
                remaining();
                if (bytes.size() + count > 8 * 1024 * 1024) throw limit();
                bytes.write(buffer, 0, count);
            }
            return bytes.toString(StandardCharsets.UTF_8.name());
        }
    }

    private static NativeLoginFlow.Failure limit() {
        return NativeSyncPolicy.failure("LIMIT", "The saved edit exceeded its background sync limits.");
    }

    @Override public void close() {
        try { transport.close(); } finally {
            if (runtime != null) runtime.close();
        }
    }
}

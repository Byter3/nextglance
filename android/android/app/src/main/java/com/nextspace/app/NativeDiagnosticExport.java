package com.nextspace.app;

import android.content.Context;
import android.util.AtomicFile;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.UUID;

/** A single short-lived export snapshot in app-private, non-backed-up storage. */
final class NativeDiagnosticExport {
    private static final int MAX_TICKET_BYTES = NativeDiagnostics.MAX_BYTES + 256;
    private static final long TICKET_MS = 30 * 60 * 1000;
    private static final Object LOCK = new Object();
    interface Open<T> { T open() throws IOException; }

    static String prepare(Context context, String report, long now) throws Exception {
        JsonObject checked = NativeDiagnostics.report(report);
        byte[] payload = NativeDiagnostics.checked(checked.toString()).getBytes(StandardCharsets.UTF_8);
        if (payload.length == 0 || payload.length > NativeDiagnostics.MAX_BYTES) throw new IOException("Invalid diagnostics export length.");
        String token = UUID.randomUUID().toString();
        JsonObject ticket = new JsonObject();
        ticket.addProperty("token", token);
        ticket.addProperty("createdAt", now);
        ticket.add("report", checked);
        byte[] bytes = ticket.toString().getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_TICKET_BYTES) throw new IOException("Diagnostics export is too large.");
        synchronized (LOCK) {
            AtomicFile file = ticketFile(context);
            FileOutputStream output = file.startWrite();
            try { output.write(bytes); file.finishWrite(output); }
            catch (Exception error) { file.failWrite(output); throw error; }
        }
        return token;
    }

    static boolean validToken(String token) { return token != null && token.matches("[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}"); }

    static byte[] consume(Context context, String token, long now, boolean confirmed) throws Exception {
        if (!validToken(token)) throw new IOException("The diagnostics export selection expired.");
        synchronized (LOCK) {
            AtomicFile file = ticketFile(context);
            try (InputStream input = file.openRead()) {
                ByteArrayOutputStream data = new ByteArrayOutputStream();
                byte[] buffer = new byte[8192];
                for (int read; (read = input.read(buffer)) != -1;) {
                    if (data.size() + read > MAX_TICKET_BYTES) throw new IOException("Invalid diagnostics export size.");
                    data.write(buffer, 0, read);
                }
                JsonObject ticket = JsonParser.parseString(new String(data.toByteArray(), StandardCharsets.UTF_8)).getAsJsonObject();
                if (!ticket.keySet().equals(Set.of("token", "createdAt", "report")) || !token.equals(ticket.get("token").getAsString()))
                    throw new IOException("The diagnostics export selection expired.");
                file.delete();
                if (!confirmed) return null;
                long created = ticket.get("createdAt").getAsLong();
                if (created < 0 || created > now || now - created > TICKET_MS) throw new IOException("The diagnostics export selection expired.");
                return NativeDiagnostics.checked(ticket.get("report").toString()).getBytes(StandardCharsets.UTF_8);
            } catch (FileNotFoundException missing) {
                if (!confirmed) return null;
                throw missing;
            }
        }
    }

    static void writeVerified(byte[] report, Open<OutputStream> destination, Open<InputStream> verify, NativeResourceCache.Guard guard) throws Exception {
        if (report == null || report.length == 0 || report.length > NativeDiagnostics.MAX_BYTES) throw new IOException("Invalid diagnostics export length.");
        guard.check();
        try (OutputStream output = destination.open()) {
            if (output == null) throw new IOException("The diagnostics destination could not be opened.");
            for (int offset = 0; offset < report.length; offset += 8192) {
                guard.check();
                output.write(report, offset, Math.min(8192, report.length - offset));
            }
            output.flush();
        }
        guard.check();
        try (InputStream input = verify.open()) {
            if (input == null) throw new IOException("The saved diagnostics could not be read.");
            byte[] check = new byte[8192];
            int offset = 0;
            while (offset < report.length) {
                guard.check();
                int read = input.read(check, 0, Math.min(check.length, report.length - offset));
                if (read <= 0) throw new IOException("The full diagnostics report was not saved.");
                for (int i = 0; i < read; i++) if (check[i] != report[offset + i]) throw new IOException("The saved diagnostics changed.");
                offset += read;
            }
            if (input.read() != -1) throw new IOException("The saved diagnostics contain unexpected data.");
        }
        guard.check();
    }

    private static AtomicFile ticketFile(Context context) {
        return new AtomicFile(new File(context.getCacheDir(), "nextglance-diagnostics-export.v1.json"));
    }
}

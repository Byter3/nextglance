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
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;

/** Local troubleshooting checkpoint. Call off the Activity and request executors. */
final class NativeDiagnosticCheckpoint {
    private static final int MAX_FILE_BYTES = NativeDiagnostics.MAX_BYTES + 128;
    private static final Object LOCK = new Object();
    private static final AtomicBoolean RESTORE_CHECKED = new AtomicBoolean();
    private static volatile long activityCreateMs = -1;
    record Saved(String report, long gapMs, boolean processRestart, long activityCreateMs) {}

    static void activityCreated(long durationMs) { activityCreateMs = Math.max(0, durationMs); }

    static Saved read(Context context, long now) throws Exception {
        synchronized (LOCK) {
            boolean begin = RESTORE_CHECKED.compareAndSet(false, true);
            try (InputStream input = file(context).openRead(); ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                for (int read; (read = input.read(buffer)) != -1;) {
                    if (bytes.size() + read > MAX_FILE_BYTES) throw new IOException("Invalid troubleshooting checkpoint size.");
                    bytes.write(buffer, 0, read);
                }
                JsonObject state = JsonParser.parseString(new String(bytes.toByteArray(), StandardCharsets.UTF_8)).getAsJsonObject();
                if (!state.keySet().equals(Set.of("version", "savedAt", "report")) || state.get("version").getAsInt() != 1)
                    throw new IOException("Invalid troubleshooting checkpoint.");
                long savedAt = state.get("savedAt").getAsLong();
                if (savedAt < 0) throw new IOException("Invalid troubleshooting checkpoint time.");
                JsonObject report = androidReport(state.get("report").toString());
                long gap = now > savedAt ? Math.min(NativeDiagnostics.MAX_ANDROID_ELAPSED_MS, now - savedAt) : 0L;
                return new Saved(report.toString(), gap, begin, activityCreateMs);
            } catch (FileNotFoundException missing) { return null; }
        }
    }

    static void save(Context context, String report, long now) throws Exception {
        JsonObject state = new JsonObject();
        state.addProperty("version", 1);
        state.addProperty("savedAt", now);
        state.add("report", androidReport(report));
        byte[] bytes = state.toString().getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_FILE_BYTES) throw new IOException("Troubleshooting checkpoint exceeds its limit.");
        synchronized (LOCK) {
            AtomicFile file = file(context);
            FileOutputStream output = file.startWrite();
            try { output.write(bytes); file.finishWrite(output); }
            catch (Exception error) { file.failWrite(output); throw error; }
        }
    }

    static void clear(Context context) { synchronized (LOCK) { file(context).delete(); } }

    private static JsonObject androidReport(String text) throws Exception {
        JsonObject report = NativeDiagnostics.report(text);
        if (!"android".equals(report.get("platform").getAsString())) throw new IOException("Invalid troubleshooting checkpoint platform.");
        return report;
    }

    private static AtomicFile file(Context context) {
        return new AtomicFile(new File(context.getNoBackupFilesDir(), "nextglance-diagnostics-checkpoint.v1.json"));
    }
}

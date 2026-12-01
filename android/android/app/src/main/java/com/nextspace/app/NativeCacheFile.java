package com.nextspace.app;

import android.content.Context;
import java.io.File;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.zip.GZIPInputStream;

/** Streams bounded staging parts into app-private SQLite slots. The worker validates envelopes. */
final class NativeCacheFile {
    static final int CHUNK = 256 * 1024, MAX = 50 * 1024 * 1024;
    static final int MAX_GZIP_BLOCK = 4 * CHUNK;
    private static final long STAGE_TTL_MS = 120_000;

    interface Guard { void check() throws Exception; }
    interface SlotStore {
        Header header(String path) throws Exception;
        byte[] read(String path, long offset, int length, long size, String revision) throws Exception;
        void write(String path, File stage, long length, Guard guard) throws Exception;
        void remove(String path) throws Exception;
    }
    record Header(Long size, String revision) {}
    record Stat(Long size, String revision, String prefix) {}
    private record Stage(String path, File file, long size, long epoch, String owner, long created) {}

    private final File stagingDirectory;
    private final SlotStore store;
    private final Map<String, Stage> stages = new HashMap<>();
    private final Object ownerLock = new Object();
    private volatile String owner;
    private volatile long ownerEpoch = -1;
    private long cleanedAt;

    NativeCacheFile(Context context) {
        this(context.getNoBackupFilesDir(), NativeSyncDatabase.forContext(context));
    }

    NativeCacheFile(File dataRoot, SlotStore store) {
        stagingDirectory = new File(dataRoot, "nextglance-slot-staging");
        this.store = store;
    }

    void owner(String value, long epoch) throws Exception {
        synchronized (ownerLock) {
            if (!validOwner(value) || epoch < 0 || epoch < ownerEpoch || epoch == ownerEpoch && !value.equals(owner))
                throw error("CANCELLED", "The cache worker changed.");
            if (epoch > ownerEpoch) {
                owner = value;
                ownerEpoch = epoch;
            }
        }
    }

    void checkOwner(String value, long epoch) throws Exception {
        if (epoch != ownerEpoch || !Objects.equals(owner, value)) throw error("CANCELLED", "The cache worker changed.");
    }

    synchronized String revision(String path) throws Exception { return header(path).revision(); }
    synchronized Long size(String path) throws Exception { return header(path).size(); }

    private Header header(String path) throws Exception {
        checkPath(path);
        cleanOrphans();
        Header header = store.header(path);
        if (header.size() != null && (header.size() > MAX || header.size() < 0))
            throw error("CACHE_TOO_LARGE", "Saved cache exceeds its limit.");
        return header;
    }

    /** The worker may use these bounded bytes to order slots. It validates full slot content independently. */
    synchronized Stat stat(String path, Guard guard) throws Exception {
        guard.check();
        Header header = header(path);
        Long length = header.size();
        String revision = header.revision();
        if (length == null) return new Stat(null, revision, "");
        byte[] bytes = read(path, 0, (int) Math.min(256, length), length, revision, guard);
        int count = 0;
        while (count < bytes.length && bytes[count] >= 0) count++;
        guard.check();
        if (!revision.equals(revision(path))) throw error("CACHE_FORMAT", "Saved cache changed while being inspected.");
        return new Stat(length, revision, new String(bytes, 0, count, StandardCharsets.US_ASCII));
    }

    synchronized byte[] read(String path, long offset, int length, long expected, String revision, Guard guard) throws Exception {
        guard.check();
        checkPath(path);
        if (expected < 0 || expected > MAX || offset < 0 || offset > expected || length < 0 || length > CHUNK || length > expected - offset || revision == null)
            throw error("CACHE_FORMAT", "Saved cache changed while being read.");
        byte[] bytes = store.read(path, offset, length, expected, revision);
        guard.check();
        if (bytes.length != length) throw error("CACHE_FORMAT", "Saved cache changed while being read.");
        return bytes;
    }

    synchronized String begin(String path, long size, long epoch, String owner, Guard guard) throws Exception {
        checkPath(path);
        if (!validOwner(owner)) throw error("SECURITY", "Invalid cache owner.");
        guard.check();
        if (size < 0 || size > MAX) throw error("CACHE_TOO_LARGE", "Saved cache exceeds its limit.");
        cleanOrphans();
        long now = System.currentTimeMillis();
        stages.entrySet().removeIf(entry -> {
            Stage stage = entry.getValue();
            if (now - stage.created > STAGE_TTL_MS || stage.epoch != epoch || !stage.owner.equals(owner)) {
                stage.file.delete();
                return true;
            }
            return false;
        });
        if (stages.size() >= 8) throw error("LIMIT", "Too many private cache writes.");
        if (stages.values().stream().anyMatch(stage -> stage.path.equals(path))) throw error("CACHE_WRITE", "A cache write is already pending.");
        if (!stagingDirectory.isDirectory() && !stagingDirectory.mkdirs() && !stagingDirectory.isDirectory())
            throw error("CACHE_WRITE", "Private cache staging is unavailable.");
        String token = UUID.randomUUID().toString();
        File file = new File(stagingDirectory, "stage-" + token);
        if (!file.createNewFile()) throw error("CACHE_WRITE", "Private cache stage is unavailable.");
        stages.put(token, new Stage(path, file, size, epoch, owner, now));
        return token;
    }

    synchronized void append(String path, String token, long epoch, String owner, long offset, byte[] bytes, Guard guard) throws Exception {
        guard.check();
        Stage stage = stage(path, token, epoch, owner);
        if (bytes.length > CHUNK || offset != stage.file.length() || offset + bytes.length > stage.size)
            throw error("CACHE_FORMAT", "Invalid sequential cache chunk.");
        try (RandomAccessFile output = new RandomAccessFile(stage.file, "rw")) {
            output.seek(offset);
            output.write(bytes);
        }
        guard.check();
    }

    synchronized void appendGzip(String path, String token, long epoch, String owner, long offset, int expected, byte[] compressed, Guard guard) throws Exception {
        guard.check();
        Stage stage = stage(path, token, epoch, owner);
        if (compressed.length == 0 || compressed.length > CHUNK || expected <= 0 || expected > MAX_GZIP_BLOCK ||
                offset != stage.file.length() || offset + expected > stage.size) throw error("CACHE_FORMAT", "Invalid compressed cache block.");
        byte[] bytes = new byte[expected];
        try (GZIPInputStream stream = new GZIPInputStream(new ByteArrayInputStream(compressed))) {
            int position = 0;
            while (position < bytes.length) {
                int count = stream.read(bytes, position, bytes.length - position);
                if (count < 0) throw error("CACHE_FORMAT", "Incomplete compressed cache block.");
                position += count;
            }
            if (stream.read() != -1) throw error("CACHE_FORMAT", "Oversized compressed cache block.");
        }
        guard.check();
        try (RandomAccessFile output = new RandomAccessFile(stage.file, "rw")) {
            output.seek(offset);
            output.write(bytes);
        }
        guard.check();
    }

    synchronized void commit(String path, String token, long epoch, String owner, Guard guard) throws Exception {
        guard.check();
        Stage stage = stage(path, token, epoch, owner);
        if (stage.file.length() != stage.size) throw error("CACHE_FORMAT", "Private cache write is incomplete.");
        store.write(path, stage.file, stage.size, guard);
        stages.remove(token);
        // Staging cleanup cannot undo a committed transaction.
        stage.file.delete();
    }

    synchronized void abort(String path, String token, long epoch, String owner) throws Exception {
        Stage stage = stage(path, token, epoch, owner);
        if (stage.file.exists() && !stage.file.delete()) throw new IOException("Private cache stage could not be removed.");
        stages.remove(token);
    }

    synchronized void remove(String path, Guard guard) throws Exception {
        checkPath(path);
        guard.check();
        stages.entrySet().removeIf(entry -> {
            Stage stage = entry.getValue();
            if (!stage.path.equals(path)) return false;
            stage.file.delete();
            return true;
        });
        store.remove(path);
    }

    synchronized void clearStages() {
        for (Stage stage : stages.values()) stage.file.delete();
        stages.clear();
    }

    private Stage stage(String path, String token, long epoch, String owner) throws Exception {
        checkPath(path);
        Stage stage = stages.get(token);
        if (stage == null || !stage.path.equals(path) || stage.epoch != epoch || !stage.owner.equals(owner) || System.currentTimeMillis() - stage.created > STAGE_TTL_MS)
            throw error("CANCELLED", "Private cache write expired or changed account.");
        return stage;
    }

    private void cleanOrphans() {
        long now = System.currentTimeMillis();
        if (now - cleanedAt < STAGE_TTL_MS) return;
        cleanedAt = now;
        File[] files = stagingDirectory.listFiles(file -> file.isFile() && file.getName().matches("stage-[a-f0-9-]{36}") &&
                now - file.lastModified() > STAGE_TTL_MS && stages.values().stream().noneMatch(stage -> stage.file.equals(file)));
        if (files != null) for (File file : files) file.delete();
    }

    private static boolean validOwner(String value) {
        return value != null && value.matches("[a-f0-9-]{16,80}");
    }

    private static void checkPath(String path) throws Exception {
        if (path == null || !path.matches("cache/[a-f0-9]{64}\\.[01]\\.json")) throw error("SECURITY", "Invalid private cache path.");
    }

    private static NativeLoginFlow.Failure error(String code, String message) {
        return new NativeLoginFlow.Failure(code, message);
    }
}

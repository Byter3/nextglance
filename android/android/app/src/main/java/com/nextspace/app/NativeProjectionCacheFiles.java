package com.nextspace.app;

import java.io.IOException;
import java.util.Map;

/** Stream both saved slots with their original revisions. The worker validates the
 * newest complete envelope and can fall back to the other slot after an interrupted save. */
final class NativeProjectionCacheFiles {
    static void write(NativeProjectionPayload.Slots output, NativeCacheFile cache,
                      Map<String,String> revisions, NativeCacheFile.Guard guard) throws Exception {
        long total = 0;
        for (var entry : revisions.entrySet()) {
            guard.check();
            String path = entry.getKey();
            Long size = cache.size(path);
            if (size == null) continue;
            total += size;
            if (total > 64L * 1024 * 1024) throw NativeSyncPolicy.failure("LIMIT", "Saved data exceeds the background projection budget.");
            output.file(path, stream -> {
                for (long offset = 0; offset < size; offset += NativeCacheFile.CHUNK) {
                    int length = (int)Math.min(NativeCacheFile.CHUNK, size - offset);
                    byte[] chunk = cache.read(path, offset, length, size, entry.getValue(), guard);
                    if (chunk.length != length) throw new IOException("Incomplete saved input.");
                    stream.write(chunk);
                }
            });
        }
    }
}

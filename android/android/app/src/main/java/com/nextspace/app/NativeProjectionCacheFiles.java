package com.nextspace.app;

import java.io.IOException;
import java.util.*;
import java.util.regex.Pattern;
import com.google.gson.*;

/** Select bounded source inputs. All original revisions still fence the actual commit. */
final class NativeProjectionCacheFiles {
    private static final Pattern HEADER = Pattern.compile("^\\{\"version\":1,\"generation\":([1-9][0-9]{0,15}),\"value\":");
    interface Inspect { NativeCacheFile.Stat read(String path) throws Exception; }
    interface Run { JsonObject evaluate(Map<String,String> selected) throws Exception; }

    static JsonObject evaluate(JsonObject input, Map<String,String> revisions, String sourceKey, String launchKey,
                               Inspect inspect, Run run) throws Exception {
        Map<String,String> selected = new LinkedHashMap<>(revisions);
        if (launchKey != null) {
            long[] generations = generations(launchKey, selected, inspect);
            if (generations != null) {
                // Headless reads never consume the old launch view. Its generation determines
                // where to commit the newly projected view. Ambiguous headers use full validation.
                JsonArray rotation = new JsonArray();
                for (int i = 0; i < 2; i++) {
                    if (generations[i] == 0) rotation.add(JsonNull.INSTANCE); else rotation.add(generations[i]);
                    selected.remove(path(launchKey, i));
                }
                input.add("launchRotation", rotation);
            }
        }
        long[] source = generations(sourceKey, selected, inspect);
        if (source == null || source[0] == 0 || source[1] == 0) return run.evaluate(selected);
        int newest = source[0] > source[1] ? 0 : 1;
        String backup = path(sourceKey, 1-newest), savedRevision = selected.remove(backup);
        input.addProperty("sourceFallbackAvailable", true);
        try {
            JsonObject result = run.evaluate(selected);
            if (!"SOURCE_SLOT_REJECTED".equals(NativeWidgetPolicy.text(result, "code", ""))) return result;
        } finally { input.remove("sourceFallbackAvailable"); }
        selected.remove(path(sourceKey, newest));
        selected.put(backup, savedRevision);
        return run.evaluate(selected);
    }

    private static String path(String key, int slot) { return "cache/"+key+"."+slot+".json"; }
    private static long[] generations(String key, Map<String,String> selected, Inspect inspect) throws Exception {
        long[] result = new long[2];
        for (int i=0;i<2;i++) {
            String path=path(key,i);
            if (!selected.containsKey(path)) return null;
            NativeCacheFile.Stat stat=inspect.read(path);
            if (!Objects.equals(stat.revision(),selected.get(path))) throw NativeSyncPolicy.failure("CANCELLED","Saved inputs changed during projection.");
            if (stat.size()==null) continue;
            var match=HEADER.matcher(stat.prefix());
            if (!match.find()) return null;
            result[i]=Long.parseLong(match.group(1));
            if (result[i]>9_007_199_254_740_991L) return null;
        }
        return result[0]!=0 && result[0]==result[1] ? null : result;
    }

    static long write(NativeProjectionPayload.Slots output, NativeCacheFile cache,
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
        return total;
    }
}

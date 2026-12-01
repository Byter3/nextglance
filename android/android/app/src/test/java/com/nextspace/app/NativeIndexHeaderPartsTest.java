package com.nextspace.app;

import static org.junit.Assert.*;

import com.google.gson.JsonObject;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.junit.Test;

public class NativeIndexHeaderPartsTest {
    @Test public void acceptsExistingAndChunkedHeadersAndRejectsConflictingCounts() throws Exception {
        JsonObject header = new JsonObject();
        assertTrue(NativeIndexHeaderParts.references(header).isEmpty());
        String text = "{\"title\":\"sample 🌊\"}", digest = NativeLoginFlow.digest(text);
        JsonObject descriptor = new JsonObject();
        descriptor.addProperty("digest",digest);
        descriptor.addProperty("parts",2);
        JsonObject fields = new JsonObject();
        fields.add("workspace",descriptor);
        header.add("headerParts",fields);
        assertEquals(Integer.valueOf(2),NativeIndexHeaderParts.references(header).get(digest));
        JsonObject different = descriptor.deepCopy();
        different.addProperty("parts",1);
        fields.add("theme",different);
        assertThrows(NativeLoginFlow.Failure.class,()->NativeIndexHeaderParts.references(header));
        fields.remove("theme");
        fields.add("other",descriptor);
        assertThrows(NativeLoginFlow.Failure.class,()->NativeIndexHeaderParts.references(header));
    }

    @Test public void hashesWholeUnicodeScalarsAndRejectsOversizeOrBrokenFragments() throws Exception {
        String value = "synced 🌊";
        JsonObject input = new JsonObject();
        input.addProperty("text",value);
        assertEquals(value,NativeIndexHeaderParts.fragment(input));
        byte[] bytes = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        assertTrue(NativeIndexHeaderParts.matches(bytes,NativeLoginFlow.digest(value)));
        assertFalse(NativeIndexHeaderParts.matches(bytes,NativeLoginFlow.digest("different")));
        for (String invalid : new String[]{"", "tail\uD83C", "\uDF0A", "x".repeat(128001)}) {
            input.addProperty("text",invalid);
            assertThrows(NativeLoginFlow.Failure.class,()->NativeIndexHeaderParts.fragment(input));
        }
    }
}

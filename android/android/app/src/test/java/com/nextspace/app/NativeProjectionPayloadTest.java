package com.nextspace.app;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.google.gson.JsonPrimitive;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import static org.junit.Assert.*;

public class NativeProjectionPayloadTest {
    @Rule public TemporaryFolder cache = new TemporaryFolder();

    @Test public void decodesSplitUnicodeAndEscapedSlotsExactly() throws Exception {
        StringBuilder text = new StringBuilder("árvíz • 🌅 \" \\");
        for (char c = 0; c < 32; c++) text.append(c);
        String original = text.toString();
        String key = "a\"\\.json";
        JsonObject fields = new JsonObject();
        fields.addProperty("kind", "widgets");
        JsonObject received = NativeProjectionPayload.evaluate(cache.getRoot(), fields, slots -> {
            slots.file(key, out -> { for (byte b : original.getBytes(StandardCharsets.UTF_8)) out.write(new byte[]{b}); });
            slots.file("empty", out -> {});
        }, null, stream -> JsonParser.parseReader(new InputStreamReader(stream, StandardCharsets.UTF_8)).getAsJsonObject());
        assertEquals("widgets", received.get("kind").getAsString());
        assertEquals(original, received.getAsJsonObject("files").get(key).getAsString());
        assertEquals("", received.getAsJsonObject("files").get("empty").getAsString());
        assertArrayEquals(new String[0], cache.getRoot().list());
    }

    @Test public void interruptionDiscardsStagingBeforeTheWorkerRuns() {
        assertThrows(IOException.class, () -> NativeProjectionPayload.evaluate(cache.getRoot(), new JsonObject(),
            slots -> slots.file("slot.json", out -> { out.write(42); throw new IOException("changed revision"); }),
            null, stream -> { throw new AssertionError("Partial data reached the worker"); }));
        assertArrayEquals(new String[0], cache.getRoot().list());
    }

    @Test public void forwardsTwoLargeUnicodeArchiveSlotsExactly() throws Exception {
        String body = "{\"title\":\"Fictional client’s plan 🌅\",\"notes\":\"prepare\\nview\"}\n".repeat(3120);
        byte[] chunk = body.getBytes(StandardCharsets.UTF_8);
        String quoted = new JsonPrimitive(body).toString();
        byte[] escaped = quoted.substring(1, quoted.length() - 1).getBytes(StandardCharsets.UTF_8);
        int repetitions = 120;

        MessageDigest expected = MessageDigest.getInstance("SHA-256");
        expected.update("{\"files\":{\"first\":\"".getBytes(StandardCharsets.UTF_8));
        for (int i = 0; i < repetitions; i++) expected.update(escaped);
        expected.update("\",\"second\":\"".getBytes(StandardCharsets.UTF_8));
        for (int i = 0; i < repetitions; i++) expected.update(escaped);
        expected.update("\"}}".getBytes(StandardCharsets.UTF_8));

        MessageDigest received = MessageDigest.getInstance("SHA-256");
        long count = NativeProjectionPayload.evaluate(cache.getRoot(), new JsonObject(), slots -> {
            for (String key : new String[]{"first", "second"}) {
                slots.file(key, out -> { for (int i = 0; i < repetitions; i++) out.write(chunk); });
            }
        }, null, stream -> new DigestInputStream(stream, received).transferTo(OutputStream.nullOutputStream()));
        assertTrue(count > 48 * 1024 * 1024);
        assertArrayEquals(expected.digest(), received.digest());
        assertArrayEquals(new String[0], cache.getRoot().list());
    }

    @Test public void enforcesBoundOnEscapedBytesBeforeEvaluation() {
        // A 16 MiB slot of control bytes expands past the 96 MiB input budget when quoted.
        byte[] chunk = new byte[256 * 1024];
        assertThrows(IOException.class, () -> NativeProjectionPayload.evaluate(cache.getRoot(), new JsonObject(),
            slots -> slots.file("large", out -> {
                for (int i=0; i<64; i++) out.write(chunk);
            }), null, stream -> { throw new AssertionError("Oversized input reached the worker"); }));
        assertArrayEquals(new String[0], cache.getRoot().list());
    }
}

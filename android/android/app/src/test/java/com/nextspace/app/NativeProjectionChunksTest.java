package com.nextspace.app;

import static org.junit.Assert.*;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import org.junit.Test;

public class NativeProjectionChunksTest {
    @Test public void decodesUnicodeAtEveryPossibleFourByteBoundary() throws Exception {
        int size = NativeProjectionChunks.CHUNK_BYTES;
        for (int shift = 0; shift <= 3; shift++) {
            String expected = "a".repeat(size - shift) + "📅\uFEFFfüggő és kész";
            var input = new ByteArrayInputStream(expected.getBytes(StandardCharsets.UTF_8));
            var received = new StringBuilder();
            NativeProjectionChunks.send(input, bytes -> {
                assertTrue(bytes.length <= size);
                received.append(StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)));
            });
            assertEquals(expected, received.toString());
        }
    }

    @Test public void transfersSeventyTwoMiBFromShortReadsWithBoundedAllocations() throws Exception {
        long length = 72L * 1024 * 1024;
        InputStream input = new InputStream() {
            long left = length;
            @Override public int read() { throw new AssertionError("Expected bounded bulk reads."); }
            @Override public int read(byte[] bytes, int offset, int count) {
                if (left == 0) return -1;
                int n = (int) Math.min(Math.min(count, 3071), left);
                Arrays.fill(bytes, offset, offset + n, (byte) 'a');
                left -= n;
                return n;
            }
        };
        long[] delivered = {0};
        NativeProjectionChunks.send(input, bytes -> {
            assertTrue(bytes.length > 0 && bytes.length <= NativeProjectionChunks.CHUNK_BYTES);
            delivered[0] += bytes.length;
        });
        assertEquals(length, delivered[0]);
    }

    @Test public void sinkFailureStopsReadingImmediately() {
        byte[] source = new byte[4 * NativeProjectionChunks.CHUNK_BYTES];
        var input = new ByteArrayInputStream(source);
        assertThrows(IOException.class, () -> NativeProjectionChunks.send(input, bytes -> {
            throw new IOException("Cancelled.");
        }));
        assertEquals(source.length - NativeProjectionChunks.CHUNK_BYTES - 1, input.available());
    }
}

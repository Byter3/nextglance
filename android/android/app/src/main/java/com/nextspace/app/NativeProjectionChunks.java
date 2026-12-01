package com.nextspace.app;

import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;

/** Delivers validated UTF-8 staging data in independently decodable, bounded transfers. */
final class NativeProjectionChunks {
    static final int CHUNK_BYTES = 256 * 1024;
    interface Receiver { void accept(byte[] bytes) throws Exception; }

    static void send(InputStream source, Receiver receiver) throws Exception {
        byte[] buffer = new byte[CHUNK_BYTES + 1];
        int used = 0;
        int read;
        while ((read = source.read(buffer, used, buffer.length - used)) != -1) {
            used += read;
            if (used < buffer.length) continue;

            // The headless TextDecoder polyfill lacks streaming decode. If the
            // next byte is inside a code point, keep that whole character.
            int end = CHUNK_BYTES;
            while (end > CHUNK_BYTES - 3 && (buffer[end] & 0xC0) == 0x80) end--;
            if ((buffer[end] & 0xC0) == 0x80) throw new IOException("Invalid UTF-8 in the saved projection.");
            receiver.accept(Arrays.copyOf(buffer, end));
            used -= end;
            System.arraycopy(buffer, end, buffer, 0, used);
        }
        if (used > 0) receiver.accept(Arrays.copyOf(buffer, used));
    }
}

package com.nextspace.app;

import com.google.gson.*;
import com.google.gson.stream.JsonWriter;
import java.io.*;
import java.nio.channels.Channels;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.StandardOpenOption;
import java.util.UUID;
import java.util.function.LongSupplier;

/** Streams the existing worker input to a private, ephemeral file. Neither input preparation
 * nor the sandbox transport needs an in-memory copy of the complete document. */
final class NativeProjectionPayload {
    static final int MAX_BYTES = 96 * 1024 * 1024;
    private static final TypeAdapter<JsonElement> JSON = new Gson().getAdapter(JsonElement.class);
    interface Files { void write(Slots slots) throws Exception; }
    interface Fields { void write(JsonWriter writer, LongSupplier bytesWritten) throws Exception; }
    interface Evaluate<T> { T read(InputStream data) throws Exception; }
    interface Bytes { void write(OutputStream data) throws Exception; }

    static <T> T evaluate(File privateCache, JsonObject fields, Files files, Fields extra, Evaluate<T> consume) throws Exception {
        var path = new File(privateCache, "projection-" + UUID.randomUUID() + ".tmp").toPath();
        try (FileChannel stage = FileChannel.open(path, StandardOpenOption.CREATE_NEW, StandardOpenOption.READ,
                 StandardOpenOption.WRITE, StandardOpenOption.DELETE_ON_CLOSE)) {
            var bytes = new LimitedOutput(Channels.newOutputStream(stage), MAX_BYTES);
            var output = new BufferedOutputStream(bytes, 64 * 1024);
            var writer = new JsonWriter(new BufferedWriter(new OutputStreamWriter(output, StandardCharsets.UTF_8)));
            writer.beginObject();
            for (var field : fields.entrySet()) JSON.write(writer.name(field.getKey()), field.getValue());
            if (extra != null) extra.write(writer, () -> bytes.count);
            writer.name("files").beginObject();
            files.write(new Slots(writer, output));
            writer.endObject().endObject();
            writer.flush();
            stage.position(0);
            return consume.read(Channels.newInputStream(stage));
        }
    }

    /** The files object holds escaped JSON *strings*. Quote control bytes without decoding
     * independent chunks; a multibyte UTF-8 character may span cache read boundaries. */
    static final class Slots {
        private final JsonWriter writer;
        private final OutputStream output;
        Slots(JsonWriter writer, OutputStream output) { this.writer = writer; this.output = output; }

        void file(String name, Bytes bytes) throws Exception {
            // Reserve a raw JSON value in the outer writer; its quoted body is streamed below.
            writer.name(name).jsonValue("");
            writer.flush();
            output.write('"');
            bytes.write(new QuotedBytes(output));
            output.write('"');
        }
    }

    private static final class QuotedBytes extends OutputStream {
        private static final byte[] HEX = "0123456789abcdef".getBytes(StandardCharsets.US_ASCII);
        private final OutputStream out;
        QuotedBytes(OutputStream out) { this.out = out; }

        @Override public void write(int value) throws IOException {
            int b = value & 255;
            switch (b) {
                case '"', '\\' -> { out.write('\\'); out.write(b); }
                case '\b', '\f', '\n', '\r', '\t' -> {
                    out.write('\\');
                    out.write(switch (b) { case '\b' -> 'b'; case '\f' -> 'f'; case '\n' -> 'n'; case '\r' -> 'r'; default -> 't'; });
                }
                default -> {
                    if (b >= 32) { out.write(b); return; }
                    out.write('\\'); out.write('u'); out.write('0'); out.write('0'); out.write(HEX[b >> 4]); out.write(HEX[b & 15]);
                }
            }
        }

        @Override public void write(byte[] buffer, int offset, int length) throws IOException {
            int end = offset + length, start = offset;
            for (int i = start; i < end; i++) {
                int b = buffer[i] & 255;
                if (b >= 32 && b != '"' && b != '\\') continue;
                if (i > start) out.write(buffer, start, i - start);
                write(b);
                start = i + 1;
            }
            if (end > start) out.write(buffer, start, end - start);
        }
    }

    private static final class LimitedOutput extends FilterOutputStream {
        private final long limit;
        private long count;
        LimitedOutput(OutputStream out, long limit) { super(out); this.limit = limit; }
        private void reserve(int length) throws IOException {
            if (length > limit - count) throw new IOException("Background input exceeds its limit.");
            count += length;
        }
        @Override public void write(int b) throws IOException { reserve(1); out.write(b); }
        @Override public void write(byte[] bytes, int offset, int length) throws IOException {
            reserve(length);
            out.write(bytes, offset, length);
        }
    }
}

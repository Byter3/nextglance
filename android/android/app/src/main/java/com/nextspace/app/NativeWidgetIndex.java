package com.nextspace.app;

import com.google.gson.*;
import com.google.gson.stream.JsonWriter;
import java.io.IOException;
import java.util.function.LongSupplier;

/** Widget reconfiguration uses public display rows. Each page and final publication are
 * checked against the same source revision. Only a single page is held as Gson objects. */
final class NativeWidgetIndex {
    interface Port { JsonObject execute(String operation, JsonObject input) throws Exception; }
    record Read(JsonObject header, String revision) {}

    private static final TypeAdapter<JsonElement> JSON = new Gson().getAdapter(JsonElement.class);
    private static final int MAX_ROWS_BYTES = 32 * 1024 * 1024;

    static Read open(Port store, String account) throws Exception {
        JsonObject descriptor = store.execute("header", new JsonObject());
        String revision = NativeWidgetPolicy.text(descriptor, "revision", "");
        if (revision.isEmpty()) return null;
        JsonObject header = NativeWidgetPolicy.object(descriptor, "header").deepCopy();
        if (!account.equals(NativeWidgetPolicy.text(header, "accountKey", ""))) throw new IOException("Widget index account changed.");
        header.remove("taskDestinations");
        header.remove("calendarDestinations");
        return new Read(header, revision);
    }

    static void write(Port store, Read read, JsonWriter writer, LongSupplier bytesWritten) throws Exception {
        writer.name("widgetIndex").beginObject();
        JSON.write(writer.name("header"), read.header());
        if (read.header().has("headerParts")) {
            // Write one bounded string at a time; the projector validates and
            // reconstructs the same account-scoped metadata as the foreground.
            writer.name("fields").beginObject();
            for (var field : NativeIndexHeaderParts.references(read.header()).entrySet()) {
                writer.name(field.getKey()).beginArray();
                for (int part=0;part<field.getValue();part++) {
                    JsonObject query=new JsonObject();
                    query.addProperty("revision",read.revision());
                    query.addProperty("digest",field.getKey());
                    query.addProperty("part",part);
                    writer.value(store.execute("readHeaderPart",query).get("text").getAsString());
                }
                writer.endArray();
            }
            writer.endObject();
        }
        writer.name("records").beginArray();
        writer.flush();
        long start = bytesWritten.getAsLong();
        int after = -1, count = 0, pages = 0;
        while (true) {
            JsonObject query = new JsonObject();
            query.addProperty("revision", read.revision());
            query.addProperty("from", -8640000000000000L);
            query.addProperty("to", 8640000000000000L);
            query.addProperty("includeWork", true);
            query.addProperty("includeNotes", true);
            query.addProperty("after", after);
            JsonObject page = store.execute("rows", query);
            JsonArray rows = page.getAsJsonArray("records");
            count += rows.size();
            if (rows.size() > 256 || count > 200000) throw new IOException("Saved widget data exceeds its display limit.");
            for (JsonElement row : rows) JSON.write(writer, row);
            writer.flush();
            // The original limit counts each page as an independent JSON array.
            long rowBytes = bytesWritten.getAsLong() - start + ++pages + 1;
            if (rows.isEmpty() && count > 0) rowBytes++;
            if (rowBytes > MAX_ROWS_BYTES) throw new IOException("Saved widget data exceeds its display limit.");
            if (!page.has("after")) break;
            int next = NativeWidgetPolicy.number(page, "after", -1);
            if (rows.isEmpty() || next <= after || next >= 200000) throw new IOException("Invalid widget display page.");
            after = next;
        }
        writer.endArray().endObject();
    }

    static void requireCurrent(Port store, Read read) throws Exception {
        if (!read.revision().equals(NativeWidgetPolicy.text(store.execute("header", new JsonObject()), "revision", "")))
            throw new IOException("The saved widget generation changed.");
    }
}

package com.nextspace.app;

import com.google.gson.*;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import org.junit.Rule;
import org.junit.rules.TemporaryFolder;
import org.junit.Test;
import static org.junit.Assert.*;

public class NativeWidgetIndexTest {
    @Rule public TemporaryFolder cache = new TemporaryFolder();
    @Test public void readsEveryPageForAllSpacesAndFencesRevisionBeforePublication()throws Exception{
        JsonObject descriptor=new JsonObject(),header=new JsonObject();
        header.addProperty("accountKey","example");
        header.add("taskDestinations",new JsonArray());
        String text="{\"identities\":[\"Fictional 🌊\"]}";
        String digest=NativeLoginFlow.digest(text);
        JsonObject field=new JsonObject(),refs=new JsonObject();
        field.addProperty("digest",digest);field.addProperty("parts",2);
        refs.add("workspace",field);header.add("headerParts",refs);
        descriptor.addProperty("revision","first");descriptor.add("header",header);
        int[] reads={0};
        NativeWidgetIndex.Port port=(operation,query)->{
            if(operation.equals("header"))return descriptor;
            if(operation.equals("readHeaderPart")){
                assertEquals("first",query.get("revision").getAsString());
                assertEquals(digest,query.get("digest").getAsString());
                JsonObject reply=new JsonObject();
                reply.addProperty("text",query.get("part").getAsInt()==0?text.substring(0,8):text.substring(8));
                return reply;
            }
            assertEquals("rows",operation);
            assertFalse(query.has("collectionIds"));
            assertTrue(query.get("includeWork").getAsBoolean());
            assertEquals(-8640000000000000L,query.get("from").getAsLong());
            assertEquals(8640000000000000L,query.get("to").getAsLong());
            assertEquals("first",query.get("revision").getAsString());
            int after=query.get("after").getAsInt();JsonObject page=new JsonObject();JsonArray rows=new JsonArray();
            if(reads[0]++==0){assertEquals(-1,after);rows.add("work");page.addProperty("after",255);}
            else{assertEquals(255,after);rows.add("history");}
            page.add("records",rows);return page;
        };
        var read=NativeWidgetIndex.open(port,"example");
        JsonObject payload=NativeProjectionPayload.evaluate(cache.getRoot(),new JsonObject(),slots->{},
            (writer,count)->NativeWidgetIndex.write(port,read,writer,count),
            stream->JsonParser.parseReader(new InputStreamReader(stream,StandardCharsets.UTF_8)).getAsJsonObject());
        assertEquals(2,reads[0]);assertEquals(2,payload.getAsJsonObject("widgetIndex").getAsJsonArray("records").size());
        assertFalse(payload.getAsJsonObject("widgetIndex").getAsJsonObject("header").has("taskDestinations"));
        JsonArray chunks=payload.getAsJsonObject("widgetIndex").getAsJsonObject("fields").getAsJsonArray(digest);
        assertEquals(text,chunks.get(0).getAsString()+chunks.get(1).getAsString());
        NativeWidgetIndex.requireCurrent(port,read);descriptor.addProperty("revision","changed");
        assertThrows(IOException.class,()->NativeWidgetIndex.requireCurrent(port,read));
        assertThrows(IOException.class,()->NativeWidgetIndex.open(port,"different"));
    }
}

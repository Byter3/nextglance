package com.nextspace.app;

import static org.junit.Assert.*;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import org.junit.Test;

public class NativeSourceViewQueryTest {
    private static JsonObject range() {
        return JsonParser.parseString("{\"from\":1,\"to\":100,\"after\":-1,\"includeWork\":true,\"visibleWork\":true,\"workIds\":[\"task\"],\"collectionIds\":[\"work\"],\"recordIds\":[\"event\"]}").getAsJsonObject();
    }

    @Test public void cappedAndOrdinaryReadsUseTheSameScopeAndDifferentPayloads() throws Exception {
        JsonObject input = range();
        var ordinary = NativeSourceViewStore.rowQuery("account",input);
        assertFalse(ordinary.bounded());
        assertFalse(ordinary.sql().contains("locator"));
        input.addProperty("maxRows",2);
        var speculative = NativeSourceViewStore.rowQuery("account",input);
        assertTrue(speculative.bounded());
        assertArrayEquals(ordinary.arguments(),speculative.arguments());
        String selection = speculative.sql().substring(0,speculative.sql().indexOf(" budget AS"));
        assertTrue(selection.contains("LIMIT 3"));
        assertTrue(selection.contains("rowid AS locator"));
        assertFalse(selection.contains("body"));
        assertFalse(selection.contains("ORDER BY"));
    }

    @Test public void validatesBothIntegerCapsIncludingZeroAndExactMaxima() throws Exception {
        for (String field : new String[]{"maxRows","maxBytes"}) {
            long max = field.equals("maxRows") ? 128 : 196608;
            JsonObject input = range();
            input.addProperty(field,0);
            assertTrue(NativeSourceViewStore.rowQuery("account",input).bounded());
            input.addProperty(field,max);
            assertTrue(NativeSourceViewStore.rowQuery("account",input).bounded());
            for (double invalid : new double[]{-1,0.5,max+1}) {
                input.addProperty(field,invalid);
                assertThrows(Exception.class,()->NativeSourceViewStore.rowQuery("account",input));
            }
            input.addProperty(field,"0");
            assertThrows(Exception.class,()->NativeSourceViewStore.rowQuery("account",input));
        }
    }

    @Test public void shrinksOnlyTheFarEdgeAndTriesOneDayWithinFourRetries() throws Exception {
        long day=86_400_000L, from=345_678, to=from+119*day;
        JsonObject input=range();
        input.addProperty("from",from-day);input.addProperty("to",to+day);
        input.addProperty("maxRows",128);input.addProperty("maxBytes",196608);
        assertNull(NativeSourceViewStore.PrefetchWindow.fromRequest(input));
        for (int direction : new int[]{-1,1}) {
            input.addProperty("edgeDirection",direction);
            var window=NativeSourceViewStore.PrefetchWindow.fromRequest(input);
            assertEquals(from,window.from());assertEquals(to,window.to());
            for (int retry=1;retry<=4;retry++) {
                var previous=window;
                window=previous.narrower(retry);
                assertNotNull(window);
                assertTrue(window.to()-window.from()<previous.to()-previous.from());
                if(direction>0) assertEquals(from,window.from()); else assertEquals(to,window.to());
            }
            assertEquals(day,window.to()-window.from());
            assertNull(window.narrower(5));
        }
        input.addProperty("edgeDirection",0);
        assertThrows(Exception.class,()->NativeSourceViewStore.PrefetchWindow.fromRequest(input));
        input.addProperty("edgeDirection",1);
        input.addProperty("after",1);
        assertThrows(Exception.class,()->NativeSourceViewStore.PrefetchWindow.fromRequest(input));
        input.addProperty("after",-1);input.remove("maxRows");
        assertThrows(Exception.class,()->NativeSourceViewStore.PrefetchWindow.fromRequest(input));
    }
}

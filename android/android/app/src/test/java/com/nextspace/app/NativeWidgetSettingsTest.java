package com.nextspace.app;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.util.List;
import java.util.Set;
import org.junit.Test;
import static org.junit.Assert.*;

public class NativeWidgetSettingsTest {
    private static JsonObject json(String value) { return JsonParser.parseString(value).getAsJsonObject(); }

    @Test public void individualSelectionAndAllAreAtomicAndDoNotChangeAnotherDraft() {
        JsonObject first=json("{'sourceMode':'all','collectionIds':['calendar-a']}"), second=first.deepCopy();
        assertFalse(NativeWidgetSettings.allSources(first));
        NativeWidgetSettings.setSources(first,false,Set.of("tasks-b"));
        assertEquals(json("{'sourceMode':'selected','collectionIds':['tasks-b']}"),first);
        NativeWidgetSettings.setSources(first,false,Set.of());
        assertFalse(NativeWidgetSettings.allSources(first));
        NativeWidgetSettings.setSources(first,true,Set.of("tasks-b"));
        assertTrue(NativeWidgetSettings.allSources(first));
        assertEquals(json("{'sourceMode':'all','collectionIds':[]}"),first);
        assertEquals(json("{'sourceMode':'all','collectionIds':['calendar-a']}"),second);
    }

    @Test public void sourceListDistinguishesTypesAndKeepsUnavailableSelectionsForReview() {
        JsonObject catalog=json("{'sources':[{'id':'cal','title':'Studio','kind':'event','scopeIds':['studio']},"
            +"{'id':'tasks','title':'Studio','kind':'task','scopeIds':['studio']},"
            +"{'id':'board','title':'Board','kind':'card','scopeIds':['delivery']}]}");
        JsonObject config=json("{'sourceMode':'selected','collectionIds':['gone','cal']}");
        assertEquals(List.of(new NativeWidgetSettings.Source("cal","Calendar · Studio"),new NativeWidgetSettings.Source("tasks","Task list · Studio"),
            new NativeWidgetSettings.Source("gone","Unavailable source")),NativeWidgetSettings.sources(catalog,config,"studio"));
        assertEquals(List.of(new NativeWidgetSettings.Source("board","Deck board · Board"),new NativeWidgetSettings.Source("gone","Unavailable source"),
            new NativeWidgetSettings.Source("cal","Unavailable source")),NativeWidgetSettings.sources(catalog,config,"delivery"));
    }

    @Test public void onlyPreviouslyChosenGroupNamesAppearForReview() {
        JsonObject catalog=json("{'projects':[{'id':'film','title':'Film'},{'id':'extra','title':'Planning'}]}");
        assertEquals(List.of(),NativeWidgetSettings.savedGroupNames(new JsonObject(),catalog));
        assertEquals(List.of("Film","Unavailable group"),NativeWidgetSettings.savedGroupNames(json("{'projectIds':['film','absent']}"),catalog));
    }

    @Test public void accountPaletteAndAppModeAreAppliedWithOpaqueReadableFallbacks() {
        JsonObject catalog=json("{'appearance':{'mode':'dark','color':'#556699','darkPalette':{'surfaceColor':'#111133','textColor':'#fdfdff',"
            +"'primaryColor':'#99ccff','primaryTextColor':'#99ccff','borderColor':'url(file:broken)'}}}");
        var palette=NativeWidgetSettings.palette(catalog,false);
        assertTrue(palette.dark());assertEquals(0xff111133,palette.surface());assertEquals(0xff99ccff,palette.accent());
        assertEquals(0xfffdfdff,palette.text());assertEquals(0xff000000,palette.onAccent());assertEquals(0xff292929,palette.border());
        assertFalse(NativeWidgetSettings.palette(json("{'appearance':{'mode':'light'}}"),true).dark());
        assertTrue(NativeWidgetSettings.palette(new JsonObject(),true).dark());
        assertEquals(0xff171717,NativeWidgetSettings.palette(new JsonObject(),true).surface());
        assertEquals(0xffffffff,NativeWidgetSettings.palette(new JsonObject(),false).surface());
    }
}

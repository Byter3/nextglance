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

    @Test public void notePickerProtectsTheTitleOfASavedPinOutsideTheSpaceOrFolder() {
        var catalog=json("{'notes':[{'id':'one','title':'Design','collectionId':'a','scopeIds':['all','film']},"
            +"{'id':'two','title':'Private','collectionId':'b','scopeIds':['all','film']},"
            +"{'id':'three','title':'Other Space','collectionId':'a','scopeIds':['all','other']}]}");
        var selected=json("{'sourceMode':'selected','collectionIds':['a']}");
        var collection=new NativeWidgetSettings.Source("","Notes collection");
        assertEquals(List.of(collection,new NativeWidgetSettings.Source("one","Design"),new NativeWidgetSettings.Source("two","Unavailable note")),
            NativeWidgetSettings.notes(catalog,selected,"film","two"));
        assertEquals(List.of(collection,new NativeWidgetSettings.Source("three","Other Space"),new NativeWidgetSettings.Source("one","Unavailable note")),
            NativeWidgetSettings.notes(catalog,selected,"other","one"));
        NativeWidgetSettings.setSources(selected,false,Set.of());
        assertEquals(List.of(collection),NativeWidgetSettings.notes(catalog,selected,"all",""));
    }

    @Test public void notesWidgetsListFilesTagsAndPreserveCustomOfflineFilters() {
        var catalog=json("{'tags':[{'title':'Work status'}],'noteTags':[{'title':'Sprint'}]}");
        var selected=NativeWidgetSettings.chosenTags(List.of("Sprint"),"Review");
        assertEquals(List.of("Sprint","Review"),NativeWidgetSettings.tagNames(catalog,selected,true));
        assertEquals(List.of("Work status"),NativeWidgetSettings.tagNames(catalog,new com.google.gson.JsonArray(),false));
        assertEquals("[\"Sprint\"]",NativeWidgetSettings.chosenTags(List.of("Sprint"),"sprint").toString());
    }

    @Test public void priorityFilterAccentIsRedForNotesWorkAndSavedNamesWithoutChangingFilterValues() {
        var catalog=json("{'tags':[{'title':'High Priority','color':'#0082c9'}],'noteTags':[{'title':'High Priority'}]}");
        var saved=NativeWidgetSettings.chosenTags(List.of("High Priority"),"");
        for(boolean notes : new boolean[]{true,false}){
            var names=NativeWidgetSettings.tagNames(catalog,new com.google.gson.JsonArray(),notes);
            assertEquals(List.of("High Priority"),names);
            assertEquals(0xffd74a4a,NativeWidgetPriority.tagAccent(names.get(0)));
            assertEquals(names,NativeWidgetSettings.tagNames(new JsonObject(),saved,notes));
        }
        assertEquals(0,NativeWidgetPriority.tagAccent("Review"));
        assertEquals(0,NativeWidgetPriority.tagAccent("High priority"));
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

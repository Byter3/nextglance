package com.nextspace.app;

import static org.junit.Assert.*;
import android.database.sqlite.SQLiteDatabase;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class NativeDavPublicationDeviceTest {
    @Test public void changedDocumentAndBookmarkCommitTogetherAcrossRestart()throws Exception{
        var context=InstrumentationRegistry.getInstrumentation().getContext();
        File file=File.createTempFile("dav-publication-",".db",context.getCacheDir());
        String account="a".repeat(64),zero="cache/"+account+".0.json",one="cache/"+account+".1.json";
        try{
            try(var db=new NativeSyncDatabase(context,file)){
                var first=new JsonArray();first.add("[");first.add("\"first\"");first.add(",\"second\"]");
                var patch=new JsonObject();patch.addProperty("slot",0);patch.add("parts",first);
                var original=new NativeSyncDatabase.DavProjection("generation-1","token-1");
                db.commitReadStore(account,patch,Map.of(zero,"missing",one,"missing"),()->{},()->db.saveDavProjection(account,original));
                assertEquals(original,db.readDavProjection(account));
            }
            try(var db=new NativeSyncDatabase(context,file)){
                var copied=new JsonArray();copied.add(0);copied.add(2);
                var parts=new JsonArray();parts.add(copied);parts.add(",\"updated\"]");
                var patch=new JsonObject();patch.addProperty("slot",1);patch.add("parts",parts);
                var revisions=Map.of(zero,db.header(zero).revision(),one,"missing");
                var updated=new NativeSyncDatabase.DavProjection("generation-2","token-2");
                assertThrows(Exception.class,()->db.commitReadStore(account,patch,revisions,()->{},()->{
                    db.saveDavProjection(account,updated);throw new java.io.IOException("Interrupted publication");
                }));
                assertNull(db.header(one).size());assertEquals("token-1",db.readDavProjection(account).discoveryStamp());
                db.commitReadStore(account,patch,revisions,()->{},()->db.saveDavProjection(account,updated));
                assertEquals(updated,db.readDavProjection(account));
                var head=db.header(one);long bytes=head.size();
                assertEquals("[\"first\",\"updated\"]",new String(db.read(one,0,(int)bytes,bytes,head.revision()),StandardCharsets.UTF_8));
                try(var cursor=db.getReadableDatabase().rawQuery("SELECT count(*) FROM source_archive_body WHERE account=?",new String[]{account})){
                    assertTrue(cursor.moveToFirst());assertEquals(4,cursor.getInt(0));
                }
                assertNull(db.readDavProjection("b".repeat(64)));
            }
        }finally{SQLiteDatabase.deleteDatabase(file);}
    }
}

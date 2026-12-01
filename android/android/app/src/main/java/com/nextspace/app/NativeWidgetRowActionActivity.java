package com.nextspace.app;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import java.util.Objects;

/** Collections have one activity template. Handle disclosures locally before opening any main window. */
public final class NativeWidgetRowActionActivity extends Activity {
    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        try {
            Intent tap=getIntent();
            int id=tap.getIntExtra("widgetId",0);
            if(saved!=null || id<=0 || !NativeWidgetProvider.owns(this,id))return;
            var store=new NativeWidgetStore(this);
            int generation=tap.getIntExtra("generation",0);
            String account=Objects.toString(tap.getStringExtra("accountKey"),"");
            var config=store.config(id);
            if(generation!=NativeWidgetPolicy.number(config,"generation",0) || account.isBlank()
                || !account.equals(NativeWidgetPolicy.text(config,"accountKey","")) || !account.equals(NativeWidgetStore.accountKey(this)))return;
            if(tap.hasExtra("foldKey")){
                if(store.fold(id,generation,account,tap.getStringExtra("foldKey"),tap.getBooleanExtra("collapse",false))){
                    NativeWidgetProvider.updateOne(this,id);
                    if("list".equals(NativeWidgetPolicy.text(config,"page","")))NativeWidgetProjector.configurationChanged(this);
                }
            }else{
                String record=tap.getStringExtra("recordId");
                if(record!=null && !record.isEmpty())startActivity(NativeWidgetProvider.action(this,config,"item").putExtra("recordId",record));
            }
        }catch(Exception ignored){/* A removed widget or unavailable local snapshot cannot dispatch an old action. */}
        finally{finish();}
    }
}

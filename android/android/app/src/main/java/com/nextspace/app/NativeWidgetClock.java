package com.nextspace.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.BroadcastReceiver.PendingResult;
import android.content.Intent;
import android.os.PowerManager;
import android.os.SystemClock;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

/** One inexact non-waking clock signal for all time charts. Only the saved render snapshot is read. */
final class NativeWidgetClock {
    static final String ACTION="com.nextspace.app.WIDGET_CLOCK";
    private static final ExecutorService CLOCK=Executors.newSingleThreadExecutor();

    private static List<Integer> timeWidgets(Context context) {
        var store=new NativeWidgetStore(context);
        var result=new ArrayList<Integer>();
        String account=NativeWidgetStore.accountKey(context);
        for (int id:NativeWidgetProvider.ids(context)) {
            var config=store.config(id);
            if (NativeWidgetPolicy.validConfig(config) && account.equals(NativeWidgetPolicy.text(config,"accountKey",""))
                    && NativeWidgetViewport.timeChart(config)) result.add(id);
        }
        return result;
    }

    static void reconcile(Context context) {
        var alarms=context.getSystemService(AlarmManager.class);
        if (alarms==null) return;
        var intent=new Intent(context,NativeWidgetProvider.class).setAction(ACTION);
        var token=PendingIntent.getBroadcast(context,0,intent,PendingIntent.FLAG_NO_CREATE|PendingIntent.FLAG_IMMUTABLE);
        if (timeWidgets(context).isEmpty()) {
            if (token!=null) {
                alarms.cancel(token);
                token.cancel();
            }
        } else if (token==null) {
            token=PendingIntent.getBroadcast(context,0,intent,PendingIntent.FLAG_IMMUTABLE);
            long interval=AlarmManager.INTERVAL_FIFTEEN_MINUTES;
            long delay=interval-Math.floorMod(System.currentTimeMillis(),interval);
            alarms.setInexactRepeating(AlarmManager.ELAPSED_REALTIME,SystemClock.elapsedRealtime()+delay,interval,token);
        }
    }

    static void tick(Context context, PendingResult signal) {
        Context app=context.getApplicationContext();
        CLOCK.execute(()->{
            try {
                var power=app.getSystemService(PowerManager.class);
                if (power!=null && power.isInteractive()) {
                    for (int id:timeWidgets(app)) NativeWidgetProvider.updateOne(app,id);
                }
            } finally { signal.finish(); }
        });
    }
}

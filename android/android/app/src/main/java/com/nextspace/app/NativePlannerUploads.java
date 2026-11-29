package com.nextspace.app;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.PersistableBundle;
import java.util.UUID;

/** Stores a scheduling ticket, with both the edit and its receipt in the normal private slots. */
final class NativePlannerUploads {
    static final int JOB=671205;
    record Ticket(String selection,String value,boolean wifiOnly) {}
    private static final String PENDING="planner-upload";

    static synchronized void enqueue(NativeSyncRuntime.Session session)throws Exception {
        session.check();
        if(!supported(session.context()))return;
        String ticket=UUID.randomUUID().toString();
        if(!preferences(session.context()).edit().putString(PENDING+":selection",session.selection()).putString(PENDING+":ticket",ticket).commit())
            throw NativeSyncPolicy.failure("CACHE_WRITE","The pending planner upload could not be scheduled.");
        schedule(session,ticket,false);
    }

    static synchronized void rearm(Context context,boolean closing) {
        try {
            if(!supported(context))return;
            if(closing&&NativeSyncRuntime.isForeground())return;
            var account=NativeSyncRuntime.savedAccount(context);
            if(account==null)return;
            var session=NativeSyncRuntime.session(context,account.name());
            Ticket ticket=ticket(session);
            // A prior job may have been selected while the UI was still open.
            // The OS can consume it after getPendingJob, so replace it on close.
            if(ticket!=null)schedule(session,ticket.value(),closing);
        } catch(Exception ignored) { /* The intact local metadata will be considered on the next foreground sync. */ }
    }

    private static boolean supported(Context context) {
        return NativeHeadlessProjector.supported()&&NativeSyncRuntime.isDirect(context);
    }

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("nextspace-background-sync-v2",Context.MODE_PRIVATE);
    }

    static synchronized Ticket ticket(NativeSyncRuntime.Session session)throws Exception {
        session.check();
        var prefs=preferences(session.context());
        String ticket=prefs.getString(PENDING+":ticket","");
        if(ticket.isEmpty()||!session.selection().equals(prefs.getString(PENDING+":selection",""))||!NativeSyncRuntime.isDirect(session.context()))return null;
        return new Ticket(session.selection(),ticket,NativeSyncRuntime.savedSettings(session).wifiOnly());
    }

    static synchronized void complete(NativeSyncRuntime.Session session,Ticket ticket)throws Exception {
        session.check();
        Ticket current=ticket(session);
        if(current==null||!current.value().equals(ticket.value())||!current.selection().equals(ticket.selection()))return;
        if(!preferences(session.context()).edit().remove(PENDING+":selection").remove(PENDING+":ticket").commit())
            throw NativeSyncPolicy.failure("CACHE_WRITE","The planner upload result could not be recorded.");
    }

    private static void schedule(NativeSyncRuntime.Session session,String ticket,boolean replace)throws Exception {
        session.check();
        var context=session.context();
        var jobs=context.getSystemService(JobScheduler.class);
        if(jobs==null)throw NativeSyncPolicy.failure("UNAVAILABLE","Android background scheduling is unavailable.");
        boolean wifiOnly=NativeSyncRuntime.savedSettings(session).wifiOnly();
        var current=jobs.getPendingJob(JOB);
        if(!replace&&current!=null&&sameTicket(current.getExtras(),new Ticket(session.selection(),ticket,wifiOnly)))return;
        var extras=new PersistableBundle();
        extras.putString("accountName",session.account().name());
        extras.putString("selection",session.selection());
        extras.putString("ticket",ticket);
        extras.putBoolean("wifiOnly",wifiOnly);
        JobInfo.Builder builder=new JobInfo.Builder(JOB,new ComponentName(context,NativePlannerSyncService.class))
                .setExtras(extras).setPersisted(true).setMinimumLatency(1_500)
                .setRequiredNetworkType(wifiOnly?JobInfo.NETWORK_TYPE_UNMETERED:JobInfo.NETWORK_TYPE_ANY)
                .setRequiresBatteryNotLow(true).setBackoffCriteria(60_000L,JobInfo.BACKOFF_POLICY_EXPONENTIAL);
        if(wifiOnly&&Build.VERSION.SDK_INT>=28)builder.setRequiredNetwork(new android.net.NetworkRequest.Builder()
                .addTransportType(android.net.NetworkCapabilities.TRANSPORT_WIFI)
                .addCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET).build());
        if(jobs.schedule(builder.build())!=JobScheduler.RESULT_SUCCESS)
            throw NativeSyncPolicy.failure("UNAVAILABLE","Android could not schedule the pending planner upload.");
    }

    static boolean sameTicket(PersistableBundle extras,Ticket ticket) {
        return ticket!=null&&ticket.selection().equals(extras.getString("selection"))&&ticket.value().equals(extras.getString("ticket"))&&
                ticket.wifiOnly()==extras.getBoolean("wifiOnly",false);
    }

    static void cancel(Context context) {
        var jobs=context.getSystemService(JobScheduler.class);
        if(jobs!=null)jobs.cancel(JOB);
    }
}

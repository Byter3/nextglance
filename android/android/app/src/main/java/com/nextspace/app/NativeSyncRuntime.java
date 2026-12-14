package com.nextspace.app;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.PersistableBundle;
import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.File;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/** Selected-account scheduling and private-cache coordination, independent of Activity lifetime. */
final class NativeSyncRuntime {
    static final int DAV_JOB = 671201, DECK_JOB = 671202, NOTES_JOB = 671208;
    private static final Map<String,Integer> CONTINUATIONS = Map.of("dav",671209, "deck",671210, "notes",671211);
    private static final int BACKGROUND_CONFIGURATION = 2;
    private static final NativeCacheEpoch EPOCH = new NativeCacheEpoch();
    private static final NativeCacheEpoch AUTHORIZATION = new NativeCacheEpoch();
    private record Running(Runnable cancellation,Runnable interruption) {
        void cancel(){cancellation.run();}
        void yieldReader(){interruption.run();}
    }
    private static final Map<Integer, Running> RUNNING = new ConcurrentHashMap<>();
    private static final NativeSyncPolicy.ReadRetries RETRIES = new NativeSyncPolicy.ReadRetries();
    private static final NativePublicationCoordinator PUBLICATION = new NativePublicationCoordinator();
    private static final Gson GSON = new Gson();
    record Session(Context context, NativeLoginFlow.Account account, String selection, long epoch, long authorizationEpoch) {
        void checkEpoch() throws Exception {EPOCH.check(epoch);}
        void check() throws Exception {
            EPOCH.check(epoch);
            if (!selection.equals(fingerprint(context))) throw NativeSyncPolicy.failure("CANCELLED", "The selected account changed.");
        }
        void checkEdit() throws Exception {
            // Invalidating a cached resource after a successful PUT must not
            // cancel that edit's verification or acknowledgement.
            AUTHORIZATION.check(authorizationEpoch);
            if (!selection.equals(fingerprint(context))) throw NativeSyncPolicy.failure("CANCELLED", "The selected account changed.");
        }
        NativeResourceCache cache() throws Exception {
            return cache(() -> {});
        }
        NativeResourceCache cache(NativeResourceCache.Guard operation) throws Exception {
            check(); operation.check(); return new NativeResourceCache(new File(context.getFilesDir(), "nextspace-source-resources-v2"), account.name() + "\0" + account.serverUrl() + "\0" + account.username(), account.serverUrl(), () -> { check(); operation.check(); });
        }
        NativeResourceCache cacheBatch(NativeResourceCache.Guard operation) throws Exception {
            // Full selected-account verification brackets the bridge operation. Inner file
            // steps still check the session epoch/deadline without rereading preferences.
            NativeResourceCache.Guard guard = batchGuard(this::check, () -> { EPOCH.check(epoch); operation.check(); });
            return new NativeResourceCache(new File(context.getFilesDir(), "nextspace-source-resources-v2"), account.name() + "\0" + account.serverUrl() + "\0" + account.username(), account.serverUrl(), guard);
        }
    }
    static NativeResourceCache.Guard batchGuard(NativeResourceCache.Guard full, NativeResourceCache.Guard quick) throws Exception {
        full.check(); quick.check(); return quick;
    }
    private static SharedPreferences selection(Context context) { return context.getSharedPreferences("nextspace-account-selection", Context.MODE_PRIVATE); }
    private static SharedPreferences preferences(Context context) { return context.getSharedPreferences("nextspace-background-sync-v2", Context.MODE_PRIVATE); }
    static boolean isDirect(Context context) { return "direct".equals(selection(context).getString("transport","sso")); }
    static NativeLoginFlow.Account savedAccount(Context context) throws Exception { return new NativeCredentialStore(selection(context)).current(); }
    static Session session(Context context, String name) throws Exception {
        Context app = context.getApplicationContext();
        long authorizationEpoch = AUTHORIZATION.capture();
        NativeLoginFlow.Account account = savedAccount(app);
        if (account == null || name == null || !name.equals(account.name())) throw NativeSyncPolicy.failure("CANCELLED", "The selected Nextcloud account changed.");
        String selection = fingerprint(app);
        if (!account.equals(savedAccount(app))) throw NativeSyncPolicy.failure("CANCELLED", "The selected Nextcloud account changed.");
        AUTHORIZATION.check(authorizationEpoch);
        return new Session(app, account, selection, EPOCH.capture(), authorizationEpoch);
    }
    private static String fingerprint(Context context) throws Exception {
        SharedPreferences prefs = selection(context); NativeLoginFlow.Account account = savedAccount(context);
        if (account == null) return "";
        // Ciphertext is included only in an in-memory digest; secrets never enter cache/scheduler extras.
        return NativeLoginFlow.digest(account.name() + "\0" + account.serverUrl() + "\0" + account.username() + "\0" + prefs.getString("transport", "sso") + "\0" + prefs.getString("providerName", "") + "\0" + prefs.getString("direct:" + NativeLoginFlow.digest(account.name()), ""));
    }
    static void invalidate() { EPOCH.invalidate(); for (Running work : RUNNING.values()) work.cancel(); }
    private static void afterUpload() {
        EPOCH.invalidate();
        for (Running work : RUNNING.values()) work.yieldReader();
    }
    static void authorizationChanged() {
        EPOCH.invalidate();
        AUTHORIZATION.invalidate();
        // Persisted jobs also check their selection fingerprint before reaching the network.
        // configure() replaces those jobs after the caller receives the committed account.
        for (Running work : RUNNING.values()) NativeDeadline.cleanup(work.cancellation());
    }
    static boolean beforeCacheMaintenance(String operation) {
        boolean invalidated = EPOCH.beforeMaintenance(operation);
        if (invalidated) for (Running work : RUNNING.values()) work.cancel();
        return invalidated;
    }
    static boolean isForeground() { return PUBLICATION.isForeground(); }
    static void foreground(boolean value) {
        PUBLICATION.foreground(value);
        // Keep periodic jobs scheduled for later; yield active background work.
        if (value) for (Running work : RUNNING.values()) work.yieldReader();
        else RETRIES.returnedToBackground();
    }
    interface Commit {void run() throws Exception;}
    static void commitBackground(Session session, Commit commit) throws Exception {
        PUBLICATION.background(session::check, commit::run);
    }
    static <T> T projectBackgroundSources(NativeResourceCache.Guard guard, java.util.concurrent.Callable<T> operation) throws Exception {
        return PUBLICATION.projectSources(guard, operation);
    }
    static <T> T cacheOperation(java.util.concurrent.Callable<T> operation) throws Exception {
        return PUBLICATION.files(operation);
    }
    static void projection(Session session,String kind,String status,Long timestamp) throws Exception {
        session.check();String prefix=key(session)+":"+kind+":";var edit=preferences(session.context).edit().putString(prefix+"projection",status);
        if(timestamp!=null)edit.putString(prefix+"readGeneration",Instant.ofEpochMilli(timestamp).toString());
        if(!edit.commit())throw NativeSyncPolicy.failure("CACHE_WRITE","Background read status could not be saved.");
    }
    static com.google.gson.JsonArray readDenials(Context context,NativeLoginFlow.Account account)throws Exception {
        String key=NativeLoginFlow.digest(account.name()+"\0"+account.serverUrl()+"\0"+account.username());
        return JsonParser.parseString(preferences(context).getString(key+":readDenials","[]")).getAsJsonArray();
    }
    static synchronized void denyRead(Session session,String kind,String code,String collection)throws Exception {
        session.check();var values=readDenials(session.context,session.account);
        List<String> sources="AUTH".equals(code)?List.of("tasks","calendar","deck","notes","collectives"):"dav".equals(kind)?List.of("tasks","calendar"):List.of(kind);
        for(String source:sources){JsonObject value=new JsonObject();value.addProperty("source",source);value.addProperty("code",code);if(collection==null)value.add("collection",com.google.gson.JsonNull.INSTANCE);else value.addProperty("collection",collection);boolean found=false;for(var old:values)if(old.equals(value))found=true;if(!found)values.add(value);}
        if(!preferences(session.context).edit().putString(key(session)+":readDenials",values.toString()).commit())throw NativeSyncPolicy.failure("CACHE_WRITE","Source access restrictions could not be saved.");
        try{new NativeWidgetStore(session.context).invalidateAccount(NativeWidgetStore.accountKey(session.context));}finally{NativeWidgetProvider.refreshAll(session.context);}
    }
    static synchronized void retainReadDenials(Session session,com.google.gson.JsonArray denied)throws Exception {
        session.check();
        var current=readDenials(session.context,session.account);
        for(var element:denied){
            var value=element.getAsJsonObject();
            if(!List.of("tasks","calendar","deck","notes","collectives").contains(value.get("source").getAsString())
                || !List.of("AUTH","PERMISSION").contains(value.get("code").getAsString())
                || !value.has("collection") || !value.get("collection").isJsonNull() && !value.get("collection").getAsString().startsWith(session.account.serverUrl()+"/"))
                throw NativeSyncPolicy.failure("VALIDATION","Invalid source restriction.");
            if(!current.contains(value))current.add(value);
        }
        if(current.size()>10000)throw NativeSyncPolicy.failure("LIMIT","Too many source restrictions.");
        if(!preferences(session.context).edit().putString(key(session)+":readDenials",current.toString()).commit())
            throw NativeSyncPolicy.failure("CACHE_WRITE","Source access restrictions could not be saved.");
        try{new NativeWidgetStore(session.context).invalidateAccount(NativeWidgetStore.accountKey(session.context));}
        finally{NativeWidgetProvider.refreshAll(session.context);}
    }
    static synchronized void verifiedReads(Session session,Set<String> sources)throws Exception {
        session.check();if(!Set.of("tasks","calendar","deck","notes","collectives").containsAll(sources))throw NativeSyncPolicy.failure("VALIDATION","Invalid verified source set.");
        var denied=readDenials(session.context,session.account);
        if(denied.isEmpty())return;
        var retained=new com.google.gson.JsonArray();for(var value:denied)if(!sources.contains(value.getAsJsonObject().get("source").getAsString()))retained.add(value);
        if(retained.size()==denied.size())return;
        if(!preferences(session.context).edit().putString(key(session)+":readDenials",retained.toString()).commit())throw NativeSyncPolicy.failure("CACHE_WRITE","Source access verification could not be saved.");
    }
    static void cancelAll(Context context) { AUTHORIZATION.invalidate(); invalidate(); JobScheduler jobs = context.getSystemService(JobScheduler.class); if (jobs != null) { jobs.cancel(DAV_JOB); jobs.cancel(DECK_JOB); jobs.cancel(NOTES_JOB); for(int id:CONTINUATIONS.values()) jobs.cancel(id); } NativePlannerUploads.cancel(context); NativeDurableEdits.cancel(context); }
    static String key(Session session) throws Exception { return NativeLoginFlow.digest(session.account.name() + "\0" + session.account.serverUrl() + "\0" + session.account.username()); }
    static JsonObject configure(Context context, String name, JsonObject input) throws Exception {
        return configure(context, name, input, () -> {});
    }
    static JsonObject configure(Context context, String name, JsonObject input, NativeResourceCache.Guard operation) throws Exception {
        Session session = session(context, name); NativeSyncPolicy.Settings settings = NativeSyncPolicy.settings(input, true); String key = key(session);
        operation.check(); session.check(); if (!preferences(context).edit().putString(key + ":settings", GSON.toJson(settings)).commit()) throw NativeSyncPolicy.failure("CACHE_WRITE", "Sync preferences could not be saved on this device.");
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs == null) throw NativeSyncPolicy.failure("UNAVAILABLE", "Android background scheduling is unavailable.");
        try {
            operation.check(); schedule(context, jobs, session, DAV_JOB, "dav", settings.caldavMinutes(), settings.wifiOnly());
            operation.check(); schedule(context, jobs, session, DECK_JOB, "deck", settings.deckMinutes(), settings.wifiOnly());
            operation.check(); scheduleNotes(context,session,settings);
        } catch (Exception failure) {
            session.check();
            jobs.cancel(DAV_JOB); jobs.cancel(DECK_JOB); jobs.cancel(NOTES_JOB);
            preferences(context).edit().putString(key + ":schedulerError", "Android could not schedule background checks. Open settings and retry.").commit(); throw failure;
        }
        operation.check(); session.check(); preferences(context).edit().remove(key + ":schedulerError").commit(); NativePlannerUploads.rearm(context,false);
        if(!isForeground())resumeReadsWhenClosed(context);
        return state(context, name);
    }
    private static int notesMinutes(Context context, Session session, NativeSyncPolicy.Settings settings) throws Exception {
        String account=NativeLoginFlow.digest(session.account().serverUrl()+"\0"+session.account().username()+"\0"+session.account().name());
        var configs=NativeWidgetPolicy.array(new NativeWidgetStore(context).projectionSettings(account),"configs");
        boolean wanted=false;
        for(var config:configs)if("notes".equals(NativeWidgetPolicy.text(config.getAsJsonObject(),"page","")))wanted=true;
        int cadence=settings.caldavMinutes()==0?settings.deckMinutes():settings.deckMinutes()==0?settings.caldavMinutes():Math.min(settings.caldavMinutes(),settings.deckMinutes());
        return wanted?cadence:0;
    }

    static void scheduleNotes(Context context,Session session,NativeSyncPolicy.Settings settings)throws Exception {
        var jobs=context.getSystemService(JobScheduler.class);
        if(jobs!=null)schedule(context,jobs,session,NOTES_JOB,"notes",notesMinutes(context,session,settings),settings.wifiOnly());
    }

    private static void schedule(Context context, JobScheduler jobs, Session session, int id, String kind, int minutes, boolean wifiOnly) throws Exception {
        session.check();
        if (minutes == 0) {
            jobs.cancel(id); Running work = RUNNING.get(id); if (work != null) work.cancel();
            jobs.cancel(CONTINUATIONS.get(kind));
            forgetRead(session,kind);
            return;
        }
        JobInfo current = jobs.getPendingJob(id);
        if (NativeBackgroundStatus.matches(job(context,current),minutes,wifiOnly,session.selection,kind)) return;
        scheduleRead(context,jobs,session,id,kind,wifiOnly,minutes,null);
    }

    private static void scheduleRead(Context context, JobScheduler jobs, Session session, int id, String kind, boolean wifiOnly, int minutes, String ticket) throws Exception {
        PersistableBundle extras = new PersistableBundle(); extras.putString("accountName", session.account.name()); extras.putString("selection", session.selection); extras.putString("kind", kind); extras.putBoolean("wifiOnly", wifiOnly);
        extras.putInt("configurationVersion", BACKGROUND_CONFIGURATION);
        if(ticket!=null)extras.putString("readTicket",ticket);
        JobInfo.Builder builder = new JobInfo.Builder(id, new ComponentName(context, NativeSourceSyncService.class)).setExtras(extras).setPersisted(true)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setBackoffCriteria(60_000L, JobInfo.BACKOFF_POLICY_EXPONENTIAL);
        if(ticket==null)builder.setPeriodic(minutes * 60_000L);
        else builder.setMinimumLatency(1_500);
        if (wifiOnly && android.os.Build.VERSION.SDK_INT >= 28) builder.setRequiredNetwork(new android.net.NetworkRequest.Builder().addTransportType(android.net.NetworkCapabilities.TRANSPORT_WIFI).addCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET).build());
        JobInfo info = builder.build();
        if (jobs.schedule(info) != JobScheduler.RESULT_SUCCESS) throw NativeSyncPolicy.failure("UNAVAILABLE", "Android could not schedule background source checks.");
    }

    // Keep an account-qualified, unguessable owner on each unfinished family.
    // No item, URL, source title or credential enters the continuation ticket.
    private static String readPrefix(Session session) throws Exception {return key(session)+":readTicket:";}

    static synchronized String beginSourceReads(Session session,Set<String> sources) throws Exception {
        session.checkEdit();
        if(!NativeReadPlan.SOURCES.containsAll(sources))throw NativeSyncPolicy.failure("VALIDATION","Invalid refresh sources.");
        var settings=savedSettings(session);
        var requested=NativeReadPlan.requested(sources);
        // Widget eligibility is checked when scheduling and again on dispatch.
        requested.removeIf(kind->!NativeReadPlan.enabled(kind,settings,true));
        if(requested.isEmpty())return null;
        String prefix=readPrefix(session), ticket=java.util.UUID.randomUUID().toString();
        var edit=preferences(session.context).edit();
        for(String kind:requested)edit.putString(prefix+kind,session.selection+":"+ticket);
        if(!edit.commit())throw NativeSyncPolicy.failure("CACHE_WRITE","Pending source checks could not be saved.");
        return ticket;
    }

    static synchronized void completeSourceReads(Session session,String ticket,Set<String> verified) throws Exception {
        if(ticket==null)return;
        session.checkEdit();
        String prefix=readPrefix(session);
        var prefs=preferences(session.context);
        var edit=prefs.edit();
        boolean changed=false;
        for(String kind:verified)if(NativeReadPlan.matches(session.selection,ticket,prefs.getString(prefix+kind,""))){
            edit.remove(prefix+kind);
            changed=true;
        }
        if(changed&&!edit.commit())throw NativeSyncPolicy.failure("CACHE_WRITE","Source check completion could not be saved.");
    }

    private static synchronized void forgetRead(Session session,String kind)throws Exception{
        session.checkEdit();
        String path=readPrefix(session)+kind;
        var prefs=preferences(session.context);
        if(prefs.contains(path)&&!prefs.edit().remove(path).commit())throw NativeSyncPolicy.failure("CACHE_WRITE","Pending source check could not be removed.");
    }

    private static String currentTicket(Session session,String kind)throws Exception{
        String value=preferences(session.context).getString(readPrefix(session)+kind,"");
        return value.startsWith(session.selection+":") ? value.substring(session.selection.length()+1) : "";
    }

    private static boolean continuationAllowed(Session session,String kind,NativeSyncPolicy.Settings settings,JobScheduler jobs)throws Exception{
        // A permission denial, revoked authorization or user choice can
        // cancel the scheduled job. A leftover ticket cannot reinstate it.
        int id="dav".equals(kind)?DAV_JOB:"deck".equals(kind)?DECK_JOB:NOTES_JOB;
        var periodic=jobs==null?null:job(session.context,jobs.getPendingJob(id));
        var deniedSources=new java.util.HashSet<String>();
        for(var denied:readDenials(session.context,session.account))
            deniedSources.add(denied.getAsJsonObject().get("source").getAsString());
        return NativeReadPlan.canContinue(kind,session.selection,settings,periodic,deniedSources);
    }

    // Called on the cleanup executor, never from the Activity thread. Only
    // interrupted work needs a one-shot job. Never reset the periodic interval.
    static synchronized void resumeReadsWhenClosed(Context context) {
        try {
            if(isForeground())return;
            var account=savedAccount(context);
            if(account==null)return;
            var session=session(context,account.name());
            var settings=savedSettings(session);
            JobScheduler jobs=context.getSystemService(JobScheduler.class);
            if(jobs==null)return;
            for(String kind:NativeReadPlan.FAMILIES){
                String ticket=currentTicket(session,kind);
                if(ticket.isEmpty()||!continuationAllowed(session,kind,settings,jobs))continue;
                int id=CONTINUATIONS.get(kind);
                session.checkEdit();
                if(isForeground())return;
                var previous=jobs.getPendingJob(id);
                if(previous!=null&&ticket.equals(previous.getExtras().getString("readTicket"))&&
                        settings.wifiOnly()==previous.getExtras().getBoolean("wifiOnly",false))continue;
                scheduleRead(context,jobs,session,id,kind,settings.wifiOnly(),0,ticket);
            }
        } catch(Exception failure) {
            // The persisted intent, periodic jobs and next foreground check survive.
            android.util.Log.w("NextGlanceSync","Could not schedule interrupted source checks.");
        }
    }

    static synchronized String dispatchTicket(Session session,String kind,int id,PersistableBundle extras)throws Exception{
        session.check();
        var settings=savedSettings(session);
        if(!NativeReadPlan.FAMILIES.contains(kind)||settings.wifiOnly()!=extras.getBoolean("wifiOnly",false)
                ||!NativeReadPlan.enabled(kind,settings,!"notes".equals(kind)||notesMinutes(session.context,session,settings)>0))return null;
        String expected=currentTicket(session,kind);
        if(CONTINUATIONS.get(kind)==id){
            return !expected.isEmpty()&&expected.equals(extras.getString("readTicket"))&&
                    continuationAllowed(session,kind,settings,session.context.getSystemService(JobScheduler.class))?expected:null;
        }
        if(extras.containsKey("readTicket"))return null;
        return expected;
    }

    static synchronized String beginPeriodicRead(Session session,String kind)throws Exception{
        if(isForeground())return null;
        String expected=currentTicket(session,kind);
        if(!expected.isEmpty())return expected;
        // A periodic read can also be interrupted before its projection commits.
        return beginSourceReads(session,"dav".equals(kind)?Set.of("calendar","tasks"):Set.of(kind));
    }
    private static NativeBackgroundStatus.Job job(Context context,JobInfo value) {
        if(value==null||!new ComponentName(context,NativeSourceSyncService.class).equals(value.getService())||!currentSourceJob(value.getExtras()))return null;
        return new NativeBackgroundStatus.Job(value.getIntervalMillis(),value.getExtras().getBoolean("wifiOnly",false),value.getExtras().getString("selection"),value.getExtras().getString("kind"),value.isPersisted());
    }
    static boolean currentSourceJob(PersistableBundle extras) {
        return extras != null && extras.getInt("configurationVersion", 0) == BACKGROUND_CONFIGURATION;
    }
    static NativeSyncPolicy.Settings savedSettings(Session session)throws Exception {
        String key=key(session);
        try { return NativeSyncPolicy.settings(JsonParser.parseString(preferences(session.context()).getString(key+":settings","{}")).getAsJsonObject(),false); }
        catch(Exception invalid) { return NativeSyncPolicy.Settings.defaults(); }
    }
    static JsonObject state(Context context, String name) throws Exception {
        Session session=session(context,name);String key=key(session);SharedPreferences prefs=preferences(context);JobScheduler jobs=context.getSystemService(JobScheduler.class);
        NativeSyncPolicy.Settings settings=savedSettings(session);
        JsonObject caldav=family(context,session,prefs,jobs,settings,"dav",DAV_JOB,settings.caldavMinutes());
        JsonObject deck=family(context,session,prefs,jobs,settings,"deck",DECK_JOB,settings.deckMinutes());
        int minutes=notesMinutes(context,session,settings);
        JsonObject notes=minutes>0?family(context,session,prefs,jobs,settings,"notes",NOTES_JOB,minutes):null;
        JsonObject state=NativeBackgroundStatus.aggregate(caldav,deck,notes);List<String> errors=new ArrayList<>();
        if(notes!=null&&notes.has("error"))errors.add("Notes: "+notes.get("error").getAsString());
        if(caldav.has("error"))errors.add("Tasks/Calendar: "+caldav.get("error").getAsString());
        if(deck.has("error"))errors.add("Deck: "+deck.get("error").getAsString());
        String schedulerError=prefs.getString(key+":schedulerError","");if(!schedulerError.isEmpty())errors.add(schedulerError);
        if(!errors.isEmpty())state.addProperty("error",String.join(" ",errors));
        return state;
    }
    private static JsonObject family(Context context,Session session,SharedPreferences prefs,JobScheduler jobs,NativeSyncPolicy.Settings settings,String kind,int id,int minutes)throws Exception {
        String prefix=key(session)+":"+kind+":";
        Map<String,String> saved=new java.util.LinkedHashMap<>();
        saved.put("lastAttemptAt",prefs.getString(prefix+"attempt",""));saved.put("downloadedAt",prefs.getString(prefix+"success",""));
        saved.put("readGenerationAt",prefs.getString(prefix+"readGeneration",""));saved.put("projection",prefs.getString(prefix+"projection","pending"));saved.put("error",prefs.getString(prefix+"error",""));saved.put("interrupted",String.valueOf(prefs.getBoolean(prefix+"interrupted",false)));
        return NativeBackgroundStatus.family(minutes>0,jobs!=null&&NativeBackgroundStatus.matches(job(context,jobs.getPendingJob(id)),minutes,settings.wifiOnly(),session.selection,kind),saved);
    }
    static void register(int job,Runnable cancel){register(job,cancel,cancel);}
    static void register(int job,Runnable cancel,Runnable interrupt){RUNNING.put(job,new Running(cancel,interrupt));}
    static void unregister(int job,Runnable cancel){RUNNING.computeIfPresent(job,(id,work)->work.cancellation()==cancel?null:work);}
    static boolean retryInterruptedRead(int job) {return RETRIES.allow(job,isForeground());}
    static void finishedRead(int job) {RETRIES.finished(job);}
    static void progress(Session session, String kind, String stage, int completed, int total) throws Exception {
        session.check(); String prefix = key(session) + ":" + kind + ":";
        // Progress checkpoints contain no refreshing flag, so process death cannot leave a permanent spinner.
        if (!preferences(session.context).edit().putString(prefix + "stage", stage).putInt(prefix + "completed", completed).putInt(prefix + "total", Math.max(completed, total)).commit()) throw NativeSyncPolicy.failure("CACHE_WRITE", "Background progress could not be saved.");
    }
    static synchronized String started(Session session, String kind) throws Exception { session.check();String prefix=key(session)+":"+kind+":";String attempt=java.util.UUID.randomUUID().toString(); if (!preferences(session.context).edit().putString(prefix+"attempt", Instant.now().toString()).putString(prefix+"attemptToken",attempt).putString(prefix+"stage","discovery").putString(prefix+"projection","pending").remove(prefix+"interrupted").commit()) throw NativeSyncPolicy.failure("CACHE_WRITE", "Background status could not be saved.");return attempt; }
    static synchronized void interrupted(Session session,String kind,String attempt)throws Exception {
        session.check();String prefix=key(session)+":"+kind+":";SharedPreferences prefs=preferences(session.context);
        if(!NativeBackgroundStatus.interruptionMatches(attempt,prefs.getString(prefix+"attemptToken",""),prefs.getString(prefix+"projection","pending")))return;
        if(!prefs.edit().putString(prefix+"projection","incomplete").putBoolean(prefix+"interrupted",true).commit())throw NativeSyncPolicy.failure("CACHE_WRITE","Background interruption status could not be saved.");
    }
    static void downloaded(Session session,String kind)throws Exception {
        session.check();String prefix=key(session)+":"+kind+":";
        if(!preferences(session.context).edit().putString(prefix+"success",Instant.now().toString()).remove(prefix+"error").commit())throw NativeSyncPolicy.failure("CACHE_WRITE","Background download status could not be saved.");
    }
    static void finished(Session session, String kind, Exception failure) throws Exception {
        session.check(); String prefix = key(session) + ":" + kind + ":"; SharedPreferences.Editor edit = preferences(session.context).edit();
        boolean revoked = false, denied = false;
        if (failure == null) edit.remove(prefix + "error");
        else {
            String code = failure instanceof NativeLoginFlow.Failure known ? known.code : "NETWORK";
            if ("CANCELLED".equals(code)) return;
            String message = failure instanceof NativeLoginFlow.Failure ? failure.getMessage() : "Nextcloud could not complete the background check. Retry after checking its connection.";
            String stage = preferences(session.context).getString(prefix + "stage", "discovery");
            edit.putString(prefix + "error", ("discovery".equals(stage) ? "Discovery: " : "projection".equals(stage) ? "Updating saved planner: " : "Downloading sources: ") + message).putString(prefix+"projection","incomplete");
            revoked = "AUTH".equals(code); denied = "PERMISSION".equals(code);
            if (revoked) session.cache().clear();
        }
        if (!edit.commit()) throw NativeSyncPolicy.failure("CACHE_WRITE", "Background check status could not be saved.");
        if (revoked) cancelAll(session.context);
        else if (denied) { JobScheduler jobs = session.context.getSystemService(JobScheduler.class); if (jobs != null) jobs.cancel("dav".equals(kind) ? DAV_JOB : "notes".equals(kind) ? NOTES_JOB : DECK_JOB); }
    }
    static void mutated(Context context, String name, String url) throws Exception {
        Session session = session(context, name); String base = session.account.serverUrl().replaceAll("/+$", "");
        if (url.startsWith(base + "/remote.php/dav/calendars/") && !url.endsWith("/")) {
            session.cache().remove(new NativeSyncPolicy.Locator("dav", url.substring(0, url.lastIndexOf('/') + 1), url)); afterUpload();
        } else {
            var match = java.util.regex.Pattern.compile(java.util.regex.Pattern.quote(base) + "/index\\.php/apps/deck/api/v1\\.0/boards/([1-9]\\d*)/.*").matcher(url);
            if (match.matches()) { String collection = base + "/index.php/apps/deck/api/v1.0/boards/" + match.group(1); session.cache().remove(new NativeSyncPolicy.Locator("deck", collection, collection + "/stacks")); afterUpload(); }
        }
    }
}

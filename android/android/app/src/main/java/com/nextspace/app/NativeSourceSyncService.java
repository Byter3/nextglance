package com.nextspace.app;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.os.SystemClock;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Future;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.atomic.AtomicBoolean;

/** OS-scheduled read-only sync plus isolated shared projection; no Activity or WebView. */
public final class NativeSourceSyncService extends JobService {
    // At most one periodic and one continuation dispatch per family. Keep the
    // original transport limits while accepting jobs batched together by Android.
    private static final ThreadPoolExecutor DIRECT_WORK = NativeDeadline.executor("background-direct-sources", 2, 4);
    private static final ThreadPoolExecutor FILES_WORK = NativeDeadline.executor("background-files-sources", 1, 5);
    private static final NativeReadPlan.Readers READERS = new NativeReadPlan.Readers();
    private final Map<Integer, Work> running = new ConcurrentHashMap<>();
    private final class Work implements Runnable {
        final JobParameters parameters; final AtomicBoolean cancelled = new AtomicBoolean();
        final ThreadPoolExecutor executor;
        final AtomicBoolean completed = new AtomicBoolean(); volatile boolean stoppedBySystem;
        volatile long deadline; volatile boolean retry, retryInterruption;
        volatile Future<?> future; volatile NativeSourceTransport transport; volatile NativeHeadlessProjector projector;
        String deniedCollection;
        NativeSyncEngine engine;
        long networkRequests, responseBytes;
        final Runnable cancellation = this::cancel;
        final NativeReadPlan.Scope scope;
        final long observed;
        Work(JobParameters parameters, ThreadPoolExecutor executor) {
            this.parameters = parameters; this.executor = executor;
            scope=new NativeReadPlan.Scope(parameters.getExtras().getString("selection"),parameters.getExtras().getString("kind"));
            observed=READERS.observed(scope);
        }
        void finish() { if (!stoppedBySystem && completed.compareAndSet(false, true)) jobFinished(parameters, retry || retryInterruption); }
        void interruptReader() {
            if(stoppedBySystem || cancelled.get() || completed.get())return;
            retryInterruption=NativeSyncRuntime.retryInterruptedRead(parameters.getJobId());
            cancel();
        }
        void cancel() { cancelled.set(true); NativeHeadlessProjector projection=projector;if(projection!=null)projection.closeAsync(); NativeSourceTransport value = transport; if (value != null) value.close(); Future<?> pending = future; if (pending != null) pending.cancel(true); executor.purge(); running.remove(parameters.getJobId(), this); NativeSyncRuntime.unregister(parameters.getJobId(), cancellation); finish(); }
        @Override public void run() {
            long started=SystemClock.elapsedRealtime();
            deadline=started+NativeSyncPolicy.JOB_MILLIS;
            NativeSyncRuntime.Session session = null; String attempt = null; String kind = parameters.getExtras().getString("kind");
            String outcome = "CANCELLED";
            boolean published = false, admitted = false;
            String ticket = null;
            try {
                session = NativeSyncRuntime.session(NativeSourceSyncService.this, parameters.getExtras().getString("accountName"));
                if (!session.selection().equals(parameters.getExtras().getString("selection"))) return;
                if(NativeSyncRuntime.isForeground()){
                    retry=NativeSyncRuntime.retryInterruptedRead(parameters.getJobId());
                    return;
                }
                if(cancelled.get())return;
                ticket=NativeSyncRuntime.dispatchTicket(session,kind,parameters.getJobId(),parameters.getExtras());
                if(ticket==null)return;
                admitted=READERS.acquire(scope,observed);
                if(!admitted)return;
                if(ticket.isEmpty())ticket=NativeSyncRuntime.beginPeriodicRead(session,kind);
                if(ticket==null||cancelled.get())return;
                if(NativeSyncDatabase.forContext(session.context()).hasReadyWork(NativeSyncRuntime.key(session))&&NativeDurableEdits.supported()){
                    // Give pending edits the first network slot. An upload in
                    // backoff must not starve unrelated reads indefinitely.
                    NativeDurableEdits.wake(session);
                    if(NativeSyncRuntime.retryInterruptedRead(parameters.getJobId())){
                        retry=true;
                        return;
                    }
                }
                NativeSyncRuntime.Session active = session;
                NativeResourceCache.Guard guard = () -> {
                    active.checkEpoch(); if (cancelled.get() || NativeSyncRuntime.isForeground()) throw NativeSyncPolicy.failure("CANCELLED", "Android paused this background check.");
                    if (SystemClock.elapsedRealtime() >= deadline) throw NativeSyncPolicy.failure("TIMEOUT", "This stage of the Android background check reached its time limit. Completed downloads are available for the next check.");
                };
                // JobScheduler watches its network constraint. Also check the active
                // network at each request, without Binder calls in local record loops.
                NativeResourceCache.Guard networkGuard=()->{
                    guard.check();
                    if(!parameters.getExtras().getBoolean("wifiOnly",false))return;
                    android.net.ConnectivityManager manager=getSystemService(android.net.ConnectivityManager.class);
                    android.net.Network network=manager==null?null:manager.getActiveNetwork();
                    android.net.NetworkCapabilities capabilities=network==null?null:manager.getNetworkCapabilities(network);
                    if(capabilities==null||!capabilities.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI))throw NativeSyncPolicy.failure("CANCELLED","Background checks are waiting for Wi-Fi.");
                };
                networkGuard.check(); attempt = NativeSyncRuntime.started(active, kind); transport = new NativeSourceTransport(NativeSourceSyncService.this, active.account(), networkGuard, NativeDeadline.Lane.BACKGROUND);
                projector=new NativeHeadlessProjector(active,guard,()->deadline);
                long[] lastProgress = {0};
                engine = new NativeSyncEngine(active.account().serverUrl(), (url, method, headers, body, max, remaining) -> {
                    active.check();
                    networkRequests++;
                    NativeSourceTransport.Reply reply = transport.request(url, method, headers, body, max, Math.min(remaining, Math.max(1, deadline - SystemClock.elapsedRealtime())));
                    responseBytes+=reply.body().length;
                    if(reply.status()==403)deniedCollection=NativeSyncPolicy.deniedCollection(active.account().serverUrl(),kind,url);
                    if(!"notes".equals(kind)||"GET".equals(method))projector.capture(url,method,reply);
                    return new NativeSyncEngine.Reply(reply.status(), reply.headers(), new String(reply.body(), StandardCharsets.UTF_8));
                }, active.cacheBatch(guard), guard, SystemClock::elapsedRealtime, (stage, completed, total) -> {
                    long now = SystemClock.elapsedRealtime(); if (now - lastProgress[0] >= 500) { NativeSyncRuntime.progress(active, kind, stage, completed, total); lastProgress[0] = now; }
                },(url,reply)->projector.capture(url,"PROPFIND",new NativeSourceTransport.Reply(reply.status(),"inventory-checkpoint",reply.headers(),reply.body().getBytes(StandardCharsets.UTF_8))),NativeSyncRuntime.isDirect(NativeSourceSyncService.this));
                if("notes".equals(kind)){
                    engine.readNotes(java.util.Set.of());
                    engine.readNoteMemberships(NativeWidgetStore.noteTagFilters(active),active.account().username());
                    projector.prepareNoteDetails(engine);
                }
                else if(engine.run(kind,projector::useForegroundDav)) {
                    published=true;
                    outcome="SUCCESS";
                    return;
                }
                guard.check();
                NativeSyncRuntime.downloaded(active,kind);
                deadline=NativeSyncPolicy.publicationDeadline(kind,started,SystemClock.elapsedRealtime());
                NativeSyncRuntime.progress(active,kind,"projection",0,0);
                boolean projected=projector.project(kind,engine);
                guard.check();
                if(projected)engine.projected();
                NativeSyncRuntime.finished(active,kind,null);
                published=projected;
                outcome=projected?"SUCCESS":"INCOMPLETE";
            } catch (Exception error) {
                outcome=cancelled.get() ? "CANCELLED" : logOutcome(error);
                if(!cancelled.get()&&projector!=null&&error instanceof NativeLoginFlow.Failure denied&&java.util.Set.of("AUTH","PERMISSION").contains(denied.code)){
                    String collection=engine!=null&&engine.deniedCollection()!=null?engine.deniedCollection():deniedCollection;
                    try{projector.deny(kind,denied.code,"AUTH".equals(denied.code)?null:collection);}catch(Exception purgeFailure){/* Launch invalidation precedes projection; original denial remains visible. */}
                }
                retry=!cancelled.get()&&(!(error instanceof NativeLoginFlow.Failure known)||java.util.Set.of("TIMEOUT","NETWORK","NEXTCLOUD","CONFLICT","PROJECTION_FAILED").contains(known.code));
                if (session != null && !cancelled.get()) try { NativeSyncRuntime.finished(session, kind, error); } catch (Exception stale) { /* A replaced account must not receive the old job's state. */ }
            } finally {
                if(published){
                    NativeSyncRuntime.finishedRead(parameters.getJobId());
                    try{NativeSyncRuntime.completeSourceReads(session,ticket,java.util.Set.of(kind));}
                    catch(Exception stale){ /* A newer request or selection owns the next check. */ }
                }
                if(admitted)READERS.release(scope,published);
                if(attempt!=null && java.util.Set.of("dav","deck","notes").contains(kind)) {
                    android.util.Log.i("NextGlanceSync",kind+" background outcome="+outcome
                            +" requests="+networkRequests+" responseBytes="+responseBytes
                            +(engine==null?"":" "+engine.readCounts())+(projector==null?"":" "+projector.projectionCounts())
                            +" published="+published+" elapsedMs="+(SystemClock.elapsedRealtime()-started));
                }
                if(cancelled.get()&&session!=null&&attempt!=null){
                    // Only this worker performs local cancellation bookkeeping. Activity entry
                    // merely signals; a later attempt or completed publication always wins.
                    boolean interrupted=Thread.interrupted();
                    try{NativeSyncRuntime.interrupted(session,kind,attempt);}catch(Exception stale){/* Account replacement wins. */}
                    finally{if(interrupted)Thread.currentThread().interrupt();}
                }
                NativeHeadlessProjector projection=projector;if(projection!=null)projection.close();
                NativeSourceTransport value = transport; if (value != null) value.close();
                running.remove(parameters.getJobId(), this); NativeSyncRuntime.unregister(parameters.getJobId(), cancellation);
                finish();
            }
        }
    }
    static String logOutcome(Exception error) {
        return error instanceof NativeLoginFlow.Failure failure && failure.code != null && java.util.Set.of("AUTH","PERMISSION","NEXTCLOUD","NETWORK",
                "TIMEOUT","CANCELLED","CONFLICT","FORMAT","LIMIT","VALIDATION","CACHE_READ","CACHE_WRITE","CACHE_MISSING","PROJECTION_FAILED","HEADLESS_UNAVAILABLE").contains(failure.code)
                        ? failure.code : "ERROR";
    }
    @Override public boolean onStartJob(JobParameters parameters) {
        if (!NativeSyncRuntime.currentSourceJob(parameters.getExtras())) return false;
        ThreadPoolExecutor executor = NativeSyncRuntime.isDirect(this) ? DIRECT_WORK : FILES_WORK;
        Work work = new Work(parameters, executor); Work previous = running.put(parameters.getJobId(), work); if (previous != null) previous.cancel();
        NativeSyncRuntime.register(parameters.getJobId(), work.cancellation,work::interruptReader);
        try { work.future = executor.submit(work); if (work.cancelled.get()) work.future.cancel(true); return true; }
        catch (java.util.concurrent.RejectedExecutionException busy) { running.remove(parameters.getJobId(), work); NativeSyncRuntime.unregister(parameters.getJobId(), work.cancellation); return false; }
    }
    @Override public boolean onStopJob(JobParameters parameters) {
        Work work = running.remove(parameters.getJobId()); if (work != null) { work.stoppedBySystem = true; work.cancel(); NativeSyncRuntime.unregister(parameters.getJobId(), work.cancellation); }
        return !NativeSyncRuntime.isForeground();
    }
    @Override public void onDestroy() { for (Work work : running.values()) work.cancel(); running.clear(); super.onDestroy(); }
}

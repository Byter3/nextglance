package com.nextspace.app;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.os.PersistableBundle;
import android.os.SystemClock;
import com.google.gson.JsonObject;
import java.io.File;
import java.io.RandomAccessFile;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.atomic.AtomicBoolean;

/** Scheduler wakeups are hints. The SQLite queue survives every wakeup race. */
final class NativeDurableEdits {
    static final int UPLOAD = 671206, RECOVERY = 671207;
    static final ThreadPoolExecutor WORK = NativeDeadline.executor("durable-edits", 1, 4);
    private static final AtomicBoolean NUDGE_PENDING = new AtomicBoolean();
    private static final long BACKOFF_MS = 15_000;
    private static final long JOB_BUDGET_MS = 90_000;
    private static final int BATCH_LIMIT = 24;
    private static volatile boolean missingProviderFeatures;

    static boolean supported() {
        return !missingProviderFeatures && NativeHeadlessProjector.supported();
    }

    // Arm the periodic safety net on authorization/settings changes and before
    // a first queue commit. No JobService or Activity is needed to write SQLite.
    static boolean armRecovery(NativeSyncRuntime.Session session) throws Exception {
        return schedule(session, RECOVERY);
    }

    static boolean wake(NativeSyncRuntime.Session session) throws Exception {
        boolean scheduled;
        try { scheduled = schedule(session, UPLOAD); }
        catch (Exception schedulerUnavailable) { session.checkEdit(); scheduled = false; }
        if (!supported() || !eligible(session) || !NUDGE_PENDING.compareAndSet(false, true)) return scheduled;
        try {
            WORK.execute(() -> {
                NUDGE_PENDING.set(false);
                var progress = new AtomicBoolean();
                try {
                    if (run(session, () -> {}, progress)) schedule(session, UPLOAD, progress.get());
                }
                catch (Exception ignored) { /* The persisted scheduler and queue cover process loss. */ }
            });
        } catch (RejectedExecutionException busy) {
            NUDGE_PENDING.set(false);
        }
        return scheduled;
    }

    static boolean eligible(NativeSyncRuntime.Session session) throws Exception {
        session.checkEdit();
        var manager = session.context().getSystemService(ConnectivityManager.class);
        var active = manager == null ? null : manager.getActiveNetwork();
        var capabilities = active == null ? null : manager.getNetworkCapabilities(active);
        return capabilities != null && capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                && (!NativeSyncRuntime.savedSettings(session).wifiOnly()
                    || capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI));
    }

    private static boolean schedule(NativeSyncRuntime.Session session, int id) throws Exception {
        return schedule(session, id, false);
    }

    static void continueUpload(NativeSyncRuntime.Session session) throws Exception {
        schedule(session, UPLOAD, true);
    }

    private static synchronized boolean schedule(NativeSyncRuntime.Session session, int id, boolean continuation) throws Exception {
        session.checkEdit();
        if (!supported()) return false;
        Context context = session.context();
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        if (scheduler == null) return false;
        boolean wifiOnly = NativeSyncRuntime.savedSettings(session).wifiOnly();
        JobInfo existing = scheduler.getPendingJob(id);
        if (!continuation && existing != null && matches(existing.getExtras(), session, wifiOnly)) return true;
        var extras = new PersistableBundle();
        extras.putString("accountName", session.account().name());
        extras.putString("selection", session.selection());
        extras.putBoolean("wifiOnly", wifiOnly);
        var builder = new JobInfo.Builder(id, new ComponentName(context, NativeDurableEditJobService.class))
                .setExtras(extras).setPersisted(true).setRequiresBatteryNotLow(true)
                .setRequiredNetworkType(wifiOnly ? JobInfo.NETWORK_TYPE_UNMETERED : JobInfo.NETWORK_TYPE_ANY);
        if (wifiOnly && Build.VERSION.SDK_INT >= 28) {
            builder.setRequiredNetwork(new android.net.NetworkRequest.Builder()
                    .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build());
        }
        if (id == RECOVERY) builder.setPeriodic(JobInfo.getMinPeriodMillis());
        else builder.setMinimumLatency(1_000).setBackoffCriteria(BACKOFF_MS, JobInfo.BACKOFF_POLICY_EXPONENTIAL);
        return scheduler.schedule(builder.build()) == JobScheduler.RESULT_SUCCESS;
    }

    static boolean matches(PersistableBundle extras, NativeSyncRuntime.Session session, boolean wifiOnly) {
        return session.account().name().equals(extras.getString("accountName"))
                && session.selection().equals(extras.getString("selection"))
                && wifiOnly == extras.getBoolean("wifiOnly", false);
    }

    static void cancel(Context context) {
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        if (scheduler != null) {
            scheduler.cancel(UPLOAD);
            scheduler.cancel(RECOVERY);
        }
    }

    static boolean run(NativeSyncRuntime.Session session, NativeResourceCache.Guard stopped, AtomicBoolean progress) throws Exception {
        if (!supported()) return false;
        if (!eligible(session)) return true;
        String key = NativeSyncRuntime.key(session);
        var database = NativeSyncDatabase.forContext(session.context());
        String drainer = UUID.randomUUID().toString();
        // Closing this descriptor, including on process death, releases the
        // account lease. A successor can reclaim every interrupted claim.
        File lockFile = new File(session.context().getNoBackupFilesDir(), "nextglance-outgoing-" + key + ".lock");
        try (var file = new RandomAccessFile(lockFile, "rw"); var lock = file.getChannel().tryLock()) {
            if (lock == null) return true;
            long deadline = SystemClock.elapsedRealtime() + JOB_BUDGET_MS;
            NativeResourceCache.Guard guard = () -> {
                stopped.check();
                if (Thread.currentThread().isInterrupted())
                    throw NativeSyncPolicy.failure("CANCELLED", "Android paused the edit sync.");
                session.checkEdit();
            };
            try (var runner = new NativeDurableEditRunner(session, database, key, drainer, guard, deadline)) {
                for (int count = 0; count < BATCH_LIMIT && SystemClock.elapsedRealtime() < deadline - 1_000; count++) {
                    guard.check();
                    JsonObject claim = database.claimNext(key, drainer, System.currentTimeMillis());
                    if (claim == null) return database.hasReadyWork(key);
                    String id = NativeDurableEditPolicy.editId(NativeDurableEditPolicy.object(claim, "entry"));
                    JsonObject outcome;
                    try {
                        outcome = runner.run(claim);
                    } catch (Exception failure) {
                        guard.check();
                        String code = NativeDurableEditRunner.failureCode(failure);
                        if ("UNAVAILABLE".equals(code)) missingProviderFeatures = true;
                        boolean review = Set.of("SECURITY", "VALIDATION", "LIMIT").contains(code);
                        outcome = new JsonObject();
                        outcome.addProperty("status", review ? "review" : "waiting");
                        outcome.addProperty("code", code);
                        runner.markProgress(outcome);
                        finish(database, key, id, drainer, claim, outcome, guard);
                        if (NativeDurableEditPolicy.bool(outcome, "continuation")) progress.set(true);
                        // A failed isolate exchange cannot be reused.
                        return supported() && database.hasReadyWork(key);
                    }
                    finish(database, key, id, drainer, claim, outcome, guard);
                    if (NativeDurableEditPolicy.bool(outcome, "continuation")) {
                        progress.set(true);
                        return true;
                    }
                    if (outcome.has("code") && "PLANNER_RECONCILE".equals(outcome.get("code").getAsString())) {
                        var fresh = NativeSyncRuntime.session(session.context(), session.account().name());
                        if (session.selection().equals(fresh.selection()) && NativePlannerUploads.ticket(fresh) == null)
                            NativePlannerUploads.enqueue(fresh);
                    }
                }
                return database.hasReadyWork(key);
            } finally {
                database.releaseDrainer(key, drainer);
                if(NativeWidgetProvider.ids(session.context()).length>0)NativeWidgetProjector.schedule(session.context());
            }
        }
    }

    static void finish(NativeSyncDatabase database, String key, String id, String drainer, JsonObject claim,
                               JsonObject outcome, NativeResourceCache.Guard guard) throws Exception {
        guard.check();
        String status = NativeDurableEditPolicy.text(outcome, "status");
        int attempts = NativeDurableEditPolicy.number(claim, "attempts");
        long retryAt = "waiting".equals(status) ? System.currentTimeMillis()
                + retryDelay(attempts, NativeDurableEditPolicy.bool(outcome, "continuation")) : 0;
        database.finish(key, id, drainer, status, outcome, retryAt);
    }

    static long retryDelay(int attempts, boolean continuingVerifiedPages) {
        return continuingVerifiedPages ? 1_000 : BACKOFF_MS << Math.min(Math.max(0, attempts - 1), 7);
    }

}

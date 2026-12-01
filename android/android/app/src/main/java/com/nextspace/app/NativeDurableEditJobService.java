package com.nextspace.app;

import android.app.job.JobParameters;
import android.app.job.JobService;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.Future;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicBoolean;

/** Android wakeup for the same app-context drainer used by the Save action. */
public final class NativeDurableEditJobService extends JobService {
    private final Map<Integer, Attempt> attempts = new HashMap<>();

    private final class Attempt implements Runnable {
        final JobParameters parameters;
        final AtomicBoolean stopped = new AtomicBoolean();
        final AtomicBoolean progress = new AtomicBoolean();
        NativeSyncRuntime.Session session;
        volatile Future<?> work;

        Attempt(JobParameters parameters) { this.parameters = parameters; }

        @Override public void run() {
            boolean reschedule = false;
            try {
                var extras = parameters.getExtras();
                session = NativeSyncRuntime.session(getApplicationContext(), extras.getString("accountName"));
                boolean wifiOnly = NativeSyncRuntime.savedSettings(session).wifiOnly();
                if (!NativeDurableEdits.matches(extras, session, wifiOnly)) return;
                reschedule = NativeDurableEdits.run(session, () -> {
                    if (stopped.get())
                        throw NativeSyncPolicy.failure("CANCELLED", "Android stopped the edit sync.");
                }, progress);
            } catch (Exception failure) {
                reschedule = !"CANCELLED".equals(NativeDurableEditRunner.failureCode(failure));
            } finally {
                boolean retry = parameters.getJobId() == NativeDurableEdits.UPLOAD && reschedule;
                new android.os.Handler(getMainLooper()).post(() -> finish(this, retry));
            }
        }

        void stop() {
            stopped.set(true);
            Future<?> task = work;
            if (task != null) task.cancel(true);
            NativeDurableEdits.WORK.purge();
        }
    }

    @Override public boolean onStartJob(JobParameters parameters) {
        if (!NativeDurableEdits.supported()) return false;
        int id = parameters.getJobId();
        if (id != NativeDurableEdits.UPLOAD && id != NativeDurableEdits.RECOVERY) return false;
        var current = new Attempt(parameters);
        var before = attempts.put(id, current);
        if (before != null) before.stop();
        try {
            current.work = NativeDurableEdits.WORK.submit(current);
        } catch (RejectedExecutionException busy) {
            new android.os.Handler(getMainLooper()).post(() -> finish(current, id == NativeDurableEdits.UPLOAD));
        }
        return true;
    }

    @Override public boolean onStopJob(JobParameters parameters) {
        var attempt = attempts.remove(parameters.getJobId());
        if (attempt != null) attempt.stop();
        return parameters.getJobId() == NativeDurableEdits.UPLOAD;
    }

    private void finish(Attempt attempt, boolean retry) {
        if (!attempts.remove(attempt.parameters.getJobId(), attempt)) return;
        jobFinished(attempt.parameters, retry);
        if (attempt.progress.get() && !attempt.stopped.get()) {
            try { NativeDurableEdits.continueUpload(attempt.session); }
            catch (Exception unavailable) { /* The existing scheduler retry and recovery job remain armed. */ }
        }
    }

    @Override public void onDestroy() {
        for (var attempt : attempts.values()) attempt.stop();
        attempts.clear();
        super.onDestroy();
    }
}

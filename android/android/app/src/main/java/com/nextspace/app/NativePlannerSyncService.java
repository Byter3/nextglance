package com.nextspace.app;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.os.SystemClock;
import java.util.concurrent.Future;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicBoolean;

/** One-shot planner metadata upload. Native item drafts are never handled here. */
public final class NativePlannerSyncService extends JobService {
    private static final java.util.concurrent.ThreadPoolExecutor WORK=NativeDeadline.executor("planner-background",1,1);
    private Work running;

    private final class Work implements Runnable {
        final JobParameters parameters;
        final Runnable cancellation=this::cancel;
        final AtomicBoolean cancelled=new AtomicBoolean();
        final AtomicBoolean completed=new AtomicBoolean();
        volatile boolean systemStopped,retry;
        volatile Future<?> future;
        volatile NativePlannerUploadRunner runner;
        Work(JobParameters parameters){this.parameters=parameters;}

        void cancel() {
            cancelled.set(true);
            var value=runner;
            if(value!=null)value.stop();
            var pending=future;
            if(pending!=null)pending.cancel(true);
            WORK.purge();
            finish();
        }

        void finish() {
            NativeSyncRuntime.unregister(NativePlannerUploads.JOB,cancellation);
            if(completed.compareAndSet(false,true)&&!systemStopped)jobFinished(parameters,!cancelled.get()&&retry);
        }

        @Override public void run() {
            long deadline=SystemClock.elapsedRealtime()+NativeSyncPolicy.JOB_MILLIS;
            try {
                var session=NativeSyncRuntime.session(NativePlannerSyncService.this,parameters.getExtras().getString("accountName"));
                var ticket=NativePlannerUploads.ticket(session);
                if(!NativePlannerUploads.sameTicket(parameters.getExtras(),ticket))return;
                NativeResourceCache.Guard guard=()->{
                    session.check();
                    if(cancelled.get()||NativeSyncRuntime.isForeground()||Thread.currentThread().isInterrupted())
                        throw NativeSyncPolicy.failure("CANCELLED","Foreground planner resumed.");
                    if(SystemClock.elapsedRealtime()>=deadline)throw NativeSyncPolicy.failure("TIMEOUT","Background planner reached its time budget.");
                    if(ticket.wifiOnly()&&!onWifi())throw NativeSyncPolicy.failure("NETWORK","Background planner is waiting for Wi-Fi.");
                };
                guard.check();
                runner=new NativePlannerUploadRunner(session,guard,deadline);
                var result=runner.run();
                guard.check();
                retry=result.retry();
                if(!retry)NativePlannerUploads.complete(session,ticket);
            } catch(Exception failure) {
                String code=failure instanceof NativeLoginFlow.Failure known?known.code:
                        failure instanceof java.util.concurrent.TimeoutException?"TIMEOUT":"UNAVAILABLE";
                retry=!cancelled.get()&&NativePlannerJobPolicy.retry(code);
            } finally {
                var value=runner;
                if(value!=null)value.close();
                finish();
            }
        }
    }

    private boolean onWifi() {
        var manager=getSystemService(ConnectivityManager.class);
        var network=manager==null?null:manager.getActiveNetwork();
        var capabilities=network==null?null:manager.getNetworkCapabilities(network);
        return capabilities!=null&&capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI);
    }

    @Override public boolean onStartJob(JobParameters parameters) {
        if(NativeSyncRuntime.isForeground()||!NativeHeadlessProjector.supported())return false;
        if(running!=null)running.cancel();
        Work work=running=new Work(parameters);
        NativeSyncRuntime.register(NativePlannerUploads.JOB,work.cancellation);
        try {
            work.future=WORK.submit(work);
            if(work.cancelled.get())work.future.cancel(true);
            return true;
        } catch(RejectedExecutionException busy) {
            NativeSyncRuntime.unregister(NativePlannerUploads.JOB,work.cancellation);
            return false;
        }
    }

    @Override public boolean onStopJob(JobParameters parameters) {
        if(running!=null&&running.parameters.getJobId()==parameters.getJobId()) {
            running.systemStopped=true;running.cancel();running=null;
        }
        return !NativeSyncRuntime.isForeground();
    }

    @Override public void onDestroy() {
        if(running!=null)running.cancel();
        running=null;
        super.onDestroy();
    }
}

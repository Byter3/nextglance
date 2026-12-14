package com.nextspace.app;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class NativeBackgroundDiagnosticTest {
    @Test public void yieldsRetryWithoutReplacingPeriodicJobsOrSpinningDuringActivity() {
        var retries=new NativeSyncPolicy.ReadRetries();
        int dav=NativeSyncRuntime.DAV_JOB, deck=NativeSyncRuntime.DECK_JOB;
        assertEquals(true,retries.allow(dav,true));
        assertEquals(false,retries.allow(dav,true));
        assertEquals(true,retries.allow(deck,true));
        retries.returnedToBackground();
        assertEquals(true,retries.allow(dav,false));
        assertEquals(false,retries.allow(dav,false));
        assertEquals(true,retries.allow(deck,false));
        retries.finished(deck);
        assertEquals(true,retries.allow(deck,false));
        assertEquals(true,retries.allow(dav,true));
    }
    @Test public void projectionDeadlinesAndPrivateWorkerErrorsHaveSeparateSafeReasons() {
        var timeout=NativeHeadlessProjector.projectionFailure(new java.util.concurrent.TimeoutException());
        assertEquals("TIMEOUT",NativeSourceSyncService.logOutcome(timeout));
        var error=NativeHeadlessProjector.projectionFailure(new java.util.concurrent.ExecutionException(new Exception("private content")));
        assertEquals("PROJECTION_FAILED",NativeSourceSyncService.logOutcome(error));
        org.junit.Assert.assertFalse(error.getMessage().contains("private content"));
        var cancelled=NativeSyncPolicy.failure("CANCELLED","Account changed.");
        org.junit.Assert.assertSame(cancelled,NativeHeadlessProjector.projectionFailure(cancelled));
    }
    @Test public void exposesOnlyKnownOutcomeCategories() {
        assertEquals("TIMEOUT",NativeSourceSyncService.logOutcome(NativeSyncPolicy.failure("TIMEOUT","sensitive diagnostic detail")));
        assertEquals("CANCELLED",NativeSourceSyncService.logOutcome(NativeSyncPolicy.failure("CANCELLED","sensitive diagnostic detail")));
        assertEquals("ERROR",NativeSourceSyncService.logOutcome(NativeSyncPolicy.failure("sensitive-example","network detail")));
        assertEquals("ERROR",NativeSourceSyncService.logOutcome(new Exception("network detail")));
    }
}

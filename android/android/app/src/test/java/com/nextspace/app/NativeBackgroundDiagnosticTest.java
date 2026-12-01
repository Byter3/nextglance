package com.nextspace.app;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class NativeBackgroundDiagnosticTest {
    @Test public void exposesOnlyKnownOutcomeCategories() {
        assertEquals("TIMEOUT",NativeSourceSyncService.logOutcome(NativeSyncPolicy.failure("TIMEOUT","sensitive diagnostic detail")));
        assertEquals("CANCELLED",NativeSourceSyncService.logOutcome(NativeSyncPolicy.failure("CANCELLED","sensitive diagnostic detail")));
        assertEquals("ERROR",NativeSourceSyncService.logOutcome(NativeSyncPolicy.failure("sensitive-example","network detail")));
        assertEquals("ERROR",NativeSourceSyncService.logOutcome(new Exception("network detail")));
    }
}

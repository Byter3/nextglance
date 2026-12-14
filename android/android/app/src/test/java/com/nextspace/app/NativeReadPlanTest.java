package com.nextspace.app;

import static org.junit.Assert.*;

import java.util.Set;
import org.junit.Test;

public class NativeReadPlanTest {
    @Test public void jointDavReaderNeedsBothVerifiedComponentsBeforeClearingTicket() {
        assertEquals(Set.of("dav", "deck"),NativeReadPlan.requested(Set.of("tasks","deck","collectives")));
        assertEquals(Set.of("deck"),NativeReadPlan.verified(Set.of("tasks","deck","collectives")));
        assertEquals(Set.of("notes"),NativeReadPlan.verified(Set.of("calendar","notes")));
        assertEquals(Set.of("dav","deck","notes"),NativeReadPlan.verified(NativeReadPlan.SOURCES));
        assertThrows(IllegalArgumentException.class, () -> NativeReadPlan.requested(Set.of("unknown")));
    }

    @Test public void continuationHonorsDisabledGroupsAndWidgetEligibility() {
        var off=new NativeSyncPolicy.Settings(0,0,false);
        for(var kind:NativeReadPlan.FAMILIES)assertFalse(NativeReadPlan.enabled(kind,off,true));
        var calendar=new NativeSyncPolicy.Settings(15,0,true);
        assertTrue(NativeReadPlan.enabled("dav",calendar,false));
        assertFalse(NativeReadPlan.enabled("deck",calendar,true));
        assertFalse(NativeReadPlan.enabled("notes",calendar,false));
        assertTrue(NativeReadPlan.enabled("notes",calendar,true));
        var deck=new NativeSyncPolicy.Settings(0,360,false);
        assertFalse(NativeReadPlan.enabled("dav",deck,true));
        assertTrue(NativeReadPlan.enabled("deck",deck,false));
    }

    @Test public void oldForegroundOrOtherAccountCannotClearNewerChecks() {
        assertTrue(NativeReadPlan.matches("first","current","first:current"));
        assertFalse(NativeReadPlan.matches("second","current","first:current"));
        assertFalse(NativeReadPlan.matches("first","old","first:current"));
        assertFalse(NativeReadPlan.matches("first",null,"first:current"));
        assertFalse(NativeReadPlan.matches("first","","first:"));
    }

    @Test public void staleTicketCannotReinstateARevokedOrCancelledJob() {
        var settings = new NativeSyncPolicy.Settings(15,360,true);
        var job = new NativeBackgroundStatus.Job(900_000L,true,"account","dav",true);
        assertTrue(NativeReadPlan.canContinue("dav","account",settings,job,Set.of("deck")));
        assertFalse(NativeReadPlan.canContinue("dav","other",settings,job,Set.of()));
        assertFalse(NativeReadPlan.canContinue("deck","account",settings,job,Set.of()));
        assertFalse(NativeReadPlan.canContinue("dav","account",settings,null,Set.of()));
        assertFalse(NativeReadPlan.canContinue("dav","account",settings,job,Set.of("calendar")));
        assertFalse(NativeReadPlan.canContinue("dav","account",settings,job,Set.of("tasks")));
        assertFalse(NativeReadPlan.canContinue("dav","account",new NativeSyncPolicy.Settings(15,360,false),job,Set.of()));
        assertFalse(NativeReadPlan.canContinue("dav","account",new NativeSyncPolicy.Settings(0,360,true),job,Set.of()));
    }

    @Test public void batchDispatchDoesNotRepeatVerifiedWorkOrDropInterruptedWork() {
        var readers=new NativeReadPlan.Readers();
        var dav=new NativeReadPlan.Scope("first","dav");
        var other=new NativeReadPlan.Scope("second","dav");
        var deck=new NativeReadPlan.Scope("first","deck");
        long simultaneous=readers.observed(dav);
        assertTrue(readers.acquire(dav,simultaneous));
        assertTrue(readers.acquire(deck,readers.observed(deck)));
        assertFalse(readers.acquire(dav,simultaneous));
        readers.release(dav,false);
        assertTrue(readers.acquire(dav,simultaneous));
        readers.release(dav,true);
        assertFalse(readers.acquire(dav,simultaneous));
        assertTrue(readers.acquire(other,simultaneous));
        assertTrue(readers.acquire(dav,readers.observed(dav)));
        assertFalse(readers.acquire(deck,readers.observed(deck)));
    }
}

package com.nextspace.app;

import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.Set;

/** Source families shared by periodic checks and interrupted foreground checks. */
final class NativeReadPlan {
    static final Set<String> FAMILIES = Set.of("dav", "deck", "notes");
    static final Set<String> SOURCES = Set.of("tasks", "calendar", "deck", "notes", "collectives");

    static Set<String> requested(Set<String> sources) {
        if (!SOURCES.containsAll(sources)) throw new IllegalArgumentException("Invalid sources");
        Set<String> result = new LinkedHashSet<>();
        if (sources.contains("tasks") || sources.contains("calendar")) result.add("dav");
        if (sources.contains("deck")) result.add("deck");
        if (sources.contains("notes")) result.add("notes");
        return result;
    }

    // Both components are verified by the same native DAV reader. A visible
    // Calendar window, an access probe or one successful component cannot clear it.
    static Set<String> verified(Set<String> sources) {
        Set<String> result = requested(sources);
        if (!sources.containsAll(Set.of("tasks", "calendar"))) result.remove("dav");
        return result;
    }

    static boolean enabled(String family, NativeSyncPolicy.Settings settings, boolean notesWidget) {
        return switch (family) {
            case "dav" -> settings.caldavMinutes() > 0;
            case "deck" -> settings.deckMinutes() > 0;
            case "notes" -> notesWidget && (settings.caldavMinutes() > 0 || settings.deckMinutes() > 0);
            default -> false;
        };
    }

    static boolean matches(String selection, String ticket, String saved) {
        return selection != null && !selection.isEmpty() && ticket != null && !ticket.isEmpty()
                && (selection + ":" + ticket).equals(saved);
    }

    static boolean canContinue(String family, String selection, NativeSyncPolicy.Settings settings,
                               NativeBackgroundStatus.Job periodic, Set<String> deniedSources) {
        return enabled(family,settings,true) && periodic!=null && periodic.persisted() &&
                family.equals(periodic.kind()) && selection.equals(periodic.selection()) &&
                settings.wifiOnly()==periodic.wifiOnly() && !requested(deniedSources).contains(family);
    }

    /** A periodic and a continuation job can be dispatched in the same OS batch. */
    record Scope(String selection,String family) {}
    static final class Readers {
        private final Set<Scope> active = new HashSet<>();
        private record Completion(String selection,long generation) {}
        private final HashMap<String,Completion> completed = new HashMap<>();
        synchronized long observed(Scope scope) {
            Completion last=completed.get(scope.family);
            return last!=null&&last.selection.equals(scope.selection)?last.generation:0;
        }
        synchronized boolean acquire(Scope scope,long observed) {
            return FAMILIES.contains(scope.family) && observed(scope)==observed && active.add(scope);
        }
        synchronized void release(Scope scope,boolean published) {
            active.remove(scope);
            if(published)completed.put(scope.family,new Completion(scope.selection,observed(scope)+1));
        }
    }
}

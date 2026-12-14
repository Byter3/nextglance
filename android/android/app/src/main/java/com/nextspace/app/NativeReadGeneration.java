package com.nextspace.app;

import java.util.Map;

/** Pure publication fence, including acknowledged-edit slot revisions and account/lifecycle guard. */
final class NativeReadGeneration {
    interface Revision {String read(String path) throws Exception;}
    interface Commit {void run() throws Exception;}
    interface PendingRows {NativeSyncDatabase.QueueRead read(String account) throws Exception;}
    /** Queue ownership follows the native uploader. The display account in
     * each entry and the saved-view slots intentionally have a different key. */
    record PendingWidgets(String queueAccount,String revision) {
        static PendingWidgets inspect(NativeSyncRuntime.Session session,Revision revisions) throws Exception {
            String account=NativeSyncRuntime.key(session);
            return new PendingWidgets(account,revisions.read(account));
        }
        boolean current(Revision revisions) throws Exception {return revision.equals(revisions.read(queueAccount));}
        com.google.gson.JsonArray load(PendingRows rows) throws Exception {
            var snapshot=rows.read(queueAccount);
            if(!revision.equals(snapshot.revision()))throw NativeSyncPolicy.failure("CONFLICT","Saved widget edits changed during a source check.");
            return snapshot.entries();
        }
    }
    static void publish(Map<String,String> expected, Revision revisions, NativeResourceCache.Guard guard, Commit commit) throws Exception {
        guard.check();
        for(var entry:expected.entrySet()) {
            if(!entry.getValue().equals(revisions.read(entry.getKey()))) throw NativeSyncPolicy.failure("CANCELLED","Saved data changed during background projection.");
        }
        guard.check();commit.run();
    }
}

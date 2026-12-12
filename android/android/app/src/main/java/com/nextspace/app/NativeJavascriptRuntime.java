package com.nextspace.app;

import android.content.Context;
import androidx.annotation.RequiresApi;
import androidx.javascriptengine.JavaScriptSandbox;
import androidx.javascriptengine.JavaScriptIsolate;
import androidx.javascriptengine.IsolateStartupParameters;
import java.io.InputStream;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/** All API26-only engine references live here. The API24 host calls this only after its SDK gate. */
@RequiresApi(26)
final class NativeJavascriptRuntime implements AutoCloseable {
    interface Remaining {long get() throws Exception;}
    private static final Object ENGINE_LOCK = new Object();
    private static JavaScriptSandbox sharedSandbox;
    private static int isolates;
    private final JavaScriptSandbox sandbox;
    private final JavaScriptIsolate isolate;
    private final AtomicBoolean closed = new AtomicBoolean();
    private int messageNumber;
    static boolean supported(){return JavaScriptSandbox.isSupported();}

    // AndroidX 1.1 permits one legacy sandbox process. Each consumer still has
    // its own isolate, so closing a widget or planner projection does not stop
    // a native save running in a different isolate.
    private static JavaScriptSandbox acquire(Context context, Remaining remaining) throws Exception {
        synchronized (ENGINE_LOCK) {
            long budget = remaining.get();
            if (budget <= 0) throw NativeSyncPolicy.failure("TIMEOUT", "The background JavaScript session reached its time budget.");
            if (sharedSandbox == null) {
                var connection = JavaScriptSandbox.createConnectedInstanceAsync(context.getApplicationContext());
                try { sharedSandbox = connection.get(budget, TimeUnit.MILLISECONDS); }
                catch (Exception error) {
                    if (!connection.cancel(true) && connection.isDone()) {
                        try { connection.get().close(); } catch (Exception ignored) {}
                    }
                    throw error;
                }
            }
            isolates++;
            return sharedSandbox;
        }
    }

    private static void release(JavaScriptSandbox sandbox) {
        synchronized (ENGINE_LOCK) {
            if (sharedSandbox != sandbox || --isolates != 0) return;
            try { sandbox.close(); } finally { sharedSandbox = null; }
        }
    }

    NativeJavascriptRuntime(Context context,Remaining remaining,int maxReturn)throws Exception{
        sandbox = acquire(context, remaining);
        try{
            for(String feature:List.of(JavaScriptSandbox.JS_FEATURE_PROMISE_RETURN,JavaScriptSandbox.JS_FEATURE_PROVIDE_CONSUME_ARRAY_BUFFER,JavaScriptSandbox.JS_FEATURE_EVALUATE_WITHOUT_TRANSACTION_LIMIT,JavaScriptSandbox.JS_FEATURE_ISOLATE_MAX_HEAP_SIZE))if(!sandbox.isFeatureSupported(feature))throw NativeSyncPolicy.failure("UNAVAILABLE","The Android JavaScript provider cannot project read data in the background.");
            IsolateStartupParameters settings=new IsolateStartupParameters();settings.setMaxHeapSizeBytes(256L*1024*1024);settings.setMaxEvaluationReturnSizeBytes(maxReturn);isolate=sandbox.createIsolate(settings);
        }catch(Exception error){release(sandbox);throw error;}
    }
    String evaluate(String script, InputStream payload, Remaining remaining) throws Exception {
        load(script, remaining);
        return evaluateInput("nextglanceBackground",payload,remaining);
    }

    String recoverCalendar(InputStream payload, Remaining remaining) throws Exception {
        return evaluateInput("nextglanceRecoverCalendar",payload,remaining);
    }

    private String evaluateInput(String receiver, InputStream payload, Remaining remaining) throws Exception {
        load("globalThis.nextglanceInput = ''; globalThis.nextglanceDecoder = new TextDecoder('utf-8', {ignoreBOM:true});", remaining);
        NativeProjectionChunks.send(payload, bytes -> {
            remaining.get();
            String name = "snapshot-" + (++messageNumber);
            isolate.provideNamedData(name, bytes);
            // Wait for consumption before offering another chunk. User text
            // crosses the boundary only as data and is never executed as code.
            load("android.consumeNamedDataAsArrayBuffer('" + name + "').then(bytes => {" +
                    "globalThis.nextglanceInput += nextglanceDecoder.decode(bytes); return ''; })", remaining);
        });
        String expression = receiver+"((() => { const text = nextglanceInput;" +
                " delete globalThis.nextglanceInput; return JSON.parse(text); })()).then(JSON.stringify)";
        return isolate.evaluateJavaScriptAsync(expression).get(remaining.get(), TimeUnit.MILLISECONDS);
    }
    void load(String script,Remaining remaining)throws Exception {
        isolate.evaluateJavaScriptAsync(script).get(remaining.get(),TimeUnit.MILLISECONDS);
    }
    String plannerStep(byte[] payload,Remaining remaining)throws Exception {
        return step("nextglancePlanner",payload,remaining);
    }
    String nativeEditStep(byte[] payload,Remaining remaining)throws Exception {
        return step("nextglanceNativeEdit",payload,remaining);
    }
    private String step(String receiver,byte[] payload,Remaining remaining)throws Exception {
        String name="message-"+(++messageNumber);
        isolate.provideNamedData(name,payload);
        String expression="android.consumeNamedDataAsArrayBuffer('"+name+"').then(bytes => "+receiver+"(JSON.parse(new TextDecoder().decode(bytes)))).then(value => JSON.stringify(value))";
        return isolate.evaluateJavaScriptAsync(expression).get(remaining.get(),TimeUnit.MILLISECONDS);
    }
    @Override public void close(){
        if (!closed.compareAndSet(false, true)) return;
        try { isolate.close(); } finally { release(sandbox); }
    }
}

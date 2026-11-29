package com.nextspace.app;

import android.content.res.Configuration;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Reports the current Android configuration without changing display settings. */
@CapacitorPlugin(name = "NextGlanceSystemAppearance")
public class NativeSystemAppearancePlugin extends Plugin {
    @PluginMethod
    public void getAppearance(PluginCall call) {
        call.resolve(appearance(getContext().getApplicationContext().getResources().getConfiguration()));
    }

    @Override
    protected void handleOnConfigurationChanged(Configuration configuration) {
        notifyListeners("appearanceChanged", appearance(configuration));
    }

    private static JSObject appearance(Configuration configuration) {
        JSObject result = new JSObject();
        result.put("dark", (configuration.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES);
        return result;
    }
}

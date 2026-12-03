package app.tazkirah;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The home-screen widget's days, handed over by the page whenever it arranges the reminders or comes to the front
 * (src/lib/widget-native.ts). PrayerWidget keeps them and draws the widgets from them.
 */
@CapacitorPlugin(name = "PrayerWidget")
public class WidgetPlugin extends Plugin {

    /** The days are some 15 KB; anything much larger isn't them. */
    private static final int MAX_TEXT = 256 * 1024;

    @PluginMethod
    public void set(PluginCall call) {
        String text = call.getString("text");
        if (text == null || text.length() > MAX_TEXT) {
            call.reject("no widget days");
            return;
        }
        PrayerWidget.keep(getContext(), text);
        call.resolve();
    }
}

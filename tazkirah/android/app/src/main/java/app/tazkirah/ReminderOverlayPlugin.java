package app.tazkirah;

import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Full-screen reminders. The web app computes the schedule (the same one its notifications
 * use) and hands it over; Android shows each reminder over the screen when it is due.
 */
@CapacitorPlugin(name = "ReminderOverlay")
public class ReminderOverlayPlugin extends Plugin {

    static final String EXTRA_URL = "tazkirah_url";

    @Override
    public void load() {
        openFrom(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        openFrom(intent);
    }

    /** "Read in full" on the overlay opens the app on that reminder's page. */
    private void openFrom(Intent intent) {
        if (intent == null) return;
        String url = intent.getStringExtra(EXTRA_URL);
        if (url == null) return;
        intent.removeExtra(EXTRA_URL);
        JSObject data = new JSObject();
        data.put("url", url);
        notifyListeners("open", data, true);
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("overlay", Settings.canDrawOverlays(getContext()));
        result.put("fullScreen", canUseFullScreen());
        result.put("scheduled", ReminderStore.size(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        open(Settings.ACTION_MANAGE_OVERLAY_PERMISSION);
        call.resolve();
    }

    /** Android 14+: the "full-screen notifications" switch, if it was turned off. */
    @PluginMethod
    public void openFullScreenSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 34) open(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT);
        else open(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        call.resolve();
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        open(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        call.resolve();
    }

    @PluginMethod
    public void schedule(PluginCall call) {
        JSArray reminders = call.getArray("reminders");
        if (reminders == null) {
            call.reject("reminders missing");
            return;
        }
        ReminderStore.save(getContext(), reminders.toString());
        ReminderStore.armNext(getContext(), System.currentTimeMillis());
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        ReminderStore.clear(getContext());
        call.resolve();
    }

    @PluginMethod
    public void test(PluginCall call) {
        JSObject reminder = call.getObject("reminder");
        if (reminder == null) {
            call.reject("reminder missing");
            return;
        }
        ReminderStore.armTest(getContext(), reminder.toString(), call.getInt("seconds", 10));
        call.resolve();
    }

    private boolean canUseFullScreen() {
        if (Build.VERSION.SDK_INT < 34) return true;
        NotificationManager manager = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        return manager.canUseFullScreenIntent();
    }

    private void open(String action) {
        Intent intent = new Intent(action, Uri.parse("package:" + getContext().getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
    }
}

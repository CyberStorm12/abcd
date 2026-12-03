package app.tazkirah;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import org.json.JSONObject;

/**
 * The reminders, delivered by the phone itself. The web app works out every reminder of the coming
 * weeks and hands them over (ReminderStore); Android delivers each one when it is due, also with
 * the app closed (ReminderAlarmReceiver): its notification and, per the settings, the passage over
 * the screen and its audio. Also the permission pages the reminders need.
 */
@CapacitorPlugin(name = "ReminderOverlay")
public class ReminderOverlayPlugin extends Plugin {

    static final String EXTRA_URL = "tazkirah_url";
    /** The page opened listening: voice control's sheet (src/components/voice/open.ts), from the widget's mic or the app icon's shortcut. */
    static final String VOICE_URL = "/?voice=1";
    /** The app icon's "ভয়েসে বলুন" (res/xml/shortcuts.xml): its link is VOICE_URL even when a launcher drops the extra. */
    static final String ACTION_VOICE = "app.tazkirah.action.VOICE";
    /** A notification to take away as the app opens ("<আসর> আদায় করেছি" on it: its prayer is done): its tag and id. */
    static final String EXTRA_CLEAR_TAG = "tazkirah_clear_tag";
    static final String EXTRA_CLEAR_ID = "tazkirah_clear_id";

    @Override
    public void load() {
        openFrom(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        openFrom(intent);
    }

    /**
     * A reminder's notification, "পুরো পাঠ দেখুন" on the full-screen one, or "<আসর> আদায় করেছি" (its
     * link then asks the page to mark the prayer: `mark=1`), opens the app on that reminder's page. The widget's
     * mic and the app icon's "ভয়েসে বলুন" open it listening (VOICE_URL).
     */
    private void openFrom(Intent intent) {
        if (intent == null) return;
        String clear = intent.getStringExtra(EXTRA_CLEAR_TAG);
        if (clear != null) {
            int id = intent.getIntExtra(EXTRA_CLEAR_ID, 0);
            NotificationManagerCompat.from(getContext()).cancel(clear, id);
            intent.removeExtra(EXTRA_CLEAR_TAG);
            // the prayer is done: the same reminder still over the screen goes too
            ReminderWindow.closeIfShowing(id);
            ReminderActivity.closeIfShowing(id);
        }
        String url = intent.getStringExtra(EXTRA_URL);
        if (url == null && ACTION_VOICE.equals(intent.getAction())) url = VOICE_URL;
        if (url == null) return;
        intent.removeExtra(EXTRA_URL);
        if (ACTION_VOICE.equals(intent.getAction())) intent.setAction(Intent.ACTION_MAIN);
        JSObject data = new JSObject();
        data.put("url", url);
        notifyListeners("open", data, true);
    }

    /**
     * The app made again as it was first opened (brought back from the recent apps, or after Android let it go in
     * the background; MainActivity): a voice link it was opened with was followed then, and is not now, as nothing
     * listens without the mic pressed.
     */
    static void forgetVoice(Intent intent) {
        if (intent == null) return;
        if (VOICE_URL.equals(intent.getStringExtra(EXTRA_URL))) intent.removeExtra(EXTRA_URL);
        if (ACTION_VOICE.equals(intent.getAction())) intent.setAction(Intent.ACTION_MAIN);
    }

    @PluginMethod
    public void status(PluginCall call) {
        Context context = getContext();
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        JSObject result = new JSObject();
        result.put("overlay", Settings.canDrawOverlays(context));
        result.put("fullScreen", canUseFullScreen());
        result.put("scheduled", ReminderStore.upcoming(context, System.currentTimeMillis(), 0).count);
        result.put("notifications", ReminderAlarmReceiver.notificationsOn(context));
        result.put("exact", Build.VERSION.SDK_INT < 31 || alarms == null || alarms.canScheduleExactAlarms());
        call.resolve(result);
    }

    /* Each settings page resolves {opened}: false when the phone has none of the pages tried (it never crashes the app). */

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        boolean opened = open(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, packageUri()))
            // some phones know the page only without the app named
            || open(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION))
            || open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri()));
        resolve(call, opened);
    }

    /** Android 14+: the "full-screen notifications" switch, if it was turned off. */
    @PluginMethod
    public void openFullScreenSettings(PluginCall call) {
        boolean opened = (Build.VERSION.SDK_INT >= 34 && open(new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, packageUri())))
            || open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri()));
        resolve(call, opened);
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        boolean opened = open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri()))
            || open(new Intent(Settings.ACTION_MANAGE_APPLICATIONS_SETTINGS));
        resolve(call, opened);
    }

    /** The app's notification settings; its reminder channel's page if only that is off. */
    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        Context context = getContext();
        String app = context.getPackageName();
        boolean opened = false;
        if (Build.VERSION.SDK_INT >= 26) {
            if (NotificationManagerCompat.from(context).areNotificationsEnabled() && !ReminderAlarmReceiver.notificationsOn(context)) {
                opened = open(new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, app)
                    .putExtra(Settings.EXTRA_CHANNEL_ID, ReminderAlarmReceiver.CHANNEL));
            }
            if (!opened) opened = open(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, app));
        } else {
            // Android 7: the same page, by its older name
            opened = open(new Intent("android.settings.APP_NOTIFICATION_SETTINGS")
                .putExtra("app_package", app)
                .putExtra("app_uid", context.getApplicationInfo().uid));
        }
        if (!opened) opened = open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri()));
        resolve(call, opened);
    }

    /** Replaces every stored reminder (the web app's whole list) and arms the next one; rejects, keeping the old ones, if that fails. */
    @PluginMethod
    public void schedule(PluginCall call) {
        JSArray reminders = call.getArray("reminders");
        if (reminders == null) {
            call.reject("reminders missing");
            return;
        }
        try {
            ReminderStore.replace(getContext(), reminders, call.getData().optLong("until", 0L));
            call.resolve();
        } catch (IOException | RuntimeException e) {
            call.reject("reminders not saved", e);
        }
    }

    @PluginMethod
    public void clear(PluginCall call) {
        ReminderStore.clear(getContext());
        call.resolve();
    }

    /** The reminders still to come: how many, the last one's time, and the first {@code limit} of them. */
    @PluginMethod
    public void list(PluginCall call) {
        int limit = Math.max(0, Math.min(call.getInt("limit", 12), 500));
        ReminderStore.Upcoming upcoming = ReminderStore.upcoming(getContext(), System.currentTimeMillis(), limit);
        JSArray reminders = new JSArray();
        for (JSONObject r : upcoming.first) {
            JSObject item = new JSObject();
            item.put("id", r.optInt("id"));
            item.put("at", r.optLong("at"));
            item.put("title", r.optString("title"));
            item.put("body", r.has("body") ? r.optString("body") : "“" + r.optString("text") + "” — " + r.optString("citation"));
            item.put("url", r.optString("url"));
            reminders.put(item);
        }
        JSObject result = new JSObject();
        result.put("count", upcoming.count);
        result.put("until", upcoming.count > 0 ? (Object) upcoming.last : JSONObject.NULL);
        result.put("reminders", reminders);
        call.resolve(result);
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

    /** Opens a settings page; false if the phone has no such page (or won't let the app open it). */
    private boolean open(Intent intent) {
        try {
            getContext().startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        }
    }

    private Uri packageUri() {
        return Uri.parse("package:" + getContext().getPackageName());
    }

    private static void resolve(PluginCall call, boolean opened) {
        JSObject result = new JSObject();
        result.put("opened", opened);
        call.resolve(result);
    }
}

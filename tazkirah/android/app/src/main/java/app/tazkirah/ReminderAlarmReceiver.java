package app.tazkirah;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.provider.Settings;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * A reminder is due: put it over the screen (any time, with "display over other apps"; otherwise
 * as a full-screen notification, which covers the screen when the phone is locked), then arm the next.
 */
public class ReminderAlarmReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String json = intent.getStringExtra(ReminderActivity.EXTRA);
        long now = System.currentTimeMillis();
        long at = now;
        if (json != null) {
            try {
                at = new JSONObject(json).optLong("at", now);
                boolean fresh = now - at < ReminderStore.LATE_OK_MS;
                if (fresh) {
                    if (Settings.canDrawOverlays(context)) ReminderActivity.show(context, json);
                    else ReminderActivity.notifyFullScreen(context, json);
                }
            } catch (JSONException ignored) {
                // malformed reminder: skip it
            }
        }
        if (intent.getIntExtra("rc", 0) == ReminderStore.RC_NEXT) ReminderStore.armNext(context, at);
    }
}

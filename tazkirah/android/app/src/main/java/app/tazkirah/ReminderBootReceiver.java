package app.tazkirah;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Alarms don't survive a restart; an app update, a change of the clock or time zone, or the exact
 * alarms allowed in Settings call for arming them again: the next reminder (one missed meanwhile
 * comes now, if it is less than an hour late; one already delivered never comes twice) and the
 * nudge to open the app.
 */
public class ReminderBootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        ReminderStore.armNext(context, System.currentTimeMillis() - ReminderStore.NOTIFY_LATE_MS);
        ReminderStore.armNudge(context);
    }
}

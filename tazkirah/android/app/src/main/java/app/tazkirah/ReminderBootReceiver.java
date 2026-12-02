package app.tazkirah;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

/**
 * Alarms don't survive a restart; an app update, a change of the clock or time zone, or the exact
 * alarms allowed in Settings call for arming them again: the next reminder (one missed meanwhile
 * comes now, if it is less than an hour late; one already delivered never comes twice), the nudge to
 * open the app, the next Fajr or sehri alarm (WakeAlarm), and the jamaat silence (QuietTimes: one
 * in progress carries on, one that ended meanwhile gives the phone its sound back).
 */
public class ReminderBootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        ReminderStore.armNext(context, System.currentTimeMillis() - ReminderStore.NOTIFY_LATE_MS);
        ReminderStore.armNudge(context);
        // each on its own: one that fails leaves the others armed
        try {
            WakeAlarm.arm(context);
        } catch (RuntimeException e) {
            Log.w("Tazkirah", "alarms not armed", e);
        }
        try {
            QuietTimes.sync(context);
        } catch (RuntimeException e) {
            Log.w("Tazkirah", "quiet not armed", e);
        }
    }
}

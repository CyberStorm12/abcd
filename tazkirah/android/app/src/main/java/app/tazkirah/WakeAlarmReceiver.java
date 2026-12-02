package app.tazkirah;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

/**
 * The Fajr and sehri alarms' broadcasts (WakeAlarm): the alarm clock going off, and the buttons on their
 * notifications — "উঠেছি" and "১০ মিনিট পরে" while one rings, "বন্ধ করুন" while one is snoozed.
 */
public class WakeAlarmReceiver extends BroadcastReceiver {

    static final String ACTION_FIRE = "app.tazkirah.action.WAKE_FIRE";
    static final String ACTION_WOKE = "app.tazkirah.action.WAKE_WOKE";
    static final String ACTION_SNOOZE = "app.tazkirah.action.WAKE_SNOOZE";
    static final String ACTION_CANCEL = "app.tazkirah.action.WAKE_CANCEL";

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        try {
            if (ACTION_WOKE.equals(action) || ACTION_SNOOZE.equals(action)) {
                String json = AlarmService.ringingJson();
                if (json == null) json = intent.getStringExtra(AlarmService.EXTRA);
                WakeAlarm.answer(context, json, ACTION_SNOOZE.equals(action));
            } else if (ACTION_CANCEL.equals(action)) {
                WakeAlarm.cancelSnooze(context);
            } else {
                WakeAlarm.ringDue(context);
            }
        } catch (RuntimeException e) {
            Log.w("Tazkirah", "alarm not handled", e);
            // whatever happened to this one, the next must still come
            WakeAlarm.arm(context);
        }
        // another chance for the jamaat silence: a window whose own alarm was lost (the app stopped) ends now
        try {
            QuietTimes.sync(context);
        } catch (RuntimeException e) {
            Log.w("Tazkirah", "quiet not checked", e);
        }
    }
}

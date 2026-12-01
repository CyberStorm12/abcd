package app.tazkirah;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The full-screen reminders handed over by the web app, kept on the phone so they survive
 * restarts. Android allows an app at most 500 pending alarms and the notifications already
 * use most of them, so this arms just one: for the next reminder, re-armed each time it fires.
 */
final class ReminderStore {

    static final int RC_NEXT = 4241;
    static final int RC_TEST = 4242;
    /** A reminder held back by a call, looked at again until the call is over. */
    static final int RC_RETRY = 4243;
    /** A reminder delivered later than this (phone off, deep sleep) is skipped rather than shown stale. */
    static final long LATE_OK_MS = 15 * 60_000L;
    /** How often a reminder waiting for a call to end checks again, and for how long (its notification stays). */
    static final long CALL_RETRY_MS = 20_000L;
    static final long CALL_WAIT_MS = 30 * 60_000L;

    private static final String PREFS = "tazkirah_overlay";
    private static final String KEY = "reminders";

    private ReminderStore() {}

    static void save(Context context, String json) {
        prefs(context).edit().putString(KEY, json).apply();
    }

    static void clear(Context context) {
        prefs(context).edit().remove(KEY).apply();
        alarms(context).cancel(pending(context, RC_NEXT, null));
        alarms(context).cancel(pending(context, RC_RETRY, null));
    }

    static int size(Context context) {
        return list(context).length();
    }

    static JSONArray list(Context context) {
        try {
            return new JSONArray(prefs(context).getString(KEY, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    /** Arms the alarm for the earliest reminder due after {@code after} (epoch ms). */
    static void armNext(Context context, long after) {
        JSONArray all = list(context);
        JSONObject next = null;
        for (int i = 0; i < all.length(); i++) {
            JSONObject r = all.optJSONObject(i);
            if (r == null) continue;
            long at = r.optLong("at");
            if (at > after && (next == null || at < next.optLong("at"))) next = r;
        }
        if (next == null) {
            alarms(context).cancel(pending(context, RC_NEXT, null));
            return;
        }
        set(context, RC_NEXT, next.optLong("at"), next.toString());
    }

    /**
     * Shows {@code json} once the call in progress is over: an alarm rather than a timer in the app,
     * so it still fires if Android freezes or closes the app meanwhile. The newest waiting reminder wins.
     */
    static void armRetry(Context context, String json) {
        set(context, RC_RETRY, System.currentTimeMillis() + CALL_RETRY_MS, json);
    }

    /** A one-off preview, a few seconds from now (the "test" button). */
    static void armTest(Context context, String json, int seconds) {
        long at = System.currentTimeMillis() + seconds * 1000L;
        try {
            JSONObject r = new JSONObject(json);
            r.put("at", at);
            set(context, RC_TEST, at, r.toString());
        } catch (JSONException ignored) {
            // malformed reminder from the web side: nothing to show
        }
    }

    private static void set(Context context, int requestCode, long at, String json) {
        AlarmManager alarms = alarms(context);
        PendingIntent intent = pending(context, requestCode, json);
        if (Build.VERSION.SDK_INT >= 31 && !alarms.canScheduleExactAlarms()) {
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent);
        } else {
            alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent);
        }
    }

    private static PendingIntent pending(Context context, int requestCode, String json) {
        Intent intent = new Intent(context, ReminderAlarmReceiver.class).putExtra("rc", requestCode);
        if (json != null) intent.putExtra(ReminderActivity.EXTRA, json);
        return PendingIntent.getBroadcast(context, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static AlarmManager alarms(Context context) {
        return (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}

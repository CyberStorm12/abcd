package app.tazkirah;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The wake-up alarms for Fajr and sehri, which the user turns on in the app. src/lib/wake-plan.ts works
 * out each one (when it rings; until when it may: sehri's end, sunrise; its words) and hands the list
 * over (PhoneCarePlugin.alarms). They are kept here, and the next one is armed with
 * AlarmManager.setAlarmClock, an alarm clock's own kind of alarm: exact, through Doze, and shown as the
 * phone's next alarm. AlarmService rings it. "উঠেছি" ends it; "১০ মিনিট পরে" rings it again then, at
 * most `snoozes` times and only while that is before its limit (canSnooze, the rule of wake-plan.ts
 * nextSnooze). A reminder that comes while it rings waits, and shows once it is answered. Armed again
 * after a restart (ReminderBootReceiver). An alarm already past when it first comes is let pass, not rung
 * late (wake-plan.ts letPass); one rings only while it can be answered (AlarmService.canAnswer), and never
 * in the jamaat silence (QuietTimes; the app keeps it out of the windows already: wake-plan.ts fitAlarms).
 */
final class WakeAlarm {

    private static final String PREFS = "tazkirah_wake";
    /** The alarms from the app, as wake-plan.ts makes them. */
    private static final String PLAN = "plan";
    /** The alarms already rung (or let pass), "id:time;…": none rings twice. */
    private static final String RUNG = "rung";
    /** The alarm snoozed: as it rang, with "next" (when it rings again) and "count" (its snoozes so far). */
    private static final String SNOOZED = "snoozed";
    /** A reminder held back while an alarm rang, with HELD_AT. */
    private static final String HELD = "held";
    private static final String HELD_AT = "wakeHeldAt";
    private static final int RC = 4246;
    /** Not rung on time (the phone was off, say), it still rings up to this late, if before its limit. */
    static final long LATE_MS = 30 * 60_000L;
    /** A held reminder comes up to this long after it was held. */
    private static final long HELD_MS = 60 * 60_000L;
    private static final long KEEP_MS = 2 * 24 * 60 * 60_000L;
    private static final Object LOCK = new Object();

    private WakeAlarm() {}

    /**
     * Replaces the alarms with {@code alarms} (none: no alarm) and arms the next; a snooze of one no longer
     * among them ends. One of them already past is let pass unless the list held before had it, at a time
     * already past too (wake-plan.ts letPass): an alarm the phone held and missed rings late, but one turned
     * on, its pause ended or its time moved earlier just now would otherwise ring at once.
     */
    static void replace(Context context, JSONArray alarms) {
        boolean dropped = false;
        synchronized (LOCK) {
            long now = System.currentTimeMillis();
            Map<Integer, Long> held = new HashMap<>();
            JSONArray before = plan(context);
            for (int i = 0; i < before.length(); i++) {
                JSONObject a = before.optJSONObject(i);
                if (a != null) held.put(a.optInt("id"), a.optLong("at"));
            }
            for (int i = 0; i < alarms.length(); i++) {
                JSONObject a = alarms.optJSONObject(i);
                if (a == null || a.optLong("at") > now) continue;
                Long was = held.get(a.optInt("id"));
                if (was == null || was > now) markRung(context, a.optInt("id"), now);
            }
            SharedPreferences.Editor edit = prefs(context).edit().putString(PLAN, alarms.toString());
            JSONObject snoozed = snoozed(context);
            if (snoozed != null && !contains(alarms, snoozed.optInt("id"))) {
                edit.remove(SNOOZED);
                dropped = true;
            }
            edit.commit();
            arm(context);
        }
        if (dropped) AlarmService.cancelSnoozed(context);
    }

    /** Arms the alarm clock for the next alarm to ring (see next), or cancels it if there is none. */
    static void arm(Context context) {
        synchronized (LOCK) {
            AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (alarms == null) return;
            long now = System.currentTimeMillis();
            JSONObject next = next(context, now);
            PendingIntent fire = pending(context);
            if (next == null) {
                alarms.cancel(fire);
                return;
            }
            long at = Math.max(next.optLong("ringAt"), now + 1000);
            // tapping the phone's "next alarm" opens the app
            PendingIntent show = PendingIntent.getActivity(context, RC,
                new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            try {
                if (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()) {
                    alarms.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), fire);
                    return;
                }
            } catch (SecurityException ignored) {
                // taken away just now: as below
            }
            // without "Alarms & reminders" Android lets it come a little late, but it comes
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, fire);
        }
    }

    /**
     * The alarm clock went off: the alarm due now rings (and counts as rung), and the next is armed. It
     * doesn't ring where nothing could stop it (AlarmService.canAnswer: no notification, no screen), nor in
     * the jamaat silence: then it only counts as answered.
     */
    static void ringDue(Context context) {
        long now = System.currentTimeMillis();
        JSONObject due;
        synchronized (LOCK) {
            due = next(context, now);
            if (due != null && due.optLong("ringAt") <= now + 2000) {
                markRung(context, due.optInt("id"), now);
                if (due.has("next")) prefs(context).edit().remove(SNOOZED).commit();
            } else {
                due = null; // early (the clock was changed), or nothing left
            }
            arm(context);
        }
        if (due == null) return;
        boolean quiet = QuietTimes.inWindow(context, now);
        if (quiet || !AlarmService.canAnswer(context)) {
            // the mosque's jamaat; or its notification is turned off and it can't show over the screen, so
            // nothing could stop it: it doesn't ring, and a snooze of it ends
            if (!quiet) Log.w("Tazkirah", "alarm not rung: it couldn't be answered");
            if (due.has("next")) AlarmService.cancelSnoozed(context);
            return;
        }
        due.remove("next");
        due.remove("ringAt");
        try {
            due.put("alarm", true).put("count", due.optInt("count", 0));
        } catch (JSONException e) {
            return;
        }
        AlarmService.ring(context, due.toString());
    }

    /** Whether "১০ মিনিট পরে" may still come for this alarm now: a snooze left, and its ring before the alarm's limit. */
    static boolean canSnooze(JSONObject alarm, long now) {
        return alarm != null && alarm.optInt("count", 0) < alarm.optInt("snoozes", 0) && now + snoozeMs(alarm) < alarm.optLong("until");
    }

    static long snoozeMs(JSONObject alarm) {
        return Math.max(1, alarm.optInt("snoozeMin", 10)) * 60_000L;
    }

    /**
     * The ringing alarm answered: "উঠেছি" ({@code snooze} false), "১০ মিনিট পরে", or no answer in time
     * (AlarmService: a snooze, if one may still come). It stops, the next alarm is armed, and the
     * reminder held back meanwhile takes its place on screen (or comes as usual); with none, its screen
     * closes. Main thread.
     */
    static void answer(Context context, String json, boolean snooze) {
        AlarmService.silence(context);
        long now = System.currentTimeMillis();
        JSONObject alarm = parse(json);
        long again = 0;
        synchronized (LOCK) {
            if (alarm != null) {
                JSONObject snoozed = snoozed(context);
                if (snooze && canSnooze(alarm, now)) {
                    again = now + snoozeMs(alarm);
                    try {
                        JSONObject next = new JSONObject(json).put("next", again).put("count", alarm.optInt("count", 0) + 1);
                        prefs(context).edit().putString(SNOOZED, next.toString()).commit();
                    } catch (JSONException e) {
                        again = 0;
                    }
                } else if (snoozed != null && snoozed.optInt("id") == alarm.optInt("id")) {
                    prefs(context).edit().remove(SNOOZED).commit();
                }
            }
            arm(context);
        }
        if (again > 0) AlarmService.showSnoozed(context, again);
        showAfter(context, takeHeld(context, now));
    }

    /** "বন্ধ করুন" on the snoozed alarm's notification: it won't ring again. */
    static void cancelSnooze(Context context) {
        synchronized (LOCK) {
            prefs(context).edit().remove(SNOOZED).commit();
            arm(context);
        }
        AlarmService.cancelSnoozed(context);
    }

    /* ─────────────── reminders while an alarm rings ─────────────── */

    /** Keeps a reminder that comes, or was on screen, while an alarm rings: it shows once the alarm is answered (the newest kept). */
    static void hold(Context context, String json) {
        JSONObject r = parse(json);
        if (r == null || r.optBoolean("alarm")) return;
        try {
            r.put(HELD_AT, System.currentTimeMillis());
        } catch (JSONException e) {
            return;
        }
        synchronized (LOCK) {
            prefs(context).edit().putString(HELD, r.toString()).commit();
        }
    }

    /** The reminder on screen steps aside for an alarm, and comes back after it. Main thread. */
    static void holdShown(Context context) {
        String shown = ReminderWindow.shownJson();
        if (shown == null) shown = ReminderActivity.shownJson();
        if (shown != null && !isAlarm(shown)) hold(context, shown);
    }

    /** The reminder held back, if it was held less than HELD_MS ago; one whose audio already played comes without it. */
    private static String takeHeld(Context context, long now) {
        String json;
        synchronized (LOCK) {
            json = prefs(context).getString(HELD, null);
            if (json != null) prefs(context).edit().remove(HELD).commit();
        }
        JSONObject r = parse(json);
        if (r == null || now - r.optLong(HELD_AT, 0) > HELD_MS) return null;
        r.remove(HELD_AT);
        if (ReminderStore.wasHeard(context, r.optInt("id"), r.optLong("at"))) {
            r.remove("audio");
            r.remove("speak");
            try {
                r.put("heard", true);
            } catch (JSONException ignored) {
                // its title may be said again
            }
        }
        return r.toString();
    }

    /**
     * After an alarm is answered: the screen that showed it shows {@code next} instead, if that reminder
     * covers the screen (the full-screen choice, its "screen"), or closes; a reminder that doesn't, or one
     * with no alarm screen showing, comes as reminders do (its notification, its audio).
     */
    private static void showAfter(Context context, String next) {
        JSONObject r = parse(next);
        String swap = r != null && r.optBoolean("screen", true) ? next : null;
        boolean swapped = ReminderWindow.swapAlarm(swap) || ReminderActivity.swapAlarm(swap);
        if (next != null && (!swapped || swap == null)) ReminderAlarmReceiver.showHeld(context, next);
    }

    static boolean isAlarm(String json) {
        JSONObject r = parse(json);
        return r != null && r.optBoolean("alarm");
    }

    /* ─────────────── the plan ─────────────── */

    /**
     * The alarm to ring next, with "ringAt": the one snoozed, or the first of the plan not rung yet
     * (one up to LATE_MS late, but never at or after its limit), whichever comes first. Under LOCK.
     */
    private static JSONObject next(Context context, long now) {
        JSONObject best = null;
        long bestAt = Long.MAX_VALUE;
        JSONObject snoozed = snoozed(context);
        if (snoozed != null && now < snoozed.optLong("until")) {
            best = snoozed;
            bestAt = snoozed.optLong("next");
        } else if (snoozed != null) {
            // its limit passed meanwhile (the phone was off): it won't ring, nor say it will
            prefs(context).edit().remove(SNOOZED).commit();
            AlarmService.cancelSnoozed(context);
        }
        Map<String, Long> rung = stamps(context, now);
        JSONArray plan = plan(context);
        for (int i = 0; i < plan.length(); i++) {
            JSONObject a = plan.optJSONObject(i);
            if (a == null) continue;
            long at = a.optLong("at");
            if (at <= 0 || at >= bestAt || now - at > LATE_MS || now >= a.optLong("until") || rung.containsKey(String.valueOf(a.optInt("id")))) continue;
            best = a;
            bestAt = at;
        }
        if (best == null) return null;
        try {
            return new JSONObject(best.toString()).put("ringAt", bestAt);
        } catch (JSONException e) {
            return null;
        }
    }

    private static JSONArray plan(Context context) {
        try {
            return new JSONArray(prefs(context).getString(PLAN, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    private static JSONObject snoozed(Context context) {
        return parse(prefs(context).getString(SNOOZED, null));
    }

    private static boolean contains(JSONArray alarms, int id) {
        for (int i = 0; i < alarms.length(); i++) {
            JSONObject a = alarms.optJSONObject(i);
            if (a != null && a.optInt("id") == id) return true;
        }
        return false;
    }

    private static void markRung(Context context, int id, long now) {
        Map<String, Long> rung = stamps(context, now);
        rung.put(String.valueOf(id), now);
        StringBuilder value = new StringBuilder();
        for (Map.Entry<String, Long> e : rung.entrySet()) {
            if (value.length() > 0) value.append(';');
            value.append(e.getKey()).append(':').append(e.getValue());
        }
        prefs(context).edit().putString(RUNG, value.toString()).commit();
    }

    /** The alarms rung in the last KEEP_MS: id → when. */
    private static Map<String, Long> stamps(Context context, long now) {
        Map<String, Long> out = new HashMap<>();
        for (String part : prefs(context).getString(RUNG, "").split(";")) {
            int colon = part.lastIndexOf(':');
            if (colon <= 0) continue;
            try {
                long time = Long.parseLong(part.substring(colon + 1));
                if (Math.abs(now - time) < KEEP_MS) out.put(part.substring(0, colon), time);
            } catch (NumberFormatException ignored) {
                // damaged: dropped
            }
        }
        return out;
    }

    private static PendingIntent pending(Context context) {
        Intent intent = new Intent(context, WakeAlarmReceiver.class).setAction(WakeAlarmReceiver.ACTION_FIRE);
        return PendingIntent.getBroadcast(context, RC, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static JSONObject parse(String json) {
        if (json == null) return null;
        try {
            return new JSONObject(json);
        } catch (JSONException e) {
            return null;
        }
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}

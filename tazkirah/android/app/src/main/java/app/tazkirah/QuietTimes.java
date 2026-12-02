package app.tazkirah;

import android.app.AlarmManager;
import android.app.AutomaticZenRule;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.service.notification.Condition;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The phone quiet for the mosque's jamaat, which the user turns on per prayer in the app.
 * src/lib/quiet-plan.ts works out the windows (from 2 minutes before each chosen jamaat, for the
 * length chosen, on the days not paused) and hands them over (PhoneCarePlugin.quiet). From a window's
 * start the phone goes to vibrate, which needs no permission; or, if the user asked for it and gave the
 * app Do Not Disturb access, into Do Not Disturb with alarms still sounding — as the app's own rule, an
 * AutomaticZenRule, from Android 10 (only so from Android 15, where apps may no longer change the phone's
 * own Do Not Disturb). At its end the phone goes back to how it was, unless the user changed it meanwhile.
 * An ongoing notification says so, with "এখনই চালু করুন". Time only, never location. One alarm at a time,
 * for the next start or end (through Doze); armed again after a restart (ReminderBootReceiver).
 */
final class QuietTimes {

    static final String ACTION_TICK = "app.tazkirah.action.QUIET_TICK";
    static final String ACTION_END = "app.tazkirah.action.QUIET_END";
    private static final String PREFS = "tazkirah_quiet";
    /** The windows from the app, [{start, end}] by start (epoch ms). */
    private static final String PLAN = "plan";
    /** The user wants Do Not Disturb rather than vibrate. */
    private static final String DND = "dnd";
    /** The window in progress: {start, end, mode, set}: mode "vibrate" (set: the ringer mode it set), "rule", "filter" or "none". */
    private static final String ACTIVE = "active";
    /** Windows the user ended early ("এখনই চালু করুন"), "start:time;…": not begun again. */
    private static final String ENDED = "ended";
    /** The id of the app's Do Not Disturb rule. */
    private static final String RULE = "rule";
    private static final String CHANNEL = "quiet";
    private static final int NOTIFICATION_ID = 4252;
    private static final int RC = 4247;
    private static final int DEEP_GREEN = 0xFF1D4F3E;
    private static final long KEEP_MS = 2 * 24 * 60 * 60_000L;
    private static final Uri CONDITION = Uri.parse("condition://app.tazkirah/jamaat");
    private static final Object LOCK = new Object();

    private QuietTimes() {}

    /** Replaces the windows (none: never quiet) and whether to use Do Not Disturb; a window in progress follows at once. */
    static void replace(Context context, JSONArray windows, boolean dnd) {
        synchronized (LOCK) {
            prefs(context).edit().putString(PLAN, windows.toString()).putBoolean(DND, dnd).commit();
        }
        sync(context);
    }

    /**
     * Brings the phone in line with the windows now: a window covering now begins (unless the user ended
     * it), one no longer covering now ends; then the alarm for the next start or end.
     */
    static void sync(Context context) {
        synchronized (LOCK) {
            long now = System.currentTimeMillis();
            JSONObject active = active(context);
            JSONObject window = covering(context, now);
            if (active != null && (window == null || window.optLong("start") != active.optLong("start"))) {
                restore(context, active);
                active = null;
            }
            if (active != null) {
                long end = window.optLong("end");
                if (end != active.optLong("end")) {
                    // the same window, its length changed in the app
                    try {
                        active.put("end", end);
                    } catch (JSONException ignored) {
                        // the old end stays
                    }
                    save(context, active);
                }
                // posted again each time (silently, the same one): a restart or an update clears the
                // notifications, and the quiet would go on with no word of it nor "এখনই চালু করুন"
                if (!"none".equals(active.optString("mode"))) show(context, active);
            } else if (window != null) {
                active = begin(context, window);
            }
            arm(context, now, active);
        }
    }

    /** "এখনই চালু করুন": the window in progress ends now, and doesn't begin again. */
    static void endNow(Context context) {
        synchronized (LOCK) {
            JSONObject active = active(context);
            if (active != null) {
                Map<String, Long> ended = ended(context, System.currentTimeMillis());
                ended.put(String.valueOf(active.optLong("start")), System.currentTimeMillis());
                putEnded(context, ended);
                restore(context, active);
            }
        }
        sync(context);
    }

    /**
     * Whether {@code now} is in one of the jamaat windows (unless the user ended it early): an alarm doesn't
     * ring then (WakeAlarm.ringDue), whether or not the phone had to be made quiet for it.
     */
    static boolean inWindow(Context context, long now) {
        synchronized (LOCK) {
            return covering(context, now) != null;
        }
    }

    /** Whether the app may turn on Do Not Disturb (the user gave it Do Not Disturb access). */
    static boolean policyAccess(Context context) {
        NotificationManager system = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        return system != null && system.isNotificationPolicyAccessGranted();
    }

    /* ─────────────── quiet, and back ─────────────── */

    /** Quiet from now to the window's end: Do Not Disturb if asked for and allowed, else vibrate; nothing if the phone is quiet already. */
    private static JSONObject begin(Context context, JSONObject window) {
        String mode = "none";
        int set = -1;
        if (prefs(context).getBoolean(DND, false) && policyAccess(context)) {
            if (Build.VERSION.SDK_INT >= 29) {
                if (rule(context, true)) mode = "rule";
            } else if (alarmsOnly(context)) {
                mode = "filter";
            }
        }
        if ("none".equals(mode)) {
            set = vibrate(context);
            if (set >= 0) mode = "vibrate";
        }
        JSONObject active = new JSONObject();
        try {
            active.put("start", window.optLong("start")).put("end", window.optLong("end")).put("mode", mode).put("set", set);
        } catch (JSONException e) {
            return null;
        }
        save(context, active);
        if (!"none".equals(mode)) show(context, active);
        return active;
    }

    /** Back to how the phone was: only what this changed, and only if the user hasn't changed it since. */
    private static void restore(Context context, JSONObject active) {
        String mode = active.optString("mode");
        try {
            if ("vibrate".equals(mode)) {
                AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
                if (audio != null && audio.getRingerMode() == active.optInt("set", -1)) audio.setRingerMode(AudioManager.RINGER_MODE_NORMAL);
            } else if ("rule".equals(mode)) {
                if (Build.VERSION.SDK_INT >= 29) rule(context, false);
            } else if ("filter".equals(mode)) {
                NotificationManager system = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                if (system != null && system.getCurrentInterruptionFilter() == NotificationManager.INTERRUPTION_FILTER_ALARMS) {
                    system.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_ALL);
                }
            }
        } catch (RuntimeException e) {
            // the permission was taken away meanwhile: the phone stays as it is
            Log.w("Tazkirah", "quiet not restored", e);
        }
        prefs(context).edit().remove(ACTIVE).commit();
        NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID);
    }

    /** Ringing → vibrate. The ringer mode it set, or -1 when the phone wasn't ringing (already quiet: nothing to do) or it couldn't. */
    private static int vibrate(Context context) {
        AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        if (audio == null || audio.getRingerMode() != AudioManager.RINGER_MODE_NORMAL) return -1;
        try {
            audio.setRingerMode(AudioManager.RINGER_MODE_VIBRATE);
        } catch (SecurityException e) {
            return -1;
        }
        int now = audio.getRingerMode();
        return now == AudioManager.RINGER_MODE_NORMAL ? -1 : now;
    }

    /** Before Android 10: Do Not Disturb with alarms only, if the phone isn't in Do Not Disturb already. */
    private static boolean alarmsOnly(Context context) {
        NotificationManager system = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (system == null || system.getCurrentInterruptionFilter() != NotificationManager.INTERRUPTION_FILTER_ALL) return false;
        try {
            system.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_ALARMS);
            return true;
        } catch (SecurityException e) {
            return false;
        }
    }

    /**
     * Android 10+: the app's own Do Not Disturb rule ("নামাজ", alarms only) on or off. Turning it off
     * touches nothing the user turned on themselves. Whether that was done.
     */
    private static boolean rule(Context context, boolean on) {
        if (Build.VERSION.SDK_INT < 29) return false;
        NotificationManager system = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (system == null) return false;
        try {
            String id = prefs(context).getString(RULE, null);
            if (id != null && system.getAutomaticZenRule(id) == null) id = null;
            if (id == null) {
                if (!on) return true;
                id = system.addAutomaticZenRule(newRule(context));
                if (id == null) return false;
                prefs(context).edit().putString(RULE, id).commit();
            }
            system.setAutomaticZenRuleState(id, new Condition(CONDITION, "জামাতের সময়", on ? Condition.STATE_TRUE : Condition.STATE_FALSE));
            return true;
        } catch (RuntimeException e) {
            // no Do Not Disturb access (any more), or the phone refused the rule
            Log.w("Tazkirah", "quiet rule", e);
            return false;
        }
    }

    private static AutomaticZenRule newRule(Context context) {
        ComponentName settings = new ComponentName(context, MainActivity.class);
        if (Build.VERSION.SDK_INT >= 35) {
            return new AutomaticZenRule.Builder("নামাজ", CONDITION)
                .setConfigurationActivity(settings)
                .setType(AutomaticZenRule.TYPE_SCHEDULE_TIME)
                .setTriggerDescription("মসজিদের জামাতের সময়")
                .setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_ALARMS)
                .setManualInvocationAllowed(false)
                .build();
        }
        return new AutomaticZenRule("নামাজ", null, settings, CONDITION, null, NotificationManager.INTERRUPTION_FILTER_ALARMS, true);
    }

    /* ─────────────── the notification ─────────────── */

    /** "নীরব · ১:৪৫ পর্যন্ত", with "এখনই চালু করুন". */
    private static void show(Context context, JSONObject active) {
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        if (!manager.areNotificationsEnabled()) return;
        ensureChannel(context);
        PendingIntent endNow = PendingIntent.getBroadcast(context, RC + 1,
            new Intent(context, QuietReceiver.class).setAction(ACTION_END),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification notification = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_tazkirah)
            .setColor(DEEP_GREEN)
            .setContentTitle("নীরব · " + Bn.clock(active.optLong("end")) + " পর্যন্ত")
            .setContentText("vibrate".equals(active.optString("mode")) ? "ফোন ভাইব্রেটে আছে" : "বিরক্ত করবেন না চালু আছে")
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setShowWhen(false)
            .addAction(0, "এখনই চালু করুন", endNow)
            .build();
        try {
            manager.notify(NOTIFICATION_ID, notification);
        } catch (SecurityException ignored) {
            // notifications off just now: it is quiet all the same
        }
    }

    private static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager system = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (system == null || system.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL, "জামাতের সময় নীরব", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("ফোন নীরব থাকার সময়, “এখনই চালু করুন”-সহ");
        channel.setSound(null, null);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        system.createNotificationChannel(channel);
    }

    /* ─────────────── the plan and the alarm ─────────────── */

    /** The window covering {@code now}, unless the user ended it early. Under LOCK. */
    private static JSONObject covering(Context context, long now) {
        JSONArray plan = plan(context);
        Map<String, Long> ended = ended(context, now);
        for (int i = 0; i < plan.length(); i++) {
            JSONObject w = plan.optJSONObject(i);
            if (w == null) continue;
            long start = w.optLong("start");
            if (start <= now && now < w.optLong("end") && !ended.containsKey(String.valueOf(start))) return w;
        }
        return null;
    }

    /** The alarm for the next change: the end of the window in progress, else the next start. Under LOCK. */
    private static void arm(Context context, long now, JSONObject active) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        PendingIntent tick = PendingIntent.getBroadcast(context, RC,
            new Intent(context, QuietReceiver.class).setAction(ACTION_TICK),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        long at = active != null ? active.optLong("end") : 0;
        if (at == 0) {
            JSONArray plan = plan(context);
            Map<String, Long> ended = ended(context, now);
            for (int i = 0; i < plan.length(); i++) {
                JSONObject w = plan.optJSONObject(i);
                long start = w == null ? 0 : w.optLong("start");
                if (start > now && !ended.containsKey(String.valueOf(start)) && (at == 0 || start < at)) at = start;
            }
        }
        if (at == 0) {
            alarms.cancel(tick);
            return;
        }
        try {
            if (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()) {
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, tick);
                return;
            }
        } catch (SecurityException ignored) {
            // taken away just now: as below
        }
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, tick);
    }

    private static JSONArray plan(Context context) {
        try {
            return new JSONArray(prefs(context).getString(PLAN, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    private static JSONObject active(Context context) {
        String json = prefs(context).getString(ACTIVE, null);
        if (json == null) return null;
        try {
            return new JSONObject(json);
        } catch (JSONException e) {
            return null;
        }
    }

    private static void save(Context context, JSONObject active) {
        prefs(context).edit().putString(ACTIVE, active.toString()).commit();
    }

    private static Map<String, Long> ended(Context context, long now) {
        Map<String, Long> out = new HashMap<>();
        for (String part : prefs(context).getString(ENDED, "").split(";")) {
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

    private static void putEnded(Context context, Map<String, Long> ended) {
        StringBuilder value = new StringBuilder();
        for (Map.Entry<String, Long> e : ended.entrySet()) {
            if (value.length() > 0) value.append(';');
            value.append(e.getKey()).append(':').append(e.getValue());
        }
        prefs(context).edit().putString(ENDED, value.toString()).commit();
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}

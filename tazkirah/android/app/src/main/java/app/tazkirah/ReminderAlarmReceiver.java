package app.tazkirah;

import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.GregorianCalendar;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * An alarm of the reminder chain (ReminderStore). The next one: every stored reminder now due gets
 * its notification, and the newest also its full-screen view and audio (see present); then the alarm
 * for the one after. Also: the test reminder, a reminder that waited for a call to end, and the
 * nudge to open the app before the stored reminders run out.
 */
public class ReminderAlarmReceiver extends BroadcastReceiver {

    /** The channel of the reminders, as the web app makes it (local-notify.ts ensureChannel); made here too if missing. */
    static final String CHANNEL = "reminders";
    /** The prayers' reminders with the app's own heavier tone and a long vibration ("জোরালো সতর্কতা"): a channel's sound is fixed once it is made. */
    static final String LOUD_CHANNEL = "reminders-loud";
    /** RecitationService's channel: its notification has "থামান". */
    private static final String RECITATION_CHANNEL = "recitation";
    /** The sound settings made in the app (RecitationPlugin.prefs): "loud" and RecitationService's "title". */
    static final String SOUND_PREFS = "tazkirah_sound";
    private static final long[] LONG_VIBRATION = {0, 1000, 400, 1000, 400, 1000};
    /** "<আসর> আদায় করেছি" on a prayer's notification: opens its page to mark it (ReminderOverlayPlugin). */
    private static final String ACTION_MARK = "app.tazkirah.action.MARK_PRAYED";
    private static final int DEEP_GREEN = 0xFF1D4F3E;
    private static final int TEST_ID = 7;
    private static final int NUDGE_ID = 4244;
    private static final String NUDGE_TAG = "nudge";
    /** Reminder notifications kept in the shade, the newest; with the recitation's and the nudge, well under Android's limit. */
    private static final int KEEP_SHOWN = 40;
    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
    private static final String[] MONTHS = {
        "জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর",
    };
    private static final String DIGITS = "০১২৩৪৫৬৭৮৯";

    @Override
    public void onReceive(Context context, Intent intent) {
        // first, another chance for the jamaat silence: a window whose own alarm was lost (the app stopped)
        // begins or ends now, before this reminder's sound
        try {
            QuietTimes.sync(context);
        } catch (RuntimeException e) {
            Log.w("Tazkirah", "quiet not checked", e);
        }
        int rc = intent.getIntExtra("rc", ReminderStore.RC_NEXT);
        long now = System.currentTimeMillis();
        // ids whose notification from 1.0.9 (LocalNotifications) may still come, just after ours
        List<Integer> later = new ArrayList<>();
        try {
            if (rc == ReminderStore.RC_TEST) test(context, intent.getStringExtra(ReminderActivity.EXTRA), now);
            else if (rc == ReminderStore.RC_RETRY) retry(context, intent.getStringExtra(ReminderActivity.EXTRA), now, later);
            else if (rc == ReminderStore.RC_NUDGE) nudge(context, now);
            else deliver(context, now, later);
        } catch (Exception e) {
            Log.w("Tazkirah", "reminder not delivered", e);
        } finally {
            // whatever happened to these, the ones after them must still come
            if (rc == ReminderStore.RC_NEXT) ReminderStore.armNext(context, now + 1000);
        }
        if (!later.isEmpty()) {
            PendingResult result = goAsync();
            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                NotificationManagerCompat manager = NotificationManagerCompat.from(context);
                for (int id : later) manager.cancel(id);
                result.finish();
            }, 1500);
        }
    }

    /** Every stored reminder now due: a notification each, and the newest, unless it is late, also over the screen and aloud. */
    private static void deliver(Context context, long now, List<Integer> later) {
        List<JSONObject> due = ReminderStore.due(context, now);
        List<Integer> ids = new ArrayList<>();
        try {
            for (int i = 0; i < due.size(); i++) {
                JSONObject r = due.get(i);
                ids.add(r.optInt("id"));
                boolean full = i == due.size() - 1 && now - r.optLong("at", now) <= ReminderStore.LATE_OK_MS;
                try {
                    present(context, r, full, now, later);
                } catch (Exception e) {
                    Log.w("Tazkirah", "reminder not shown", e);
                }
            }
        } finally {
            ReminderStore.markDelivered(context, ids, now);
            List<Long> times = new ArrayList<>();
            for (JSONObject r : due) times.add(r.optLong("at", now));
            ReminderStore.logDelivered(context, times, now);
        }
    }

    /**
     * Where a due reminder goes. Its notification, always. When {@code full}, per the user's
     * settings: with "display over other apps", over whatever is on screen while the phone is in use
     * (ReminderWindow, which nothing but its button removes), or over the lock screen, waking it,
     * when the phone is locked or asleep (ReminderActivity); without it, the notification is a
     * full-screen one, which Android shows as that same lock-screen view. Then its audio. A call is
     * never covered: the notification comes, the rest once the call is over.
     */
    static void present(Context context, JSONObject r, boolean full, long now, List<Integer> later) throws JSONException {
        boolean legacy = isLegacy(r);
        if (!full || !(r.optBoolean("screen", true) || hasAudio(context, r))) {
            if (!legacy) post(context, r, false, now);
            return;
        }
        if (inCall(context)) {
            String tag = legacy ? null : post(context, r, false, now);
            if (tag != null) r.put("tag", tag);
            if (!r.has("heldAt")) r.put("heldAt", now);
            ReminderStore.armRetry(context, r.toString());
            return;
        }
        show(context, r, now, later);
    }

    /**
     * The full-screen view (or, with full-screen off, the notification), then the audio, but only
     * while something on screen can stop it: the view itself, or a notification whose "থামান" shows.
     */
    private static void show(Context context, JSONObject r, long now, List<Integer> later) throws JSONException {
        boolean legacy = isLegacy(r);
        if (AlarmService.isRinging()) {
            // a Fajr or sehri alarm is ringing: the notification now, the screen and audio once it is answered (WakeAlarm)
            if (!legacy && !r.has("tag")) {
                String tag = post(context, r, false, now);
                if (tag != null) r.put("tag", tag);
            }
            WakeAlarm.hold(context, r.toString());
            return;
        }
        ReminderStore.cancelRetry(context); // the newest takes the screen: one waiting for a call doesn't come back over it
        int id = r.optInt("id");
        boolean visible;
        if (r.optBoolean("screen", true)) {
            if (!Settings.canDrawOverlays(context)) {
                visible = post(context, r, true, now) != null;
                if (legacy) {
                    // 1.0.9's own notification for it, before ours or just after
                    NotificationManagerCompat.from(context).cancel(id);
                    later.add(id);
                }
            } else {
                if (!legacy && !r.has("tag")) {
                    // the screen keeps its notification's tag: back after a call, it isn't posted twice
                    String tag = post(context, r, false, now);
                    if (tag != null) r.put("tag", tag);
                }
                String json = r.toString();
                if (!ReminderActivity.isVisible() && inUse(context)) {
                    visible = ReminderWindow.show(context, json, ReminderView.READ_SECONDS);
                } else {
                    // its window, if one is up, goes once the screen has actually started (ReminderActivity.bind)
                    ReminderActivity.show(context, json, true);
                    visible = true;
                }
            }
        } else {
            boolean posted = r.has("tag") || (legacy ? notificationsOn(context) : post(context, r, false, now) != null);
            visible = posted && recitationStoppable(context);
        }
        if (!visible) return;
        // its ayahs recited and its Bengali read, if the user turned that on (and the phone isn't silenced)
        playAudio(context, r.toString());
    }

    /** A reminder's audio as it takes the screen (RecitationService), noted as heard: back after a call, it comes without it. */
    static void playAudio(Context context, String json) {
        RecitationService.play(context, json);
        try {
            JSONObject r = new JSONObject(json);
            if (hasAudio(context, r)) ReminderStore.heard(context, r.optInt("id"), r.optLong("at"));
        } catch (JSONException ignored) {
            // nothing played
        }
    }

    /** A reminder held back while an alarm rang (WakeAlarm), now that it has been answered: as a due reminder comes. */
    static void showHeld(Context context, String json) {
        try {
            present(context, new JSONObject(json), true, System.currentTimeMillis(), new ArrayList<>());
        } catch (JSONException | RuntimeException e) {
            Log.w("Tazkirah", "held reminder not shown", e);
        }
    }

    /** A reminder that waited for a call to end: over the screen now, unless the call goes on or it has waited too long. */
    private static void retry(Context context, String json, long now, List<Integer> later) throws JSONException {
        if (json == null) return;
        JSONObject r = new JSONObject(json);
        // from when it was held back, not from its own time: it may have waited on the lock screen first
        long since = Math.max(r.optLong("at", now), r.optLong("heldAt", 0));
        long wait = r.optBoolean("shown") ? ReminderStore.SHOWN_WAIT_MS : ReminderStore.CALL_WAIT_MS;
        if (now - since >= wait) return;
        if (inCall(context)) {
            ReminderStore.armRetry(context, json);
            return;
        }
        // its audio already played (or was stopped): it comes back without it
        if (ReminderStore.wasHeard(context, r.optInt("id"), r.optLong("at"))) {
            r.remove("audio");
            r.remove("speak");
            r.put("heard", true); // nor its title said again (RecitationService.titleOf)
        }
        show(context, r, now, later);
    }

    /** The test reminder, delivered as a stored one is; it takes the place of an earlier test's notification. */
    private static void test(Context context, String json, long now) throws JSONException {
        if (json == null) return;
        NotificationManager system = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (system != null) {
            for (StatusBarNotification shown : system.getActiveNotifications()) {
                if (shown.getId() == TEST_ID && shown.getTag() != null) system.cancel(shown.getTag(), TEST_ID);
            }
        }
        present(context, new JSONObject(json), true, now, new ArrayList<>());
    }

    /** The nudge's alarm: its notification if the stored reminders still run out soon; if they were extended meanwhile, the alarm again. */
    private static void nudge(Context context, long now) {
        long until = ReminderStore.until(context);
        if (until <= 0) return;
        if (ReminderStore.nudgeTime(until) > now + 60_000L) {
            ReminderStore.armNudge(context);
            return;
        }
        if (!notificationsOn(context)) return;
        ensureChannel(context);
        String body = bengaliDate(until - 1) + "-এর পরে আর কোনো রিমাইন্ডার সাজানো নেই। অ্যাপটি খুললেই আবার সাজানো হবে।";
        // opening the app (a cold start or a return to it) arranges the reminders again
        Intent launch = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Notification notification = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_tazkirah)
            .setColor(DEEP_GREEN)
            .setContentTitle("রিমাইন্ডার চালু রাখতে তাযকিরাহ একবার খুলুন")
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(context, 0, launch, FLAGS))
            .build();
        try {
            NotificationManagerCompat.from(context).notify(NUDGE_TAG, NUDGE_ID, notification);
        } catch (SecurityException ignored) {
            // notifications turned off just now
        }
    }

    /* ─────────────── notifications ─────────────── */

    /**
     * Posts a reminder's notification under a tag new for every post, so Android always takes it as
     * a new notification (a full-screen one then really opens its screen), and removes an earlier post
     * of the same reminder (its "tag": made before a call). {@code fullScreen}: it opens the
     * full-screen view when the phone is locked or its screen off, and pops up while it is in use
     * (a tap opens the view); a plain one opens the reminder's page in the app. Returns the tag;
     * null when the phone shows no notifications of this app.
     */
    static String post(Context context, JSONObject r, boolean fullScreen, long now) {
        if (!notificationsOn(context)) return null;
        ensureChannel(context);
        long at = r.optLong("at", now);
        int id = r.optInt("id", (int) (at / 60_000L));
        String tag = "r:" + at + ":" + now;
        String earlier = r.optString("tag");
        // 1.0.9's reminders had no notification text of their own: the same words its notification had
        String large = r.has("largeBody") ? r.optString("largeBody") : "“" + r.optString("text") + "” — " + r.optString("citation");
        boolean loud = loudFor(context, r);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, loud ? LOUD_CHANNEL : CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_tazkirah)
            .setColor(DEEP_GREEN)
            .setContentTitle(r.optString("title"))
            .setContentText(r.has("body") ? r.optString("body") : large)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(large).setSummaryText(r.has("summary") ? r.optString("summary") : r.optString("deed")))
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setWhen(at)
            .setShowWhen(true)
            .setAutoCancel(true);
        if (loud && Build.VERSION.SDK_INT < 26) {
            // before Android 8 the notification carries its sound itself; from 8 the channel's
            builder.setSound(toneUri(context)).setVibrate(LONG_VIBRATION).setDefaults(NotificationCompat.DEFAULT_LIGHTS);
        } else {
            // sound, vibration and light before Android 8; from 8 the channel's
            builder.setDefaults(NotificationCompat.DEFAULT_ALL);
        }
        String markUrl = ReminderView.markUrl(r);
        if (markUrl != null) {
            // "<আসর> আদায় করেছি": the app opens the reminder's page, which marks the prayer; this notification goes
            Intent mark = new Intent(context, MainActivity.class)
                .setAction(ACTION_MARK)
                .putExtra(ReminderOverlayPlugin.EXTRA_URL, markUrl)
                .putExtra(ReminderOverlayPlugin.EXTRA_CLEAR_TAG, tag)
                .putExtra(ReminderOverlayPlugin.EXTRA_CLEAR_ID, id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            builder.addAction(0, ReminderView.prayedLabel(r), PendingIntent.getActivity(context, id, mark, FLAGS));
        }
        if (fullScreen) {
            // the screen it opens knows this notification's tag: brought back after a call, it replaces it
            String json = r.toString();
            try {
                json = new JSONObject(json).put("tag", tag).toString();
            } catch (JSONException ignored) {
                // as it was
            }
            PendingIntent open = PendingIntent.getActivity(context, id, ReminderActivity.intent(context, json), FLAGS);
            builder.setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setFullScreenIntent(open, true)
                .setContentIntent(open);
        } else {
            Intent app = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            String url = r.optString("url");
            if (!url.isEmpty()) app.putExtra(ReminderOverlayPlugin.EXTRA_URL, url);
            builder.setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setContentIntent(PendingIntent.getActivity(context, id, app, FLAGS));
        }
        makeRoom(context);
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        try {
            manager.notify(tag, id, builder.build());
        } catch (SecurityException e) {
            return null; // notifications turned off just now
        }
        if (!earlier.isEmpty() && !earlier.equals(tag)) manager.cancel(earlier, id);
        return tag;
    }

    /** Android shows an app about 50 notifications at most and drops new ones beyond that: the oldest reminders make room. */
    private static void makeRoom(Context context) {
        NotificationManager system = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (system == null) return;
        List<StatusBarNotification> reminders = new ArrayList<>();
        try {
            for (StatusBarNotification shown : system.getActiveNotifications()) {
                if (shown.getTag() != null && shown.getTag().startsWith("r:")) reminders.add(shown);
            }
        } catch (RuntimeException e) {
            return; // can't be asked just now
        }
        int over = reminders.size() - KEEP_SHOWN;
        if (over <= 0) return;
        Collections.sort(reminders, (a, b) -> Long.compare(a.getPostTime(), b.getPostTime()));
        for (int i = 0; i < over; i++) system.cancel(reminders.get(i).getTag(), reminders.get(i).getId());
    }

    /** Without "display over other apps" (or when the window can't be added): the full-screen notification. Whether it was posted. */
    static boolean notifyFullScreen(Context context, String json) {
        try {
            return post(context, new JSONObject(json), true, System.currentTimeMillis()) != null;
        } catch (JSONException | NullPointerException e) {
            return false;
        }
    }

    /** The app's notifications are on, and so is its reminder channel (or it isn't made yet). */
    static boolean notificationsOn(Context context) {
        return NotificationManagerCompat.from(context).areNotificationsEnabled() && !channelOff(context, CHANNEL);
    }

    /** The recitation's own notification, with "থামান", can show. */
    private static boolean recitationStoppable(Context context) {
        return NotificationManagerCompat.from(context).areNotificationsEnabled() && !channelOff(context, RECITATION_CHANNEL);
    }

    private static boolean channelOff(Context context, String id) {
        if (Build.VERSION.SDK_INT < 26) return false;
        NotificationManager system = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        NotificationChannel channel = system == null ? null : system.getNotificationChannel(id);
        return channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE;
    }

    /** Whether the user asked for the prayers' "জোরালো সতর্কতা" (RecitationPlugin.prefs). */
    static boolean loud(Context context) {
        return sound(context).getBoolean("loud", false);
    }

    static SharedPreferences sound(Context context) {
        return context.getSharedPreferences(SOUND_PREFS, Context.MODE_PRIVATE);
    }

    /** A prayer's reminder, with "জোরালো সতর্কতা" on and its channel not turned off in the phone's settings. */
    private static boolean loudFor(Context context, JSONObject r) {
        if (!loud(context) || !ReminderView.isPrayerReminder(r)) return false;
        ensureLoudChannel(context);
        return !channelOff(context, LOUD_CHANNEL);
    }

    /**
     * The tone by its name, not by R.raw's number: a channel keeps its sound for good, and a resource's number
     * can change from one build to the next (res/raw/keep.xml keeps the file should resources ever be shrunk).
     */
    private static Uri toneUri(Context context) {
        return Uri.parse(ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + context.getPackageName() + "/raw/alert_tone");
    }

    /** The prayers' loud channel: the app's own heavier tone (res/raw/alert_tone.wav) and a long vibration. */
    private static void ensureLoudChannel(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager system = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (system == null || system.getNotificationChannel(LOUD_CHANNEL) != null) return;
        NotificationChannel channel = new NotificationChannel(LOUD_CHANNEL, "নামাজের রিমাইন্ডার (জোরালো)", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("নামাজের রিমাইন্ডারে আলাদা, ভারী একটি শব্দ আর লম্বা কম্পন");
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.setSound(toneUri(context), new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build());
        channel.enableVibration(true);
        channel.setVibrationPattern(LONG_VIBRATION);
        channel.enableLights(true);
        channel.setLightColor(DEEP_GREEN);
        system.createNotificationChannel(channel);
    }

    /** The reminder channel, made as the web app makes it, in case it isn't there yet. */
    static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager system = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (system == null || system.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL, "আমলের রিমাইন্ডার", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("নামাজের ওয়াক্তে ও বেছে নেওয়া সময়ে কুরআন-হাদিসের উদ্ধৃতি");
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.enableVibration(true);
        channel.enableLights(true);
        channel.setLightColor(DEEP_GREEN);
        system.createNotificationChannel(channel);
    }

    /** Stored by 1.0.9, without its own notification text: LocalNotifications posts that one's notification. */
    private static boolean isLegacy(JSONObject r) {
        return !r.has("body");
    }

    /** Something to play: ayahs to recite, Bengali to read aloud, or a prayer's title to say (RecitationService.titleOf). */
    private static boolean hasAudio(Context context, JSONObject r) {
        JSONArray audio = r.optJSONArray("audio");
        return (audio != null && audio.length() > 0)
            || (r.optBoolean("speak") && !r.optString("text").trim().isEmpty())
            || RecitationService.titleOf(context, r) != null;
    }

    /** "১২ জানুয়ারি", in the phone's time zone. */
    private static String bengaliDate(long time) {
        Calendar day = new GregorianCalendar();
        day.setTimeInMillis(time);
        StringBuilder out = new StringBuilder();
        for (char c : Integer.toString(day.get(Calendar.DAY_OF_MONTH)).toCharArray()) out.append(DIGITS.charAt(c - '0'));
        return out.append(' ').append(MONTHS[day.get(Calendar.MONTH)]).toString();
    }

    /** The screen is on and unlocked. */
    static boolean inUse(Context context) {
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        KeyguardManager keyguard = (KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
        return power != null && power.isInteractive() && (keyguard == null || !keyguard.isKeyguardLocked());
    }

    /**
     * A phone or video call is ringing or under way (the audio mode is the signal available without
     * a phone permission; a call ringing on silent may not show in it).
     */
    static boolean inCall(Context context) {
        AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        return audio != null && audio.getMode() != AudioManager.MODE_NORMAL;
    }
}

package app.tazkirah;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.Settings;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import org.json.JSONObject;

/**
 * A Fajr or sehri alarm ringing (WakeAlarm): the app's own plain beep (res/raw/wake_beep.wav, no
 * melody) looped on the alarm stream, so it sounds with the phone on silent or vibrate as alarm clocks
 * do, from quiet to full over a minute, with vibration; and the alarm over the screen (ReminderView:
 * "উঠেছি", "১০ মিনিট পরে"), also as a full-screen notification with those two buttons. A foreground
 * service, so it rings on with the screen off. A call pauses it, and one going on as it starts holds back
 * its sound, vibration and screen (its notification shows) until the call is over; unanswered for RING_MS
 * it stops, as a snooze if one may still come. Main thread only.
 */
public class AlarmService extends Service {

    static final String EXTRA = "alarm";
    private static final String ACTION_RING = "app.tazkirah.action.RING_ALARM";
    static final String CHANNEL = "wake";
    private static final int NOTIFICATION_ID = 4251;
    private static final int SNOOZED_ID = 4253;
    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
    private static final int DEEP_GREEN = 0xFF1D4F3E;
    /** From quiet to full over this long. */
    private static final long RAMP_MS = 60_000L;
    private static final long RAMP_STEP_MS = 2_000L;
    private static final float FIRST_VOLUME = 0.1f;
    /** Unanswered this long, it stops: a snooze, if one may still come (WakeAlarm.answer). */
    private static final long RING_MS = 5 * 60_000L;
    /** While a call that was going on as it started lasts, it looks this often for the call's end. */
    private static final long CALL_POLL_MS = 2_500L;
    /** Its longest wake lock: a safety net, let go when it stops. */
    private static final long AWAKE_MS = RING_MS + 60_000L;
    private static final long[] VIBRATION = {0, 700, 700};
    private static final AudioAttributes ATTRIBUTES = new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ALARM)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build();

    private static AlarmService instance;
    /** The alarm ringing (its JSON), from when it is asked to ring until it is answered; null for none. */
    private static String ringing;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final AudioManager.OnAudioFocusChangeListener onFocus = this::focusChanged;
    private final Runnable timeout = () -> {
        String json = ringing;
        if (json != null) WakeAlarm.answer(this, json, true);
    };
    /**
     * A call going on (as it started, or still when the sound was given back): looked at until it is over,
     * then the audio focus asked for again (Android refuses it during a call) and the alarm rings on.
     */
    private final Runnable afterCall = new Runnable() {
        @Override
        public void run() {
            if (ringing == null) return;
            if (ReminderAlarmReceiver.inCall(AlarmService.this)) {
                main.postDelayed(this, CALL_POLL_MS);
                return;
            }
            requestFocus();
            ringOn();
        }
    };
    private final Runnable ramp = new Runnable() {
        @Override
        public void run() {
            if (player == null) return;
            float f = Math.min(1f, (SystemClock.elapsedRealtime() - startedAt) / (float) RAMP_MS);
            // slow at first: a light sleeper wakes to the quiet start, a deep one to the end
            float volume = FIRST_VOLUME + (1f - FIRST_VOLUME) * f * f;
            try {
                player.setVolume(volume, volume);
            } catch (RuntimeException ignored) {
                // released meanwhile
            }
            if (f < 1f) main.postDelayed(this, RAMP_STEP_MS);
        }
    };
    private MediaPlayer player;
    private Vibrator vibrator;
    /** The audio focus held: an AudioFocusRequest on Android 8+, the listener before; null for none. */
    private Object focus;
    private PowerManager.WakeLock awake;
    private long startedAt;
    /** startForeground has been called: only then may it stop itself. */
    private boolean foreground;

    /** Rings {@code json} (an alarm WakeAlarm made), in place of one ringing now. */
    static void ring(Context context, String json) {
        ringing = json;
        cancelSnoozed(context);
        try {
            ContextCompat.startForegroundService(context, new Intent(context, AlarmService.class).setAction(ACTION_RING).putExtra(EXTRA, json));
        } catch (RuntimeException e) {
            // Android didn't let it start from the background: the alarm's screen and notification, without the sound
            Log.w("Tazkirah", "alarm without sound", e);
            ringing = null;
            try {
                NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, notification(context, json));
            } catch (SecurityException ignored) {
                // notifications off
            }
            show(context, json);
        }
    }

    /** Whether an alarm is ringing now (a reminder that comes meanwhile waits for it). */
    static boolean isRinging() {
        return ringing != null;
    }

    /**
     * Whether a ringing alarm could be answered: its notification can show, with "উঠেছি" (the app's
     * notifications on, and its alarms' category not turned off), or its screen can ("display over other
     * apps"). Without either nothing could stop it, so it doesn't ring (WakeAlarm.ringDue).
     */
    static boolean canAnswer(Context context) {
        if (Settings.canDrawOverlays(context)) return true;
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT < 26) return true;
        NotificationManager system = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        NotificationChannel channel = system == null ? null : system.getNotificationChannel(CHANNEL);
        // not made yet: it is made, on, as the alarm rings
        return channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    static String ringingJson() {
        return ringing;
    }

    /** Stops the ringing, its sound, vibration and notification. */
    static void silence(Context context) {
        ringing = null;
        if (instance != null) instance.halt();
        NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID);
    }

    /** "অ্যালার্ম ৪:৫২-এ আবার বাজবে", with "বন্ধ করুন". */
    static void showSnoozed(Context context, long at) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return;
        ensureChannel(context);
        Notification notification = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_tazkirah)
            .setColor(DEEP_GREEN)
            .setContentTitle("অ্যালার্ম " + Bn.clock(at) + "-এ আবার বাজবে")
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setSilent(true)
            .setShowWhen(false)
            .addAction(0, "বন্ধ করুন", broadcast(context, WakeAlarmReceiver.ACTION_CANCEL, null, 3))
            .build();
        try {
            NotificationManagerCompat.from(context).notify(SNOOZED_ID, notification);
        } catch (SecurityException ignored) {
            // notifications off just now
        }
    }

    static void cancelSnoozed(Context context) {
        NotificationManagerCompat.from(context).cancel(SNOOZED_ID);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String json = intent == null ? null : intent.getStringExtra(EXTRA);
        // a service started this way must go to the foreground straight away, whatever comes next
        try {
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification(this, json != null ? json : ringing),
                Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK : 0);
            foreground = true;
        } catch (RuntimeException e) {
            // not allowed after all: its screen, without the sound
            Log.w("Tazkirah", "alarm without sound", e);
            if (json != null && json.equals(ringing)) show(this, json);
            ringing = null;
            stopSelf();
            return START_NOT_STICKY;
        }
        instance = this;
        if (json == null || !json.equals(ringing)) {
            // answered before it came up, or a restart Android made: nothing to ring
            halt();
            return START_NOT_STICKY;
        }
        start(json);
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        if (instance == this) {
            // ended by Android rather than by an answer: nothing rings, and reminders no longer wait
            instance = null;
            ringing = null;
        }
        main.removeCallbacksAndMessages(null);
        stopSound();
        stopVibration();
        abandonFocus();
        letSleep();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void start(String json) {
        main.removeCallbacksAndMessages(null);
        stopSound();
        stopVibration();
        // the alarm is heard alone: a reminder's audio stops, and the reminder on screen comes back after
        RecitationService.stop(this);
        WakeAlarm.holdShown(this);
        startedAt = SystemClock.elapsedRealtime();
        keepAwake();
        requestFocus();
        if (ReminderAlarmReceiver.inCall(this)) {
            // a call going on: its notification only (with its buttons), nothing over the call's screen; the rest after it
            main.postDelayed(afterCall, CALL_POLL_MS);
        } else {
            startSound();
            vibrate();
            show(this, json);
        }
        main.postDelayed(timeout, RING_MS);
    }

    /** Ends the ringing, from an answer (silence) or before it began. */
    private void halt() {
        main.removeCallbacksAndMessages(null);
        stopSound();
        stopVibration();
        abandonFocus();
        letSleep();
        if (instance == this) instance = null;
        if (foreground) ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    /**
     * The alarm over the screen, as reminders show (ReminderAlarmReceiver.show): with "display over
     * other apps", in a window of its own while the phone is in use, else over the lock screen, waking
     * it. Without that permission, the full-screen notification shows it (as alarm clocks do). Never over
     * a call: its notification is there meanwhile.
     */
    private static void show(Context context, String json) {
        if (!Settings.canDrawOverlays(context) || ReminderAlarmReceiver.inCall(context)) return;
        try {
            if (!ReminderActivity.isVisible() && ReminderAlarmReceiver.inUse(context) && ReminderWindow.show(context, json, 0)) return;
            ReminderActivity.show(context, json, true);
        } catch (RuntimeException e) {
            Log.w("Tazkirah", "alarm not shown", e);
        }
    }

    /* ─────────────── sound ─────────────── */

    private void startSound() {
        try {
            AudioManager audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            int session = audio == null ? AudioManager.AUDIO_SESSION_ID_GENERATE : audio.generateAudioSessionId();
            MediaPlayer p = MediaPlayer.create(this, R.raw.wake_beep, ATTRIBUTES, session);
            if (p == null) return;
            p.setLooping(true);
            p.setVolume(FIRST_VOLUME, FIRST_VOLUME);
            p.start();
            player = p;
            main.post(ramp);
        } catch (RuntimeException e) {
            Log.w("Tazkirah", "alarm sound", e);
            stopSound();
        }
    }

    private void stopSound() {
        main.removeCallbacks(ramp);
        if (player == null) return;
        try {
            player.stop();
        } catch (RuntimeException ignored) {
            // not started
        }
        player.release();
        player = null;
    }

    @SuppressWarnings("deprecation")
    private void vibrate() {
        Vibrator v;
        if (Build.VERSION.SDK_INT >= 31) {
            VibratorManager manager = (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            v = manager == null ? null : manager.getDefaultVibrator();
        } else {
            v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        }
        if (v == null || !v.hasVibrator()) return;
        vibrator = v;
        try {
            if (Build.VERSION.SDK_INT >= 33) {
                v.vibrate(VibrationEffect.createWaveform(VIBRATION, 0), VibrationAttributes.createForUsage(VibrationAttributes.USAGE_ALARM));
            } else if (Build.VERSION.SDK_INT >= 26) {
                v.vibrate(VibrationEffect.createWaveform(VIBRATION, 0), ATTRIBUTES);
            } else {
                v.vibrate(VIBRATION, 0, ATTRIBUTES);
            }
        } catch (RuntimeException ignored) {
            // no vibration: the sound and the screen
        }
    }

    private void stopVibration() {
        if (vibrator == null) return;
        try {
            vibrator.cancel();
        } catch (RuntimeException ignored) {
            // gone
        }
        vibrator = null;
    }

    /** A call (or another app's alarm) takes the sound for a while: quiet until it gives it back. */
    private void focusChanged(int change) {
        if (focus == null || ringing == null) return;
        if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            if (player != null) {
                try {
                    player.pause();
                } catch (RuntimeException ignored) {
                    // not playing
                }
            }
            stopVibration();
        } else if (change == AudioManager.AUDIOFOCUS_GAIN) {
            if (ReminderAlarmReceiver.inCall(this)) {
                // the call isn't quite over yet: as soon as it is
                main.removeCallbacks(afterCall);
                main.postDelayed(afterCall, CALL_POLL_MS);
                return;
            }
            ringOn();
        }
    }

    /**
     * Rings on after a call: its sound (resumed, or started from quiet), its vibration, and its screen, which
     * a call that came while it rang took away (ReminderWindow, ReminderActivity) or one going on kept off.
     */
    private void ringOn() {
        String json = ringing;
        if (json == null) return;
        if (player != null) {
            try {
                player.start();
            } catch (RuntimeException ignored) {
                // released
            }
        } else {
            startedAt = SystemClock.elapsedRealtime();
            startSound();
        }
        if (vibrator == null) vibrate();
        if (!WakeAlarm.isAlarm(ReminderWindow.shownJson()) && !WakeAlarm.isAlarm(ReminderActivity.shownJson())) show(this, json);
    }

    /** Music and the like pause while it rings (and carry on after). */
    @SuppressWarnings("deprecation")
    private void requestFocus() {
        AudioManager audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (audio == null) return;
        abandonFocus();
        if (Build.VERSION.SDK_INT >= 26) {
            AudioFocusRequest request = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(ATTRIBUTES)
                .setOnAudioFocusChangeListener(onFocus, main)
                .build();
            focus = request;
            audio.requestAudioFocus(request);
        } else {
            focus = onFocus;
            audio.requestAudioFocus(onFocus, AudioManager.STREAM_ALARM, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT);
        }
    }

    @SuppressWarnings("deprecation")
    private void abandonFocus() {
        if (focus == null) return;
        AudioManager audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (audio != null) {
            if (Build.VERSION.SDK_INT >= 26) audio.abandonAudioFocusRequest((AudioFocusRequest) focus);
            else audio.abandonAudioFocus(onFocus);
        }
        focus = null;
    }

    private void keepAwake() {
        try {
            if (awake == null) {
                PowerManager power = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (power == null) return;
                awake = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tazkirah:alarm");
                awake.setReferenceCounted(false);
            }
            awake.acquire(AWAKE_MS);
        } catch (RuntimeException ignored) {
            // it rings all the same
        }
    }

    private void letSleep() {
        try {
            if (awake != null && awake.isHeld()) awake.release();
        } catch (RuntimeException ignored) {
            // already released
        }
    }

    /* ─────────────── notification ─────────────── */

    /** The ringing alarm's notification: full screen (the alarm's screen), with "উঠেছি" and, while one may come, "১০ মিনিট পরে". */
    private static Notification notification(Context context, String json) {
        ensureChannel(context);
        JSONObject alarm = WakeAlarm.parse(json);
        if (alarm == null) alarm = new JSONObject();
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_tazkirah)
            .setColor(DEEP_GREEN)
            .setContentTitle(alarm.optString("title", "অ্যালার্ম"))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false);
        String line = alarm.optString("line");
        if (!line.isEmpty()) builder.setContentText(line);
        if (json != null) {
            PendingIntent screen = PendingIntent.getActivity(context, NOTIFICATION_ID, ReminderActivity.intent(context, json), FLAGS);
            builder.setFullScreenIntent(screen, true)
                .setContentIntent(screen)
                .addAction(0, "উঠেছি", broadcast(context, WakeAlarmReceiver.ACTION_WOKE, json, 1));
            if (WakeAlarm.canSnooze(alarm, System.currentTimeMillis())) {
                builder.addAction(0, Bn.number(alarm.optInt("snoozeMin", 10)) + " মিনিট পরে", broadcast(context, WakeAlarmReceiver.ACTION_SNOOZE, json, 2));
            }
        }
        return builder.build();
    }

    private static PendingIntent broadcast(Context context, String action, String json, int requestCode) {
        Intent intent = new Intent(context, WakeAlarmReceiver.class).setAction(action);
        if (json != null) intent.putExtra(EXTRA, json);
        return PendingIntent.getBroadcast(context, NOTIFICATION_ID + requestCode * 10, intent, FLAGS);
    }

    /** The alarms' channel: no sound of its own (the service plays the alarm's), shown over the lock screen. */
    private static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager system = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (system == null || system.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL, "ফজর ও সাহরির অ্যালার্ম", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("অ্যালার্ম বাজার সময় পুরো স্ক্রিনে, “উঠেছি” ও “১০ মিনিট পরে”-সহ");
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        system.createNotificationChannel(channel);
    }
}

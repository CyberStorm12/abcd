package app.tazkirah;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * A reminder's audio as it comes, each part only if the user turned it on in the app: for a prayer's
 * reminder, its title said in Bengali first ("আসরের সময় হয়েছে।", the app's own words; or only that,
 * see titleOf); the recitation of its ayahs (Mishary Rashid al-Afasy, from the servers in
 * src/lib/recitation.ts); then its Bengali text read aloud — an ayah's translation or a hadith
 * (BengaliVoice). A foreground
 * service holding a wake lock, so it plays to the end with the screen off or with the reminder shown
 * only as a notification; its notification has "থামান", and "বুঝেছি" on the full-screen reminder
 * stops it too. It stays silent when the phone is on silent, vibrate or Do Not Disturb, and during a
 * call; it stops if any of that comes while it plays, or when headphones are taken out. Another app's
 * short sound (navigation, a notification) makes it quieter for a moment. Main thread only.
 */
public class RecitationService extends Service {

    private static final String ACTION_STOP = "app.tazkirah.action.STOP_RECITATION";
    /** The spoken title's setting, in ReminderAlarmReceiver.SOUND_PREFS: "off", "first" or "only". */
    static final String KEY_TITLE = "title";
    private static final String CHANNEL = "recitation";
    private static final int NOTIFICATION_ID = 4250;
    /** Lets the reminder's own notification sound finish first. */
    private static final long START_DELAY_MS = 1_200L;
    /** The longest a reminder's audio keeps the phone awake: a safety net, it lets go as soon as the audio ends. */
    private static final long AWAKE_MS = 10 * 60_000L;
    /** The recitation's level while another app's short sound plays over it. */
    private static final float DUCKED = 0.2f;
    private static final AudioAttributes ATTRIBUTES = new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build();

    private static RecitationService instance;
    /** The reminder that should be recited now (its JSON), or null for silence. */
    private static String wanted;
    /** The id of the reminder being recited, 0 for none (the full-screen view shows "থামান" for it). */
    private static int reciting;
    private static final List<Runnable> watchers = new ArrayList<>();
    /** Keeps the CPU running from the reminder's alarm to the end of its audio (screen off, Doze). */
    private static PowerManager.WakeLock awake;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final AudioManager.OnAudioFocusChangeListener onFocus = this::focusChanged;
    /** The phone silenced, or headphones taken out (the sound would go to the loudspeaker): stop. */
    private final BroadcastReceiver interruptions = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction()) || !soundAllowed(context)) stop(context);
        }
    };
    private AyahPlayer player;
    private BengaliVoice voice;
    /** startForeground has been called: only then may it stop itself (Android crashes the app otherwise). */
    private boolean foreground;
    private String current;
    private Runnable starting;
    /** The audio focus held: an AudioFocusRequest on Android 8+, the listener before; null for none. */
    private Object focus;

    /**
     * Plays {@code json}'s audio, replacing any, if it has some and sound is welcome now. Otherwise
     * it stops any audio: a newer reminder, without any, has come.
     */
    static void play(Context context, String json) {
        if (!hasAudio(context, json)) {
            stop(context);
            return;
        }
        wanted = json;
        // from the alarm on: the CPU may otherwise sleep before the service has even started
        keepAwake(context);
        if (instance != null) {
            instance.sync();
            return;
        }
        try {
            ContextCompat.startForegroundService(context, new Intent(context, RecitationService.class));
        } catch (RuntimeException e) {
            // Android didn't allow it from the background just now: this reminder stays silent
            wanted = null;
            letSleep();
        }
    }

    static void stop(Context context) {
        wanted = null;
        if (instance != null) instance.sync();
    }

    /** Whether {@code json} brings audio that may play now: its title said, its ayahs or its Bengali reading, with sound allowed. */
    static boolean hasAudio(Context context, String json) {
        return (titleOf(context, parse(json)) != null || !ayahsOf(json).isEmpty() || speechOf(json) != null) && soundAllowed(context);
    }

    /**
     * What to say before the rest: a prayer reminder's own title ("আসরের সময় হয়েছে।") when the user
     * turned that on in the app (RecitationPlugin.prefs "title": "first", or "only" for that alone), not
     * once it has been heard (back after a call or an alarm), nor for a sample of another deed. null: nothing.
     */
    static String titleOf(Context context, JSONObject r) {
        if (r == null || r.optBoolean("alarm") || r.optBoolean("heard") || !ReminderView.isPrayerReminder(r)) return null;
        if ("off".equals(ReminderAlarmReceiver.sound(context).getString(KEY_TITLE, "off"))) return null;
        String title = r.optString("title").trim();
        if (title.isEmpty()) return null;
        char last = title.charAt(title.length() - 1);
        return last == '।' || last == '?' || last == '!' ? title : title + "।";
    }

    /** The user wants a prayer reminder's title alone, without its recitation or reading. */
    static boolean titleOnly(Context context) {
        return "only".equals(ReminderAlarmReceiver.sound(context).getString(KEY_TITLE, "off"));
    }

    /** Whether the reminder with this id is being recited. */
    static boolean isReciting(int id) {
        return id != 0 && reciting == id;
    }

    /** Called (main thread) whenever a recitation starts or stops. */
    static void watch(Runnable watcher) {
        watchers.add(watcher);
    }

    static void unwatch(Runnable watcher) {
        watchers.remove(watcher);
    }

    /** Not on silent, vibrate or Do Not Disturb, and not in a call. */
    static boolean soundAllowed(Context context) {
        AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        if (audio == null || audio.getRingerMode() != AudioManager.RINGER_MODE_NORMAL) return false;
        if (audio.getMode() != AudioManager.MODE_NORMAL) return false;
        NotificationManager notifications = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (notifications != null) {
            int filter = notifications.getCurrentInterruptionFilter();
            if (filter != NotificationManager.INTERRUPTION_FILTER_ALL && filter != NotificationManager.INTERRUPTION_FILTER_UNKNOWN) return false;
        }
        return true;
    }

    /** The Bengali text to read aloud (the words on screen), if that is on. */
    static String speechOf(String json) {
        JSONObject r = parse(json);
        String text = r.optString("text").trim();
        return r.optBoolean("speak") && !text.isEmpty() ? text : null;
    }

    /** The reminder's ayahs, each as the same file on several servers. */
    static List<List<String>> ayahsOf(String json) {
        List<List<String>> ayahs = new ArrayList<>();
        if (json == null) return ayahs;
        try {
            JSONArray audio = new JSONObject(json).optJSONArray("audio");
            if (audio == null) return ayahs;
            for (int i = 0; i < audio.length(); i++) {
                JSONArray servers = audio.getJSONArray(i);
                List<String> urls = new ArrayList<>();
                for (int j = 0; j < servers.length(); j++) urls.add(servers.getString(j));
                if (!urls.isEmpty()) ayahs.add(urls);
            }
        } catch (JSONException e) {
            ayahs.clear();
        }
        return ayahs;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        player = new AyahPlayer(this, ATTRIBUTES);
        voice = new BengaliVoice(this, ATTRIBUTES);
        // nothing moves audio focus for these: they have to be listened for (Do Not Disturb's goes
        // only to receivers registered like this). Only the system sends them, so being reachable
        // from outside the app exposes nothing.
        IntentFilter filter = new IntentFilter(AudioManager.RINGER_MODE_CHANGED_ACTION);
        filter.addAction(NotificationManager.ACTION_INTERRUPTION_FILTER_CHANGED);
        filter.addAction(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        ContextCompat.registerReceiver(this, interruptions, filter, ContextCompat.RECEIVER_EXPORTED);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) wanted = null;
        // a service started this way must go to the foreground straight away, whatever comes next
        try {
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification(wanted),
                Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK : 0);
            foreground = true;
        } catch (RuntimeException e) {
            // not allowed after all: silent this time
            wanted = null;
            if (instance == this) instance = null;
            stopSelf();
            letSleep();
            return START_NOT_STICKY;
        }
        // Android keeps one of this service: a start reaching it after a stop that came before the
        // foreground (halt) makes it the one that plays again, so a later stop reaches it
        instance = this;
        sync();
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        if (instance == this) {
            // ended by Android rather than by halt(): nothing will play what was wanted
            instance = null;
            wanted = null;
        }
        main.removeCallbacksAndMessages(null);
        try {
            unregisterReceiver(interruptions);
        } catch (IllegalArgumentException ignored) {
            // not registered
        }
        player.stop();
        voice.shutdown();
        abandonFocus();
        // a newer reminder may already be starting a new service: leave its state alone
        if (instance == null) {
            setReciting(0);
            if (wanted == null) letSleep();
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    /** Brings playback in line with {@link #wanted}. */
    private void sync() {
        String json = wanted;
        if (json == null) {
            halt();
            return;
        }
        if (json.equals(current)) return;
        current = json;
        if (starting != null) main.removeCallbacks(starting);
        player.stop();
        voice.stop();
        setReciting(0);
        NotificationManager notifications = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        try {
            if (notifications != null) notifications.notify(NOTIFICATION_ID, notification(json));
        } catch (SecurityException ignored) {
            // notifications off: it still plays
        }
        if (!requestFocus()) {
            wanted = null;
            halt();
            return;
        }
        keepAwake(this);
        duck(false);
        int id = idOf(json);
        String title = titleOf(this, parse(json));
        // "শুধু নামটুকু": a prayer's title, and nothing after it
        boolean only = title != null && titleOnly(this);
        String text = only ? null : speechOf(json);
        // finds the phone's Bengali voice meanwhile, so the reading follows without a wait
        if (text != null || title != null) voice.prepare();
        Runnable done = () -> {
            if (!json.equals(current)) return; // replaced meanwhile
            if (json.equals(wanted)) wanted = null;
            current = null;
            sync();
        };
        // then the Bengali, if that is on (whether or not the recitation could be played)
        Runnable bengali = () -> {
            if (!json.equals(current)) return;
            if (text == null) {
                done.run();
                return;
            }
            keepAwake(this); // the wake lock's time counts again from here, after a long recitation
            voice.speak(text, new BengaliVoice.Listener() {
                @Override
                public void onStart() {
                    // only now: with no Bengali voice on the phone, "অডিও থামান" never shows
                    if (json.equals(current)) setReciting(id);
                }

                @Override
                public void onDone(boolean spoken) {
                    done.run();
                }
            });
        };
        List<List<String>> ayahs = only ? new ArrayList<>() : ayahsOf(json);
        Runnable recite = ayahs.isEmpty() ? bengali : () -> {
            if (!json.equals(current)) return;
            player.play(ayahs, new AyahPlayer.Listener() {
                @Override
                public void onPlaying() {
                    setReciting(id);
                }

                @Override
                public void onEnded() {
                    bengali.run();
                }

                @Override
                public void onError() {
                    bengali.run();
                }
            });
        };
        // first the prayer's title, if that is on (whether or not the phone could say it)
        starting = title == null ? recite : () -> voice.speak(title, new BengaliVoice.Listener() {
            @Override
            public void onStart() {
                if (json.equals(current)) setReciting(id);
            }

            @Override
            public void onDone(boolean spoken) {
                if (json.equals(current)) recite.run();
            }
        });
        main.postDelayed(starting, START_DELAY_MS);
    }

    private void halt() {
        // from here on a new recitation starts a new service rather than this one, which is stopping
        if (instance == this) instance = null;
        if (starting != null) main.removeCallbacks(starting);
        starting = null;
        player.stop();
        voice.stop();
        abandonFocus();
        current = null;
        setReciting(0);
        letSleep();
        // asked to stop before it reached the foreground: onStartCommand, still to come, will stop it
        if (!foreground) return;
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    /**
     * Other sound pauses while the reminder plays (and carries on after); losing it to a call or
     * another player stops it. Android lowers no speech by itself, so the service is told when
     * another app's short sound comes, and lowers or pauses its own.
     */
    private boolean requestFocus() {
        AudioManager audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (audio == null) return true;
        abandonFocus();
        if (Build.VERSION.SDK_INT >= 26) {
            AudioFocusRequest request = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(ATTRIBUTES)
                .setWillPauseWhenDucked(true)
                .setOnAudioFocusChangeListener(onFocus, main)
                .build();
            focus = request;
            return audio.requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        }
        focus = onFocus;
        return requestFocusBefore26(audio) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    @SuppressWarnings("deprecation")
    private int requestFocusBefore26(AudioManager audio) {
        return audio.requestAudioFocus(onFocus, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT);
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

    private void focusChanged(int change) {
        if (focus == null) return; // given up already
        switch (change) {
            case AudioManager.AUDIOFOCUS_LOSS:
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT:
                wanted = null;
                sync();
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
                duck(true);
                break;
            case AudioManager.AUDIOFOCUS_GAIN:
                duck(false);
                break;
            default:
                break;
        }
    }

    /** Another app's short sound over this one (navigation, a notification): quieter recitation, the reading waits. */
    private void duck(boolean on) {
        player.setVolume(on ? DUCKED : 1f);
        voice.duck(on);
    }

    private static void keepAwake(Context context) {
        try {
            if (awake == null) {
                PowerManager power = (PowerManager) context.getApplicationContext().getSystemService(Context.POWER_SERVICE);
                if (power == null) return;
                awake = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tazkirah:recitation");
                awake.setReferenceCounted(false);
            }
            awake.acquire(AWAKE_MS);
        } catch (RuntimeException ignored) {
            // no wake lock: it plays all the same
        }
    }

    private static void letSleep() {
        try {
            if (awake != null && awake.isHeld()) awake.release();
        } catch (RuntimeException ignored) {
            // already released
        }
    }

    private Notification notification(String json) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null && manager.getNotificationChannel(CHANNEL) == null) {
                NotificationChannel channel = new NotificationChannel(CHANNEL, "রিমাইন্ডারের তিলাওয়াত", NotificationManager.IMPORTANCE_LOW);
                channel.setSound(null, null);
                manager.createNotificationChannel(channel);
            }
        }
        JSONObject r = parse(json);
        boolean titleAlone = titleOf(this, r) != null && titleOnly(this);
        String what = titleAlone || (!r.has("audio") && !r.optBoolean("speak"))
            ? "বাংলায় বলা হচ্ছে"
            : (r.has("audio") ? "তিলাওয়াত · " : "বাংলায় পড়া হচ্ছে · ") + r.optString("citation");
        PendingIntent stop = PendingIntent.getService(this, 1,
            new Intent(this, RecitationService.class).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_tazkirah)
            .setColor(0xFF1D4F3E)
            .setContentTitle(r.optString("title", "তিলাওয়াত"))
            .setContentText(what)
            .setSubText(r.optString("deed"))
            .setOngoing(true)
            .setSilent(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .addAction(0, "থামান", stop);
        String url = r.optString("url");
        if (!url.isEmpty()) {
            PendingIntent open = PendingIntent.getActivity(this, 2,
                new Intent(this, MainActivity.class)
                    .putExtra(ReminderOverlayPlugin.EXTRA_URL, url)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            builder.setContentIntent(open);
        }
        return builder.build();
    }

    private static JSONObject parse(String json) {
        try {
            return json == null ? new JSONObject() : new JSONObject(json);
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    private static int idOf(String json) {
        return parse(json).optInt("id");
    }

    private static void setReciting(int id) {
        if (reciting == id) return;
        reciting = id;
        for (Runnable watcher : new ArrayList<>(watchers)) watcher.run();
    }
}

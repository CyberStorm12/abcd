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
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * A reminder's audio as it comes, each part only if the user turned it on in the app: the
 * recitation of its ayahs (Mishary Rashid al-Afasy, from the servers in src/lib/recitation.ts), then
 * its Bengali text read aloud — an ayah's translation or a hadith (BengaliVoice). A foreground
 * service, so it plays to the end with the screen off or with the reminder shown only as a
 * notification; its notification has "থামান", and "বুঝেছি" on the full-screen reminder stops it too.
 * It stays silent when the phone is on silent, vibrate or Do Not Disturb, and during a call.
 * Main thread only.
 */
public class RecitationService extends Service {

    private static final String ACTION_STOP = "app.tazkirah.action.STOP_RECITATION";
    private static final String CHANNEL = "recitation";
    private static final int NOTIFICATION_ID = 4250;
    /** Lets the reminder's own notification sound finish first. */
    private static final long START_DELAY_MS = 1_200L;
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

    private final Handler main = new Handler(Looper.getMainLooper());
    private AyahPlayer player;
    private BengaliVoice voice;
    /** startForeground has been called: only then may it stop itself (Android crashes the app otherwise). */
    private boolean foreground;
    private String current;
    private Runnable starting;
    /** AudioFocusRequest (Android 8+). */
    private Object focus;

    /**
     * Plays {@code json}'s audio, replacing any, if it has some and sound is welcome now. Otherwise
     * it stops any audio: a newer reminder, without any, has come.
     */
    static void play(Context context, String json) {
        if ((ayahsOf(json).isEmpty() && speechOf(json) == null) || !soundAllowed(context)) {
            stop(context);
            return;
        }
        wanted = json;
        if (instance != null) {
            instance.sync();
            return;
        }
        try {
            ContextCompat.startForegroundService(context, new Intent(context, RecitationService.class));
        } catch (RuntimeException e) {
            // Android didn't allow it from the background just now: this reminder stays silent
            wanted = null;
        }
    }

    static void stop(Context context) {
        wanted = null;
        if (instance != null) instance.sync();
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
        player = new AyahPlayer(ATTRIBUTES);
        voice = new BengaliVoice(this, ATTRIBUTES);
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
            return START_NOT_STICKY;
        }
        sync();
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        if (instance == this) instance = null;
        main.removeCallbacksAndMessages(null);
        player.stop();
        voice.shutdown();
        abandonFocus();
        setReciting(0);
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
        int id = idOf(json);
        Runnable done = () -> {
            if (!json.equals(current)) return; // replaced meanwhile
            if (json.equals(wanted)) wanted = null;
            current = null;
            sync();
        };
        // then the Bengali, if that is on (whether or not the recitation could be played)
        Runnable bengali = () -> {
            if (!json.equals(current)) return;
            String text = speechOf(json);
            if (text == null) {
                done.run();
                return;
            }
            setReciting(id);
            voice.speak(text, spoken -> done.run());
        };
        List<List<String>> ayahs = ayahsOf(json);
        starting = ayahs.isEmpty() ? bengali : () -> player.play(ayahs, new AyahPlayer.Listener() {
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
        // asked to stop before it reached the foreground: onStartCommand, still to come, will stop it
        if (!foreground) return;
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    /** Other sound pauses while the ayahs are recited (and carries on after); losing it to a call or another player stops them. */
    private boolean requestFocus() {
        if (Build.VERSION.SDK_INT < 26) return true;
        AudioManager audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (audio == null) return true;
        abandonFocus();
        AudioFocusRequest request = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            .setAudioAttributes(ATTRIBUTES)
            .setOnAudioFocusChangeListener(change -> {
                if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                    wanted = null;
                    sync();
                }
            }, main)
            .build();
        focus = request;
        return audio.requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    private void abandonFocus() {
        if (Build.VERSION.SDK_INT < 26 || focus == null) return;
        AudioManager audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (audio != null) audio.abandonAudioFocusRequest((AudioFocusRequest) focus);
        focus = null;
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
        PendingIntent stop = PendingIntent.getService(this, 1,
            new Intent(this, RecitationService.class).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_tazkirah)
            .setColor(0xFF1D4F3E)
            .setContentTitle(r.optString("title", "তিলাওয়াত"))
            .setContentText((r.has("audio") ? "তিলাওয়াত · " : "বাংলায় পড়া হচ্ছে · ") + r.optString("citation"))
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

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
import android.graphics.drawable.Icon;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The app's audio with the screen off, as a foreground media service holding a wake lock. Three kinds,
 * one at a time, a reminder's first:
 *
 * A reminder's audio as it comes, each part only if the user turned it on in the app: for a prayer's
 * reminder, its title said in Bengali first ("আসরের সময় হয়েছে।", the app's own words; or only that,
 * see titleOf); the recitation of its ayahs (Mishary Rashid al-Afasy, from the servers in
 * src/lib/recitation.ts); then its Bengali text read aloud — an ayah's translation or a hadith
 * (BengaliVoice). Its notification has "থামান", and "বুঝেছি" on the full-screen reminder stops it too.
 * It stays silent when the phone is on silent, vibrate or Do Not Disturb, and during a call; it stops if
 * any of that comes while it plays, or when headphones are taken out.
 *
 * "শুনুন" in the app (say): a text the user asked to hear, in the phone's Bengali voice, with "থামান".
 * The user pressed play, so it plays on vibrate too; a call or another player stops it, as do headphones
 * taken out.
 *
 * The Quran reader's listening (listen, ListenQueue): ayah after ayah, each repeated as chosen, its
 * meaning read after it if chosen, on to the next surah if chosen; with a media notification (বিরতি/চালু,
 * আগেরটি, পরেরটি, থামান) and the phone's media controls. It plays on vibrate too; a call pauses it and it
 * goes on after; headphones taken out stop the sound (paused: the notification stays). A reminder's audio
 * holds it for a moment and it goes on after, unless another app takes the sound from it meanwhile: then it
 * waits, paused, for "চালু". Paused for 30 minutes (counted in real time, the phone's sleep included), it ends.
 *
 * Another app's short sound (navigation, a notification) makes any of them quieter for a moment.
 * Main thread only.
 */
public class RecitationService extends Service {

    /** What the app hears back: "শুনুন"'s state for its token, and the listening's. */
    interface Events {
        void speech(int token, String state);

        void listen(JSONObject state);
    }

    private static final String ACTION_STOP = "app.tazkirah.action.STOP_RECITATION";
    /** The listening's notification buttons; EXTRA_DO: "toggle", "prev", "next" or "stop". */
    private static final String ACTION_LISTEN = "app.tazkirah.action.LISTEN";
    private static final String EXTRA_DO = "do";
    /** The spoken title's setting, in ReminderAlarmReceiver.SOUND_PREFS: "off", "first" or "only". */
    static final String KEY_TITLE = "title";
    private static final String CHANNEL = "recitation";
    /** The reader's listening has its own channel ("কুরআন শোনা"), silent, for its media controls. */
    private static final String LISTEN_CHANNEL = "listening";
    private static final int NOTIFICATION_ID = 4250;
    /** Lets the reminder's own notification sound finish first. */
    private static final long START_DELAY_MS = 1_200L;
    /** The longest one piece of audio keeps the phone awake: a safety net, it lets go as soon as the audio ends. */
    private static final long AWAKE_MS = 10 * 60_000L;
    /** A listening paused this long ends (its notification goes). */
    private static final long PAUSED_MS = 30 * 60_000L;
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

    /** "শুনুন": what the user asked to hear. */
    private static final class Speech {
        final String text;
        final float rate;
        final int token;
        final String title;

        Speech(String text, float rate, int token, String title) {
            this.text = text;
            this.rate = rate;
            this.token = token;
            this.title = title;
        }
    }

    private static Speech speech;
    private static ListenQueue queue;
    /** The listening is paused: by the user or headphones taken out, or (forFocus) by a call or another app, until that ends. */
    private static boolean paused;
    private static boolean pausedForFocus;
    private static Events events;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final AudioManager.OnAudioFocusChangeListener onFocus = this::focusChanged;
    /**
     * The phone silenced (a reminder's audio stops), headphones taken out (the sound would go to the
     * loudspeaker), or the screen on again (a listening paused for long while the phone slept ends now).
     */
    private final BroadcastReceiver interruptions = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            String action = intent.getAction();
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(action)) unplugged();
            else if (Intent.ACTION_SCREEN_ON.equals(action)) checkPausedTooLong();
            else if (wanted != null && !soundAllowed(context)) stop(context);
        }
    };
    /** When the listening was paused, in elapsed real time (which counts the phone's sleep); 0: it isn't. */
    private long pausedAt;
    /** A timer, for while the phone is awake: its delay doesn't count deep sleep, so the screen coming on checks too. */
    private final Runnable pausedTooLong = this::checkPausedTooLong;
    private final ExecutorService loader = Executors.newSingleThreadExecutor();
    private AyahPlayer player;
    private BengaliVoice voice;
    /** startForeground has been called: only then may it stop itself (Android crashes the app otherwise). */
    private boolean foreground;
    /** The reminder being played (its JSON). */
    private String current;
    private Runnable starting;
    /** The audio focus held: an AudioFocusRequest on Android 8+, the listener before; null for none. */
    private Object focus;
    /** Whose the focus is: the reminder's (transient) or the user's (for as long as it plays). */
    private boolean userFocus;
    /** What of the user's is sounding now ("s:<token>", or the listening's step); null when nothing is. */
    private String userNow;
    /** The listening's recitation is held mid-ayah (paused), to go on from there. */
    private boolean heldMid;
    private MediaSession session;
    /** The surah and translation whose meanings are being read in ("2:zakaria"); null: none. */
    private String loadingMeanings;

    /* ─────────────── reminders ─────────────── */

    /**
     * Plays {@code json}'s audio, replacing any, if it has some and sound is welcome now. Otherwise
     * it stops any reminder audio: a newer reminder, without any, has come.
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

    /** Stops a reminder's audio (the user's listening, held for it, goes on). */
    static void stop(Context context) {
        wanted = null;
        if (instance != null) instance.sync();
    }

    /** Whether {@code json} brings audio that may play now: its title said, its ayahs or its Bengali reading, with sound allowed. */
    static boolean hasAudio(Context context, String json) {
        return (titleOf(context, parse(json)) != null || !ayahsOf(json).isEmpty() || speechOf(context, json) != null) && soundAllowed(context);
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

    /** The Bengali text to read aloud (the words on screen, as the voice reads them: SpeechRules), if that is on. */
    static String speechOf(Context context, String json) {
        JSONObject r = parse(json);
        String text = r.optString("text").trim();
        return r.optBoolean("speak") && !text.isEmpty() ? SpeechRules.forReminder(context, text) : null;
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

    /* ─────────────── what the user asked for in the app ─────────────── */

    /** The app's listener for "শুনুন" and the listening (RecitationPlugin). */
    static void setEvents(Events listener) {
        events = listener;
    }

    /** The app has closed: its listener goes (unless a newer one has taken its place). */
    static void clearEvents(Events listener) {
        if (events == listener) events = null;
    }

    /** "শুনুন": reads {@code text} in the phone's Bengali voice at {@code rate} (০.৮ or ১), replacing any listening. */
    static void say(Context context, String text, float rate, int token, String title) {
        Speech old = speech;
        speech = new Speech(text, rate, token, title);
        if (old != null && old.token != token) emitSpeech(old.token, "stopped");
        if (queue != null) {
            ListenQueue q = queue;
            queue = null;
            paused = false;
            pausedForFocus = false;
            emitListen(q.state("stopped"));
        }
        begin(context);
    }

    /** Stops "শুনুন" (token 0: whatever is being read). */
    static void stopSaying(Context context, int token) {
        Speech s = speech;
        if (s == null || (token != 0 && s.token != token)) return;
        speech = null;
        emitSpeech(s.token, "stopped");
        if (instance != null) instance.sync();
    }

    /** Starts listening to {@code q}, replacing any listening or "শুনুন". */
    static void listen(Context context, ListenQueue q) {
        Speech s = speech;
        speech = null;
        if (s != null) emitSpeech(s.token, "stopped");
        ListenQueue old = queue;
        queue = q;
        paused = false;
        pausedForFocus = false;
        if (old != null && old.token != q.token) emitListen(old.state("stopped"));
        if (instance != null) instance.userNow = null;
        begin(context);
    }

    /** The listening's buttons: "pause", "resume", "toggle", "next", "prev", "stop". */
    static void control(Context context, String what) {
        ListenQueue q = queue;
        if (q == null) return;
        if ("stop".equals(what)) {
            if (instance != null) instance.endQueue("stopped");
            else {
                queue = null;
                emitListen(q.state("stopped"));
            }
            return;
        }
        boolean restart = false;
        switch (what == null ? "" : what) {
            case "pause":
                paused = true;
                pausedForFocus = false;
                break;
            case "resume":
                paused = false;
                pausedForFocus = false;
                break;
            case "toggle":
                paused = !paused;
                pausedForFocus = false;
                break;
            case "next":
            case "prev":
                if (!q.skip("next".equals(what) ? 1 : -1)) {
                    if (instance != null) instance.endQueue("ended");
                    return;
                }
                paused = false;
                pausedForFocus = false;
                restart = true;
                break;
            default:
                return;
        }
        if (instance != null) {
            if (restart) {
                instance.userNow = null;
                instance.heldMid = false;
            }
            instance.sync();
        } else {
            begin(context);
        }
    }

    /** Changes how the listening goes on (repeat, after, meaning, rate), from the next step. */
    static void options(JSONObject o) {
        ListenQueue q = queue;
        if (q == null) return;
        q.options(o);
        if (instance != null) instance.showListen(q, paused ? "paused" : "playing");
    }

    /** The listening's state now, or null when there is none. */
    static JSONObject listenState() {
        ListenQueue q = queue;
        return q == null ? null : q.state(paused ? "paused" : "playing");
    }

    private static void begin(Context context) {
        if (instance != null) {
            instance.sync();
            return;
        }
        try {
            ContextCompat.startForegroundService(context, new Intent(context, RecitationService.class));
        } catch (RuntimeException e) {
            // not allowed just now (the app isn't in front): nothing plays
            Speech s = speech;
            ListenQueue q = queue;
            speech = null;
            queue = null;
            if (s != null) emitSpeech(s.token, "error");
            if (q != null) emitListen(q.state("error"));
        }
    }

    private static void emitSpeech(int token, String state) {
        Events e = events;
        if (e != null) e.speech(token, state);
    }

    private static void emitListen(JSONObject state) {
        Events e = events;
        if (e != null) e.listen(state);
    }

    /* ─────────────── the service ─────────────── */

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
        filter.addAction(Intent.ACTION_SCREEN_ON);
        ContextCompat.registerReceiver(this, interruptions, filter, ContextCompat.RECEIVER_EXPORTED);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        if (ACTION_STOP.equals(action)) {
            wanted = null;
            Speech s = speech;
            speech = null;
            if (s != null) emitSpeech(s.token, "stopped");
        }
        // a service started this way must go to the foreground straight away, whatever comes next
        try {
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notificationNow(),
                Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK : 0);
            foreground = true;
        } catch (RuntimeException e) {
            // not allowed after all: silent this time
            wanted = null;
            speech = null;
            queue = null;
            if (instance == this) instance = null;
            stopSelf();
            letSleep();
            return START_NOT_STICKY;
        }
        // Android keeps one of this service: a start reaching it after a stop that came before the
        // foreground (halt) makes it the one that plays again, so a later stop reaches it
        instance = this;
        if (ACTION_LISTEN.equals(action)) {
            control(this, intent.getStringExtra(EXTRA_DO));
            if (instance == this) sync();
        } else {
            sync();
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        if (instance == this) {
            // ended by Android rather than by halt(): nothing will play what was wanted
            instance = null;
            wanted = null;
            Speech s = speech;
            ListenQueue q = queue;
            speech = null;
            queue = null;
            if (s != null) emitSpeech(s.token, "stopped");
            if (q != null) emitListen(q.state("stopped"));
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
        releaseSession();
        loader.shutdownNow();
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

    /** Brings playback in line with what is wanted: a reminder's audio first, then "শুনুন", then the listening. */
    private void sync() {
        String json = wanted;
        if (json != null) {
            syncReminder(json);
            return;
        }
        if (current != null) {
            // the reminder's audio is over or stopped
            if (starting != null) main.removeCallbacks(starting);
            starting = null;
            player.stop();
            voice.stop();
            current = null;
            setReciting(0);
        }
        if (speech != null) {
            syncSpeech(speech);
            return;
        }
        if (queue != null) {
            syncQueue(queue);
            return;
        }
        halt();
    }

    private void syncReminder(String json) {
        if (json.equals(current)) return;
        current = json;
        if (starting != null) main.removeCallbacks(starting);
        // "শুনুন" gives way to the reminder; the listening is held, to go on after it
        Speech s = speech;
        speech = null;
        if (s != null) emitSpeech(s.token, "stopped");
        if (userNow != null && queue != null) emitListen(queue.state("held"));
        userNow = null;
        heldMid = false;
        player.stop();
        voice.stop();
        setReciting(0);
        notifyNow(notification(json));
        if (!requestFocus()) {
            wanted = null;
            current = null;
            sync();
            return;
        }
        keepAwake(this);
        duck(false);
        int id = idOf(json);
        String title = titleOf(this, parse(json));
        // "শুধু নামটুকু": a prayer's title, and nothing after it
        boolean only = title != null && titleOnly(this);
        String text = only ? null : speechOf(this, json);
        // finds the phone's Bengali voice meanwhile, so the reading follows without a wait
        if (text != null || title != null) voice.prepare();
        Runnable done = () -> {
            if (!json.equals(current)) return; // replaced meanwhile
            if (json.equals(wanted)) wanted = null;
            current = null;
            setReciting(0);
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

    /* ─────────────── "শুনুন" ─────────────── */

    private void syncSpeech(Speech s) {
        String id = "s:" + s.token;
        if (id.equals(userNow)) return;
        if (inCall(this)) {
            speech = null;
            emitSpeech(s.token, "stopped");
            sync();
            return;
        }
        stopSounds();
        if (!requestUserFocus()) {
            if (speech == s) speech = null;
            emitSpeech(s.token, "stopped");
            sync();
            return;
        }
        releaseSession();
        userNow = id;
        notifyNow(speechNotification(s));
        keepAwake(this);
        duck(false);
        voice.speak(s.text, BengaliVoice.RATE * s.rate, new BengaliVoice.Listener() {
            @Override
            public void onStart() {
                if (id.equals(userNow)) emitSpeech(s.token, "playing");
            }

            @Override
            public void onDone(boolean spoken) {
                if (!id.equals(userNow)) return;
                userNow = null;
                if (speech == s) speech = null;
                emitSpeech(s.token, spoken ? "ended" : "error");
                sync();
            }
        });
    }

    /* ─────────────── the listening ─────────────── */

    /** The step being played, as a key: a new key is a new step to start. */
    private static String stepOf(ListenQueue q) {
        return "q:" + q.token + ":" + q.surah + ":" + q.ayah + ":" + q.rep + ":" + (q.meaningPart ? "m" : "r");
    }

    private void syncQueue(ListenQueue q) {
        ensureSession();
        String id = stepOf(q);
        if (paused) {
            // already held (for a call, or while voice control listens: then "থামো" pauses it for good, and the
            // focus coming back doesn't start it) it stays held where it is, to go on from there at "চালু"
            if (id.equals(userNow) && !q.meaningPart && (heldMid || player.pause())) {
                heldMid = true; // goes on from here
            } else if (userNow != null) {
                stopSounds();
                userNow = null;
                heldMid = false;
            }
            // a call (or another app) has the sound for now: the focus asked for stays, to hear it come back
            if (!pausedForFocus) abandonFocus();
            letSleep();
            showListen(q, "paused");
            // counted from the moment it was paused, whatever comes meanwhile
            if (pausedAt == 0) pausedAt = SystemClock.elapsedRealtime();
            main.removeCallbacks(pausedTooLong);
            main.postDelayed(pausedTooLong, Math.max(0, pausedAt + PAUSED_MS - SystemClock.elapsedRealtime()));
            return;
        }
        pausedAt = 0;
        main.removeCallbacks(pausedTooLong);
        if (id.equals(userNow)) {
            if (heldMid) {
                if (!requestUserFocus()) return;
                heldMid = false;
                keepAwake(this);
                if (player.resume()) {
                    showListen(q, "playing");
                    return;
                }
                userNow = null; // couldn't go on from there: the ayah again
            } else {
                return; // already playing
            }
        }
        if (inCall(this)) {
            // nothing plays over a call: the focus asked for now comes once it ends (Android 8+), and it goes on then
            abandonFocus();
            requestUserFocus();
            paused = true;
            pausedForFocus = true;
            syncQueue(q);
            return;
        }
        if (!requestUserFocus()) return; // paused meanwhile, until the sound is ours again
        stopSounds();
        userNow = id;
        heldMid = false;
        keepAwake(this);
        duck(false);
        if (q.meaningPart) {
            if (!q.meaningsReady()) {
                // reads the surah's meanings first, then goes on
                userNow = null;
                loadMeanings(q);
                showListen(q, "playing");
                return;
            }
            String text = q.meaningNow();
            showListen(q, "playing");
            if (text == null) {
                stepDone(q, id); // nothing to read for this one
                return;
            }
            voice.speak(text, BengaliVoice.RATE * q.rate, new BengaliVoice.Listener() {
                @Override
                public void onStart() {}

                @Override
                public void onDone(boolean spoken) {
                    stepDone(q, id);
                }
            });
            return;
        }
        if (q.meaning && !q.meaningsReady()) loadMeanings(q); // ready by the time the recitation ends
        showListen(q, "loading");
        player.play(Collections.singletonList(q.sources(this)), new AyahPlayer.Listener() {
            @Override
            public void onPlaying() {
                if (id.equals(userNow)) showListen(q, "playing");
            }

            @Override
            public void onEnded() {
                stepDone(q, id);
            }

            @Override
            public void onError() {
                if (!id.equals(userNow) || queue != q) return;
                userNow = null;
                endQueue(online() ? "error" : "offline");
            }
        });
    }

    /** One step has played: the next, or the end. */
    private void stepDone(ListenQueue q, String id) {
        if (!id.equals(userNow) || queue != q) return;
        userNow = null;
        if (!q.next()) {
            endQueue("ended");
            return;
        }
        sync();
    }

    /** Ends the listening, telling the app how ("ended", "stopped", "error", "offline"). */
    private void endQueue(String state) {
        ListenQueue q = queue;
        if (q == null) return;
        queue = null;
        paused = false;
        pausedForFocus = false;
        pausedAt = 0;
        main.removeCallbacks(pausedTooLong);
        if (userNow != null) {
            stopSounds();
            userNow = null;
        }
        heldMid = false;
        emitListen(q.state(state));
        releaseSession();
        sync();
    }

    private void loadMeanings(ListenQueue q) {
        int of = q.surah;
        String in = q.translation;
        String key = of + ":" + in;
        if (key.equals(loadingMeanings)) return;
        loadingMeanings = key;
        Context app = getApplicationContext();
        try {
            loader.execute(() -> {
                String[] texts = q.loadMeanings(app, of, in);
                main.post(() -> {
                    if (key.equals(loadingMeanings)) loadingMeanings = null;
                    if (queue != q) return;
                    q.setMeanings(of, in, texts);
                    sync();
                });
            });
        } catch (RuntimeException e) {
            loadingMeanings = null;
            q.setMeanings(of, in, null);
        }
    }

    /** A listening paused for 30 minutes or more ends (its notification goes). */
    private void checkPausedTooLong() {
        if (queue == null || !paused || pausedAt == 0) return;
        long left = pausedAt + PAUSED_MS - SystemClock.elapsedRealtime();
        if (left <= 0) {
            endQueue("stopped");
            return;
        }
        main.removeCallbacks(pausedTooLong);
        main.postDelayed(pausedTooLong, left);
    }

    /** Headphones taken out: a reminder's audio and "শুনুন" stop, the listening pauses (the sound would go to the loudspeaker). */
    private void unplugged() {
        wanted = null;
        Speech s = speech;
        speech = null;
        if (s != null) emitSpeech(s.token, "stopped");
        if (queue != null && !paused) {
            paused = true;
            pausedForFocus = false;
        }
        sync();
    }

    private void ensureSession() {
        if (session != null) return;
        try {
            MediaSession s = new MediaSession(this, "tazkirah-listening");
            s.setCallback(new MediaSession.Callback() {
                @Override
                public void onPlay() {
                    control(RecitationService.this, "resume");
                }

                @Override
                public void onPause() {
                    control(RecitationService.this, "pause");
                }

                @Override
                public void onSkipToNext() {
                    control(RecitationService.this, "next");
                }

                @Override
                public void onSkipToPrevious() {
                    control(RecitationService.this, "prev");
                }

                @Override
                public void onStop() {
                    control(RecitationService.this, "stop");
                }

                @Override
                public void onCustomAction(String action, Bundle extras) {
                    if ("stop".equals(action)) control(RecitationService.this, "stop");
                }
            }, main);
            if (Build.VERSION.SDK_INT < 26) handleMediaButtons(s);
            s.setActive(true);
            session = s;
        } catch (RuntimeException e) {
            session = null; // the notification's buttons work without it
        }
    }

    @SuppressWarnings("deprecation")
    private static void handleMediaButtons(MediaSession s) {
        s.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
    }

    private void releaseSession() {
        if (session == null) return;
        try {
            session.setActive(false);
            session.release();
        } catch (RuntimeException ignored) {
            // already gone
        }
        session = null;
    }

    /** The listening's notification and media controls as `state` ("playing", "loading", "paused"), and the app told. */
    private void showListen(ListenQueue q, String state) {
        boolean playing = !"paused".equals(state);
        if (session != null) {
            try {
                String line = "আয়াত " + Bn.number(q.ayah) + (q.repeat > 1 ? " · " + Bn.number(q.rep) + "/" + Bn.number(q.repeat) : "");
                session.setMetadata(new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, q.surahName() + " · " + line)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, q.by)
                    .build());
                session.setPlaybackState(new PlaybackState.Builder()
                    .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                        | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_STOP)
                    .addCustomAction(new PlaybackState.CustomAction.Builder("stop", "থামান", android.R.drawable.ic_menu_close_clear_cancel).build())
                    .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f)
                    .build());
            } catch (RuntimeException ignored) {
                // the notification still shows it
            }
        }
        notifyNow(listenNotification(q, playing));
        emitListen(q.state(state));
    }

    /* ─────────────── notifications ─────────────── */

    /** The notification for what is playing now (the service's own while it runs). */
    private Notification notificationNow() {
        if (wanted != null) return notification(wanted);
        if (speech != null) return speechNotification(speech);
        if (queue != null) return listenNotification(queue, !paused);
        return notification(null);
    }

    private void notifyNow(Notification n) {
        NotificationManager notifications = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        try {
            if (notifications != null) notifications.notify(NOTIFICATION_ID, n);
        } catch (SecurityException ignored) {
            // notifications off: it still plays
        }
    }

    private void ensureChannel(String id, String name) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null && manager.getNotificationChannel(id) == null) {
            NotificationChannel channel = new NotificationChannel(id, name, NotificationManager.IMPORTANCE_LOW);
            channel.setSound(null, null);
            manager.createNotificationChannel(channel);
        }
    }

    private PendingIntent stopIntent() {
        return PendingIntent.getService(this, 1,
            new Intent(this, RecitationService.class).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private PendingIntent openIntent(String url, int code) {
        return PendingIntent.getActivity(this, code,
            new Intent(this, MainActivity.class)
                .putExtra(ReminderOverlayPlugin.EXTRA_URL, url)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private Notification notification(String json) {
        ensureChannel(CHANNEL, "রিমাইন্ডারের তিলাওয়াত");
        JSONObject r = parse(json);
        boolean titleAlone = titleOf(this, r) != null && titleOnly(this);
        String what = titleAlone || (!r.has("audio") && !r.optBoolean("speak"))
            ? "বাংলায় বলা হচ্ছে"
            : (r.has("audio") ? "তিলাওয়াত · " : "বাংলায় পড়া হচ্ছে · ") + r.optString("citation");
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_tazkirah)
            .setColor(0xFF1D4F3E)
            .setContentTitle(r.optString("title", "তিলাওয়াত"))
            .setContentText(what)
            .setSubText(r.optString("deed"))
            .setOngoing(true)
            .setSilent(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .addAction(0, "থামান", stopIntent());
        String url = r.optString("url");
        if (!url.isEmpty()) builder.setContentIntent(openIntent(url, 2));
        return builder.build();
    }

    /** "শুনুন": what is being read, in the phone's voice, with "থামান". */
    private Notification speechNotification(Speech s) {
        ensureChannel(CHANNEL, "রিমাইন্ডারের তিলাওয়াত");
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_tazkirah)
            .setColor(0xFF1D4F3E)
            .setContentTitle(s.title == null || s.title.isEmpty() ? "বাংলায় পড়া হচ্ছে" : s.title)
            .setContentText("ফোনের কণ্ঠে পড়া হচ্ছে")
            .setOngoing(true)
            .setSilent(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .addAction(0, "থামান", stopIntent())
            .build();
    }

    private PendingIntent listenIntent(String what, int code) {
        Intent intent = new Intent(this, RecitationService.class).setAction(ACTION_LISTEN).putExtra(EXTRA_DO, what);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        // a paused listening's service may be in the background: it starts as a foreground one again
        return Build.VERSION.SDK_INT >= 26
            ? PendingIntent.getForegroundService(this, code, intent, flags)
            : PendingIntent.getService(this, code, intent, flags);
    }

    /** The listening's media notification: the surah, the ayah, the reciter; বিরতি/চালু, আগেরটি, পরেরটি, থামান. */
    @SuppressWarnings("deprecation")
    private Notification listenNotification(ListenQueue q, boolean playing) {
        ensureChannel(LISTEN_CHANNEL, "কুরআন শোনা");
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, LISTEN_CHANNEL) : new Notification.Builder(this);
        String line = "আয়াত " + Bn.number(q.ayah)
            + (q.repeat > 1 ? " · " + Bn.number(q.rep) + "/" + Bn.number(q.repeat) + " বার" : "")
            + (q.meaningPart ? " · অর্থ" : "")
            + (q.by.isEmpty() ? "" : " · " + q.by);
        b.setSmallIcon(R.drawable.ic_stat_tazkirah)
            .setColor(0xFF1D4F3E)
            .setContentTitle(q.surahName())
            .setContentText(line)
            .setShowWhen(false)
            .setOngoing(playing)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setContentIntent(openIntent("/quran/" + q.surah + "/#" + q.ayah, 3))
            .setDeleteIntent(listenIntent("stop", 14))
            .addAction(new Notification.Action.Builder(Icon.createWithResource(this, android.R.drawable.ic_media_previous), "আগেরটি", listenIntent("prev", 10)).build())
            .addAction(new Notification.Action.Builder(
                Icon.createWithResource(this, playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play),
                playing ? "বিরতি" : "চালু", listenIntent("toggle", 11)).build())
            .addAction(new Notification.Action.Builder(Icon.createWithResource(this, android.R.drawable.ic_media_next), "পরেরটি", listenIntent("next", 12)).build())
            .addAction(new Notification.Action.Builder(Icon.createWithResource(this, android.R.drawable.ic_menu_close_clear_cancel), "থামান", listenIntent("stop", 13)).build());
        Notification.MediaStyle style = new Notification.MediaStyle().setShowActionsInCompactView(0, 1, 2);
        if (session != null) style.setMediaSession(session.getSessionToken());
        b.setStyle(style);
        if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_LOW);
        return b.build();
    }

    /* ─────────────── sound ─────────────── */

    private void stopSounds() {
        player.stop();
        voice.stop();
    }

    private void halt() {
        // from here on a new recitation starts a new service rather than this one, which is stopping
        if (instance == this) instance = null;
        if (starting != null) main.removeCallbacks(starting);
        starting = null;
        stopSounds();
        abandonFocus();
        releaseSession();
        current = null;
        userNow = null;
        heldMid = false;
        setReciting(0);
        letSleep();
        // asked to stop before it reached the foreground: onStartCommand, still to come, will stop it
        if (!foreground) return;
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    /**
     * A reminder's focus: other sound pauses while it plays (and carries on after); losing it to a call
     * or another player stops it. Android lowers no speech by itself, so the service is told when another
     * app's short sound comes, and lowers or pauses its own.
     */
    private boolean requestFocus() {
        AudioManager audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (audio == null) return true;
        abandonFocus();
        userFocus = false;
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
        return requestFocusBefore26(audio, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    /**
     * The user's focus, for as long as it plays: other players pause. During a call Android may give it
     * only once the call ends (Android 8+): the listening then waits, paused, and goes on by itself.
     * False when it can't play now.
     */
    private boolean requestUserFocus() {
        if (focus != null && userFocus) return true;
        AudioManager audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (audio == null) return true;
        abandonFocus();
        userFocus = true;
        int result;
        if (Build.VERSION.SDK_INT >= 26) {
            AudioFocusRequest request = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(ATTRIBUTES)
                .setWillPauseWhenDucked(true)
                .setAcceptsDelayedFocusGain(queue != null && speech == null)
                .setOnAudioFocusChangeListener(onFocus, main)
                .build();
            focus = request;
            result = audio.requestAudioFocus(request);
        } else {
            focus = onFocus;
            result = requestFocusBefore26(audio, AudioManager.AUDIOFOCUS_GAIN);
        }
        if (result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) return true;
        if (result == AudioManager.AUDIOFOCUS_REQUEST_DELAYED && queue != null) {
            paused = true;
            pausedForFocus = true; // the focus comes later: AUDIOFOCUS_GAIN goes on
            if (queue != null) syncQueue(queue);
            return false;
        }
        abandonFocus();
        if (queue != null && speech == null) {
            paused = true;
            pausedForFocus = false;
            syncQueue(queue);
        }
        return false;
    }

    @SuppressWarnings("deprecation")
    private int requestFocusBefore26(AudioManager audio, int gain) {
        return audio.requestAudioFocus(onFocus, AudioManager.STREAM_MUSIC, gain);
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
                if (!userFocus || wanted != null) {
                    // a reminder's audio stops; a listening it held waits for "চালু" rather than taking the sound
                    // back from the app the user has just started (a call still holds it, and it goes on after)
                    if (queue != null && !paused && !inCall(this)) {
                        paused = true;
                        pausedForFocus = false;
                    }
                    wanted = null;
                    sync();
                } else if (speech != null) {
                    Speech s = speech;
                    speech = null;
                    emitSpeech(s.token, "stopped");
                    sync();
                } else if (queue != null) {
                    // a call or another app: held, and (for a moment's loss) it goes on when the sound comes back
                    boolean moment = change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT;
                    if (!paused || pausedForFocus) {
                        paused = true;
                        pausedForFocus = moment;
                    }
                    if (!moment) abandonFocus();
                    sync();
                }
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
                duck(true);
                break;
            case AudioManager.AUDIOFOCUS_GAIN:
                duck(false);
                if (userFocus && queue != null && paused && pausedForFocus) {
                    paused = false;
                    pausedForFocus = false;
                    sync();
                }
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

    /** A call is ringing or going on. */
    private static boolean inCall(Context context) {
        AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        if (audio == null) return false;
        int mode = audio.getMode();
        return mode == AudioManager.MODE_IN_CALL || mode == AudioManager.MODE_IN_COMMUNICATION || mode == AudioManager.MODE_RINGTONE;
    }

    @SuppressWarnings("deprecation")
    private boolean online() {
        try {
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            android.net.NetworkInfo info = cm == null ? null : cm.getActiveNetworkInfo();
            return info != null && info.isConnected();
        } catch (RuntimeException e) {
            return true;
        }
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

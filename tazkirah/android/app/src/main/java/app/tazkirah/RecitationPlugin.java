package app.tazkirah;

import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.speech.tts.TextToSpeech;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Plays an ayah's recitation with Android's own media player. The Quran reader uses it only when
 * the web view could not play the recitation from any of its servers (see src/lib/recitation.ts):
 * it tries the same servers in turn, and reports back "playing", "ended", "error" or "stopped" for
 * the request's token, so the reader can ignore a request it has since replaced. Over a run of
 * ayahs it holds the audio focus, so music and the like pause meanwhile; a call, another player, or
 * headphones taken out stop it ("stopped": the reader just resets, with no message). Another app's
 * short sound (navigation, a notification) makes it quieter for a moment.
 * Also says whether the phone can read Bengali aloud, for the reminders (BengaliVoice); how loud the
 * phone plays media (the reminders' audio) and alarms, raising them when the user taps for it; and
 * keeps the sound settings the reminders follow natively (prefs).
 * And what the user starts in the app, played by RecitationService so it goes on with the screen off:
 * "শুনুন" (speak, stopSpeaking; "speech" events), the reader's listening (listen, listenControl,
 * listenOptions, listenState; "listen" events), and a surah's recitation kept on the phone
 * (download, cancelDownload, deleteDownload, downloadStatus; "download" events, SurahDownloads).
 */
@CapacitorPlugin(name = "Recitation")
public class RecitationPlugin extends Plugin {

    private static final AudioAttributes ATTRIBUTES = new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build();
    /** After an ayah ends, how long the focus waits for the next one (the reader asks for it at once). */
    private static final long NEXT_AYAH_MS = 1_500L;
    /** The longest one ayah keeps the phone awake: a safety net, it lets go when the recitation stops. */
    private static final long AWAKE_MS = 10 * 60_000L;
    private static final float DUCKED = 0.2f;
    private static final String TTS_SETTINGS = "com.android.settings.TTS_SETTINGS";

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable letGo = this::release;
    private final AudioManager.OnAudioFocusChangeListener onFocus = this::focusChanged;
    /** Headphones taken out: the recitation would go on through the loudspeaker. */
    private final BroadcastReceiver noisy = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            interrupted();
        }
    };
    /** Bengali voice checks still looking (cancelled if the app closes). */
    private final Set<BengaliVoice.Search> checks = new HashSet<>();
    private AyahPlayer player;
    /** The audio focus held: an AudioFocusRequest on Android 8+, the listener before; null for none. */
    private Object focus;
    private boolean listening;
    /** Keeps the CPU running from one ayah to the next with the screen off. */
    private PowerManager.WakeLock awake;
    /** The request being played (its "stopped" goes to it). */
    private int token;

    /** RecitationService's news for the page: "শুনুন" and the listening. */
    private final RecitationService.Events serviceEvents = new RecitationService.Events() {
        @Override
        public void speech(int token, String state) {
            JSObject data = new JSObject();
            data.put("token", token);
            data.put("state", state);
            notifyListeners("speech", data);
        }

        @Override
        public void listen(JSONObject state) {
            try {
                notifyListeners("listen", new JSObject(state.toString()));
            } catch (JSONException ignored) {
                // a state is always an object
            }
        }
    };

    @Override
    public void load() {
        player = new AyahPlayer(getContext(), ATTRIBUTES);
        RecitationService.setEvents(serviceEvents);
    }

    /* ─────────────── "শুনুন": the phone's Bengali voice ─────────────── */

    /**
     * Reads `text` (already prepared for speech by the app: src/lib/speech.ts) in the phone's Bengali
     * voice at `rate` (0.8 or 1 times its pace), with a "থামান" notification; `title` names what is read.
     * The user pressed play: it plays on vibrate too. State events ("speech") carry `token`.
     */
    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        if (text == null || text.trim().isEmpty()) {
            call.reject("nothing to read");
            return;
        }
        float rate = call.getDouble("rate", 1.0) == 0.8 ? 0.8f : 1f;
        int token = call.getInt("token", 0);
        String title = call.getString("title", "");
        main.post(() -> {
            // the reader's own player gives way
            player.stop();
            release();
            RecitationService.say(getContext(), text, rate, token, title);
        });
        call.resolve();
    }

    @PluginMethod
    public void stopSpeaking(PluginCall call) {
        int token = call.getInt("token", 0);
        main.post(() -> RecitationService.stopSaying(getContext(), token));
        call.resolve();
    }

    /* ─────────────── the reader's listening ─────────────── */

    /** Starts listening with the plan the app gives (src/lib/listen-plan.ts nativePlan). */
    @PluginMethod
    public void listen(PluginCall call) {
        JSObject plan = call.getObject("plan");
        ListenQueue queue = plan == null ? null : ListenQueue.parse(plan.toString());
        if (queue == null) {
            call.reject("plan not usable");
            return;
        }
        main.post(() -> {
            player.stop();
            release();
            RecitationService.listen(getContext(), queue);
        });
        call.resolve();
    }

    /** "pause", "resume", "toggle", "next", "prev" or "stop". */
    @PluginMethod
    public void listenControl(PluginCall call) {
        String what = call.getString("action", "");
        main.post(() -> RecitationService.control(getContext(), what));
        call.resolve();
    }

    /** Changes how the listening goes on: any of repeat, after, meaning, rate. */
    @PluginMethod
    public void listenOptions(PluginCall call) {
        JSObject options = call.getData();
        main.post(() -> RecitationService.options(options));
        call.resolve();
    }

    /** The listening going on ({token, surah, ayah, rep, part, state, …}), or {} when there is none. */
    @PluginMethod
    public void listenState(PluginCall call) {
        main.post(() -> {
            JSONObject state = RecitationService.listenState();
            try {
                call.resolve(state == null ? new JSObject() : new JSObject(state.toString()));
            } catch (JSONException e) {
                call.resolve(new JSObject());
            }
        });
    }

    /* ─────────────── a surah kept on the phone ─────────────── */

    /** Downloads a surah's recitation for a reciter: {reciter, servers, surah, total, before}. Resolves {started, running?}. */
    @PluginMethod
    public void download(PluginCall call) {
        String reciter = call.getString("reciter", "");
        int surah = call.getInt("surah", 0);
        int total = call.getInt("total", 0);
        int before = call.getInt("before", 0);
        JSArray array = call.getArray("servers");
        List<String> servers = new ArrayList<>();
        try {
            if (array != null) {
                for (int i = 0; i < array.length(); i++) {
                    String t = array.getString(i);
                    if (t.startsWith("https://")) servers.add(t);
                }
            }
        } catch (JSONException e) {
            call.reject("servers must be strings");
            return;
        }
        if (reciter == null || reciter.isEmpty() || surah < 1 || surah > 114 || total < 1 || servers.isEmpty()) {
            call.reject("download not usable");
            return;
        }
        JSONObject other = SurahDownloads.start(getContext(), reciter, surah, total, before, servers, state -> {
            try {
                notifyListeners("download", new JSObject(state.toString()));
            } catch (JSONException ignored) {
                // a state is always an object
            }
        });
        JSObject result = new JSObject();
        result.put("started", other == null);
        if (other != null) {
            // one at a time: which download is going on, so the page can say so and offer to cancel it
            try {
                result.put("running", new JSObject(other.toString()));
            } catch (JSONException ignored) {
                // an object always reads back
            }
        }
        call.resolve(result);
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        SurahDownloads.cancel(call.getString("reciter", ""), call.getInt("surah", 0));
        call.resolve();
    }

    /** Deletes a surah's downloaded recitation for a reciter. Resolves {deleted}: how many files went. */
    @PluginMethod
    public void deleteDownload(PluginCall call) {
        int n = SurahDownloads.delete(getContext(), call.getString("reciter", ""), call.getInt("surah", 0));
        JSObject result = new JSObject();
        result.put("deleted", n);
        call.resolve(result);
    }

    /** What of a surah is on the phone for a reciter: {files, bytes, total, complete, running, done}. */
    @PluginMethod
    public void downloadStatus(PluginCall call) {
        try {
            call.resolve(new JSObject(SurahDownloads.status(getContext(), call.getString("reciter", ""), call.getInt("surah", 0), call.getInt("total", 0)).toString()));
        } catch (JSONException e) {
            call.reject("status");
        }
    }

    @PluginMethod
    public void play(PluginCall call) {
        JSArray array = call.getArray("urls");
        int token = call.getInt("token", 0);
        List<String> urls = new ArrayList<>();
        try {
            if (array != null) for (int i = 0; i < array.length(); i++) urls.add(array.getString(i));
        } catch (JSONException e) {
            call.reject("urls must be strings");
            return;
        }
        main.post(() -> {
            main.removeCallbacks(letGo);
            this.token = token;
            if (!hold()) {
                // a call, most likely: nothing plays over it
                player.stop();
                release();
                emit(token, "stopped");
                return;
            }
            player.play(Collections.singletonList(urls), new AyahPlayer.Listener() {
                @Override
                public void onPlaying() {
                    emit(token, "playing");
                }

                @Override
                public void onEnded() {
                    emit(token, "ended");
                    // the reader asks for the next ayah at once; if none comes, other sound may carry on
                    main.postDelayed(letGo, NEXT_AYAH_MS);
                }

                @Override
                public void onError() {
                    release();
                    emit(token, "error");
                }
            });
        });
        call.resolve();
    }

    /**
     * Whether the phone can read Bengali aloud, as the reminders will: an engine with a Bengali
     * voice — the phone's preferred one or another (BengaliVoice.find). Also whether Google's engine,
     * the one that offers a Bengali voice, is on the phone at all.
     */
    @PluginMethod
    public void voice(PluginCall call) {
        main.post(() -> {
            Context context = getContext();
            BengaliVoice.Search[] search = new BengaliVoice.Search[1];
            search[0] = BengaliVoice.find(context, (tts, engine) -> {
                checks.remove(search[0]);
                if (tts != null) {
                    try {
                        tts.shutdown();
                    } catch (RuntimeException ignored) {
                        // already gone
                    }
                }
                JSObject result = new JSObject();
                result.put("engine", engine);
                result.put("bengali", tts != null);
                result.put("google", BengaliVoice.installedEngines(context).contains(BengaliVoice.GOOGLE));
                call.resolve(result);
            });
            checks.add(search[0]);
        });
    }

    /**
     * Where a Bengali voice comes from: Google's voice downloads when its engine is on the phone (the
     * app reads with it even if it isn't the preferred engine); otherwise its page in Play Store, to
     * install or switch it on; failing those, the phone's text-to-speech settings. Resolves {opened}.
     */
    @PluginMethod
    public void installVoice(PluginCall call) {
        boolean google = BengaliVoice.installedEngines(getContext()).contains(BengaliVoice.GOOGLE);
        boolean opened = google
            ? open(new Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA).setPackage(BengaliVoice.GOOGLE))
                || open(new Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA))
                || open(new Intent(TTS_SETTINGS))
            : open(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + BengaliVoice.GOOGLE)))
                || open(new Intent(TTS_SETTINGS));
        JSObject result = new JSObject();
        result.put("opened", opened);
        call.resolve(result);
    }

    /**
     * The phone's media volume (the reminders' recitation, reading and spoken title play there) and its
     * alarm volume (the Fajr and sehri alarms): {music, musicMax, alarm, alarmMax, fixed}; fixed: the
     * phone doesn't let apps change it.
     */
    @PluginMethod
    public void volume(PluginCall call) {
        AudioManager audio = (AudioManager) app().getSystemService(Context.AUDIO_SERVICE);
        JSObject result = new JSObject();
        if (audio == null) {
            call.reject("no audio");
            return;
        }
        result.put("music", audio.getStreamVolume(AudioManager.STREAM_MUSIC));
        result.put("musicMax", audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC));
        result.put("alarm", audio.getStreamVolume(AudioManager.STREAM_ALARM));
        result.put("alarmMax", audio.getStreamMaxVolume(AudioManager.STREAM_ALARM));
        result.put("fixed", audio.isVolumeFixed());
        call.resolve(result);
    }

    /**
     * Raises the media (or, `stream: "alarm"`, the alarm) volume to about two thirds, never lowering it,
     * with the phone's own volume bar showing. Only on the user's tap in the app. Resolves {level, max}.
     */
    @PluginMethod
    public void raiseVolume(PluginCall call) {
        AudioManager audio = (AudioManager) app().getSystemService(Context.AUDIO_SERVICE);
        if (audio == null) {
            call.reject("no audio");
            return;
        }
        int stream = "alarm".equals(call.getString("stream")) ? AudioManager.STREAM_ALARM : AudioManager.STREAM_MUSIC;
        int max = audio.getStreamMaxVolume(stream);
        int target = Math.max(audio.getStreamVolume(stream), Math.round(max * 0.67f));
        try {
            audio.setStreamVolume(stream, target, AudioManager.FLAG_SHOW_UI);
        } catch (SecurityException ignored) {
            // the phone (Do Not Disturb, say) didn't allow it: what it is now is reported
        }
        JSObject result = new JSObject();
        result.put("level", audio.getStreamVolume(stream));
        result.put("max", max);
        call.resolve(result);
    }

    /**
     * The sound settings the reminders follow on the phone, from the app's own (store.ts): `title`, a
     * prayer reminder's title said first ("first"), alone ("only"), or not ("off") (RecitationService);
     * `loud`, the prayers' reminders with the app's own heavier tone and a long vibration (ReminderAlarmReceiver).
     */
    @PluginMethod
    public void prefs(PluginCall call) {
        String title = call.getString("title", "off");
        if (!"first".equals(title) && !"only".equals(title)) title = "off";
        android.content.SharedPreferences.Editor edit = ReminderAlarmReceiver.sound(app()).edit()
            .putString(RecitationService.KEY_TITLE, title)
            .putBoolean("loud", Boolean.TRUE.equals(call.getBoolean("loud", false)));
        // the passage's size on the full-screen reminder (settings.bnScale), kept within what it allows
        Double scale = call.getDouble("textScale");
        if (scale != null && !scale.isNaN()) edit.putFloat(ReminderView.KEY_TEXT_SCALE, ReminderView.clampScale(scale.floatValue()));
        edit.apply();
        // what the voice may read of a reminder (src/lib/speech.ts): never its Arabic
        JSArray rules = call.getArray("rules");
        if (rules != null) SpeechRules.save(app(), rules);
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        main.post(() -> {
            player.stop();
            release();
        });
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        main.post(() -> {
            if (player != null) player.stop();
            release();
            for (BengaliVoice.Search search : new ArrayList<>(checks)) search.cancel();
            checks.clear();
            // "শুনুন" ends with the app; the listening goes on (its notification stops it)
            RecitationService.stopSaying(getContext(), 0);
            RecitationService.clearEvents(serviceEvents);
        });
    }

    /** The audio focus for a run of ayahs (kept between them), the headphone watch and the wake lock; false if refused. */
    private boolean hold() {
        if (focus == null) {
            AudioManager audio = (AudioManager) app().getSystemService(Context.AUDIO_SERVICE);
            if (audio != null) {
                int result;
                if (Build.VERSION.SDK_INT >= 26) {
                    AudioFocusRequest request = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                        .setAudioAttributes(ATTRIBUTES)
                        // Android lowers no speech by itself: it tells this plugin, which lowers it
                        .setWillPauseWhenDucked(true)
                        .setOnAudioFocusChangeListener(onFocus, main)
                        .build();
                    focus = request;
                    result = audio.requestAudioFocus(request);
                } else {
                    focus = onFocus;
                    result = requestFocusBefore26(audio);
                }
                if (result != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
                    abandonFocus();
                    return false;
                }
                player.setVolume(1f);
            }
        }
        if (!listening) {
            // only the system sends it, so being reachable from outside the app exposes nothing
            ContextCompat.registerReceiver(app(), noisy, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_EXPORTED);
            listening = true;
        }
        keepAwake();
        return true;
    }

    /** Gives back the focus (other sound carries on), the headphone watch and the wake lock. */
    private void release() {
        main.removeCallbacks(letGo);
        abandonFocus();
        if (listening) {
            try {
                app().unregisterReceiver(noisy);
            } catch (IllegalArgumentException ignored) {
                // not registered
            }
            listening = false;
        }
        try {
            if (awake != null && awake.isHeld()) awake.release();
        } catch (RuntimeException ignored) {
            // already released
        }
    }

    @SuppressWarnings("deprecation")
    private int requestFocusBefore26(AudioManager audio) {
        return audio.requestAudioFocus(onFocus, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
    }

    @SuppressWarnings("deprecation")
    private void abandonFocus() {
        if (focus == null) return;
        AudioManager audio = (AudioManager) app().getSystemService(Context.AUDIO_SERVICE);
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
                interrupted();
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
                player.setVolume(DUCKED);
                break;
            case AudioManager.AUDIOFOCUS_GAIN:
                player.setVolume(1f);
                break;
            default:
                break;
        }
    }

    /** A call, another player, a reminder's recitation, or headphones out: it stops, and the reader resets quietly. */
    private void interrupted() {
        player.stop();
        release();
        emit(token, "stopped");
    }

    private void keepAwake() {
        try {
            if (awake == null) {
                PowerManager power = (PowerManager) app().getSystemService(Context.POWER_SERVICE);
                if (power == null) return;
                awake = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tazkirah:reader");
                awake.setReferenceCounted(false);
            }
            awake.acquire(AWAKE_MS);
        } catch (RuntimeException ignored) {
            // no wake lock: it plays all the same
        }
    }

    /** The app itself: the focus, receiver and wake lock outlive the screen they were taken from. */
    private Context app() {
        return getContext().getApplicationContext();
    }

    private boolean open(Intent intent) {
        try {
            getContext().startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        }
    }

    private void emit(int token, String state) {
        JSObject data = new JSObject();
        data.put("token", token);
        data.put("state", state);
        notifyListeners("state", data);
    }
}

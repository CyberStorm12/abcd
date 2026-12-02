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

/**
 * Plays an ayah's recitation with Android's own media player. The Quran reader uses it only when
 * the web view could not play the recitation from any of its servers (see src/lib/recitation.ts):
 * it tries the same servers in turn, and reports back "playing", "ended", "error" or "stopped" for
 * the request's token, so the reader can ignore a request it has since replaced. Over a run of
 * ayahs it holds the audio focus, so music and the like pause meanwhile; a call, another player, or
 * headphones taken out stop it ("stopped": the reader just resets, with no message). Another app's
 * short sound (navigation, a notification) makes it quieter for a moment.
 * Also says whether the phone can read Bengali aloud, for the reminders (BengaliVoice).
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

    @Override
    public void load() {
        player = new AyahPlayer(getContext(), ATTRIBUTES);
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

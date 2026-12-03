package app.tazkirah;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognitionSupport;
import android.speech.RecognitionSupportCallback;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Set;
import java.util.function.Consumer;
import java.util.regex.Pattern;
import org.json.JSONObject;

/**
 * Voice control (src/lib/voice-native.ts): the phone's own speech recognition service (Google's on most phones)
 * hears what is said while the mic button is pressed, and the phone's text-to-speech says the answer. Only a press
 * of the mic starts a listening; it ends by itself once the person stops speaking (LISTEN_MAX_MS at most), and
 * nothing listens otherwise. The app never records or keeps the voice and sends it nowhere: the recognizer hands
 * back up to five versions of the words, as text.
 *
 * One listening at a time, each with the page's session number: a new one drops the one before, whose events stop,
 * and each ends in exactly one "result" or "error" ("voice" events). From start() to finish() the plugin holds the
 * audio focus (unless another sound takes it for good), so the app's own recitation (RecitationService) holds still
 * to let the person be heard and goes on by itself once it is given back. The answers are said ("said" events) in
 * Bengali by the voice the reminders read with (BengaliVoice), or in English (EnglishVoice); never in Arabic. The
 * microphone permission is asked and told by Capacitor's own checkPermissions and requestPermissions: {microphone}.
 * Main thread only: each call is handed to it.
 */
@CapacitorPlugin(name = "Voice", permissions = @Permission(alias = "microphone", strings = Manifest.permission.RECORD_AUDIO))
public class VoicePlugin extends Plugin {

    /** The answers' voice and the focus: an assistant speaking, as Android 8+ names it (media before). */
    private static final AudioAttributes ATTRIBUTES = new AudioAttributes.Builder()
        .setUsage(Build.VERSION.SDK_INT >= 26 ? AudioAttributes.USAGE_ASSISTANT : AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build();
    /** How long the on-device recognizer may take to say which languages it hears before the answer is "unknown". */
    private static final long SUPPORT_WAIT_MS = 2_000L;
    /** A listening not ready to hear in this time has failed: the recognition service didn't answer. */
    private static final long READY_WAIT_MS = 10_000L;
    /** The longest a listening hears: then it stops, and what was said so far is made out. */
    private static final long LISTEN_MAX_MS = 20_000L;
    /** How long the words may take to come once the person has stopped speaking, or the listening was stopped. */
    private static final long WORDS_WAIT_MS = 15_000L;
    /** The meter's level at most this often (about ten a second). */
    private static final long LEVEL_EVERY_MS = 100L;
    /** A recognizer that fails before it is ready (still busy with the listening before, pressed again at once) is tried once more after this. */
    private static final long RETRY_MS = 300L;
    /** A language pack's download request keeps its recognizer this long: the request goes once the service is bound. */
    private static final long DOWNLOAD_KEEP_MS = 30_000L;
    /** The most versions of the words a listening hands back. */
    private static final int MOST_ALTERNATIVES = 5;
    /** A language tag as the page sends them ("bn-BD", "en-IN"); anything else is heard as Bangladesh's Bengali. */
    private static final Pattern TAG = Pattern.compile("[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}");
    private static final String DEFAULT_TAG = "bn-BD";

    private final Handler main = new Handler(Looper.getMainLooper());
    private final AudioManager.OnAudioFocusChangeListener onFocus = this::focusChanged;
    /** The audio focus held: an AudioFocusRequest on Android 8+, the listener before; null for none. */
    private Object focus;
    /** The listening going on, or null. */
    private Hearing hearing;
    /** The answer being said, or null. */
    private Answer saying;
    private BengaliVoice bengali;
    private EnglishVoice english;
    /**
     * Recognizers not listening, still to be let go: made to ask about a language or to download one, or done with
     * and let go once their callback has returned. Any left go with the app.
     */
    private final Set<SpeechRecognizer> spare = new HashSet<>();
    /** voices() still looking for an engine (cancelled with the app). */
    private final Set<BengaliVoice.Search> bengaliChecks = new HashSet<>();
    private final Set<EnglishVoice.Search> englishChecks = new HashSet<>();

    /* ─────────────── what the phone can do ─────────────── */

    /**
     * {recognizer, offline}: a speech recognition service on the phone (and a microphone: a phone without one has no
     * mic button), and whether it can hear `tag` without the internet.
     */
    @PluginMethod
    public void support(PluginCall call) {
        String tag = tagOf(call);
        main.post(() -> {
            Context context = getContext();
            boolean recognizer = hears(context);
            offline(context, tag, state -> {
                JSObject result = new JSObject();
                result.put("recognizer", recognizer);
                result.put("offline", state);
                call.resolve(result);
            });
        });
    }

    /** {bn, en}: whether the phone has a voice to say the answers in, per language. */
    @PluginMethod
    public void voices(PluginCall call) {
        main.post(() -> {
            Context context = getContext();
            boolean[] has = new boolean[2];
            int[] left = {2};
            Runnable answer = () -> {
                if (--left[0] > 0) return;
                JSObject result = new JSObject();
                result.put("bn", has[0]);
                result.put("en", has[1]);
                call.resolve(result);
            };
            // a search answers at once when the phone has no text-to-speech engine: then it isn't kept
            boolean[] told = new boolean[2];
            BengaliVoice.Search[] bn = new BengaliVoice.Search[1];
            bn[0] = BengaliVoice.find(context, (tts, engine) -> {
                told[0] = true;
                if (bn[0] != null) bengaliChecks.remove(bn[0]);
                has[0] = tts != null;
                quit(tts);
                answer.run();
            });
            if (!told[0]) bengaliChecks.add(bn[0]);
            EnglishVoice.Search[] en = new EnglishVoice.Search[1];
            en[0] = EnglishVoice.find(context, (tts, engine) -> {
                told[1] = true;
                if (en[0] != null) englishChecks.remove(en[0]);
                has[1] = tts != null;
                quit(tts);
                answer.run();
            });
            if (!told[1]) englishChecks.add(en[0]);
        });
    }

    /**
     * Android 13+: asks the phone to download its language pack for hearing `tag` without the internet (the phone
     * shows its own progress). {started}: whether it was asked; false on older phones or without on-device recognition.
     */
    @PluginMethod
    public void downloadOffline(PluginCall call) {
        String tag = tagOf(call);
        main.post(() -> {
            JSObject result = new JSObject();
            result.put("started", download(tag));
            call.resolve(result);
        });
    }

    /** The app's page in the phone's settings: where a microphone permission refused for good is given. */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        try {
            getContext().startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException | SecurityException e) {
            // no such page on this phone: nothing opens
        }
        call.resolve();
    }

    /* ─────────────── listening ─────────────── */

    /**
     * Listens for `tag` ({session, tag, alternatives, offline}): at most `alternatives` versions of the words (5), the
     * words as they come, on the phone itself when `offline` and it can. A listening before is dropped, and an answer
     * being said stops. What goes wrong comes as an "error" event for the session, never as a rejection.
     */
    @PluginMethod
    public void start(PluginCall call) {
        int session = call.getInt("session", 0);
        String tag = tagOf(call);
        int alternatives = Math.max(1, Math.min(MOST_ALTERNATIVES, call.getInt("alternatives", MOST_ALTERNATIVES)));
        boolean offline = Boolean.TRUE.equals(call.getBoolean("offline", false));
        main.post(() -> {
            begin(session, tag, alternatives, offline);
            call.resolve();
        });
    }

    /** Stops listening and makes out what was said so far: a "result" or an "error" follows. */
    @PluginMethod
    public void stop(PluginCall call) {
        int session = call.getInt("session", 0);
        main.post(() -> {
            Hearing h = hearing;
            if (h != null && h.session == session) h.stop();
            call.resolve();
        });
    }

    /** Stops listening without a result: no more events for the session. */
    @PluginMethod
    public void cancel(PluginCall call) {
        int session = call.getInt("session", 0);
        main.post(() -> {
            if (hearing != null && hearing.session == session) drop();
            call.resolve();
        });
    }

    /** Ends a session: any listening cancelled, any answer being said stopped, the audio focus given back. */
    @PluginMethod
    public void finish(PluginCall call) {
        main.post(() -> {
            drop();
            quiet();
            letGo();
            call.resolve();
        });
    }

    private void begin(int session, String tag, int alternatives, boolean offline) {
        drop();
        quiet(); // the person speaks over the answer: it stops, and is not heard as their words
        Context context = getContext();
        boolean onDevice = offline && onDevice(context);
        String problem = !onDevice && !recognition(context) ? "unavailable"
            : ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED ? "permission"
            // nothing is heard over a call (Android refuses the focus then, too)
            : inCall(context) || !hold() ? "busy"
            : null;
        if (problem != null) {
            error(session, problem);
            return;
        }
        // the voice for the answer is found meanwhile, so it is said at once
        if (tag.startsWith("en")) englishVoice().prepare();
        else bengaliVoice().prepare();
        Hearing h = new Hearing(session, tag, alternatives, offline, onDevice, false);
        hearing = h;
        h.go();
    }

    /** Drops the listening going on, if any: its recognizer is cancelled, and it says nothing more. */
    private void drop() {
        Hearing h = hearing;
        hearing = null;
        if (h != null) h.release(true);
    }

    /**
     * One listening: its recognizer and what it has told so far. It tells only while it is the one going on, and
     * ends once, with a "result" or an "error".
     */
    private final class Hearing implements RecognitionListener {
        final int session;
        final String tag;
        final int alternatives;
        /** What the page asked: heard on the phone itself if it can. */
        final boolean offline;
        /** The on-device recognizer hears it (Android 13+), not the online one. */
        final boolean onDevice;
        /** Already tried a second time (see RETRY_MS). */
        final boolean again;
        SpeechRecognizer recognizer;
        boolean ready;
        /** The person began speaking, or some words came. */
        boolean began;
        /** The person stopped speaking, or the listening was stopped: the words are being made out. */
        boolean ending;
        boolean over;
        long levelAt;
        String partial;
        /** The safety net for this stage: not ready, heard too long, or no words coming. */
        Runnable timer;

        Hearing(int session, String tag, int alternatives, boolean offline, boolean onDevice, boolean again) {
            this.session = session;
            this.tag = tag;
            this.alternatives = alternatives;
            this.offline = offline;
            this.onDevice = onDevice;
            this.again = again;
        }

        boolean live() {
            return hearing == this && !over;
        }

        /** Starts the recognizer, unless the listening was dropped meanwhile. */
        void go() {
            if (!live()) return;
            Context context = getContext();
            try {
                recognizer = Build.VERSION.SDK_INT >= 33 && onDevice
                    ? SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
                    : SpeechRecognizer.createSpeechRecognizer(context);
            } catch (RuntimeException e) {
                end("unavailable");
                return;
            }
            try {
                recognizer.setRecognitionListener(this);
                recognizer.startListening(intent(tag, alternatives, offline));
            } catch (RuntimeException e) {
                end("client");
                return;
            }
            watch(READY_WAIT_MS, () -> end("server"));
        }

        /** Stops listening: what was said so far is made out (stop(), or heard for LISTEN_MAX_MS). */
        void stop() {
            if (!live() || ending) return;
            ending = true;
            if (recognizer == null) {
                // stopped while waiting to try again: nothing was heard
                end("no-speech");
                return;
            }
            try {
                recognizer.stopListening();
            } catch (RuntimeException e) {
                end("client");
                return;
            }
            waitForWords();
        }

        private void waitForWords() {
            ending = true;
            // the online recognizer is waiting on the internet; the phone's own one has simply failed
            watch(WORDS_WAIT_MS, () -> end(onDevice ? "client" : "network"));
        }

        private void watch(long ms, Runnable then) {
            if (timer != null) main.removeCallbacks(timer);
            timer = () -> {
                if (live()) then.run();
            };
            main.postDelayed(timer, ms);
        }

        /** Ends with an error for the session (once). */
        void end(String code) {
            if (!live()) return;
            release(false);
            if (hearing == this) hearing = null;
            error(session, code);
        }

        /** Lets the recognizer go; {@code now}: cancelled at once (dropped), else after its callback has returned. */
        void release(boolean now) {
            over = true;
            if (timer != null) main.removeCallbacks(timer);
            timer = null;
            SpeechRecognizer r = recognizer;
            recognizer = null;
            if (r == null) return;
            if (now) {
                destroy(r);
                return;
            }
            spare.add(r);
            main.post(() -> {
                if (spare.remove(r)) destroy(r);
            });
        }

        @Override
        public void onReadyForSpeech(Bundle params) {
            if (!live() || ready) return;
            ready = true;
            send("ready");
            watch(LISTEN_MAX_MS, this::stop);
        }

        @Override
        public void onBeginningOfSpeech() {
            if (!live()) return;
            if (!ready) onReadyForSpeech(null); // a recognizer that never said it was ready
            began = true;
            send("speech");
        }

        @Override
        public void onRmsChanged(float rmsdB) {
            if (!live()) return;
            long now = SystemClock.elapsedRealtime();
            if (now - levelAt < LEVEL_EVERY_MS) return;
            levelAt = now;
            JSObject e = event(session, "level");
            e.put("level", VoiceText.level(rmsdB));
            notifyListeners("voice", e);
        }

        @Override
        public void onBufferReceived(byte[] buffer) {
            // the sound itself: never kept
        }

        @Override
        public void onEndOfSpeech() {
            if (!live()) return;
            waitForWords();
            send("end");
        }

        @Override
        public void onError(int error) {
            if (!live()) return;
            if (!again && !ready && !began && !ending
                && (error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY || error == SpeechRecognizer.ERROR_CLIENT || error == SpeechRecognizer.ERROR_NO_MATCH)) {
                // before anything could be heard: most often the recognizer of the listening just before, not yet
                // let go (the mic pressed again at once). Once more, with a new one.
                release(false);
                Hearing next = new Hearing(session, tag, alternatives, offline, onDevice, true);
                hearing = next;
                main.postDelayed(next::go, RETRY_MS);
                return;
            }
            end(inCall(getContext()) ? "busy" : code(error));
        }

        @Override
        public void onResults(Bundle results) {
            if (!live()) return;
            JSArray versions = alternativesOf(results, alternatives);
            if (versions.length() == 0) {
                end("no-match"); // nothing but empty words
                return;
            }
            release(false);
            if (hearing == this) hearing = null;
            JSObject e = event(session, "result");
            e.put("alternatives", versions);
            e.put("offline", onDevice);
            notifyListeners("voice", e);
        }

        @Override
        public void onPartialResults(Bundle results) {
            if (!live()) return;
            ArrayList<String> texts = results == null ? null : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            String text = texts == null || texts.isEmpty() || texts.get(0) == null ? "" : texts.get(0).trim();
            if (text.isEmpty() || text.equals(partial)) return;
            partial = text;
            began = true;
            JSObject e = event(session, "partial");
            e.put("text", text);
            notifyListeners("voice", e);
        }

        @Override
        public void onEvent(int eventType, Bundle params) {
            // nothing the page needs
        }

        private void send(String type) {
            notifyListeners("voice", event(session, type));
        }
    }

    /** The versions of the words heard, best first: {text, confidence}, the empty ones left out, at most {@code most}. */
    private static JSArray alternativesOf(Bundle results, int most) {
        JSArray out = new JSArray();
        ArrayList<String> texts = results == null ? null : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (texts == null) return out;
        float[] scores = results.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES);
        for (int i = 0; i < texts.size() && out.length() < most; i++) {
            String text = texts.get(i) == null ? "" : texts.get(i).trim();
            if (text.isEmpty()) continue;
            Double confidence = VoiceText.confidence(scores, i);
            JSObject version = new JSObject();
            version.put("text", text);
            version.put("confidence", confidence == null ? JSONObject.NULL : confidence);
            out.put(version);
        }
        return out;
    }

    /** The recognizer's error as the page groups them (VoiceErrorCode in voice-native.ts). */
    private static String code(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_NO_MATCH:
                return "no-match";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "no-speech";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
            case SpeechRecognizer.ERROR_SERVER_DISCONNECTED:
                return "network";
            case SpeechRecognizer.ERROR_SERVER:
            case SpeechRecognizer.ERROR_TOO_MANY_REQUESTS:
                return "server";
            case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED:
            case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE:
                return "language";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "permission";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                return "busy";
            case SpeechRecognizer.ERROR_AUDIO:
                return "audio";
            default:
                return "client";
        }
    }

    /** What the recognizer is asked: free speech in `tag`, `alternatives` versions, the words as they come. */
    private Intent intent(String tag, int alternatives, boolean offline) {
        return new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, tag)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, tag)
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, alternatives)
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, offline)
            .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());
    }

    /* ─────────────── saying the answer ─────────────── */

    /** An answer being said: its "said" events carry the page's token. */
    private static final class Answer {
        final int token;

        Answer(int token) {
            this.token = token;
        }
    }

    /**
     * Says `text` ({token, text, lang, rate}) in the language's voice: "bn" the voice the reminders read with, "en"
     * English. Any Arabic script is left out first, as a last guard (VoiceText.withoutArabic). `rate` 1 is the
     * app's own pace for its voice (as "শুনুন" at ১×), 0.8 slower. It holds the audio focus while it speaks (taken
     * now if no listening took it). "said" events: "playing", then "ended", "stopped" or "error" (no voice).
     */
    @PluginMethod
    public void say(PluginCall call) {
        int token = call.getInt("token", 0);
        String text = VoiceText.withoutArabic(call.getString("text", ""));
        boolean inEnglish = "en".equals(call.getString("lang", "bn"));
        double asked = call.getDouble("rate", 1.0);
        float rate = asked >= 0.5 && asked <= 1.5 ? (float) asked : 1f;
        main.post(() -> {
            speak(token, text, inEnglish, rate);
            call.resolve();
        });
    }

    private void speak(int token, String text, boolean inEnglish, float rate) {
        quiet();
        if (text.isEmpty()) {
            said(token, "error"); // nothing left to say
            return;
        }
        Context context = getContext();
        if (inCall(context)) {
            said(token, "stopped"); // never over a call
            return;
        }
        hold();
        Answer answer = new Answer(token);
        saying = answer;
        BengaliVoice.Listener then = new BengaliVoice.Listener() {
            @Override
            public void onStart() {
                if (saying == answer) said(token, "playing");
            }

            @Override
            public void onDone(boolean spoken) {
                if (saying != answer) return;
                saying = null;
                said(token, spoken ? "ended" : "error");
            }
        };
        float pace = BengaliVoice.RATE * rate;
        if (inEnglish) englishVoice().speak(text, pace, then);
        else bengaliVoice().speak(text, pace, then);
    }

    /** Stops the answer being said, if any: its token hears "stopped". */
    private void quiet() {
        Answer answer = saying;
        saying = null;
        if (bengali != null) bengali.stop();
        if (english != null) english.stop();
        if (answer != null) said(answer.token, "stopped");
    }

    /** The Bengali voice; one that found none looks again, as the person may have installed one since (Amal › ভয়েস). */
    private BengaliVoice bengaliVoice() {
        if (bengali != null && bengali.unavailable()) {
            bengali.shutdown();
            bengali = null;
        }
        if (bengali == null) bengali = new BengaliVoice(getContext(), ATTRIBUTES);
        return bengali;
    }

    /** The English voice, looked for again in the same way. */
    private EnglishVoice englishVoice() {
        if (english != null && english.unavailable()) {
            english.shutdown();
            english = null;
        }
        if (english == null) english = new EnglishVoice(getContext(), ATTRIBUTES);
        return english;
    }

    private void said(int token, String state) {
        JSObject data = new JSObject();
        data.put("token", token);
        data.put("state", state);
        notifyListeners("said", data);
    }

    /* ─────────────── the app on and off the screen ─────────────── */

    /**
     * The app has left the screen (another app, the phone locked, the full-screen reminder or a call over it): a
     * listening ends ("busy" for a call, else "client", so the sheet sets itself back), the answer stops, and the
     * focus goes back, so a recitation held for the voice goes on.
     */
    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        Hearing h = hearing;
        if (h != null) h.end(inCall(getContext()) ? "busy" : "client");
        quiet();
        letGo();
    }

    @Override
    protected void handleOnDestroy() {
        drop();
        quiet();
        letGo();
        for (SpeechRecognizer r : new ArrayList<>(spare)) destroy(r);
        spare.clear();
        for (BengaliVoice.Search s : bengaliChecks) s.cancel();
        bengaliChecks.clear();
        for (EnglishVoice.Search s : englishChecks) s.cancel();
        englishChecks.clear();
        if (bengali != null) bengali.shutdown();
        bengali = null;
        if (english != null) english.shutdown();
        english = null;
        main.removeCallbacksAndMessages(null);
        super.handleOnDestroy();
    }

    /* ─────────────── the audio focus ─────────────── */

    /**
     * Takes the audio focus for the voice (at start or say), unless it is held already, until finish(): other sound
     * holds still meanwhile (RecitationService pauses and goes on after). False if Android refuses it, as during a call.
     */
    private boolean hold() {
        if (focus != null) return true;
        AudioManager audio = (AudioManager) app().getSystemService(Context.AUDIO_SERVICE);
        if (audio == null) return true;
        int result;
        if (Build.VERSION.SDK_INT >= 26) {
            AudioFocusRequest request = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
                .setAudioAttributes(ATTRIBUTES)
                .setOnAudioFocusChangeListener(onFocus, main)
                .build();
            focus = request;
            result = audio.requestAudioFocus(request);
        } else {
            focus = onFocus;
            result = requestFocusBefore26(audio);
        }
        if (result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) return true;
        letGo();
        return false;
    }

    @SuppressWarnings("deprecation")
    private int requestFocusBefore26(AudioManager audio) {
        return audio.requestAudioFocus(onFocus, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE);
    }

    /**
     * Another sound took the focus. For good (another app's music, or the app's own recitation started meanwhile):
     * it is held no longer, and the next answer asks for it again. For good or for a moment (a call ringing): the
     * answer being said stops. A listening goes on either way: the recognizer hears what it can, and tells.
     */
    private void focusChanged(int change) {
        if (change != AudioManager.AUDIOFOCUS_LOSS && change != AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) return;
        if (change == AudioManager.AUDIOFOCUS_LOSS) letGo();
        quiet();
    }

    /** Gives the focus back, if held: a recitation held for the voice goes on. */
    @SuppressWarnings("deprecation")
    private void letGo() {
        if (focus == null) return;
        AudioManager audio = (AudioManager) app().getSystemService(Context.AUDIO_SERVICE);
        if (audio != null) {
            if (Build.VERSION.SDK_INT >= 26) audio.abandonAudioFocusRequest((AudioFocusRequest) focus);
            else audio.abandonAudioFocus(onFocus);
        }
        focus = null;
    }

    /* ─────────────── the recognizers ─────────────── */

    /**
     * The phone can hear speech: it has a microphone (the app installs without one) and a speech recognition service.
     * The page shows its mic buttons, and the widget its mic, only then.
     */
    static boolean hears(Context context) {
        PackageManager packages = context.getPackageManager();
        return packages != null && packages.hasSystemFeature(PackageManager.FEATURE_MICROPHONE) && recognition(context);
    }

    /** A speech recognition service is on the phone (the manifest's queries let the app see it on Android 11+). */
    private static boolean recognition(Context context) {
        try {
            return SpeechRecognizer.isRecognitionAvailable(context);
        } catch (RuntimeException e) {
            return false;
        }
    }

    /** Android 13+: the phone can hear speech on itself, without the internet (for the languages it has). */
    private static boolean onDevice(Context context) {
        if (Build.VERSION.SDK_INT < 33) return false;
        try {
            return SpeechRecognizer.isOnDeviceRecognitionAvailable(context);
        } catch (RuntimeException e) {
            return false;
        }
    }

    /**
     * Whether the phone can hear `tag` without the internet (VoiceText.offline), told to {@code then} once: asked of
     * a recognizer made for the question (Android 13+), "unknown" if it can't be asked or doesn't answer in time.
     */
    private void offline(Context context, String tag, Consumer<String> then) {
        if (Build.VERSION.SDK_INT < 33 || !onDevice(context)) {
            then.accept("unknown");
            return;
        }
        SpeechRecognizer r;
        try {
            r = SpeechRecognizer.createOnDeviceSpeechRecognizer(context);
        } catch (RuntimeException e) {
            then.accept("unknown");
            return;
        }
        spare.add(r);
        boolean[] told = {false};
        Runnable[] late = new Runnable[1];
        Consumer<String> once = state -> {
            if (told[0]) return;
            told[0] = true;
            main.removeCallbacks(late[0]);
            // after the recognizer's own callback has returned
            main.post(() -> {
                if (spare.remove(r)) destroy(r);
            });
            then.accept(state);
        };
        late[0] = () -> once.accept("unknown");
        main.postDelayed(late[0], SUPPORT_WAIT_MS);
        try {
            // the answer comes on the main thread (its executor)
            r.checkRecognitionSupport(intent(tag, 1, true), context.getMainExecutor(), new RecognitionSupportCallback() {
                @Override
                public void onSupportResult(RecognitionSupport support) {
                    once.accept(VoiceText.offline(tag, support.getInstalledOnDeviceLanguages(),
                        support.getPendingOnDeviceLanguages(), support.getSupportedOnDeviceLanguages()));
                }

                @Override
                public void onError(int error) {
                    once.accept("unknown");
                }
            });
        } catch (RuntimeException e) {
            once.accept("unknown");
        }
    }

    /** Android 13+: asks the on-device recognizer to download its pack for `tag`; whether it could be asked. */
    private boolean download(String tag) {
        Context context = getContext();
        if (Build.VERSION.SDK_INT < 33 || !onDevice(context)) return false;
        SpeechRecognizer r;
        try {
            r = SpeechRecognizer.createOnDeviceSpeechRecognizer(context);
        } catch (RuntimeException e) {
            return false;
        }
        spare.add(r);
        // the request waits in the recognizer until its service is bound: it is let go only after a while
        main.postDelayed(() -> {
            if (spare.remove(r)) destroy(r);
        }, DOWNLOAD_KEEP_MS);
        try {
            r.triggerModelDownload(intent(tag, 1, true));
            return true;
        } catch (RuntimeException e) {
            return false;
        }
    }

    private static void destroy(SpeechRecognizer r) {
        try {
            r.cancel();
        } catch (RuntimeException ignored) {
            // not listening
        }
        try {
            r.destroy();
        } catch (RuntimeException ignored) {
            // already gone
        }
    }

    /* ─────────────── small things ─────────────── */

    private JSObject event(int session, String type) {
        JSObject e = new JSObject();
        e.put("session", session);
        e.put("type", type);
        return e;
    }

    private void error(int session, String code) {
        JSObject e = event(session, "error");
        e.put("code", code);
        notifyListeners("voice", e);
    }

    private static String tagOf(PluginCall call) {
        String tag = call.getString("tag", DEFAULT_TAG);
        return tag != null && TAG.matcher(tag).matches() ? tag : DEFAULT_TAG;
    }

    /** A call is ringing or going on (a phone call, or one through an app). */
    private static boolean inCall(Context context) {
        AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        if (audio == null) return false;
        int mode = audio.getMode();
        return mode == AudioManager.MODE_IN_CALL || mode == AudioManager.MODE_IN_COMMUNICATION || mode == AudioManager.MODE_RINGTONE;
    }

    private static void quit(TextToSpeech tts) {
        if (tts == null) return;
        try {
            tts.shutdown();
        } catch (RuntimeException ignored) {
            // already gone
        }
    }

    /** The app itself: the focus outlives the screen it was taken from (handleOnDestroy gives it back). */
    private Context app() {
        return getContext().getApplicationContext();
    }
}

package app.tazkirah;

import android.content.Context;
import android.media.AudioAttributes;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Says voice control's answers in English, when that is the voice's language (VoicePlugin; Bengali answers use
 * BengaliVoice, the voice the reminders read with). Almost every text-to-speech engine speaks English, so the
 * phone's preferred one is tried first, then Google's, then the rest (BengaliVoice.candidates), each given a
 * while to start. India's English first, as the person is heard in (RECOGNITION_TAG in src/lib/voice/prefs.ts),
 * then America's, then any English the engine has. The answers are a sentence or two, said in one go: nothing
 * here waits for another app's sound, as the voice holds the audio focus while it speaks. Main thread only.
 */
final class EnglishVoice {

    /** An engine that hasn't started in this time is passed over. */
    private static final long START_TIMEOUT_MS = 10_000L;

    private static final int IDLE = 0;
    private static final int STARTING = 1;
    private static final int READY = 2;
    private static final int UNAVAILABLE = -1;

    private final Context context;
    private final AudioAttributes attributes;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final List<Runnable> waiting = new ArrayList<>();
    private final UtteranceProgressListener progress = new UtteranceProgressListener() {
        @Override
        public void onStart(String id) {
            main.post(() -> began(id));
        }

        @Override
        public void onDone(String id) {
            main.post(() -> ended(id));
        }

        @Override
        @SuppressWarnings("deprecation")
        public void onError(String id) {
            main.post(() -> failed(id));
        }

        @Override
        public void onError(String id, int code) {
            main.post(() -> failed(id));
        }
    };
    private TextToSpeech tts;
    private Search search;
    private int state = IDLE;
    private int count;

    // the saying in progress (none while prefix is null)
    /** Its sentences are handed to the engine as this id plus their index; a new prefix makes older callbacks stale. */
    private String prefix;
    private int parts;
    private boolean started;
    private BengaliVoice.Listener listener;

    EnglishVoice(Context context, AudioAttributes attributes) {
        this.context = context.getApplicationContext();
        this.attributes = attributes;
    }

    /** The English voice an engine has, if any: India's, America's, or any other. */
    static Locale english(TextToSpeech tts) {
        if (tts == null) return null;
        for (Locale locale : new Locale[] {Locale.forLanguageTag("en-IN"), Locale.forLanguageTag("en-US")}) {
            if (available(tts, locale)) return locale;
        }
        try {
            Set<Locale> all = tts.getAvailableLanguages();
            if (all != null) {
                for (Locale locale : all) {
                    if (locale != null && "en".equals(locale.getLanguage()) && available(tts, locale)) return locale;
                }
            }
        } catch (RuntimeException ignored) {
            // an engine that can't list its languages: plain English is asked for below
        }
        return available(tts, Locale.ENGLISH) ? Locale.ENGLISH : null;
    }

    private static boolean available(TextToSpeech tts, Locale locale) {
        try {
            return tts.isLanguageAvailable(locale) >= TextToSpeech.LANG_AVAILABLE;
        } catch (RuntimeException e) {
            return false; // a broken engine
        }
    }

    /** Starts looking for the phone's English voice now, so an answer asked for later is said at once. */
    void prepare() {
        whenReady(() -> {});
    }

    /** Says {@code text} at {@code pace} (1 is the engine's normal), replacing anything being said. */
    void speak(String text, float pace, BengaliVoice.Listener then) {
        stop();
        List<String> sentences = BengaliVoice.sentences(text);
        if (sentences.isEmpty()) {
            then.onDone(false);
            return;
        }
        String id = "e" + (++count) + ":";
        prefix = id;
        parts = sentences.size();
        started = false;
        listener = then;
        float rate = pace > 0.3f && pace < 2f ? pace : 1f;
        whenReady(() -> {
            if (!id.equals(prefix)) return; // stopped or replaced meanwhile
            if (state != READY) {
                finish(false);
                return;
            }
            try {
                tts.setSpeechRate(rate);
                for (int i = 0; i < sentences.size(); i++) {
                    int mode = i == 0 ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD;
                    if (tts.speak(sentences.get(i), mode, null, id + i) != TextToSpeech.SUCCESS) {
                        silence(tts);
                        finish(false);
                        return;
                    }
                }
            } catch (RuntimeException e) {
                silence(tts);
                finish(false);
            }
        });
    }

    /** Stops the saying in progress; its listener hears nothing more. */
    void stop() {
        clear();
        if (state == READY) silence(tts);
    }

    void shutdown() {
        stop();
        waiting.clear();
        if (search != null) search.cancel();
        search = null;
        if (tts != null) quit(tts);
        tts = null;
        state = IDLE;
    }

    /** Whether the search for a voice found none (a voice installed since is found only by a new search). */
    boolean unavailable() {
        return state == UNAVAILABLE;
    }

    private void whenReady(Runnable then) {
        if (state == READY || state == UNAVAILABLE) {
            then.run();
            return;
        }
        waiting.add(then);
        if (state == STARTING) return;
        state = STARTING;
        search = find(context, (found, engine) -> {
            search = null;
            state = UNAVAILABLE;
            if (found != null) {
                try {
                    found.setAudioAttributes(attributes);
                    found.setOnUtteranceProgressListener(progress);
                    tts = found;
                    state = READY;
                } catch (RuntimeException e) {
                    quit(found);
                }
            }
            List<Runnable> run = new ArrayList<>(waiting);
            waiting.clear();
            for (Runnable r : run) r.run();
        });
    }

    private void began(String id) {
        if (indexOf(id) < 0 || started || listener == null) return;
        started = true;
        listener.onStart();
    }

    private void ended(String id) {
        int i = indexOf(id);
        if (i < 0) return;
        began(id); // an engine that never said it started
        if (i >= parts - 1) finish(true);
    }

    private void failed(String id) {
        if (indexOf(id) < 0) return;
        silence(tts);
        finish(false);
    }

    /** The index of the saying's sentence {@code id} names, or -1 if it is stale. */
    private int indexOf(String id) {
        if (id == null || prefix == null || !id.startsWith(prefix)) return -1;
        try {
            int i = Integer.parseInt(id.substring(prefix.length()));
            return i >= 0 && i < parts ? i : -1;
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    private void finish(boolean spoken) {
        BengaliVoice.Listener then = listener;
        clear();
        if (then != null) then.onDone(spoken);
    }

    private void clear() {
        listener = null;
        prefix = null;
        parts = 0;
    }

    private static void silence(TextToSpeech tts) {
        if (tts == null) return;
        try {
            tts.stop();
        } catch (RuntimeException ignored) {
            // the engine has gone
        }
    }

    private static void quit(TextToSpeech tts) {
        try {
            tts.shutdown();
        } catch (RuntimeException ignored) {
            // already gone
        }
    }

    /* ─────────────── finding an engine with English ─────────────── */

    /** Looks for an engine that speaks English; {@code then} runs on the main thread (never, if cancelled). */
    static Search find(Context context, BengaliVoice.Found then) {
        Search search = new Search(context.getApplicationContext(), then);
        search.next();
        return search;
    }

    /** Tries the engines one at a time until one has English. Main thread only. */
    static final class Search {
        private final Context context;
        private final BengaliVoice.Found then;
        private final Handler main = new Handler(Looper.getMainLooper());
        private final List<String> candidates;
        private int next;
        /** Raised for every engine tried and every one given up: callbacks of earlier ones are ignored. */
        private int attempt;
        private TextToSpeech trying;
        private Runnable timeout;
        private boolean engine;
        private boolean cancelled;

        private Search(Context context, BengaliVoice.Found then) {
            this.context = context;
            this.then = then;
            // no engine is remembered for English: the preferred one nearly always has it
            candidates = BengaliVoice.candidates(BengaliVoice.installedEngines(context), BengaliVoice.preferredEngine(context), null, null);
        }

        void cancel() {
            cancelled = true;
            drop();
        }

        private void next() {
            if (cancelled) return;
            if (next >= candidates.size()) {
                then.run(null, engine);
                return;
            }
            String name = candidates.get(next++);
            int mine = ++attempt;
            // the listener can be called before the constructor returns: hand it on to the main thread
            TextToSpeech.OnInitListener onInit = status -> main.post(() -> started(mine, status));
            try {
                trying = name == null ? new TextToSpeech(context, onInit) : new TextToSpeech(context, onInit, name);
            } catch (RuntimeException e) {
                trying = null;
                attempt++;
                main.post(this::next);
                return;
            }
            Runnable late = () -> {
                if (mine != attempt) return;
                drop();
                next();
            };
            timeout = late;
            main.postDelayed(late, START_TIMEOUT_MS);
        }

        private void started(int mine, int status) {
            if (cancelled || mine != attempt) return;
            if (timeout != null) main.removeCallbacks(timeout);
            timeout = null;
            TextToSpeech tts = trying;
            boolean ok = status == TextToSpeech.SUCCESS && tts != null;
            if (ok) engine = true;
            Locale locale = ok ? english(tts) : null;
            boolean set = false;
            if (locale != null) {
                try {
                    set = tts.setLanguage(locale) >= TextToSpeech.LANG_AVAILABLE;
                } catch (RuntimeException ignored) {
                    // a broken engine
                }
            }
            if (!set) {
                drop();
                next();
                return;
            }
            trying = null;
            then.run(tts, true);
        }

        /** Gives up on the engine being tried. */
        private void drop() {
            attempt++;
            if (timeout != null) main.removeCallbacks(timeout);
            timeout = null;
            if (trying != null) quit(trying);
            trying = null;
        }
    }
}

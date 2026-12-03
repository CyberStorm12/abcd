package app.tazkirah;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.media.AudioAttributes;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;

/**
 * Reads a reminder's Bengali text aloud — exactly the words on screen (the ayah's translation, or
 * the hadith) — with the phone's own text-to-speech in Bengali. No recording of these texts exists
 * in Bengali, so this is the voice there is. The engine chosen in the phone's settings reads it if it
 * has Bengali; if not, another engine on the phone that has it (Google's, on most phones), so a phone
 * whose own engine has no Bengali (Samsung's, for one) reads all the same. It goes sentence by
 * sentence: when another app's sound comes over it for a moment (navigation, a notification), it
 * waits and reads that sentence again. Main thread only.
 */
final class BengaliVoice {

    interface Listener {
        /** The reading has started sounding. */
        void onStart();

        /** It is over; {@code spoken}: false if the phone has no Bengali voice, or it failed. */
        void onDone(boolean spoken);
    }

    interface Found {
        /**
         * {@code tts}: an engine set to Bengali (the caller shuts it down), or null if the phone has
         * none. {@code engine}: whether any text-to-speech engine started at all.
         */
        void run(TextToSpeech tts, boolean engine);
    }

    /** Google's engine ("Speech Services by Google"), the one with a Bengali voice on most phones. */
    static final String GOOGLE = "com.google.android.tts";

    /** The engine found with Bengali (if not the phone's preferred one), and the preferred one it was found instead of. */
    private static final String KEY_ENGINE = "tts_engine";
    private static final String KEY_SKIPPED = "tts_skipped";
    /** An engine that hasn't started in this time is passed over. */
    private static final long START_TIMEOUT_MS = 10_000L;
    /** If another app's sound goes on longer than this, the reading carries on under it. */
    private static final long DUCK_WAIT_MS = 8_000L;
    private static final float DUCKED = 0.2f;
    /** The voice's pace for the reminders; "শুনুন" and listening read at this times the user's ০.৮× or ১× (speak with a rate). */
    static final float RATE = 0.92f;
    /** The engine takes at most 4000 characters at a time (TextToSpeech.getMaxSpeechInputLength). */
    private static final int MAX_PART = 3_900;
    /** What may follow a sentence's end and still belongs to it: closing quotes and brackets. */
    private static final String CLOSING = "\"')]”’»";

    private static final int IDLE = 0;
    private static final int STARTING = 1;
    private static final int READY = 2;
    private static final int UNAVAILABLE = -1;

    private final Context context;
    private final AudioAttributes attributes;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final List<Runnable> waiting = new ArrayList<>();
    private final Runnable afterDuck = this::goOnQuietly;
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
    /** Another app's sound is playing over this one for a moment. */
    private boolean ducked;
    /** The pace of the reading in progress (the engine is set to it before each sentence). */
    private float rate = RATE;

    // the reading in progress (none while parts is null)
    private List<String> parts;
    /** The sentence being read, or to be read next. */
    private int part;
    /** The last sentence handed to the engine (one is handed over ahead, so they follow without a gap). */
    private int queued;
    private Listener listener;
    /** The sentences handed to the engine have this id plus their index; a new prefix makes older callbacks stale. */
    private String prefix;
    private boolean started;
    /** Stopped for another app's sound: the sentence it was on is read again once that is over. */
    private boolean paused;

    BengaliVoice(Context context, AudioAttributes attributes) {
        this.context = context.getApplicationContext();
        this.attributes = attributes;
    }

    /** The Bengali voice an engine has, if any (Bangladesh first). */
    static Locale bengali(TextToSpeech tts) {
        if (tts == null) return null;
        for (Locale locale : new Locale[] {Locale.forLanguageTag("bn-BD"), Locale.forLanguageTag("bn-IN"), Locale.forLanguageTag("bn")}) {
            try {
                if (tts.isLanguageAvailable(locale) >= TextToSpeech.LANG_AVAILABLE) return locale;
            } catch (RuntimeException ignored) {
                // a broken engine: try the next
            }
        }
        return null;
    }

    /** Starts looking for the phone's Bengali voice now, so a reading asked for later starts at once. */
    void prepare() {
        whenReady(() -> {});
    }

    /** Reads {@code text}, replacing any reading. */
    void speak(String text, Listener then) {
        speak(text, RATE, then);
    }

    /** Reads {@code text} at {@code pace} (1 is the engine's normal), replacing any reading. */
    void speak(String text, float pace, Listener then) {
        stop();
        rate = pace > 0.3f && pace < 2f ? pace : RATE;
        List<String> sentences = sentences(text);
        if (sentences.isEmpty()) {
            then.onDone(false);
            return;
        }
        parts = sentences;
        part = 0;
        queued = -1;
        started = false;
        listener = then;
        String id = nextPrefix();
        prefix = id;
        whenReady(() -> {
            if (!id.equals(prefix)) return; // stopped or replaced meanwhile
            if (state != READY) {
                finish(false);
                return;
            }
            if (ducked) pause();
            else read();
        });
    }

    void stop() {
        clear();
        if (state == READY) silence(tts);
    }

    /**
     * {@code on}: another app's sound comes over this one for a moment (navigation, a notification).
     * The sentence being read stops, to be read again once that sound is over, or quietly if it goes on.
     */
    void duck(boolean on) {
        if (ducked == on) return;
        ducked = on;
        if (parts == null) return;
        if (on) {
            if (state == READY && !paused) pause();
        } else if (paused) {
            main.removeCallbacks(afterDuck);
            paused = false;
            read();
        }
    }

    void shutdown() {
        stop();
        waiting.clear();
        if (search != null) search.cancel();
        search = null;
        if (tts != null) quit(tts);
        tts = null;
        state = IDLE;
        ducked = false;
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
                    found.setSpeechRate(RATE);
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

    /** Reads from the current sentence on. */
    private void read() {
        if (parts == null || state != READY) return;
        queued = -1;
        say(part, TextToSpeech.QUEUE_FLUSH);
    }

    private void say(int index, int mode) {
        Bundle params = new Bundle();
        if (ducked) params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, DUCKED);
        int result;
        try {
            tts.setSpeechRate(rate);
            result = tts.speak(parts.get(index), mode, params, prefix + index);
        } catch (RuntimeException e) {
            result = TextToSpeech.ERROR;
        }
        if (result == TextToSpeech.SUCCESS) {
            queued = index;
            return;
        }
        silence(tts);
        finish(false);
    }

    /** Stops for another app's sound; the sentence it was on is read again after it. */
    private void pause() {
        paused = true;
        prefix = nextPrefix(); // what the engine still holds is dropped: its callbacks no longer count
        silence(tts);
        main.removeCallbacks(afterDuck);
        main.postDelayed(afterDuck, DUCK_WAIT_MS);
    }

    private void goOnQuietly() {
        if (!paused) return;
        paused = false;
        read();
    }

    private void began(String id) {
        int i = indexOf(id);
        if (i < 0) return;
        part = i;
        report();
        if (parts != null && queued == i && i + 1 < parts.size()) say(i + 1, TextToSpeech.QUEUE_ADD);
    }

    private void ended(String id) {
        int i = indexOf(id);
        if (i < 0) return;
        report(); // an engine that never said it started
        if (parts == null) return;
        if (i >= parts.size() - 1) {
            finish(true);
            return;
        }
        part = i + 1;
        if (queued < part) say(part, TextToSpeech.QUEUE_ADD);
    }

    private void failed(String id) {
        if (indexOf(id) < 0) return;
        silence(tts);
        finish(false);
    }

    private void report() {
        if (started || listener == null) return;
        started = true;
        listener.onStart();
    }

    /** The index of the reading's sentence {@code id} names, or -1 if it is stale. */
    private int indexOf(String id) {
        if (id == null || prefix == null || parts == null || !id.startsWith(prefix)) return -1;
        try {
            int i = Integer.parseInt(id.substring(prefix.length()));
            return i >= 0 && i < parts.size() ? i : -1;
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    private void finish(boolean spoken) {
        Listener then = listener;
        clear();
        if (then != null) then.onDone(spoken);
    }

    private void clear() {
        listener = null;
        parts = null;
        prefix = null;
        paused = false;
        main.removeCallbacks(afterDuck);
    }

    private String nextPrefix() {
        return "r" + (++count) + ":";
    }

    /** The text in sentences, none left out or changed, each short enough for the engine. */
    static List<String> sentences(String text) {
        List<String> out = new ArrayList<>();
        if (text == null) return out;
        int start = 0;
        int n = text.length();
        for (int i = 0; i < n; i++) {
            char c = text.charAt(i);
            if (c != '।' && c != '॥' && c != '?' && c != '!' && c != '\n') continue;
            int end = i + 1;
            while (end < n && CLOSING.indexOf(text.charAt(end)) >= 0) end++;
            addSentence(out, text.substring(start, end));
            start = end;
            i = end - 1;
        }
        addSentence(out, text.substring(start));
        return out;
    }

    private static void addSentence(List<String> out, String sentence) {
        String s = sentence.trim();
        while (s.length() > MAX_PART) {
            int cut = s.lastIndexOf(' ', MAX_PART);
            if (cut <= 0) cut = MAX_PART;
            out.add(s.substring(0, cut).trim());
            s = s.substring(cut).trim();
        }
        if (!s.isEmpty()) out.add(s);
    }

    /* ─────────────── finding an engine with Bengali ─────────────── */

    /** Looks for an engine that reads Bengali; {@code then} runs on the main thread (never, if cancelled). */
    static Search find(Context context, Found then) {
        Search search = new Search(context.getApplicationContext(), then);
        search.next();
        return search;
    }

    /**
     * The order engines are tried in: the one chosen in the phone's settings — unless it lacked
     * Bengali last time and is still the one chosen, when the engine found then comes first — then
     * the engine found last time, Google's, and the rest. Only engines the phone lists are named:
     * given a name it doesn't know, Android quietly starts the preferred engine instead.
     */
    static List<String> candidates(List<String> installed, String preferred, String saved, String skipped) {
        Set<String> out = new LinkedHashSet<>();
        boolean savedOk = saved != null && installed.contains(saved);
        if (savedOk && Objects.equals(preferred, skipped)) out.add(saved);
        if (preferred != null && installed.contains(preferred)) out.add(preferred);
        if (savedOk) out.add(saved);
        if (installed.contains(GOOGLE)) out.add(GOOGLE);
        out.addAll(installed);
        List<String> list = new ArrayList<>(out);
        if (list.isEmpty()) list.add(null); // none listed: whatever Android starts by default
        return list;
    }

    /** The text-to-speech engines on the phone (package names; the manifest's queries let the app see them). */
    @SuppressWarnings("deprecation")
    static List<String> installedEngines(Context context) {
        List<String> names = new ArrayList<>();
        try {
            List<ResolveInfo> services = context.getPackageManager()
                .queryIntentServices(new Intent(TextToSpeech.Engine.INTENT_ACTION_TTS_SERVICE), PackageManager.MATCH_DEFAULT_ONLY);
            for (ResolveInfo info : services) {
                String name = info.serviceInfo == null ? null : info.serviceInfo.packageName;
                if (name != null && !names.contains(name)) names.add(name);
            }
        } catch (RuntimeException ignored) {
            // none known
        }
        return names;
    }

    /** The engine chosen in the phone's settings (it may be one the app can't see). */
    static String preferredEngine(Context context) {
        try {
            String name = Settings.Secure.getString(context.getContentResolver(), Settings.Secure.TTS_DEFAULT_SYNTH);
            return name == null || name.isEmpty() ? null : name;
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(AyahPlayer.PREFS, Context.MODE_PRIVATE);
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

    /** Tries the engines one at a time ({@link #candidates}) until one has Bengali. Main thread only. */
    static final class Search {
        private final Context context;
        private final Found then;
        private final Handler main = new Handler(Looper.getMainLooper());
        private final String preferred;
        private final List<String> candidates;
        private int next;
        /** Raised for every engine tried and every one given up: callbacks of earlier ones are ignored. */
        private int attempt;
        private TextToSpeech trying;
        private String tryingName;
        private Runnable timeout;
        private boolean engine;
        private boolean cancelled;

        private Search(Context context, Found then) {
            this.context = context;
            this.then = then;
            SharedPreferences prefs = prefs(context);
            preferred = preferredEngine(context);
            candidates = candidates(installedEngines(context), preferred, prefs.getString(KEY_ENGINE, null), prefs.getString(KEY_SKIPPED, null));
        }

        void cancel() {
            cancelled = true;
            drop();
        }

        private void next() {
            if (cancelled) return;
            if (next >= candidates.size()) {
                // the engine found before has lost its Bengali voice too: nothing to try first next time
                prefs(context).edit().remove(KEY_ENGINE).remove(KEY_SKIPPED).apply();
                then.run(null, engine);
                return;
            }
            String name = candidates.get(next++);
            int mine = ++attempt;
            tryingName = name;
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
            Locale locale = ok ? bengali(tts) : null;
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
            remember(tryingName);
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

        /** The engine to try first next time; nothing to keep when it is the preferred one. */
        private void remember(String name) {
            SharedPreferences.Editor edit = prefs(context).edit();
            if (name == null || name.equals(preferred)) {
                edit.remove(KEY_ENGINE).remove(KEY_SKIPPED);
            } else {
                edit.putString(KEY_ENGINE, name);
                if (preferred == null) edit.remove(KEY_SKIPPED);
                else edit.putString(KEY_SKIPPED, preferred);
            }
            edit.apply();
        }
    }
}

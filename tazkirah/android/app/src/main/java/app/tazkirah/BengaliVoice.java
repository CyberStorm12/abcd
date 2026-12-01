package app.tazkirah;

import android.content.Context;
import android.media.AudioAttributes;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Reads a reminder's Bengali text aloud — exactly the words on screen (the ayah's translation, or
 * the hadith) — with the phone's own text-to-speech in Bengali (Google's voice on most phones). No
 * recording of these texts exists in Bengali, so this is the voice there is. Main thread only.
 */
final class BengaliVoice {

    interface Done {
        /** {@code spoken}: false if there is no Bengali voice on the phone or it failed. */
        void run(boolean spoken);
    }

    private static final int IDLE = 0;
    private static final int STARTING = 1;
    private static final int READY = 2;
    private static final int UNAVAILABLE = -1;

    private final Context context;
    private final AudioAttributes attributes;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final List<Runnable> waiting = new ArrayList<>();
    private TextToSpeech tts;
    private int state = IDLE;
    private String utterance;
    private Done done;
    private int count;

    BengaliVoice(Context context, AudioAttributes attributes) {
        this.context = context.getApplicationContext();
        this.attributes = attributes;
    }

    /** The Bengali voice the phone has, if any (Bangladesh first). */
    static Locale bengali(TextToSpeech tts) {
        if (tts == null) return null;
        for (Locale locale : new Locale[] {new Locale("bn", "BD"), new Locale("bn", "IN"), new Locale("bn")}) {
            try {
                if (tts.isLanguageAvailable(locale) >= TextToSpeech.LANG_AVAILABLE) return locale;
            } catch (RuntimeException ignored) {
                // a broken engine: try the next
            }
        }
        return null;
    }

    void speak(String text, Done then) {
        stop();
        String id = "reminder-" + (++count);
        utterance = id;
        done = then;
        whenReady(() -> {
            if (!id.equals(utterance)) return;
            if (state != READY) {
                finish(id, false);
                return;
            }
            int result = tts.speak(text, TextToSpeech.QUEUE_FLUSH, new Bundle(), id);
            if (result != TextToSpeech.SUCCESS) finish(id, false);
        });
    }

    void stop() {
        utterance = null;
        done = null;
        if (tts != null && state == READY) tts.stop();
    }

    void shutdown() {
        stop();
        waiting.clear();
        if (tts != null) tts.shutdown();
        tts = null;
        state = IDLE;
    }

    private void whenReady(Runnable then) {
        if (state == READY || state == UNAVAILABLE) {
            then.run();
            return;
        }
        waiting.add(then);
        if (state == STARTING) return;
        state = STARTING;
        // the listener can be called before the constructor returns: hand it on to the main thread
        tts = new TextToSpeech(context, status -> main.post(() -> ready(status)));
    }

    private void ready(int status) {
        if (tts == null) return; // shut down meanwhile
        Locale locale = status == TextToSpeech.SUCCESS ? bengali(tts) : null;
        if (locale != null) {
            tts.setLanguage(locale);
            tts.setAudioAttributes(attributes);
            tts.setSpeechRate(0.92f);
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String id) {}

                @Override
                public void onDone(String id) {
                    main.post(() -> finish(id, true));
                }

                @Override
                @SuppressWarnings("deprecation")
                public void onError(String id) {
                    main.post(() -> finish(id, false));
                }

                @Override
                public void onError(String id, int code) {
                    main.post(() -> finish(id, false));
                }
            });
            state = READY;
        } else {
            state = UNAVAILABLE;
        }
        List<Runnable> run = new ArrayList<>(waiting);
        waiting.clear();
        for (Runnable r : run) r.run();
    }

    private void finish(String id, boolean spoken) {
        if (id == null || !id.equals(utterance)) return;
        utterance = null;
        Done then = done;
        done = null;
        if (then != null) then.run(spoken);
    }
}

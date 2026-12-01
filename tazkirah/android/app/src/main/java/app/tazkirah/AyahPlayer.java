package app.tazkirah;

import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.Handler;
import android.os.Looper;
import java.util.List;

/**
 * Plays ayahs one after another with Android's media player. Each ayah comes with the same file on
 * several servers (src/lib/recitation.ts): if one fails or stalls the next is tried, and the one that
 * worked is tried first for the following ayahs. Main thread only.
 */
final class AyahPlayer {

    interface Listener {
        /** The first ayah has started sounding. */
        void onPlaying();

        /** All ayahs have been played. */
        void onEnded();

        /** An ayah couldn't be played from any server (it stops there). */
        void onError();
    }

    /** A server that hasn't started playing in this time is passed over for the next. */
    private static final long PREPARE_TIMEOUT_MS = 15_000L;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final AudioAttributes attributes;
    private MediaPlayer player;
    /** Gives up on the server being prepared (only that: other posted work stays queued). */
    private Runnable stall;
    private List<List<String>> ayahs;
    private Listener listener;
    private int ayah;
    private int server;
    private int tries;
    private boolean started;

    AyahPlayer(AudioAttributes attributes) {
        this.attributes = attributes;
    }

    /** Replaces whatever is playing with {@code ayahs}. */
    void play(List<List<String>> ayahs, Listener listener) {
        stop();
        this.ayahs = ayahs;
        this.listener = listener;
        ayah = 0;
        tries = 0;
        started = false;
        server = Math.max(0, server); // keep the server that worked last time
        next();
    }

    void stop() {
        release();
        ayahs = null;
        listener = null;
    }

    private void next() {
        release();
        if (ayahs == null) return;
        if (ayah >= ayahs.size()) {
            finish(true);
            return;
        }
        List<String> urls = ayahs.get(ayah);
        if (urls.isEmpty() || tries >= urls.size()) {
            finish(false);
            return;
        }
        String url = urls.get(server % urls.size());
        MediaPlayer p = new MediaPlayer();
        player = p;
        Runnable stalled = () -> {
            if (player == p) failed();
        };
        stall = stalled;
        p.setAudioAttributes(attributes);
        p.setOnPreparedListener(mp -> {
            if (player != mp) return;
            main.removeCallbacks(stalled);
            mp.start();
            if (!started) {
                started = true;
                if (listener != null) listener.onPlaying();
            }
        });
        p.setOnCompletionListener(mp -> {
            if (player != mp) return;
            ayah++;
            tries = 0;
            next();
        });
        p.setOnErrorListener((mp, what, extra) -> {
            if (player == mp) {
                main.removeCallbacks(stalled);
                failed();
            }
            return true; // handled: no completion callback after an error
        });
        try {
            p.setDataSource(url);
            main.postDelayed(stalled, PREPARE_TIMEOUT_MS);
            p.prepareAsync();
        } catch (Exception e) {
            main.removeCallbacks(stalled);
            main.post(() -> {
                if (player == p) failed();
            });
        }
    }

    /** This server didn't work for this ayah: the next one. */
    private void failed() {
        tries++;
        server++;
        next();
    }

    private void finish(boolean ok) {
        Listener l = listener;
        ayahs = null;
        listener = null;
        release();
        if (l == null) return;
        if (ok) l.onEnded();
        else l.onError();
    }

    private void release() {
        if (stall != null) main.removeCallbacks(stall);
        stall = null;
        MediaPlayer p = player;
        player = null;
        if (p == null) return;
        try {
            p.reset();
        } catch (RuntimeException ignored) {
            // already in an error state
        }
        p.release();
    }
}

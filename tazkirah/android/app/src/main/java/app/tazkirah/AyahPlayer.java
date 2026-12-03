package app.tazkirah;

import android.content.Context;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.Handler;
import android.os.Looper;
import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Plays ayahs one after another with Android's media player. Each ayah comes with the same file on
 * several servers (src/lib/recitation.ts), after a downloaded copy if there is one (a path on the
 * phone, SurahDownloads): if one fails or stalls the next is tried. The server that
 * last played (by its host) is tried first for every ayah — by the reminders and the Quran reader
 * alike, and still after the app was closed — so a server that hangs costs its wait only once.
 * Main thread only.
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
    /** The app's audio settings on the phone: this server, and BengaliVoice's text-to-speech engine. */
    static final String PREFS = "tazkirah_audio";
    private static final String KEY_HOST = "host";

    /** The host of the server that last played (null: none yet); loaded from PREFS once. */
    private static String host;
    private static boolean hostLoaded;

    private final Context context;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final AudioAttributes attributes;
    private MediaPlayer player;
    /** Gives up on the server being prepared (only that: other posted work stays queued). */
    private Runnable stall;
    private List<List<String>> ayahs;
    /** The current ayah's servers in the order they are tried. */
    private List<String> order;
    private Listener listener;
    private int ayah;
    private int tries;
    private boolean started;
    /** The current server's file is prepared: it can be paused and started again. */
    private boolean prepared;
    private float volume = 1f;

    AyahPlayer(Context context, AudioAttributes attributes) {
        this.context = context.getApplicationContext();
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
        next();
    }

    void stop() {
        release();
        ayahs = null;
        listener = null;
    }

    /** Holds the ayah where it is (the listening paused); false if nothing is sounding to hold. */
    boolean pause() {
        MediaPlayer p = player;
        if (p == null || !prepared) return false;
        try {
            if (!p.isPlaying()) return false;
            p.pause();
            return true;
        } catch (IllegalStateException e) {
            return false;
        }
    }

    /** Goes on from where {@link #pause} held it; false if there is nothing held. */
    boolean resume() {
        MediaPlayer p = player;
        if (p == null || !prepared) return false;
        try {
            p.start();
            return true;
        } catch (IllegalStateException e) {
            return false;
        }
    }

    /** 1 for full; lower while another app speaks over it for a moment (navigation, a notification). Kept for the ayahs after. */
    void setVolume(float level) {
        volume = level;
        MediaPlayer p = player;
        if (p == null) return;
        try {
            p.setVolume(level, level);
        } catch (IllegalStateException ignored) {
            // in an error state: the next server starts at this level
        }
    }

    private void next() {
        release();
        if (ayahs == null) return;
        if (ayah >= ayahs.size()) {
            finish(true);
            return;
        }
        if (tries == 0) order = byHost(ayahs.get(ayah), lastHost());
        if (tries >= order.size()) {
            finish(false);
            return;
        }
        String url = order.get(tries);
        MediaPlayer p = new MediaPlayer();
        player = p;
        Runnable stalled = () -> {
            if (player == p) failed();
        };
        stall = stalled;
        p.setAudioAttributes(attributes);
        setVolume(volume);
        p.setOnPreparedListener(mp -> {
            if (player != mp) return;
            main.removeCallbacks(stalled);
            remember(url);
            prepared = true;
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
        next();
    }

    /** {@code urls} with the one on {@code host} first, the others after it in their own order; a downloaded copy stays before them all. */
    static List<String> byHost(List<String> urls, String host) {
        List<String> out = new ArrayList<>(urls);
        if (host == null) return out;
        int first = 0;
        while (first < out.size() && !out.get(first).startsWith("http")) first++;
        for (int i = first; i < out.size(); i++) {
            if (host.equals(hostOf(out.get(i)))) {
                out.add(first, out.remove(i));
                break;
            }
        }
        return out;
    }

    static String hostOf(String url) {
        try {
            String h = new URI(url).getHost();
            return h == null ? null : h.toLowerCase(Locale.ROOT);
        } catch (Exception e) {
            return null;
        }
    }

    private String lastHost() {
        if (!hostLoaded) {
            hostLoaded = true;
            host = prefs().getString(KEY_HOST, null);
        }
        return host;
    }

    /** This server played: try it first from now on. */
    private void remember(String url) {
        String h = hostOf(url);
        if (h == null || h.equals(lastHost())) return;
        host = h;
        prefs().edit().putString(KEY_HOST, h).apply();
    }

    private SharedPreferences prefs() {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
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
        prepared = false;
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

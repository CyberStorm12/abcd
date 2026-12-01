package app.tazkirah;

import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONException;

/**
 * Plays an ayah's recitation with Android's own media player. The Quran reader uses it only when
 * the web view could not play the recitation from any of its servers (see src/lib/recitation.ts):
 * it tries the same servers in turn, and reports back "playing", "ended" or "error" for the
 * request's token, so the reader can ignore a request it has since replaced.
 */
@CapacitorPlugin(name = "Recitation")
public class RecitationPlugin extends Plugin {

    /** A server that hasn't started playing in this time is passed over for the next. */
    private static final long PREPARE_TIMEOUT_MS = 15_000L;

    private final Handler main = new Handler(Looper.getMainLooper());
    private MediaPlayer player;
    /** Gives up on the server being prepared (only that: other posted work, like a newer request, stays queued). */
    private Runnable stall;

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
        main.post(() -> start(urls, 0, token));
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        main.post(this::release);
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        main.post(this::release);
    }

    /** Main thread. Starts {@code urls[i]}, moving on to the next server if it fails or stalls. */
    private void start(List<String> urls, int i, int token) {
        release();
        if (i >= urls.size()) {
            emit(token, "error");
            return;
        }
        MediaPlayer p = new MediaPlayer();
        player = p;
        Runnable stalled = () -> {
            if (player == p) start(urls, i + 1, token);
        };
        stall = stalled;
        p.setAudioAttributes(new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build());
        p.setOnPreparedListener(mp -> {
            if (player != mp) return;
            main.removeCallbacks(stalled);
            mp.start();
            emit(token, "playing");
        });
        p.setOnCompletionListener(mp -> {
            if (player != mp) return;
            release();
            emit(token, "ended");
        });
        p.setOnErrorListener((mp, what, extra) -> {
            if (player == mp) {
                main.removeCallbacks(stalled);
                start(urls, i + 1, token);
            }
            return true; // handled: no completion callback after an error
        });
        try {
            p.setDataSource(urls.get(i));
            main.postDelayed(stalled, PREPARE_TIMEOUT_MS);
            p.prepareAsync();
        } catch (Exception e) {
            main.removeCallbacks(stalled);
            start(urls, i + 1, token);
        }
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

    private void emit(int token, String state) {
        JSObject data = new JSObject();
        data.put("token", token);
        data.put("state", state);
        notifyListeners("state", data);
    }
}

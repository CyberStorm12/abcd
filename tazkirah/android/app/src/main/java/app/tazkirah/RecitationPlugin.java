package app.tazkirah;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.media.AudioAttributes;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Collections;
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

    private final Handler main = new Handler(Looper.getMainLooper());
    private final AyahPlayer player = new AyahPlayer(new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build());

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
        main.post(() -> player.play(Collections.singletonList(urls), new AyahPlayer.Listener() {
            @Override
            public void onPlaying() {
                emit(token, "playing");
            }

            @Override
            public void onEnded() {
                emit(token, "ended");
            }

            @Override
            public void onError() {
                emit(token, "error");
            }
        }));
        call.resolve();
    }

    /** Whether the phone can speak Bengali (its text-to-speech engine has a Bengali voice). */
    @PluginMethod
    public void voice(PluginCall call) {
        main.post(() -> {
            final TextToSpeech[] engine = new TextToSpeech[1];
            engine[0] = new TextToSpeech(getContext(), status -> main.post(() -> {
                JSObject result = new JSObject();
                result.put("engine", status == TextToSpeech.SUCCESS);
                result.put("bengali", status == TextToSpeech.SUCCESS && BengaliVoice.bengali(engine[0]) != null);
                call.resolve(result);
                if (engine[0] != null) engine[0].shutdown();
            }));
        });
    }

    /** The text-to-speech engine's screen for downloading voices (Bengali), or the system's speech settings. */
    @PluginMethod
    public void installVoice(PluginCall call) {
        Intent install = new Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(install);
        } catch (ActivityNotFoundException e) {
            try {
                getContext().startActivity(new Intent("com.android.settings.TTS_SETTINGS").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } catch (ActivityNotFoundException ignored) {
                // nowhere to send the user
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        main.post(player::stop);
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        main.post(player::stop);
    }

    private void emit(int token, String state) {
        JSObject data = new JSObject();
        data.put("token", token);
        data.put("state", state);
        notifyListeners("state", data);
    }
}

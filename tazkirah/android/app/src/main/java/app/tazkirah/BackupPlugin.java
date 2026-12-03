package app.tazkirah;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * The backup file (src/lib/backup.ts, backup-io.ts): written where the user chooses on Android's own "save
 * as" page (ACTION_CREATE_DOCUMENT: the phone's storage, Google Drive, a memory card), and read from the one
 * file the user picks (ACTION_OPEN_DOCUMENT). The app is handed only that one file, so it needs no storage
 * permission. Both pages exist on every Android the app runs on (4.4+). The file itself is written and read off
 * the UI thread: one kept on Google Drive may first have to come down, and the app must not freeze meanwhile.
 */
@CapacitorPlugin(name = "Backup")
public class BackupPlugin extends Plugin {

    /** A backup is a few kilobytes; a file past this is not one (backup.ts BACKUP_MAX_BYTES). */
    private static final int MAX_BYTES = 1_000_000;

    @PluginMethod
    public void save(PluginCall call) {
        String text = call.getString("text");
        if (text == null) {
            call.reject("no text");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/json");
        intent.putExtra(Intent.EXTRA_TITLE, call.getString("name", "tazkirah-backup.json"));
        launch(call, intent, "saved");
    }

    @PluginMethod
    public void open(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        // file managers name a .json file's type in different ways, or not at all
        intent.setType("*/*");
        launch(call, intent, "opened");
    }

    /** The page for `call`; a phone without one (some stripped-down ones) gets a plain refusal. */
    private void launch(PluginCall call, Intent intent, String callback) {
        try {
            startActivityForResult(call, intent, callback);
        } catch (ActivityNotFoundException e) {
            bridge.releaseCall(call);
            call.reject("no page to pick a file");
        }
    }

    /** The document the user chose on Android's page; null when they turned back. */
    private static Uri chosen(ActivityResult result) {
        return result.getResultCode() == Activity.RESULT_OK && result.getData() != null ? result.getData().getData() : null;
    }

    /** File work away from the UI thread (the call is answered from there; Capacitor allows that). */
    private static void inBackground(Runnable work) {
        new Thread(work, "tazkirah-backup").start();
    }

    @ActivityCallback
    private void saved(PluginCall call, ActivityResult result) {
        if (call == null) return;
        // kept by startActivityForResult until now; answered below, from here or the file's thread
        bridge.releaseCall(call);
        Uri uri = chosen(result);
        if (uri == null) {
            JSObject out = new JSObject();
            out.put("saved", false);
            call.resolve(out);
            return;
        }
        byte[] text = call.getString("text", "").getBytes(StandardCharsets.UTF_8);
        ContentResolver resolver = getContext().getContentResolver();
        inBackground(() -> {
            try (OutputStream stream = resolver.openOutputStream(uri, "w")) {
                if (stream == null) throw new IOException("no stream");
                stream.write(text);
                stream.flush();
                JSObject out = new JSObject();
                out.put("saved", true);
                call.resolve(out);
            } catch (IOException | RuntimeException e) {
                call.reject("could not write the file", e);
            }
        });
    }

    @ActivityCallback
    private void opened(PluginCall call, ActivityResult result) {
        if (call == null) return;
        bridge.releaseCall(call);
        Uri uri = chosen(result);
        if (uri == null) {
            call.resolve(new JSObject());
            return;
        }
        ContentResolver resolver = getContext().getContentResolver();
        inBackground(() -> {
            JSObject out = new JSObject();
            try (InputStream stream = resolver.openInputStream(uri)) {
                if (stream == null) throw new IOException("no stream");
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                byte[] buffer = new byte[8192];
                int n;
                while ((n = stream.read(buffer)) != -1) {
                    bytes.write(buffer, 0, n);
                    if (bytes.size() > MAX_BYTES) {
                        out.put("large", true);
                        call.resolve(out);
                        return;
                    }
                }
                out.put("text", new String(bytes.toByteArray(), StandardCharsets.UTF_8));
                call.resolve(out);
            } catch (IOException | RuntimeException e) {
                call.reject("could not read the file", e);
            }
        });
    }
}

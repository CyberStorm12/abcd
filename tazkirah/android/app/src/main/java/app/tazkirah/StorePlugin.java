package app.tazkirah;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * "Play Store-এ আপডেট দেখুন" on the About page: the app's page in the Play Store app, or on the web where there is
 * none. Only when it is tapped; the app never checks for updates itself.
 */
@CapacitorPlugin(name = "StorePage")
public class StorePlugin extends Plugin {

    private static final String ID = "app.tazkirah";

    @PluginMethod
    public void open(PluginCall call) {
        boolean opened = show(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + ID)).setPackage("com.android.vending"))
            || show(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=" + ID)));
        JSObject result = new JSObject();
        result.put("opened", opened);
        call.resolve(result);
    }

    private boolean show(Intent intent) {
        try {
            getContext().startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        }
    }
}

package app.tazkirah;

import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.content.res.Resources;
import android.os.Build;
import android.os.Bundle;
import android.view.Window;
import android.webkit.WebView;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final String PREFS = "tazkirah_ui";
    /** The theme picked in the app ("system", "light" or "dark"), kept here for the next start. */
    private static final String KEY_THEME = "theme";
    // the page's background (src/app/globals.css --paper), light and dark
    private static final int PAPER = 0xFFF3EDE2;
    private static final int PAPER_DARK = 0xFF10130F;
    /** The theme the web app saved (src/lib/store.ts), or null while there is no page to ask. */
    private static final String READ_THEME = "(function(){try{var s=localStorage.getItem('tazkirah:v1');if(s===null)return null;"
        + "var t=JSON.parse(s).theme;return t==='light'||t==='dark'?t:'system'}catch(e){return null}})()";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // local plugins must be registered before the bridge starts
        registerPlugin(ReminderOverlayPlugin.class);
        registerPlugin(RecitationPlugin.class);
        registerPlugin(PhoneCarePlugin.class);
        // the backup file: saved and opened through Android's own pages (src/lib/backup-io.ts)
        registerPlugin(BackupPlugin.class);
        // the home-screen widget's days (src/lib/widget-native.ts), and the app's Play Store page from About
        registerPlugin(WidgetPlugin.class);
        registerPlugin(StorePlugin.class);
        // voice control: the phone hears what is said while the mic is pressed, and says the answer (src/lib/voice-native.ts)
        registerPlugin(VoicePlugin.class);
        // made again rather than opened: from the recent apps, or after Android let the app go in the background
        if (savedInstanceState != null || (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) {
            ReminderOverlayPlugin.forgetVoice(getIntent());
        }
        super.onCreate(savedInstanceState);
        paintBehindPage();
        paintBars();
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        paintBehindPage();
        paintBars();
    }

    @Override
    public void onStop() {
        super.onStop();
        rememberTheme();
    }

    /**
     * What shows until the page has painted: its own background, dark when the page will be
     * (capacitor.config.ts sets the light one only), so a dark page doesn't open with a cream flash.
     */
    private void paintBehindPage() {
        WebView web = webView();
        if (web != null) web.setBackgroundColor(dark() ? PAPER_DARK : PAPER);
    }

    /**
     * Android 7–14 draw the page between the status bar and the navigation bar, which would keep the
     * theme's grey and black. They take the page's background instead, light or dark as the phone is,
     * with icons to match. Capacitor's SystemBars puts back the icons it picked at start on every
     * configuration change (in super, just before this), so the icons are set here too.
     * Android 15+ draws the page under the bars (app-shell.tsx sets the icons).
     */
    private void paintBars() {
        if (Build.VERSION.SDK_INT >= 35) return;
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int color = night ? PAPER_DARK : PAPER;
        Window window = getWindow();
        WindowInsetsControllerCompat icons = WindowCompat.getInsetsController(window, window.getDecorView());
        window.setStatusBarColor(color);
        icons.setAppearanceLightStatusBars(!night);
        // dark navigation bar icons exist only from Android 8 (API 26): before that the icons are white, so the bar stays black
        if (Build.VERSION.SDK_INT >= 26) {
            window.setNavigationBarColor(color);
            icons.setAppearanceLightNavigationBars(!night);
        }
    }

    private boolean dark() {
        String theme = prefs().getString(KEY_THEME, "system");
        if ("dark".equals(theme)) return true;
        if ("light".equals(theme)) return false;
        // the phone's dark theme reaches the page from Android 10 (as values-night-v29)
        return Build.VERSION.SDK_INT >= 29
            && (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    /** Keeps the theme picked in the app for the next start: for the first frame, and on Android 13+ the launch screen. */
    private void rememberTheme() {
        WebView web = webView();
        if (web == null) return;
        try {
            web.evaluateJavascript(READ_THEME, value -> {
                String theme = value == null ? "" : value.replace("\"", "");
                if (!"system".equals(theme) && !"light".equals(theme) && !"dark".equals(theme)) return;
                SharedPreferences prefs = prefs();
                // nothing kept yet (a first start, or the app's data cleared): set the launch screen all the same
                if (prefs.contains(KEY_THEME) && theme.equals(prefs.getString(KEY_THEME, null))) return;
                prefs.edit().putString(KEY_THEME, theme).apply();
                launchScreenFor(theme);
            });
        } catch (RuntimeException ignored) {
            // no web view to ask
        }
    }

    /** Android 13+: the launch screen in the theme picked in the app; the phone's own (styles.xml) for "system". */
    private void launchScreenFor(String theme) {
        if (Build.VERSION.SDK_INT < 33) return;
        int style = "dark".equals(theme)
            ? R.style.AppTheme_NoActionBarLaunch_Dark
            : "light".equals(theme) ? R.style.AppTheme_NoActionBarLaunch_Light : Resources.ID_NULL;
        try {
            getSplashScreen().setSplashScreenTheme(style);
        } catch (RuntimeException ignored) {
            // it stays as it was
        }
    }

    private WebView webView() {
        Bridge bridge = getBridge();
        return bridge == null ? null : bridge.getWebView();
    }

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS, MODE_PRIVATE);
    }
}

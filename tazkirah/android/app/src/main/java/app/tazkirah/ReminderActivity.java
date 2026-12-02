package app.tazkirah;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import java.util.function.Consumer;
import org.json.JSONObject;

/**
 * The reminder over the lock screen (it wakes the screen, as alarm clocks do), with everything
 * behind it blurred. Only its button closes it. If the phone is unlocked and the user leaves this
 * screen without it — home, recent apps, another app — the reminder moves into ReminderWindow and
 * stays over whatever comes next (with "display over other apps"; without it Android gives no way to).
 */
public class ReminderActivity extends Activity implements ReminderView.Host {

    static final String EXTRA = "reminder";
    /**
     * false: show it over the lock screen the next time the phone wakes, without waking it now. Each
     * launch says so itself: the manifest doesn't turn the screen on for this activity.
     */
    private static final String EXTRA_WAKE = "wake";
    /** The reminder on screen, kept so that a restart after Android closed the app shows it, not the first one this screen opened with. */
    private static final String SHOWING = "showing";
    /** The screen stays awake this long for reading; after that it may sleep (and this shows again on wake). */
    private static final long KEEP_AWAKE_MS = 2 * 60_000L;

    private static boolean visible;
    /** The screen up now (one at a time: singleInstance), for an alarm answered elsewhere; null for none. */
    private static ReminderActivity current;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private ReminderView view;
    private Consumer<Boolean> blurListener;
    /** Closed by its own button (or on the way into the app): nothing to carry over. */
    private boolean leaving;
    /** The unlock screen is up because "পুরো পাঠ দেখুন" was tapped on a locked phone. */
    private boolean opening;
    /** Went out of sight (screen off) without being closed: it starts its countdown again when back. */
    private boolean away;
    /** The user chose to leave it (home, recent apps, another app): not the screen going off, a call, or Android pausing it around a wake. */
    private boolean userLeft;

    /** Whether this screen is in front right now (a newer reminder then replaces what it shows). */
    static boolean isVisible() {
        return visible;
    }

    /** The reminder (or alarm) this screen shows, or null. Main thread. */
    static String shownJson() {
        return current == null || current.view == null ? null : current.view.json();
    }

    /**
     * An alarm on this screen has been answered (WakeAlarm.answer): the reminder held back meanwhile
     * takes its place, or the screen closes. Whether it was showing an alarm. Main thread.
     */
    static boolean swapAlarm(String next) {
        ReminderActivity screen = current;
        if (screen == null || screen.view == null || !screen.view.isAlarm() || screen.isFinishing()) return false;
        if (next != null && screen.view.bind(next, ReminderView.READ_SECONDS)) {
            prefs(screen).edit().putString(SHOWING, next).apply();
            screen.keepAwake();
            ReminderAlarmReceiver.playAudio(screen, next);
        } else {
            screen.done();
        }
        return true;
    }

    /** Closes this screen if it shows the reminder {@code id} (its prayer marked from the notification). Main thread. */
    static void closeIfShowing(int id) {
        ReminderActivity screen = current;
        if (screen == null || screen.view == null || screen.view.isAlarm() || screen.isFinishing()) return;
        JSONObject r = WakeAlarm.parse(screen.view.json());
        if (r != null && r.optInt("id") == id) screen.done();
    }

    /**
     * Starts this screen (allowed from the background because the user granted "display over other
     * apps"). {@code wake}: turn the screen on for it now, rather than waiting for the phone to be woken.
     */
    static void show(Context context, String json, boolean wake) {
        context.startActivity(intent(context, json).putExtra(EXTRA_WAKE, wake));
    }

    /**
     * This screen for a reminder, as a full-screen notification opens it (ReminderAlarmReceiver.post):
     * Android turns that into this screen when the phone is locked or its screen is off (as alarm
     * clocks do), and shows it as a pop-up while the phone is in use; tapping it opens the screen.
     */
    static Intent intent(Context context, String json) {
        return new Intent(context, ReminderActivity.class)
            .putExtra(EXTRA, json)
            // an automated launch: on Android 15+ a pause for sleep during this start would otherwise carry a user-leave hint
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION);
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        current = this;
        // back after Android closed the app: the reminder last on screen (a newer one than the launch's,
        // perhaps), over the lock screen without waking it
        String restored = state == null ? null : prefs(this).getString(SHOWING, null);
        Intent launch = getIntent();
        String json = restored != null ? restored : launch.getStringExtra(EXTRA);
        boolean wake = restored == null && launch.getBooleanExtra(EXTRA_WAKE, true);
        if (Build.VERSION.SDK_INT >= 27) {
            // whether to wake first: Android decides when this screen may show over the lock screen
            setTurnScreenOn(wake);
            setShowWhenLocked(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED);
        }
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        view = new ReminderView(this, this);
        setContentView(view);
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), view);
        bars.setAppearanceLightStatusBars(false);
        bars.setAppearanceLightNavigationBars(false);
        // a swipe up from the bottom edge (easy to make while scrolling) only reveals the navigation bar
        bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        bars.hide(WindowInsetsCompat.Type.navigationBars());
        blurBehind();
        bind(json, wake);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        bind(intent.getStringExtra(EXTRA), intent.getBooleanExtra(EXTRA_WAKE, true));
    }

    private void bind(String json, boolean wake) {
        if (!view.bind(json, ReminderView.READ_SECONDS)) {
            leaving = true;
            finish();
            return;
        }
        prefs(this).edit().putString(SHOWING, json).apply();
        ReminderWindow.hide(); // one reminder on screen at a time: this one is newer (or the same, moved here)
        if (Build.VERSION.SDK_INT >= 27) {
            setTurnScreenOn(wake);
            // Android only stores that; showing over the lock screen (again) makes it act on it now
            setShowWhenLocked(true);
        } else if (wake) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        away = !wake;
        keepAwake();
    }

    private void keepAwake() {
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        handler.removeCallbacksAndMessages(null);
        handler.postDelayed(() -> getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON), KEEP_AWAKE_MS);
    }

    /**
     * Back never closes it. Android 12–15 deliver back here (this app doesn't opt in to the new back
     * handling); Android 16 sends it to ReminderView's callback instead.
     */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // only "বুঝেছি" closes a reminder
    }

    @Override
    protected void onStart() {
        super.onStart();
        visible = true;
        opening = false; // back from the unlock screen without unlocking
        if (away) {
            away = false;
            view.restart();
            keepAwake();
        }
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        userLeft = true;
    }

    @Override
    protected void onResume() {
        super.onResume();
        userLeft = false;
    }

    /**
     * Out of sight without its button. The screen went off, or the phone is still locked and the user
     * didn't leave it (Android may stop this screen around waking it): it stays, and Android shows it
     * again over the lock screen. A call took the screen: it comes back after the call. The user left
     * it — home (also from the lock screen), recent apps (even swiping it away there), another app: it
     * carries on in ReminderWindow over whatever comes next, hidden by the lock screen until unlock.
     */
    @Override
    protected void onStop() {
        super.onStop();
        visible = false;
        String json = view.json();
        if (leaving || opening || isChangingConfigurations() || json == null) return;
        if (ReminderAlarmReceiver.inCall(this)) {
            RecitationService.stop(this); // no reminder audio under a call, even where Android doesn't stop it
            // an alarm waits in its notification (AlarmService), quiet during the call
            if (!view.isAlarm()) ReminderStore.armRetryShown(this, json);
            leaving = true;
            finishAndRemoveTask();
            return;
        }
        PowerManager power = (PowerManager) getSystemService(Context.POWER_SERVICE);
        KeyguardManager keyguard = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
        if ((power != null && !power.isInteractive()) || (!userLeft && keyguard != null && keyguard.isKeyguardLocked())) {
            away = true;
            return;
        }
        // without the permission nothing can stay on top
        if (!Settings.canDrawOverlays(this)) return;
        ReminderWindow.show(this, json, view.secondsLeft());
        leaving = true;
        finishAndRemoveTask();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        // closed for good: nothing to bring back (unless a newer screen has stored its own reminder meanwhile)
        String json = view.json();
        if (isFinishing() && json != null) {
            SharedPreferences prefs = prefs(this);
            if (json.equals(prefs.getString(SHOWING, null))) prefs.edit().remove(SHOWING).apply();
        }
        view.release();
        if (current == this) current = null;
        if (Build.VERSION.SDK_INT >= 31 && blurListener != null) {
            getWindowManager().removeCrossWindowBlurEnabledListener(blurListener);
        }
        super.onDestroy();
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("tazkirah_overlay", Context.MODE_PRIVATE);
    }

    @Override
    public void done() {
        leaving = true;
        RecitationService.stop(this);
        finishAndRemoveTask();
    }

    /** Opens the full passage in the app — after unlocking, if the phone is locked. */
    @Override
    public void open(String url) {
        RecitationService.stop(this);
        String tapped = view.json();
        Runnable go = () -> {
            opening = false;
            leaving = true;
            startActivity(new Intent(this, MainActivity.class)
                .putExtra(ReminderOverlayPlugin.EXTRA_URL, url)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP));
            // a newer reminder that arrived while unlocking isn't the one opened: it stays, over the app
            String latest = view.json();
            if (latest != null && !latest.equals(tapped) && Settings.canDrawOverlays(this)) {
                ReminderWindow.show(this, latest, view.secondsLeft());
            }
            finishAndRemoveTask();
        };
        KeyguardManager keyguard = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && keyguard != null && keyguard.isKeyguardLocked()) {
            opening = true; // the unlock screen comes up over this: that isn't leaving the reminder
            keyguard.requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
                @Override
                public void onDismissSucceeded() {
                    go.run();
                }

                @Override
                public void onDismissCancelled() {
                    opening = false;
                }

                @Override
                public void onDismissError() {
                    opening = false;
                }
            });
        } else {
            go.run();
        }
    }

    private void blurBehind() {
        if (Build.VERSION.SDK_INT < 31) return;
        WindowManager.LayoutParams params = getWindow().getAttributes();
        params.flags |= WindowManager.LayoutParams.FLAG_BLUR_BEHIND;
        params.setBlurBehindRadius(view.dp(26));
        getWindow().setAttributes(params);
        // blur can be off (battery saver, some devices): then the scrim alone has to cover
        blurListener = view::setBlurred;
        getWindowManager().addCrossWindowBlurEnabledListener(getMainExecutor(), blurListener);
    }
}

package app.tazkirah;

import android.app.Activity;
import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.WindowManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import java.util.function.Consumer;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The reminder over the lock screen (it wakes the screen, as alarm clocks do), with everything
 * behind it blurred. Only its button closes it. If the phone is unlocked and the user leaves this
 * screen without it — home, recent apps, another app — the reminder moves into ReminderWindow and
 * stays over whatever comes next (with "display over other apps"; without it Android gives no way to).
 */
public class ReminderActivity extends Activity implements ReminderView.Host {

    static final String EXTRA = "reminder";
    /** false: show it over the lock screen the next time the phone wakes, without waking it now. */
    private static final String EXTRA_WAKE = "wake";
    /** The channel the web app creates for reminders (local-notify.ts). */
    private static final String CHANNEL = "reminders";
    private static final int DEEP_GREEN = 0xFF1D4F3E;
    /** The screen stays awake this long for reading; after that it may sleep (and this shows again on wake). */
    private static final long KEEP_AWAKE_MS = 2 * 60_000L;

    private static boolean visible;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private ReminderView view;
    private Consumer<Boolean> blurListener;
    /** Closed by its own button (or on the way into the app): nothing to carry over. */
    private boolean leaving;
    /** The unlock screen is up because "পুরো পাঠ দেখুন" was tapped on a locked phone. */
    private boolean opening;
    /** Went out of sight (screen off) without being closed: it starts its countdown again when back. */
    private boolean away;

    /** Whether this screen is in front right now (a newer reminder then replaces what it shows). */
    static boolean isVisible() {
        return visible;
    }

    /**
     * Starts this screen (allowed from the background because the user granted "display over other
     * apps"). {@code wake}: turn the screen on for it now, rather than waiting for the phone to be woken.
     */
    static void show(Context context, String json, boolean wake) {
        context.startActivity(intent(context, json).putExtra(EXTRA_WAKE, wake));
    }

    /**
     * Without "display over other apps": a full-screen notification, which Android turns into this
     * screen when the phone is locked or its screen is off (as alarm clocks do), and shows as a
     * pop-up while the phone is in use — tapping it opens the screen. It takes the id of the plain
     * notification scheduled for the same reminder, so it replaces it rather than doubling it.
     */
    static void notifyFullScreen(Context context, String json) {
        JSONObject r;
        try {
            r = new JSONObject(json);
        } catch (JSONException | NullPointerException e) {
            return;
        }
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        if (!manager.areNotificationsEnabled()) return;
        int id = r.optInt("id", (int) (r.optLong("at") / 60_000L));
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager system = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (system.getNotificationChannel(CHANNEL) == null) {
                system.createNotificationChannel(new NotificationChannel(CHANNEL, "আমলের রিমাইন্ডার", NotificationManager.IMPORTANCE_HIGH));
            }
        }
        PendingIntent open = PendingIntent.getActivity(context, id, intent(context, json), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String body = "“" + r.optString("text") + "” — " + r.optString("citation");
        Notification notification = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_tazkirah)
            .setColor(DEEP_GREEN)
            .setContentTitle(r.optString("title"))
            .setContentText(body)
            .setSubText(r.optString("deed"))
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setFullScreenIntent(open, true)
            .setContentIntent(open)
            .setAutoCancel(true)
            .build();
        try {
            manager.notify(id, notification);
        } catch (SecurityException ignored) {
            // notifications switched off since the check above
        }
    }

    private static Intent intent(Context context, String json) {
        return new Intent(context, ReminderActivity.class)
            .putExtra(EXTRA, json)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (Build.VERSION.SDK_INT >= 27) setShowWhenLocked(true);
        else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED);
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
        bind(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        bind(intent);
    }

    private void bind(Intent intent) {
        String json = intent == null ? null : intent.getStringExtra(EXTRA);
        if (!view.bind(json, ReminderView.READ_SECONDS)) {
            leaving = true;
            finish();
            return;
        }
        ReminderWindow.hide(); // one reminder on screen at a time: this one is newer (or the same, moved here)
        boolean wake = intent.getBooleanExtra(EXTRA_WAKE, true);
        if (Build.VERSION.SDK_INT >= 27) {
            setTurnScreenOn(wake);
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

    /**
     * Out of sight without its button. The screen went off: it stays, and Android shows it again over
     * the lock screen when the phone wakes. A call took the screen: it comes back after the call. The
     * user left it — home, recent apps (even swiping it away there), another app, the unlock screen:
     * it carries on in ReminderWindow over whatever comes next.
     */
    @Override
    protected void onStop() {
        super.onStop();
        visible = false;
        String json = view.json();
        if (leaving || opening || isChangingConfigurations() || json == null) return;
        if (ReminderAlarmReceiver.inCall(this)) {
            ReminderStore.armRetry(this, json);
            leaving = true;
            finishAndRemoveTask();
            return;
        }
        PowerManager power = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (power != null && !power.isInteractive()) {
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
        view.release();
        if (Build.VERSION.SDK_INT >= 31 && blurListener != null) {
            getWindowManager().removeCrossWindowBlurEnabledListener(blurListener);
        }
        super.onDestroy();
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

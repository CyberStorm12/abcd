package app.tazkirah;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.PixelFormat;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.view.WindowManager;
import androidx.core.content.ContextCompat;
import java.util.function.Consumer;
import org.json.JSONObject;

/**
 * A reminder in a window of its own over everything on screen while the phone is in use ("display
 * over other apps"). Unlike a screen of the app, it can't be swiped away: going home, opening recent
 * apps or switching apps leaves it where it is, until "বুঝেছি" is tapped. When the screen goes off
 * it moves to ReminderActivity, which shows it over the lock screen the next time the phone wakes
 * (and, being an activity, survives Android closing the app meanwhile). When a phone or video call
 * starts it steps aside, so the call screen stays usable, and comes back once the call is over.
 * Main thread only.
 */
final class ReminderWindow {

    /** The screen stays awake this long for reading; after that the phone may sleep as usual. */
    private static final long KEEP_AWAKE_MS = 2 * 60_000L;
    /** Before Android 12 a call starting can't be listened for, so it is looked for this often. */
    private static final long CALL_POLL_MS = 2_500L;

    private static final Handler main = new Handler(Looper.getMainLooper());
    private static Context app;
    private static ReminderView view;
    private static WindowManager.LayoutParams params;
    private static boolean added;
    /** Consumer<Boolean> (Android 12+): whether Android can blur what's behind. */
    private static Object blurListener;
    /** AudioManager.OnModeChangedListener (Android 12+): a call starting while the reminder is up. */
    private static Object callListener;
    private static BroadcastReceiver screenOff;

    private static final Runnable SLEEP = () -> setFlag(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON, false);
    private static final Runnable CALL_POLL = new Runnable() {
        @Override
        public void run() {
            if (view == null) return;
            if (ReminderAlarmReceiver.inCall(app)) stepAsideForCall();
            else main.postDelayed(this, CALL_POLL_MS);
        }
    };

    private ReminderWindow() {}

    /** Puts a reminder over the screen, or replaces the one already there. Whether a reminder is on screen (or its full-screen notification posted). */
    static boolean show(Context context, String json, int seconds) {
        if (view != null) {
            if (view.bind(json, seconds)) keepAwake();
            return true;
        }
        app = context.getApplicationContext();
        ReminderView v = new ReminderView(app, new ReminderView.Host() {
            @Override
            public void done() {
                RecitationService.stop(app);
                hide();
            }

            @Override
            public void open(String url) {
                RecitationService.stop(app);
                openApp(url); // while the window is still up: Android lets a visible app start an activity
                hide();
            }
        });
        if (!v.bind(json, seconds)) return false;
        params = layout(v);
        try {
            windows().addView(v, params);
        } catch (RuntimeException e) {
            // the permission was withdrawn meanwhile: a full-screen notification is what's left (an alarm has its own)
            params = null;
            return WakeAlarm.isAlarm(json) || ReminderAlarmReceiver.notifyFullScreen(app, json);
        }
        view = v;
        added = true;
        if (Build.VERSION.SDK_INT >= 31) {
            Consumer<Boolean> listener = enabled -> {
                if (view != null) view.setBlurred(enabled);
            };
            windows().addCrossWindowBlurEnabledListener(app.getMainExecutor(), listener);
            blurListener = listener;
        }
        watch();
        keepAwake();
        return true;
    }

    /** The reminder (or alarm) in the window now, or null. */
    static String shownJson() {
        return view == null ? null : view.json();
    }

    /**
     * An alarm in the window has been answered (WakeAlarm.answer): the reminder held back meanwhile
     * takes its place, or the window goes. Whether the window was showing an alarm.
     */
    static boolean swapAlarm(String next) {
        if (view == null || !view.isAlarm()) return false;
        if (next != null && view.bind(next, ReminderView.READ_SECONDS)) {
            keepAwake();
            ReminderAlarmReceiver.playAudio(app, next);
        } else {
            hide();
        }
        return true;
    }

    /** Closes the window if it shows the reminder {@code id} (its prayer marked from the notification). */
    static void closeIfShowing(int id) {
        if (view == null || view.isAlarm() || view.json() == null) return;
        JSONObject r = WakeAlarm.parse(view.json());
        if (r == null || r.optInt("id") != id) return;
        RecitationService.stop(app);
        hide();
    }

    static void hide() {
        main.removeCallbacksAndMessages(null);
        if (view == null) return;
        view.release();
        unwatch();
        if (Build.VERSION.SDK_INT >= 31 && blurListener != null) {
            @SuppressWarnings("unchecked")
            Consumer<Boolean> listener = (Consumer<Boolean>) blurListener;
            windows().removeCrossWindowBlurEnabledListener(listener);
            blurListener = null;
        }
        if (added) {
            try {
                windows().removeViewImmediate(view);
            } catch (RuntimeException ignored) {
                // already gone with its window
            }
            added = false;
        }
        view = null;
        params = null;
    }

    private static void keepAwake() {
        setFlag(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON, true);
        main.removeCallbacks(SLEEP);
        main.postDelayed(SLEEP, KEEP_AWAKE_MS);
    }

    private static void setFlag(int flag, boolean on) {
        if (view == null || params == null || !added) return;
        params.flags = on ? params.flags | flag : params.flags & ~flag;
        windows().updateViewLayout(view, params);
    }

    /* ─────────────── calls and the screen going off ─────────────── */

    private static void watch() {
        if (Build.VERSION.SDK_INT >= 31) {
            AudioManager audio = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
            if (audio != null) {
                AudioManager.OnModeChangedListener listener = mode -> {
                    if (mode != AudioManager.MODE_NORMAL) stepAsideForCall();
                };
                audio.addOnModeChangedListener(app.getMainExecutor(), listener);
                callListener = listener;
            }
        } else {
            main.postDelayed(CALL_POLL, CALL_POLL_MS);
        }
        screenOff = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (view == null) return;
                if (ReminderAlarmReceiver.inCall(app)) {
                    stepAsideForCall(); // the screen went off at the user's ear
                    return;
                }
                // over the lock screen from now on: the activity takes it (and removes this window once it has)
                ReminderActivity.show(app, view.json(), false);
            }
        };
        // only the system can send SCREEN_OFF, so being reachable from outside the app exposes nothing
        ContextCompat.registerReceiver(app, screenOff, new IntentFilter(Intent.ACTION_SCREEN_OFF), ContextCompat.RECEIVER_EXPORTED);
    }

    private static void unwatch() {
        if (Build.VERSION.SDK_INT >= 31 && callListener != null) {
            AudioManager audio = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
            if (audio != null) audio.removeOnModeChangedListener((AudioManager.OnModeChangedListener) callListener);
            callListener = null;
        }
        if (screenOff != null) {
            try {
                app.unregisterReceiver(screenOff);
            } catch (IllegalArgumentException ignored) {
                // not registered
            }
            screenOff = null;
        }
    }

    /** A call has started: off the screen now, back (with a fresh countdown) once the call is over, even a long one. */
    private static void stepAsideForCall() {
        if (view == null) return;
        String json = view.json();
        boolean alarm = view.isAlarm();
        RecitationService.stop(app); // no reminder audio under a call, even where Android doesn't stop it
        hide();
        // an alarm waits in its notification (AlarmService), quiet during the call
        if (!alarm) ReminderStore.armRetryShown(app, json);
    }

    /* ─────────────── window ─────────────── */

    @SuppressWarnings("deprecation")
    private static WindowManager.LayoutParams layout(ReminderView v) {
        int type = Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE;
        // focusable and touchable: it takes every touch and key, so nothing behind it can be used
        int flags = WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED;
        if (Build.VERSION.SDK_INT < 30) flags |= WindowManager.LayoutParams.FLAG_LAYOUT_INSET_DECOR;
        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT,
            type,
            flags,
            PixelFormat.TRANSLUCENT
        );
        lp.setTitle("Tazkirah reminder");
        lp.windowAnimations = android.R.style.Animation_Dialog;
        if (Build.VERSION.SDK_INT >= 30) {
            lp.setFitInsetsTypes(0); // under the status and navigation bars too; the view pads for them
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
        } else if (Build.VERSION.SDK_INT >= 28) {
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        if (Build.VERSION.SDK_INT >= 31) {
            lp.flags |= WindowManager.LayoutParams.FLAG_BLUR_BEHIND;
            lp.setBlurBehindRadius(v.dp(26));
        }
        return lp;
    }

    private static WindowManager windows() {
        return (WindowManager) app.getSystemService(Context.WINDOW_SERVICE);
    }

    private static void openApp(String url) {
        try {
            app.startActivity(new Intent(app, MainActivity.class)
                .putExtra(ReminderOverlayPlugin.EXTRA_URL, url)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP));
        } catch (RuntimeException ignored) {
            // nothing to open with
        }
    }
}

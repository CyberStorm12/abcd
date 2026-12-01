package app.tazkirah;

import android.content.Context;
import android.content.Intent;
import android.graphics.PixelFormat;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.view.WindowManager;
import java.util.function.Consumer;

/**
 * A reminder in a window of its own over everything on screen ("display over other apps"). Unlike
 * a screen of the app, it can't be swiped away: going home, opening recent apps or switching apps
 * leaves it where it is, until "বুঝেছি" is tapped. Android hides such windows while the phone is
 * locked (it reappears on unlock), so the lock screen gets ReminderActivity instead. During a phone
 * or video call it steps aside, so the call screen stays usable, and comes back when the call ends.
 * Main thread only.
 */
final class ReminderWindow {

    /** The screen stays awake this long for reading; after that the phone may sleep as usual. */
    private static final long KEEP_AWAKE_MS = 2 * 60_000L;
    /** A reminder held back by a call is dropped if the call outlasts this (its notification remains). */
    private static final long CALL_WAIT_MS = 30 * 60_000L;
    private static final long CALL_POLL_MS = 3_000L;

    private static final Handler main = new Handler(Looper.getMainLooper());
    private static Context app;
    private static ReminderView view;
    private static WindowManager.LayoutParams params;
    private static boolean added;
    /** Consumer<Boolean> (Android 12+): whether Android can blur what's behind. */
    private static Object blurListener;
    /** AudioManager.OnModeChangedListener (Android 12+): calls starting while the reminder is up. */
    private static Object callListener;

    private static final Runnable SLEEP = () -> setFlag(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON, false);
    private static final Runnable GIVE_UP = () -> {
        if (!added) hide();
    };
    private static final Runnable POLL = new Runnable() {
        @Override
        public void run() {
            if (view == null || added) return;
            if (ReminderAlarmReceiver.inCall(app)) main.postDelayed(this, CALL_POLL_MS);
            else callEnded();
        }
    };

    private ReminderWindow() {}

    static boolean isShowing() {
        return view != null;
    }

    /** Puts a reminder over the screen, or replaces the one already there. */
    static void show(Context context, String json, int seconds) {
        if (view != null) {
            if (view.bind(json, seconds) && added) keepAwake();
            return;
        }
        app = context.getApplicationContext();
        ReminderView v = new ReminderView(app, new ReminderView.Host() {
            @Override
            public void done() {
                hide();
            }

            @Override
            public void open(String url) {
                openApp(url); // while the window is still up: Android lets a visible app start an activity
                hide();
            }
        });
        if (!v.bind(json, seconds)) return;
        view = v;
        params = layout(v);
        watchCalls();
        if (ReminderAlarmReceiver.inCall(app)) waitForCallEnd();
        else attach();
    }

    static void hide() {
        main.removeCallbacksAndMessages(null);
        if (view == null) return;
        view.release();
        detach();
        unwatchCalls();
        view = null;
        params = null;
    }

    private static void attach() {
        if (added || view == null) return;
        try {
            windows().addView(view, params);
            added = true;
        } catch (RuntimeException e) {
            // the permission was withdrawn meanwhile: a full-screen notification is what's left
            String json = view.json();
            hide();
            ReminderActivity.notifyFullScreen(app, json);
            return;
        }
        if (Build.VERSION.SDK_INT >= 31) {
            Consumer<Boolean> listener = enabled -> {
                if (view != null) view.setBlurred(enabled);
            };
            windows().addCrossWindowBlurEnabledListener(app.getMainExecutor(), listener);
            blurListener = listener;
        }
        keepAwake();
    }

    @SuppressWarnings("unchecked")
    private static void detach() {
        if (!added) return;
        if (Build.VERSION.SDK_INT >= 31 && blurListener != null) {
            windows().removeCrossWindowBlurEnabledListener((Consumer<Boolean>) blurListener);
            blurListener = null;
        }
        try {
            windows().removeViewImmediate(view);
        } catch (RuntimeException ignored) {
            // already gone with its window
        }
        added = false;
    }

    private static void keepAwake() {
        setFlag(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON, true);
        main.removeCallbacks(SLEEP);
        main.postDelayed(SLEEP, KEEP_AWAKE_MS);
    }

    private static void setFlag(int flag, boolean on) {
        if (view == null || params == null) return;
        params.flags = on ? params.flags | flag : params.flags & ~flag;
        if (added) windows().updateViewLayout(view, params);
    }

    /* ─────────────── calls: never cover the call screen ─────────────── */

    private static void watchCalls() {
        if (Build.VERSION.SDK_INT < 31) return; // older Android: only checked when the reminder arrives
        AudioManager audio = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
        if (audio == null) return;
        AudioManager.OnModeChangedListener listener = mode -> {
            if (view == null) return;
            if (mode != AudioManager.MODE_NORMAL) {
                detach();
                waitForCallEnd();
            } else {
                callEnded();
            }
        };
        audio.addOnModeChangedListener(app.getMainExecutor(), listener);
        callListener = listener;
    }

    private static void unwatchCalls() {
        if (Build.VERSION.SDK_INT < 31 || callListener == null) return;
        AudioManager audio = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
        if (audio != null) audio.removeOnModeChangedListener((AudioManager.OnModeChangedListener) callListener);
        callListener = null;
    }

    private static void waitForCallEnd() {
        main.removeCallbacks(POLL);
        main.postDelayed(POLL, CALL_POLL_MS);
        main.removeCallbacks(GIVE_UP);
        main.postDelayed(GIVE_UP, CALL_WAIT_MS);
    }

    private static void callEnded() {
        main.removeCallbacks(POLL);
        main.removeCallbacks(GIVE_UP);
        attach();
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

package app.tazkirah;

import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.os.PowerManager;
import android.provider.Settings;
import org.json.JSONException;
import org.json.JSONObject;

/** A reminder is due: put it over the screen (see {@link #present}), then arm the next one. */
public class ReminderAlarmReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String json = intent.getStringExtra(ReminderActivity.EXTRA);
        long now = System.currentTimeMillis();
        long at = now;
        if (json != null) {
            try {
                at = new JSONObject(json).optLong("at", now);
                if (now - at < ReminderStore.LATE_OK_MS) present(context, json);
            } catch (JSONException ignored) {
                // malformed reminder: skip it
            }
        }
        if (intent.getIntExtra("rc", 0) == ReminderStore.RC_NEXT) ReminderStore.armNext(context, at);
    }

    /**
     * Where a due reminder goes. With "display over other apps": over whatever is on screen while
     * the phone is in use (ReminderWindow, which nothing but its button removes), or over the lock
     * screen, waking it, when the phone is locked or asleep (ReminderActivity). Without it, a
     * full-screen notification, which Android shows as that same lock-screen view. A call is never
     * covered: the reminder waits for it to end.
     */
    static void present(Context context, String json) {
        boolean calling = inCall(context);
        if (!Settings.canDrawOverlays(context)) {
            // mid-call this would light up the screen at the user's ear; the plain notification is there anyway
            if (!calling) ReminderActivity.notifyFullScreen(context, json);
            return;
        }
        if (calling || (!ReminderActivity.isVisible() && inUse(context))) {
            ReminderWindow.show(context, json, ReminderView.READ_SECONDS);
        } else {
            ReminderWindow.hide();
            ReminderActivity.show(context, json);
        }
    }

    /** The screen is on and unlocked. */
    static boolean inUse(Context context) {
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        KeyguardManager keyguard = (KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
        return power != null && power.isInteractive() && (keyguard == null || !keyguard.isKeyguardLocked());
    }

    /** A phone or video call is ringing or under way. */
    static boolean inCall(Context context) {
        AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        return audio != null && audio.getMode() != AudioManager.MODE_NORMAL;
    }
}

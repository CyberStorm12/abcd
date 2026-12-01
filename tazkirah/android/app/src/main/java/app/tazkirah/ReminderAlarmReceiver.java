package app.tazkirah;

import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Log;
import org.json.JSONException;
import org.json.JSONObject;

/** A reminder is due: put it over the screen (see {@link #present}), then arm the next one. */
public class ReminderAlarmReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String json = intent.getStringExtra(ReminderActivity.EXTRA);
        int rc = intent.getIntExtra("rc", 0);
        long now = System.currentTimeMillis();
        long at = now;
        try {
            if (json != null) {
                at = new JSONObject(json).optLong("at", now);
                // one held back by a call may come later than a missed one could
                long late = rc == ReminderStore.RC_RETRY ? ReminderStore.CALL_WAIT_MS : ReminderStore.LATE_OK_MS;
                if (now - at < late) present(context, json);
            }
        } catch (Exception e) {
            Log.w("Tazkirah", "reminder not shown", e);
        } finally {
            // whatever happened to this one, the ones after it must still come
            if (rc == ReminderStore.RC_NEXT) ReminderStore.armNext(context, at);
        }
    }

    /**
     * Where a due reminder goes. With "display over other apps": over whatever is on screen while
     * the phone is in use (ReminderWindow, which nothing but its button removes), or over the lock
     * screen, waking it, when the phone is locked or asleep (ReminderActivity). Without it, a
     * full-screen notification, which Android shows as that same lock-screen view. A call is never
     * covered: the reminder comes once it is over.
     */
    static void present(Context context, String json) throws JSONException {
        if (inCall(context)) {
            ReminderStore.armRetry(context, json);
            return;
        }
        // "screen": false when the user wants only the recitation, with the plain notification
        if (new JSONObject(json).optBoolean("screen", true)) {
            if (!Settings.canDrawOverlays(context)) {
                ReminderActivity.notifyFullScreen(context, json);
            } else if (!ReminderActivity.isVisible() && inUse(context)) {
                ReminderWindow.show(context, json, ReminderView.READ_SECONDS);
            } else {
                // its window, if one is up, goes once the screen has actually started (ReminderActivity.bind)
                ReminderActivity.show(context, json, true);
            }
        }
        // its ayahs recited, if the user turned that on (and the phone isn't silenced)
        RecitationService.play(context, json);
    }

    /** The screen is on and unlocked. */
    static boolean inUse(Context context) {
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        KeyguardManager keyguard = (KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
        return power != null && power.isInteractive() && (keyguard == null || !keyguard.isKeyguardLocked());
    }

    /**
     * A phone or video call is ringing or under way (the audio mode is the signal available without
     * a phone permission; a call ringing on silent may not show in it).
     */
    static boolean inCall(Context context) {
        AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        return audio != null && audio.getMode() != AudioManager.MODE_NORMAL;
    }
}

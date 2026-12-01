package app.tazkirah;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Alarms don't survive a restart or an app update: arm the next full-screen reminder again. */
public class ReminderBootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        ReminderStore.armNext(context, System.currentTimeMillis());
    }
}

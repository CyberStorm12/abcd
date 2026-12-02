package app.tazkirah;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

/** The jamaat silence's broadcasts (QuietTimes): its alarm (a window starts or ends), and "এখনই চালু করুন". */
public class QuietReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        try {
            if (QuietTimes.ACTION_END.equals(intent.getAction())) QuietTimes.endNow(context);
            else QuietTimes.sync(context);
        } catch (RuntimeException e) {
            Log.w("Tazkirah", "quiet not changed", e);
        }
    }
}

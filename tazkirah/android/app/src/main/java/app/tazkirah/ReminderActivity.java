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
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.window.OnBackInvokedDispatcher;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import java.util.function.Consumer;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The reminder that takes over the screen: shown over any app and over the lock screen,
 * with everything behind it blurred, until the user has read it. Its text is exactly the
 * verified passage the notification carries (prepared by the web app, see local-notify.ts).
 */
public class ReminderActivity extends Activity {

    static final String EXTRA = "reminder";
    private static final int READ_SECONDS = 5;

    // the app's dark palette (src/app/globals.css)
    private static final int INK = 0xFFECE5D6;
    private static final int INK_2 = 0xFFC3BAA8;
    private static final int INK_3 = 0xFF8F8776;
    private static final int MADDER = 0xFFE3A08F;
    private static final int GREEN = 0xFF93C4AA;
    private static final int PAPER = 0xFFF3EDE2;
    private static final int DEEP_GREEN = 0xFF1D4F3E;
    private static final int RULE = 0xFF3B4437;
    /** Over a blurred background a lighter scrim reads well; without blur it must hide what is behind. */
    private static final int SCRIM_BLURRED = 0xB3101410;
    private static final int SCRIM_SOLID = 0xF5101410;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private FrameLayout root;
    private TextView deed;
    private TextView title;
    private TextView tone;
    private TextView quote;
    private TextView citation;
    private TextView ok;
    private TextView open;
    private JSONObject current;
    private int secondsLeft;
    private Consumer<Boolean> blurListener;

    /** The channel the web app creates for reminders (local-notify.ts). */
    private static final String CHANNEL = "reminders";

    /** Starts the overlay (allowed from the background because the user granted "display over other apps"). */
    static void show(Context context, String json) {
        context.startActivity(intent(context, json));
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
        } catch (JSONException e) {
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
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        build();
        blurBehind();
        bind(getIntent());
        if (Build.VERSION.SDK_INT >= 33) {
            // Android 13+: back goes through this callback (onBackPressed is not called on 16+)
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::closeIfRead);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        bind(intent);
    }

    @Override
    public void onBackPressed() {
        closeIfRead();
    }

    /** The screen stays until the reminder has been read. */
    private void closeIfRead() {
        if (secondsLeft <= 0) finishAndRemoveTask();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (Build.VERSION.SDK_INT >= 31 && blurListener != null) {
            getWindowManager().removeCrossWindowBlurEnabledListener(blurListener);
        }
        super.onDestroy();
    }

    private void blurBehind() {
        root.setBackgroundColor(SCRIM_SOLID);
        if (Build.VERSION.SDK_INT < 31) return;
        WindowManager.LayoutParams params = getWindow().getAttributes();
        params.flags |= WindowManager.LayoutParams.FLAG_BLUR_BEHIND;
        params.setBlurBehindRadius(dp(26));
        getWindow().setAttributes(params);
        // blur can be off (battery saver, some devices): then the scrim alone has to cover
        blurListener = enabled -> root.setBackgroundColor(enabled ? SCRIM_BLURRED : SCRIM_SOLID);
        getWindowManager().addCrossWindowBlurEnabledListener(getMainExecutor(), blurListener);
    }

    private void build() {
        root = new FrameLayout(this);
        int pad = dp(28);

        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setVerticalScrollBarEnabled(false);
        LinearLayout body = new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setGravity(Gravity.CENTER_VERTICAL);
        body.setPadding(pad, dp(24), pad, dp(16));

        deed = text(14, INK_3, false);
        title = text(27, INK, true);
        title.setPadding(0, dp(6), 0, 0);
        tone = text(14, MADDER, true);
        tone.setPadding(0, dp(26), 0, 0);
        quote = text(21, INK, false);
        quote.setPadding(0, dp(12), 0, 0);
        quote.setLineSpacing(0, 1.45f);
        citation = text(15, INK_2, false);
        citation.setPadding(0, dp(16), 0, 0);
        body.addView(deed);
        body.addView(title);
        body.addView(tone);
        body.addView(quote);
        body.addView(citation);
        scroll.addView(body, new ScrollView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        column.addView(scroll, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        LinearLayout actions = new LinearLayout(this);
        actions.setOrientation(LinearLayout.VERTICAL);
        actions.setPadding(pad, dp(8), pad, dp(20));
        ok = button();
        ok.setOnClickListener(v -> closeIfRead());
        open = text(15, INK_2, false);
        open.setGravity(Gravity.CENTER);
        open.setText("পুরো পাঠ দেখুন  ›");
        open.setOnClickListener(v -> openInApp());
        actions.addView(ok, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(56)));
        actions.addView(open, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52)));
        column.addView(actions, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        root.addView(column, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        ViewCompat.setOnApplyWindowInsetsListener(column, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        WindowCompat.getInsetsController(getWindow(), root).setAppearanceLightStatusBars(false);
        WindowCompat.getInsetsController(getWindow(), root).setAppearanceLightNavigationBars(false);
    }

    private void bind(Intent intent) {
        String json = intent == null ? null : intent.getStringExtra(EXTRA);
        if (json == null) {
            finish();
            return;
        }
        try {
            current = new JSONObject(json);
        } catch (JSONException e) {
            finish();
            return;
        }
        deed.setText(current.optString("deed", "তাযকিরাহ"));
        title.setText(current.optString("title"));
        String kind = current.optString("tone", "warning");
        tone.setText("◆  " + current.optString("toneLabel"));
        tone.setTextColor("warning".equals(kind) ? MADDER : "virtue".equals(kind) ? GREEN : INK_2);
        quote.setText("“" + current.optString("text") + "”");
        citation.setText("— " + current.optString("citation"));
        open.setVisibility(current.optString("url").isEmpty() ? View.GONE : View.VISIBLE);
        handler.removeCallbacksAndMessages(null);
        secondsLeft = READ_SECONDS;
        tick();
    }

    /** "Read · 5…" — the button to close comes alive once there has been time to read. */
    private void tick() {
        boolean done = secondsLeft <= 0;
        ((GradientDrawable) ok.getBackground()).setColor(done ? PAPER : RULE);
        ok.setTextColor(done ? DEEP_GREEN : INK_3);
        ok.setText(done ? "বুঝেছি" : "পড়ুন · " + bengali(secondsLeft));
        if (!done) {
            secondsLeft--;
            handler.postDelayed(this::tick, 1000);
        }
    }

    /** Opens the full passage in the app — after unlocking, if the phone is locked. */
    private void openInApp() {
        String url = current == null ? "" : current.optString("url");
        Runnable go = () -> {
            startActivity(new Intent(this, MainActivity.class)
                .putExtra(ReminderOverlayPlugin.EXTRA_URL, url)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP));
            finishAndRemoveTask();
        };
        KeyguardManager keyguard = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && keyguard != null && keyguard.isKeyguardLocked()) {
            keyguard.requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
                @Override
                public void onDismissSucceeded() {
                    go.run();
                }
            });
        } else {
            go.run();
        }
    }

    private TextView text(float sp, int color, boolean medium) {
        TextView t = new TextView(this);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        if (medium) t.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        return t;
    }

    private TextView button() {
        TextView b = text(17, INK_3, true);
        b.setGravity(Gravity.CENTER);
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(RULE);
        shape.setCornerRadius(dp(28));
        b.setBackground(shape);
        b.setClickable(true);
        b.setFocusable(true);
        return b;
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    private static String bengali(int n) {
        String digits = "০১২৩৪৫৬৭৮৯";
        StringBuilder out = new StringBuilder();
        for (char c : Integer.toString(n).toCharArray()) out.append(digits.charAt(c - '0'));
        return out.toString();
    }
}

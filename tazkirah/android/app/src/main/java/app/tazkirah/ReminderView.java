package app.tazkirah;

import android.content.Context;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.InsetDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * A reminder as it covers the screen: the verified passage its notification carries (prepared by
 * the web app, see local-notify.ts), a short reading countdown, and the only ways out — "বুঝেছি",
 * "পুরো পাঠ দেখুন", and on a prayer's own reminder "<আসর> আদায় করেছি", which opens its page to mark
 * the prayer (`mark=1`). They work only once the countdown has run, and only for a deliberate tap: a
 * scroll or swipe that starts or ends on them does nothing, and neither does back.
 * A Fajr or sehri alarm (WakeAlarm, "alarm" in its JSON) shows here too, without a passage or a
 * countdown: its title and time, one large "উঠেছি", and "১০ মিনিট পরে" while a snooze may come.
 * Shown by ReminderActivity (lock screen) and ReminderWindow (over other apps).
 */
final class ReminderView extends FrameLayout {

    interface Host {
        /** "বুঝেছি": the reminder has been read. */
        void done();

        /** "পুরো পাঠ দেখুন" (or "আদায় করেছি"): the reminder's page, in the app. */
        void open(String url);
    }

    static final int READ_SECONDS = 5;
    /** The passage's size as the user set it for the Bengali text in the app (settings.bnScale), in ReminderAlarmReceiver.sound. */
    static final String KEY_TEXT_SCALE = "textScale";
    /** The passage's size at 1 (the citation follows it). */
    private static final float QUOTE_SP = 21f;
    private static final float CITATION_SP = 15f;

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

    private static final String[] PRAYERS = {"fajr", "dhuhr", "asr", "maghrib", "isha"};
    private static final String[] PRAYERS_BN = {"ফজর", "যোহর", "আসর", "মাগরিব", "এশা"};

    private final Host host;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final TextView deed;
    private final TextView title;
    private final TextView tone;
    private final TextView quote;
    private final TextView citation;
    private final TextView ok;
    /** The second way out: "<আসর> আদায় করেছি" on a prayer's reminder, "১০ মিনিট পরে" on an alarm. */
    private final TextView second;
    private final TextView open;
    /** "অডিও থামান": silences the recitation / Bengali reading without closing the reminder. */
    private final TextView silence;
    private final Runnable recitationChanged = this::showSilence;
    private String json;
    private JSONObject current;
    /** A Fajr or sehri alarm, not a reminder. */
    private boolean alarm;
    /**
     * The reminder brings audio: room for "অডিও থামান" is kept all the while it is shown, so the
     * passage doesn't move when the audio starts or stops.
     */
    private boolean audible;
    /** Seconds still to wait, as shown on the button; 0 once it can be closed. */
    private int secondsLeft;
    /** An OnBackInvokedCallback on Android 13+ (typed loosely: the class doesn't exist before). */
    private Object backCallback;

    ReminderView(Context context, Host host) {
        super(context);
        this.host = host;
        int pad = dp(28);

        LinearLayout column = new LinearLayout(context);
        column.setOrientation(LinearLayout.VERTICAL);

        silence = text(14, INK_2, true);
        silence.setText("অডিও থামান");
        silence.setGravity(Gravity.CENTER);
        GradientDrawable pill = new GradientDrawable();
        pill.setColor(0x00000000);
        pill.setStroke(dp(1), RULE);
        pill.setCornerRadius(dp(20));
        // an InsetDrawable's insets count as padding, which setBackground puts in place of the view's: padding after it
        silence.setBackground(new InsetDrawable(pill, 0, dp(6), 0, dp(6)));
        // a touch target of 48dp at least; the pill is drawn 6dp inside it, around the text at any font size
        silence.setPadding(dp(16), dp(10), dp(16), dp(10));
        silence.setMinHeight(dp(48));
        silence.setMinWidth(dp(48));
        silence.setVisibility(View.GONE);
        silence.setOnClickListener(v -> RecitationService.stop(getContext()));
        LinearLayout.LayoutParams silenceAt = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        silenceAt.gravity = Gravity.END;
        silenceAt.setMargins(0, dp(6), pad, 0);
        column.addView(silence, silenceAt);

        ScrollView scroll = new ScrollView(context);
        scroll.setFillViewport(true);
        scroll.setVerticalScrollBarEnabled(false);
        LinearLayout body = new LinearLayout(context);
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

        LinearLayout actions = new LinearLayout(context);
        actions.setOrientation(LinearLayout.VERTICAL);
        actions.setPadding(pad, dp(8), pad, dp(20));
        ok = button();
        second = text(16, INK, true);
        second.setGravity(Gravity.CENTER);
        GradientDrawable outline = new GradientDrawable();
        outline.setColor(0x00000000);
        outline.setStroke(dp(1), INK_3);
        outline.setCornerRadius(dp(26));
        second.setBackground(outline);
        second.setPadding(dp(16), 0, dp(16), 0);
        second.setVisibility(View.GONE);
        open = text(15, INK_2, false);
        open.setGravity(Gravity.CENTER);
        open.setText("পুরো পাঠ দেখুন  ›");
        onDeliberateTap(ok, () -> {
            if (alarm) WakeAlarm.answer(getContext(), json, false);
            else host.done();
        });
        onDeliberateTap(second, () -> {
            if (alarm) WakeAlarm.answer(getContext(), json, true);
            else markPrayed();
        });
        onDeliberateTap(open, () -> host.open(current == null ? "" : current.optString("url")));
        actions.addView(ok, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(56)));
        LinearLayout.LayoutParams secondAt = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52));
        secondAt.setMargins(0, dp(12), 0, 0);
        actions.addView(second, secondAt);
        actions.addView(open, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52)));
        column.addView(actions, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        addView(column, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setBlurred(false);

        ViewCompat.setOnApplyWindowInsetsListener(column, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
    }

    /** Shows a reminder or an alarm (replacing what is on screen) and starts a reminder's countdown; false if it can't be read. */
    boolean bind(String json, int seconds) {
        if (json == null) return false;
        JSONObject r;
        try {
            r = new JSONObject(json);
        } catch (JSONException e) {
            return false;
        }
        this.json = json;
        current = r;
        alarm = r.optBoolean("alarm");
        handler.removeCallbacksAndMessages(null);
        if (alarm) bindAlarm(r);
        else bindReminder(r, json, seconds);
        showSilence();
        tick();
        return true;
    }

    private void bindReminder(JSONObject r, String json, int seconds) {
        String deedName = r.optString("deed", "তাযকিরাহ");
        String heading = r.optString("title");
        deed.setText(deedName);
        // most deeds' heading is the deed's own name: say it once
        deed.setVisibility(deedName.equals(heading) ? View.GONE : View.VISIBLE);
        title.setText(heading);
        String kind = r.optString("tone", "warning");
        tone.setText("◆  " + r.optString("toneLabel"));
        tone.setTextColor("warning".equals(kind) ? MADDER : "virtue".equals(kind) ? GREEN : INK_2);
        tone.setVisibility(View.VISIBLE);
        quote.setText("“" + r.optString("text") + "”");
        quote.setVisibility(View.VISIBLE);
        citation.setText("— " + r.optString("citation"));
        citation.setVisibility(View.VISIBLE);
        // the Bengali size chosen in the app; a long passage scrolls above the buttons, which stay where they are
        float scale = textScale(getContext());
        quote.setTextSize(TypedValue.COMPLEX_UNIT_SP, QUOTE_SP * scale);
        citation.setTextSize(TypedValue.COMPLEX_UNIT_SP, CITATION_SP * scale);
        open.setVisibility(r.optString("url").isEmpty() ? View.GONE : View.VISIBLE);
        String prayed = prayedLabel(r);
        second.setText(prayed == null ? "" : prayed);
        second.setVisibility(prayed == null ? View.GONE : View.VISIBLE);
        sizeOk(56, 17);
        audible = RecitationService.hasAudio(getContext(), json);
        secondsLeft = Math.max(0, Math.min(seconds, READ_SECONDS));
    }

    /** The Bengali size the app handed over (RecitationPlugin.prefs), 1 if none. */
    static float textScale(Context context) {
        try {
            return clampScale(ReminderAlarmReceiver.sound(context).getFloat(KEY_TEXT_SCALE, 1f));
        } catch (ClassCastException e) {
            return 1f;
        }
    }

    /** Only the sizes the app offers (settings.ts: 0.9–1.6); anything else is 1. */
    static float clampScale(float scale) {
        if (Float.isNaN(scale) || Float.isInfinite(scale)) return 1f;
        return Math.max(0.9f, Math.min(1.6f, scale));
    }

    /** An alarm: no passage, no countdown; its words, "উঠেছি", and "১০ মিনিট পরে" while a snooze may come. */
    private void bindAlarm(JSONObject r) {
        String deedName = r.optString("deed");
        deed.setText(deedName);
        deed.setVisibility(deedName.isEmpty() ? View.GONE : View.VISIBLE);
        title.setText(r.optString("title"));
        tone.setVisibility(View.GONE);
        String line = r.optString("line");
        quote.setTextSize(TypedValue.COMPLEX_UNIT_SP, QUOTE_SP);
        quote.setText(line);
        quote.setVisibility(line.isEmpty() ? View.GONE : View.VISIBLE);
        citation.setVisibility(View.GONE);
        open.setVisibility(View.GONE);
        boolean later = WakeAlarm.canSnooze(r, System.currentTimeMillis());
        second.setText(Bn.number(r.optInt("snoozeMin", 10)) + " মিনিট পরে");
        second.setVisibility(later ? View.VISIBLE : View.GONE);
        sizeOk(72, 21);
        audible = false;
        secondsLeft = 0;
    }

    private void sizeOk(int heightDp, float sp) {
        ViewGroup.LayoutParams params = ok.getLayoutParams();
        if (params != null && params.height != dp(heightDp)) {
            params.height = dp(heightDp);
            ok.setLayoutParams(params);
        }
        ok.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
    }

    String json() {
        return json;
    }

    boolean isAlarm() {
        return alarm;
    }

    /** Shows the same reminder again from the start of its countdown (it was out of sight meanwhile). */
    void restart() {
        if (json != null) bind(json, READ_SECONDS);
    }

    int secondsLeft() {
        return secondsLeft;
    }

    /** Whether Android is blurring what is behind (it can't on some phones, or in battery saver). */
    void setBlurred(boolean blurred) {
        setBackgroundColor(blurred ? SCRIM_BLURRED : SCRIM_SOLID);
    }

    /** Stops the countdown; the host is taking the view off screen for good. */
    void release() {
        handler.removeCallbacksAndMessages(null);
    }

    /** "<আসর> আদায় করেছি": its notification goes, and its page opens to mark the prayer (the page does, and arranges the reminders again). */
    private void markPrayed() {
        String url = markUrl(current);
        if (url == null) return;
        String tag = current.optString("tag");
        if (!tag.isEmpty()) NotificationManagerCompat.from(getContext()).cancel(tag, current.optInt("id"));
        host.open(url);
    }

    private void showSilence() {
        boolean on = !alarm && current != null && RecitationService.isReciting(current.optInt("id"));
        silence.setVisibility(on ? View.VISIBLE : audible ? View.INVISIBLE : View.GONE);
    }

    private boolean isRead() {
        return secondsLeft <= 0;
    }

    /** "Read · 5…" — the way out comes alive once there has been time to read. */
    private void tick() {
        paint();
        if (!isRead()) {
            handler.postDelayed(() -> {
                secondsLeft--;
                tick();
            }, 1000);
        }
    }

    private void paint() {
        boolean read = isRead();
        ((GradientDrawable) ok.getBackground()).setColor(read ? PAPER : RULE);
        ok.setTextColor(read ? DEEP_GREEN : INK_3);
        ok.setText(alarm ? "উঠেছি" : read ? "বুঝেছি" : "পড়ুন · " + Bn.number(secondsLeft));
        ok.setAlpha(ok.isPressed() ? 0.75f : 1f);
        float link = read ? 1f : 0.4f;
        second.setAlpha(second.isPressed() ? link * 0.6f : link);
        open.setAlpha(open.isPressed() ? link * 0.6f : link);
    }

    /**
     * Runs {@code action} for a plain tap after the countdown. A touch that moves further than a tap
     * (a scroll or swipe that happens to cross the button), a second finger, or a touch begun while
     * the countdown was still running does nothing.
     */
    private void onDeliberateTap(View v, Runnable action) {
        final int slop = ViewConfiguration.get(getContext()).getScaledTouchSlop();
        final float[] down = new float[2];
        final boolean[] armed = new boolean[1];
        v.setOnTouchListener((view, e) -> {
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    down[0] = e.getX();
                    down[1] = e.getY();
                    armed[0] = isRead();
                    break;
                case MotionEvent.ACTION_MOVE:
                    if (movedFrom(e, down, slop)) armed[0] = false;
                    break;
                case MotionEvent.ACTION_UP:
                    boolean inside = e.getX() >= 0 && e.getY() >= 0 && e.getX() < view.getWidth() && e.getY() < view.getHeight();
                    boolean tapped = armed[0] && !movedFrom(e, down, slop) && inside && isRead();
                    armed[0] = false;
                    view.setPressed(false);
                    paint();
                    if (tapped) action.run();
                    return true;
                default: // a second finger, or the gesture taken over (cancelled)
                    armed[0] = false;
                    break;
            }
            view.setPressed(armed[0]);
            paint();
            return true;
        });
        // TalkBack and keyboards activate it without touch events
        v.setOnClickListener(view -> {
            if (isRead()) action.run();
        });
    }

    /** Whether the finger has gone further than a tap from where it came down (every point of the event, batched ones too). */
    private static boolean movedFrom(MotionEvent e, float[] down, int slop) {
        for (int i = 0; i < e.getHistorySize(); i++) {
            if (Math.hypot(e.getHistoricalX(i) - down[0], e.getHistoricalY(i) - down[1]) > slop) return true;
        }
        return Math.hypot(e.getX() - down[0], e.getY() - down[1]) > slop;
    }

    /** Back (button or edge swipe) never closes a reminder — only "বুঝেছি" does. */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK) return true;
        return super.dispatchKeyEvent(event);
    }

    @Override
    protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        RecitationService.watch(recitationChanged);
        showSilence();
        // Android 13+ delivers back as a callback rather than a key (always so from Android 16)
        if (Build.VERSION.SDK_INT >= 33 && backCallback == null) {
            OnBackInvokedDispatcher dispatcher = findOnBackInvokedDispatcher();
            if (dispatcher != null) {
                OnBackInvokedCallback ignore = () -> {};
                dispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_OVERLAY, ignore);
                backCallback = ignore;
            }
        }
    }

    @Override
    protected void onDetachedFromWindow() {
        RecitationService.unwatch(recitationChanged);
        if (Build.VERSION.SDK_INT >= 33 && backCallback != null) {
            OnBackInvokedDispatcher dispatcher = findOnBackInvokedDispatcher();
            if (dispatcher != null) dispatcher.unregisterOnBackInvokedCallback((OnBackInvokedCallback) backCallback);
            backCallback = null;
        }
        super.onDetachedFromWindow();
    }

    private TextView text(float sp, int color, boolean medium) {
        TextView t = new TextView(getContext());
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

    int dp(int value) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    /* ─────────────── what a reminder is, from its link ("/r/?d=salah&p=asr&…", notify-plan.ts) ─────────────── */

    /** A parameter of the reminder's link, or "". */
    static String linkParam(JSONObject r, String key) {
        String url = r == null ? "" : r.optString("url");
        if (url.isEmpty()) return "";
        try {
            String value = Uri.parse(url).getQueryParameter(key);
            return value == null ? "" : value;
        } catch (RuntimeException e) {
            return "";
        }
    }

    /** A reminder of the prayers: a prayer's own (and its time running out), the mosque's jamaat, Jumu'ah. */
    static boolean isPrayerReminder(JSONObject r) {
        String d = linkParam(r, "d");
        return "salah".equals(d) || "jamaah".equals(d) || "jumuah".equals(d);
    }

    /** "আসর আদায় করেছি" for a prayer's own reminder (at its time, or as its time runs out); null for any other, and for a sample. */
    static String prayedLabel(JSONObject r) {
        if (r == null || r.optBoolean("alarm") || !"salah".equals(linkParam(r, "d")) || "1".equals(linkParam(r, "test"))) return null;
        String p = linkParam(r, "p");
        for (int i = 0; i < PRAYERS.length; i++) {
            if (PRAYERS[i].equals(p)) return PRAYERS_BN[i] + " আদায় করেছি";
        }
        return null;
    }

    /** The reminder's page, asked to mark its prayer as prayed; null where prayedLabel is. */
    static String markUrl(JSONObject r) {
        if (prayedLabel(r) == null) return null;
        String url = r.optString("url");
        return url + (url.contains("?") ? "&" : "?") + "mark=1";
    }
}

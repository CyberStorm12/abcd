package app.tazkirah;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.util.DisplayMetrics;
import android.util.SizeF;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * The home-screen widget: the next prayer, its time and the minutes until it, and the day's three dates, as
 * WidgetFace reads them from the days the app handed over (WidgetPlugin, src/lib/widget.ts). It is drawn again
 * at each minute while the screen is on, by an alarm that never wakes the phone and is set only while a widget
 * is placed; and at boot, and when the clock, the date or the time zone is changed. A tap opens the app's home;
 * voice control's mic beside the prayer opens it listening (shown only on a phone that can hear speech).
 * What doesn't fit the widget's size is left out, the dates first; the prayer and its time get smaller instead.
 */
public class PrayerWidget extends AppWidgetProvider {

    private static final String PREFS = "tazkirah_widget";
    private static final String KEY_TEXT = "text";
    private static final String ACTION_TICK = "app.tazkirah.WIDGET_TICK";
    private static final String ACTION_OPEN = "app.tazkirah.WIDGET_OPEN";
    private static final String ACTION_VOICE = "app.tazkirah.WIDGET_VOICE";
    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
    private static final long MINUTE = 60_000L;

    // res/layout/widget_prayer.xml and res/values/widget.xml: the padding, the gaps above the lines, the text sizes
    private static final float PADDING_DP = 16;
    private static final float WHEN_GAP_DP = 2, NOTE_GAP_DP = 6, DATES_GAP_DP = 12, DATE_GAP_DP = 2;
    private static final float LINE_SP = 16, NAME_SP = 34, WHEN_SP = 20;
    /** The mic beside the prayer's name: its size (a finger's), and the gap before it. */
    private static final float MIC_DP = 48, MIC_GAP_DP = 8;
    /** Some room kept from the size a launcher reports, so nothing is cut at the edge. */
    private static final float SLACK_DP = 8;
    /** The provider's least size (res/xml/prayer_widget_info.xml), for a launcher that reports none. */
    private static final float DEFAULT_WIDTH_DP = 250, DEFAULT_HEIGHT_DP = 180;
    /** How small the prayer and its time may get, of their size, before they wrap instead. */
    private static final float[] SCALES = { 1f, 0.9f, 0.8f, 0.7f, 0.6f, 0.5f };

    /** Keeps the days the app handed over and draws the widgets from them. */
    static void keep(Context context, String text) {
        prefs(context).edit().putString(KEY_TEXT, text).apply();
        refresh(context);
    }

    /** Draws every placed widget as it is now, and sets the next minute's drawing while there is something to count. */
    static void refresh(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        if (manager == null) return;
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, PrayerWidget.class));
        long now = System.currentTimeMillis();
        WidgetFace face = WidgetFace.at(prefs(context).getString(KEY_TEXT, null), now);
        boolean mic = ids.length > 0 && VoicePlugin.hears(context);
        for (int id : ids) manager.updateAppWidget(id, views(context, face, mic, manager.getAppWidgetOptions(id)));
        if (ids.length > 0 && face.ready) tick(context, now);
        else stopTicking(context);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        refresh(context);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        refresh(context); // resized
    }

    @Override
    public void onDisabled(Context context) {
        stopTicking(context); // the last widget was taken away
    }

    /** The minute's alarm, boot, and a change of the clock, the date or the time zone (AndroidManifest.xml). */
    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String action = intent.getAction();
        if (action != null && !action.startsWith("android.appwidget.action.")) refresh(context);
    }

    /**
     * The face for each size the launcher may show the widget at: from Android 12 the sizes it reports, before
     * that its width and height upright and on its side.
     */
    @SuppressWarnings("deprecation")
    private static RemoteViews views(Context context, WidgetFace face, boolean mic, Bundle options) {
        if (Build.VERSION.SDK_INT >= 31 && options != null) {
            ArrayList<SizeF> sizes = options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
            // RemoteViews takes at most 16 sizes
            if (sizes != null && !sizes.isEmpty() && sizes.size() <= 16) {
                Map<SizeF, RemoteViews> each = new HashMap<>();
                for (SizeF size : sizes) each.put(size, draw(context, face, mic, size.getWidth(), size.getHeight()));
                return new RemoteViews(each);
            }
        }
        float minWidth = dimension(options, AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, DEFAULT_WIDTH_DP);
        float maxWidth = dimension(options, AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, minWidth);
        float minHeight = dimension(options, AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, DEFAULT_HEIGHT_DP);
        float maxHeight = dimension(options, AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, minHeight);
        return new RemoteViews(draw(context, face, mic, maxWidth, minHeight), draw(context, face, mic, minWidth, maxHeight));
    }

    /** A line of the face: its view, text and size, and the width it has; measured before it is shown. */
    private static final class Line {
        final int id;
        final String text;
        final float sp;
        final boolean medium;
        final float gapDp;
        final int width;
        /** The least its row takes, in pixels (the prayer's row: the mic's height). */
        final float least;

        Line(int id, String text, float sp, boolean medium, float gapDp, int width) {
            this(id, text, sp, medium, gapDp, width, 0);
        }

        Line(int id, String text, float sp, boolean medium, float gapDp, int width, float least) {
            this.id = id;
            this.text = text;
            this.sp = sp;
            this.medium = medium;
            this.gapDp = gapDp;
            this.width = width;
            this.least = least;
        }
    }

    /** The face in a widget {@code widthDp} × {@code heightDp}; {@code mic}: voice control's mic beside the prayer. */
    private static RemoteViews draw(Context context, WidgetFace face, boolean mic, float widthDp, float heightDp) {
        DisplayMetrics metrics = context.getResources().getDisplayMetrics();
        int width = Math.max(1, Math.round(dp(metrics, widthDp - 2 * PADDING_DP - SLACK_DP)));
        float room = dp(metrics, heightDp - 2 * PADDING_DP - SLACK_DP);
        // the prayer's name shares its row with the mic: narrower, and at least as tall as the mic
        int nameWidth = mic ? Math.max(1, Math.round(width - dp(metrics, MIC_DP + MIC_GAP_DP))) : width;
        float nameLeast = mic ? dp(metrics, MIC_DP) : 0;

        // the prayer and its time, smaller step by step until they fit (each on its lines: the time and the wait
        // on one, or the wait under the time)
        List<Line> shown = new ArrayList<>();
        float used = 0;
        for (float scale : SCALES) {
            shown.clear();
            shown.add(new Line(R.id.widget_name, face.name, NAME_SP * scale, true, 0, nameWidth, nameLeast));
            if (face.ready) {
                Line one = new Line(R.id.widget_when, face.wait.isEmpty() ? face.time : face.time + " · " + face.wait, WHEN_SP * scale, false, WHEN_GAP_DP, width);
                shown.add(fits(metrics, one) || face.wait.isEmpty()
                    ? one
                    : new Line(R.id.widget_when, face.time + "\n" + face.wait, WHEN_SP * scale, false, WHEN_GAP_DP, width));
            }
            used = 0;
            boolean whole = true;
            for (Line line : shown) {
                whole &= fits(metrics, line);
                used += height(metrics, line);
            }
            if (whole && used <= room) break;
        }

        // then the rest while there is room, in this order; the first that doesn't fit ends it, so no date shows
        // without the one before it. The weekday may go above its date.
        List<Line> rest = new ArrayList<>();
        if (!face.note.isEmpty()) rest.add(new Line(R.id.widget_note, face.note, LINE_SP, false, NOTE_GAP_DP, width));
        int[] dateIds = { R.id.widget_date1, R.id.widget_date2, R.id.widget_date3 };
        for (int i = 0; i < face.dates.size() && i < dateIds.length; i++) {
            rest.add(new Line(dateIds[i], face.dates.get(i), LINE_SP, false, i == 0 ? DATES_GAP_DP : DATE_GAP_DP, width));
        }
        rest.add(new Line(R.id.widget_eyebrow, face.ready ? "পরবর্তী" : "তাযকিরাহ", LINE_SP, true, 0, width));
        for (Line line : rest) {
            if (!fits(metrics, line) && line.id == R.id.widget_date1 && line.text.contains(", ")) {
                line = new Line(line.id, line.text.replaceFirst(", ", ",\n"), line.sp, false, line.gapDp, line.width);
            }
            float h = height(metrics, line);
            if (!fits(metrics, line) || used + h > room) break;
            shown.add(line);
            used += h;
        }

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_prayer);
        int[] all = { R.id.widget_eyebrow, R.id.widget_name, R.id.widget_when, R.id.widget_note, R.id.widget_date1, R.id.widget_date2, R.id.widget_date3 };
        for (int id : all) views.setViewVisibility(id, View.GONE);
        for (Line line : shown) {
            views.setTextViewText(line.id, line.text);
            views.setTextViewTextSize(line.id, TypedValue.COMPLEX_UNIT_SP, line.sp);
            views.setViewVisibility(line.id, View.VISIBLE);
        }
        views.setContentDescription(R.id.widget_root, face.spoken);
        views.setOnClickPendingIntent(R.id.widget_root, openApp(context));
        views.setViewVisibility(R.id.widget_mic, mic ? View.VISIBLE : View.GONE);
        if (mic) views.setOnClickPendingIntent(R.id.widget_mic, openListening(context));
        return views;
    }

    /** Whether the line keeps to its own lines: one, or two where it was broken on purpose. */
    private static boolean fits(DisplayMetrics metrics, Line line) {
        return layout(metrics, line).getLineCount() <= line.text.split("\n", -1).length;
    }

    /** Its height with the gap above it, as the widget's TextView will lay it out (its row's, beside the mic). */
    private static float height(DisplayMetrics metrics, Line line) {
        return Math.max(layout(metrics, line).getHeight(), line.least) + dp(metrics, line.gapDp);
    }

    private static StaticLayout layout(DisplayMetrics metrics, Line line) {
        TextPaint paint = new TextPaint(TextPaint.ANTI_ALIAS_FLAG);
        paint.setTextSize(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, line.sp, metrics));
        paint.setTypeface(line.medium ? Typeface.create("sans-serif-medium", Typeface.NORMAL) : Typeface.DEFAULT);
        StaticLayout.Builder builder = StaticLayout.Builder.obtain(line.text, 0, line.text.length(), paint, line.width).setIncludePad(true);
        // a TextView's lines are as tall as the Bengali font's from Android 9 (it comes in as a fallback font)
        if (Build.VERSION.SDK_INT >= 28) builder.setUseLineSpacingFromFallbacks(true);
        return builder.build();
    }

    /** The app's home, through the page's own link handling (ReminderOverlayPlugin.openFrom). */
    private static PendingIntent openApp(Context context) {
        Intent open = new Intent(context, MainActivity.class)
            .setAction(ACTION_OPEN)
            .putExtra(ReminderOverlayPlugin.EXTRA_URL, "/")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, 0, open, FLAGS);
    }

    /** The app listening at once: voice control's sheet, as the page's "/?voice=1" link opens it (src/components/voice/open.ts). */
    private static PendingIntent openListening(Context context) {
        Intent open = new Intent(context, MainActivity.class)
            .setAction(ACTION_VOICE)
            .putExtra(ReminderOverlayPlugin.EXTRA_URL, ReminderOverlayPlugin.VOICE_URL)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, 1, open, FLAGS);
    }

    /**
     * The next drawing at the next minute (every time on the widget is a whole minute). RTC, not RTC_WAKEUP: with
     * the screen off it waits, and comes as the phone wakes. Exact where the phone allows it, else in a window.
     */
    private static void tick(Context context, long now) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        long at = (now / MINUTE + 1) * MINUTE;
        PendingIntent tick = tickIntent(context);
        try {
            if (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()) {
                alarms.setExact(AlarmManager.RTC, at, tick);
                return;
            }
        } catch (SecurityException e) {
            // exact alarms were taken away just now
        }
        alarms.setWindow(AlarmManager.RTC, at, MINUTE, tick);
    }

    private static void stopTicking(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms != null) alarms.cancel(tickIntent(context));
    }

    private static PendingIntent tickIntent(Context context) {
        return PendingIntent.getBroadcast(context, 0, new Intent(context, PrayerWidget.class).setAction(ACTION_TICK), FLAGS);
    }

    private static float dimension(Bundle options, String key, float fallback) {
        int value = options == null ? 0 : options.getInt(key, 0);
        return value > 0 ? value : fallback;
    }

    private static float dp(DisplayMetrics metrics, float dp) {
        return TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, dp, metrics);
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}

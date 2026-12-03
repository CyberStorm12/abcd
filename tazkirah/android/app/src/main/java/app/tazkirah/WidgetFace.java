package app.tazkirah;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.regex.Pattern;

/**
 * What the home-screen widget shows at a moment (PrayerWidget draws it), read from the days the app handed
 * over. src/lib/widget.ts writes them and reads them the same way (widgetFace; tests/widget.test.ts runs both
 * on the same moments). Every time and date in them was worked out by the app; this only picks the lines for
 * the moment and counts the minutes to the next prayer. Plain Java, so the test can run it without Android.
 */
final class WidgetFace {

    static final String HEAD = "tazkirah-widget\t1";
    /** A time in the text: whole milliseconds. */
    private static final Pattern MS = Pattern.compile("-?\\d{1,15}");
    private static final long MINUTE = 60_000L;

    /** Nothing to show: nothing handed over yet, or it ran out. The app hands new days whenever it opens. */
    static final WidgetFace OPEN_APP = new WidgetFace(false, "অ্যাপ খুলুন", "", "", "", Collections.<String>emptyList(), "তাযকিরাহ। অ্যাপ খুলুন।");

    final boolean ready;
    /** The next prayer, as the app names it. */
    final String name;
    /** Its time, as the app writes it ("১১:৫৩"). */
    final String time;
    /** "৪০ মিনিট পরে"; empty on a day the reminders are paused (the home counts no wait then either). */
    final String wait;
    /** Fajr's end while its time runs ("ফজরের সময় শেষ ৬:১২"), else empty. */
    final String note;
    /** The day's dates: the weekday with the English date, the Hijri date, in Bangladesh the Bangla one. */
    final List<String> dates;
    /** All of it in sentences, for TalkBack. */
    final String spoken;

    private WidgetFace(boolean ready, String name, String time, String wait, String note, List<String> dates, String spoken) {
        this.ready = ready;
        this.name = name;
        this.time = time;
        this.wait = wait;
        this.note = note;
        this.dates = dates;
        this.spoken = spoken;
    }

    /** The face at {@code now} (epoch ms): the latest day begun, the first prayer still to come, a note that lasts. */
    static WidgetFace at(String text, long now) {
        if (text == null) return OPEN_APP;
        String[] lines = text.split("\n", -1);
        if (!HEAD.equals(lines[0])) return OPEN_APP;
        long until = 0;
        String[] day = null;
        long dayStart = 0;
        String[] next = null;
        long nextAt = 0;
        String note = "";
        for (String line : lines) {
            String[] f = line.split("\t", -1);
            if (f.length < 2 || !MS.matcher(f[1]).matches()) continue;
            long a = Long.parseLong(f[1]);
            if ("until".equals(f[0])) {
                until = a;
            } else if ("day".equals(f[0]) && f.length >= 6 && a <= now && (day == null || a > dayStart)) {
                day = f;
                dayStart = a;
            } else if ("prayer".equals(f[0]) && f.length >= 4 && a > now && (next == null || a < nextAt)) {
                next = f;
                nextAt = a;
            } else if ("note".equals(f[0]) && f.length >= 4 && note.isEmpty() && MS.matcher(f[2]).matches()
                && a <= now && now < Long.parseLong(f[2])) {
                note = f[3];
            }
        }
        if (now >= until || day == null || next == null) return OPEN_APP;
        String wait = "1".equals(day[2]) ? "" : waitBn(nextAt - now) + " পরে";
        List<String> dates = new ArrayList<>();
        for (int i = 3; i < 6; i++) if (!day[i].isEmpty()) dates.add(day[i]);
        StringBuilder spoken = new StringBuilder("পরবর্তী নামাজ ").append(next[2]).append(", ").append(next[3]);
        if (!wait.isEmpty()) spoken.append(", ").append(wait);
        if (!note.isEmpty()) spoken.append("। ").append(note);
        for (String d : dates) spoken.append("। ").append(d);
        spoken.append("।");
        return new WidgetFace(true, next[2], next[3], wait, note, dates, spoken.toString());
    }

    /** "৪০ মিনিট", "১ ঘণ্টা ২০ মিনিট", "২ ঘণ্টা": the wait for a prayer as the home counts it, minutes rounded up (home.ts durationBn). */
    static String waitBn(long ms) {
        long minutes = ms <= 0 ? 0 : (ms + MINUTE - 1) / MINUTE;
        long h = minutes / 60;
        long m = minutes % 60;
        if (h == 0) return Bn.number(m) + " মিনিট";
        return m == 0 ? Bn.number(h) + " ঘণ্টা" : Bn.number(h) + " ঘণ্টা " + Bn.number(m) + " মিনিট";
    }
}

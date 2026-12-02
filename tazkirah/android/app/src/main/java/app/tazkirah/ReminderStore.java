package app.tazkirah;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.SystemClock;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collection;
import java.util.Collections;
import java.util.GregorianCalendar;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The reminders the web app hands over (local-notify.ts): every one of the coming weeks, with the
 * text of its notification and of its full-screen view, kept in a file so they survive restarts.
 * Android allows an app about 500 pending alarms, so this arms just one, for the next reminder,
 * re-armed each time it fires (ReminderAlarmReceiver), and one more to nudge the user to open the
 * app before the list runs out.
 *
 * The file: a header line, "tazkirah-reminders 1 <until>", then a line per reminder, by time, whose
 * fixed-width start gives its time, its id and the length of its JSON in bytes, then the JSON. Only
 * those starts are read to know what is stored (kept in memory); a reminder's JSON is read when due.
 */
final class ReminderStore {

    static final int RC_NEXT = 4241;
    static final int RC_TEST = 4242;
    /** A reminder held back by a call, looked at again until the call is over. */
    static final int RC_RETRY = 4243;
    /** "Open the app once", before the stored reminders run out. */
    static final int RC_NUDGE = 4244;
    /** Later than this (phone off, deep sleep), a reminder neither covers the screen nor plays: only its notification comes. */
    static final long LATE_OK_MS = 15 * 60_000L;
    /** Later than this, nothing of it comes. */
    static final long NOTIFY_LATE_MS = 60 * 60_000L;
    /** How often a reminder waiting for a call to end checks again, and for how long (its notification is there meanwhile). */
    static final long CALL_RETRY_MS = 20_000L;
    static final long CALL_WAIT_MS = 30 * 60_000L;
    /** One that was already on screen when the call came waits longer: only its button may remove it. */
    static final long SHOWN_WAIT_MS = 3 * 60 * 60_000L;
    /** The nudge comes this long before the stored reminders run out. */
    static final long NUDGE_BEFORE_MS = 2 * 24 * 60 * 60_000L;
    /** Delivered reminders are remembered this long (a reminder's id is the same all its day). */
    private static final long KEEP_MS = 2 * 24 * 60 * 60_000L;

    private static final String PREFS = "tazkirah_overlay";
    /** Where 1.0.9 kept its list. */
    private static final String LEGACY = "reminders";
    private static final String DELIVERED = "delivered";
    private static final String HEARD = "heard";
    /** How late the last LOG_SIZE reminders came: "at:ms late;…", -1 for one that never came. */
    private static final String LOG = "log";
    /** Up to when stored reminders have been looked at for ones that never came. */
    private static final String CHECKED = "log_checked";
    private static final int LOG_SIZE = 150;
    /** A reminder this late or later counts as late in the log (an exact alarm comes within seconds). */
    static final long LOG_LATE_MS = 5 * 60_000L;
    private static final String FILE = "reminders.txt";
    private static final String HEADER = "tazkirah-reminders 1 ";
    /** A line's start: "<at, 13 digits> <id, 10> <JSON bytes, 7> ". */
    private static final int PREFIX = 33;
    private static final Object LOCK = new Object();
    private static final Index EMPTY = new Index(0, Collections.<Row>emptyList());
    /** What the file holds; null until read. */
    private static Index index;

    private ReminderStore() {}

    /** A stored reminder: its time, its id, and where its JSON is in the file. */
    private static final class Row {
        final long at;
        final int id;
        final long offset;
        final int length;

        Row(long at, int id, long offset, int length) {
            this.at = at;
            this.id = id;
            this.offset = offset;
            this.length = length;
        }
    }

    private static final class Index {
        /** Up to when every reminder is stored (epoch ms); 0: nothing to remind of. */
        final long until;
        /** By time. */
        final List<Row> rows;

        Index(long until, List<Row> rows) {
            this.until = until;
            this.rows = rows;
        }
    }

    /** A reminder of a list from the web app, about to be written. */
    private static final class Item {
        final long at;
        final int id;
        final byte[] json;

        Item(long at, int id, byte[] json) {
            this.at = at;
            this.id = id;
            this.json = json;
        }
    }

    /** What the "upcoming" list shows: the reminders still to come and not delivered. */
    static final class Upcoming {
        int count;
        /** The last one's time; 0 for none. */
        long last;
        final List<JSONObject> first = new ArrayList<>();
    }

    /**
     * Replaces every stored reminder with {@code reminders} (from the web app) and arms the next one
     * and the nudge. {@code until}: up to when every reminder is in the list (0: nothing to remind of).
     * If writing fails, the reminders stored before stay, and so do their alarms.
     */
    static void replace(Context context, JSONArray reminders, long until) throws IOException {
        List<Item> items = items(reminders);
        long last = items.isEmpty() ? 0 : items.get(items.size() - 1).at;
        synchronized (LOCK) {
            // the plan keeps the last hour: of that, only a reminder this list was still waiting on comes (an
            // alarm the phone held back), never one just chosen or moved earlier; the last minute always
            // stays, for the time the list took to get here
            long now = System.currentTimeMillis();
            Set<String> done = stamps(context, DELIVERED, now).keySet();
            noteMissed(context, index(context), done, now);
            Set<Integer> held = new HashSet<>();
            for (Row row : index(context).rows) {
                if (row.at > now) break;
                if (!done.contains(String.valueOf(row.id))) held.add(row.id);
            }
            for (Iterator<Item> it = items.iterator(); it.hasNext(); ) {
                Item i = it.next();
                if (i.at <= now - 60_000L && !held.contains(i.id)) it.remove();
            }
            write(context, items, until > 0 || last > 0 ? Math.max(until, last) : 0);
            prefs(context).edit().remove(LEGACY).apply();
            // one that fell due while the list was on its way here comes at once (one already delivered never again)
            armNext(context, System.currentTimeMillis() - NOTIFY_LATE_MS);
            armNudge(context);
        }
    }

    /** Drops every stored reminder and their alarms (a test on its way still comes). */
    static void clear(Context context) {
        synchronized (LOCK) {
            File file = file(context);
            if (file.exists() && !file.delete()) {
                try {
                    write(context, Collections.<Item>emptyList(), 0);
                } catch (IOException ignored) {
                    // the alarms below go all the same
                }
            }
            index = EMPTY;
            prefs(context).edit().remove(LEGACY).apply();
            alarms(context).cancel(pending(context, RC_NEXT, null));
            alarms(context).cancel(pending(context, RC_RETRY, null));
            alarms(context).cancel(pending(context, RC_NUDGE, null));
        }
    }

    /** The stored reminders due now (within a second), neither delivered yet nor more than NOTIFY_LATE_MS late, by time. */
    static List<JSONObject> due(Context context, long now) {
        List<JSONObject> out = new ArrayList<>();
        synchronized (LOCK) {
            Index stored = index(context); // first: moving 1.0.9's list over marks what it delivered
            Set<String> done = stamps(context, DELIVERED, now).keySet();
            noteMissed(context, stored, done, now);
            List<Row> rows = new ArrayList<>();
            for (Row row : stored.rows) {
                if (row.at > now + 1000) break;
                if (now - row.at <= NOTIFY_LATE_MS && !done.contains(String.valueOf(row.id))) rows.add(row);
            }
            read(context, rows, out);
        }
        return out;
    }

    /** The reminders still to come and not delivered: how many, the last one's time, and the first {@code limit} of them. */
    static Upcoming upcoming(Context context, long now, int limit) {
        Upcoming upcoming = new Upcoming();
        synchronized (LOCK) {
            Index stored = index(context);
            Set<String> done = stamps(context, DELIVERED, now).keySet();
            List<Row> first = new ArrayList<>();
            for (Row row : stored.rows) {
                if (row.at <= now || done.contains(String.valueOf(row.id))) continue;
                upcoming.count++;
                upcoming.last = row.at;
                if (first.size() < limit) first.add(row);
            }
            read(context, first, upcoming.first);
        }
        return upcoming;
    }

    /** Up to when every reminder is stored (epoch ms); 0: nothing to remind of. */
    static long until(Context context) {
        synchronized (LOCK) {
            return index(context).until;
        }
    }

    /** Arms the alarm for the first stored reminder after {@code after} (epoch ms) not yet delivered; none: no alarm. */
    static void armNext(Context context, long after) {
        synchronized (LOCK) {
            Index stored = index(context);
            Set<String> done = stamps(context, DELIVERED, System.currentTimeMillis()).keySet();
            for (Row row : stored.rows) {
                if (row.at > after && !done.contains(String.valueOf(row.id))) {
                    set(context, RC_NEXT, row.at, null);
                    return;
                }
            }
            alarms(context).cancel(pending(context, RC_NEXT, null));
        }
    }

    /** Arms the nudge to open the app (see nudgeTime), no sooner than an hour from now; nothing to remind of: none. */
    static void armNudge(Context context) {
        synchronized (LOCK) {
            long until = index(context).until;
            if (until <= 0) {
                alarms(context).cancel(pending(context, RC_NUDGE, null));
                return;
            }
            set(context, RC_NUDGE, Math.max(nudgeTime(until), System.currentTimeMillis() + 60 * 60_000L), null);
        }
    }

    /** When the nudge is meant to come: at 10:00 (the phone's time zone) on the day NUDGE_BEFORE_MS before {@code until}. */
    static long nudgeTime(long until) {
        Calendar day = new GregorianCalendar();
        day.setTimeInMillis(until - NUDGE_BEFORE_MS);
        day.set(Calendar.HOUR_OF_DAY, 10);
        day.set(Calendar.MINUTE, 0);
        day.set(Calendar.SECOND, 0);
        day.set(Calendar.MILLISECOND, 0);
        return day.getTimeInMillis();
    }

    /** These reminders have been delivered (or dealt with): never again, even if a reschedule moves one later that day. */
    static void markDelivered(Context context, Collection<Integer> ids, long now) {
        if (ids.isEmpty()) return;
        synchronized (LOCK) {
            Map<String, Long> stamps = stamps(context, DELIVERED, now);
            for (int id : ids) stamps.put(String.valueOf(id), now);
            putStamps(context, DELIVERED, stamps);
        }
    }

    /**
     * These reminders came now ({@code ats}: their times): how late, for health(). One whose time was
     * while the phone was off isn't counted: that is not the phone holding it back.
     */
    static void logDelivered(Context context, List<Long> ats, long now) {
        if (ats.isEmpty()) return;
        long boot = now - SystemClock.elapsedRealtime();
        synchronized (LOCK) {
            Map<String, Long> log = log(context);
            for (long at : ats) if (at > boot) log.put(String.valueOf(at), Math.max(0, now - at));
            putLog(context, log);
        }
    }

    /** Of the reminders due in the last {@code withinMs}: {how many were logged, how many came LOG_LATE_MS or more late, or never}. */
    static int[] lateness(Context context, long now, long withinMs) {
        int[] out = new int[2];
        synchronized (LOCK) {
            for (Map.Entry<String, Long> e : log(context).entrySet()) {
                long at;
                try {
                    at = Long.parseLong(e.getKey());
                } catch (NumberFormatException ignored) {
                    continue;
                }
                if (now - at > withinMs || at > now) continue;
                out[0]++;
                if (e.getValue() < 0 || e.getValue() >= LOG_LATE_MS) out[1]++;
            }
        }
        return out;
    }

    /**
     * Stored reminders whose last chance to come (NOTIFY_LATE_MS after their time) has passed without
     * them: logged as never come, once each — unless the phone was off at their time. Under LOCK.
     */
    private static void noteMissed(Context context, Index stored, Set<String> done, long now) {
        long checked = prefs(context).getLong(CHECKED, 0);
        long upTo = now - NOTIFY_LATE_MS;
        if (upTo <= checked) return;
        if (checked == 0) {
            // the first look (a new install, or the version before this one): what came before is not known
            prefs(context).edit().putLong(CHECKED, upTo).apply();
            return;
        }
        long boot = now - SystemClock.elapsedRealtime();
        Map<String, Long> log = null;
        for (Row row : stored.rows) {
            if (row.at > upTo) break;
            if (row.at <= checked || row.at <= boot || done.contains(String.valueOf(row.id))) continue;
            if (log == null) log = log(context);
            log.put(String.valueOf(row.at), -1L);
        }
        if (log != null) putLog(context, log);
        prefs(context).edit().putLong(CHECKED, upTo).apply();
    }

    /** The log: reminder time → how late it came (-1: never), the newest LOG_SIZE. */
    private static Map<String, Long> log(Context context) {
        Map<String, Long> out = new HashMap<>();
        for (String part : prefs(context).getString(LOG, "").split(";")) {
            int colon = part.indexOf(':');
            if (colon <= 0) continue;
            try {
                out.put(part.substring(0, colon), Long.parseLong(part.substring(colon + 1)));
            } catch (NumberFormatException ignored) {
                // damaged: dropped
            }
        }
        return out;
    }

    private static void putLog(Context context, Map<String, Long> log) {
        List<String> times = new ArrayList<>(log.keySet());
        Collections.sort(times, (a, b) -> {
            try {
                return Long.compare(Long.parseLong(a), Long.parseLong(b));
            } catch (NumberFormatException e) {
                return a.compareTo(b);
            }
        });
        StringBuilder value = new StringBuilder();
        for (String at : times.subList(Math.max(0, times.size() - LOG_SIZE), times.size())) {
            if (value.length() > 0) value.append(';');
            value.append(at).append(':').append(log.get(at));
        }
        prefs(context).edit().putString(LOG, value.toString()).apply();
    }

    /** Its audio has been started: brought back after a call, it comes without starting it again. */
    static void heard(Context context, int id, long at) {
        synchronized (LOCK) {
            Map<String, Long> stamps = stamps(context, HEARD, System.currentTimeMillis());
            stamps.put(id + "@" + at, at);
            putStamps(context, HEARD, stamps);
        }
    }

    static boolean wasHeard(Context context, int id, long at) {
        synchronized (LOCK) {
            return stamps(context, HEARD, System.currentTimeMillis()).containsKey(id + "@" + at);
        }
    }

    /**
     * Shows {@code json} once the call in progress is over: an alarm rather than a timer in the app,
     * so it still fires if Android freezes or closes the app meanwhile. The newest waiting reminder wins.
     */
    static void armRetry(Context context, String json) {
        set(context, RC_RETRY, System.currentTimeMillis() + CALL_RETRY_MS, json);
    }

    /**
     * A reminder that was on screen, taken off it by a call: it waits from now, not from its own time
     * (it may have waited on the lock screen long before the call), and for up to SHOWN_WAIT_MS.
     */
    static void armRetryShown(Context context, String json) {
        try {
            json = new JSONObject(json).put("heldAt", System.currentTimeMillis()).put("shown", true).toString();
        } catch (JSONException ignored) {
            // kept as it is: it waits from its own time
        }
        armRetry(context, json);
    }

    /** No reminder waits for a call to end any more: a newer one has taken the screen. */
    static void cancelRetry(Context context) {
        alarms(context).cancel(pending(context, RC_RETRY, null));
    }

    /** A one-off preview, a few seconds from now (the "test" button), delivered as a stored reminder is. */
    static void armTest(Context context, String json, int seconds) {
        long at = System.currentTimeMillis() + Math.max(1, seconds) * 1000L;
        try {
            set(context, RC_TEST, at, new JSONObject(json).put("at", at).toString());
        } catch (JSONException ignored) {
            // malformed reminder from the web side: nothing to show
        }
    }

    /* ─────────────── the file ─────────────── */

    /** What is stored, read once: the list 1.0.9 left is moved over first. Under LOCK. */
    private static Index index(Context context) {
        if (index == null) migrate(context);
        if (index == null) index = scan(file(context));
        return index;
    }

    /**
     * 1.0.9 kept its list in the preferences: the full-screen and audio reminders of 14 days, without
     * their notification text (LocalNotifications posted those). It moves into the file; those already
     * past count as delivered, since 1.0.9 delivered them. Under LOCK.
     */
    private static void migrate(Context context) {
        SharedPreferences prefs = prefs(context);
        String legacy = prefs.getString(LEGACY, null);
        if (legacy == null) return;
        if (!file(context).exists()) {
            try {
                List<Item> items = items(new JSONArray(legacy));
                long now = System.currentTimeMillis();
                List<Integer> past = new ArrayList<>();
                for (Item item : items) if (item.at <= now) past.add(item.id);
                markDelivered(context, past, now);
                write(context, items, items.isEmpty() ? 0 : items.get(items.size() - 1).at);
            } catch (JSONException | IOException ignored) {
                // unreadable: nothing to carry over
            }
        }
        prefs.edit().remove(LEGACY).apply();
    }

    /** The reminders of a list from the web app, by time (those at the same time keep their order). */
    private static List<Item> items(JSONArray all) {
        List<Item> out = new ArrayList<>(all.length());
        for (int i = 0; i < all.length(); i++) {
            JSONObject r = all.optJSONObject(i);
            long at = r == null ? 0 : r.optLong("at");
            int id = r == null ? -1 : r.optInt("id", -1);
            // what the line's fixed-width start can't hold isn't a reminder from the app
            if (at <= 0 || at > 9_999_999_999_999L || id < 0) continue;
            byte[] json = r.toString().getBytes(StandardCharsets.UTF_8);
            if (json.length > 9_999_999) continue;
            out.add(new Item(at, id, json));
        }
        Collections.sort(out, (a, b) -> Long.compare(a.at, b.at));
        return out;
    }

    /** Writes the list into a new file renamed over the old one, so a reader finds one or the other, whole. Under LOCK. */
    private static void write(Context context, List<Item> items, long until) throws IOException {
        File file = file(context);
        File tmp = new File(file.getPath() + ".tmp");
        List<Row> rows = new ArrayList<>(items.size());
        try (FileOutputStream stream = new FileOutputStream(tmp)) {
            OutputStream out = new BufferedOutputStream(stream, 1 << 16);
            byte[] header = (HEADER + until + "\n").getBytes(StandardCharsets.US_ASCII);
            out.write(header);
            long pos = header.length;
            for (Item item : items) {
                byte[] prefix = String.format(Locale.ROOT, "%013d %010d %07d ", item.at, item.id, item.json.length).getBytes(StandardCharsets.US_ASCII);
                out.write(prefix);
                out.write(item.json);
                out.write('\n');
                rows.add(new Row(item.at, item.id, pos + prefix.length, item.json.length));
                pos += prefix.length + item.json.length + 1;
            }
            out.flush();
            stream.getFD().sync();
        } catch (IOException e) {
            tmp.delete();
            throw e;
        }
        if (!tmp.renameTo(file)) {
            tmp.delete();
            throw new IOException("reminders not saved");
        }
        index = new Index(until, rows);
    }

    /** What the file holds: its header and the start of each line, not the JSON. */
    private static Index scan(File file) {
        if (!file.exists()) return EMPTY;
        try (RandomAccessFile in = new RandomAccessFile(file, "r")) {
            String header = in.readLine();
            if (header == null || !header.startsWith(HEADER)) return EMPTY;
            long until = Long.parseLong(header.substring(HEADER.length()).trim());
            List<Row> rows = new ArrayList<>();
            byte[] prefix = new byte[PREFIX];
            long end = in.length();
            long pos = in.getFilePointer();
            while (pos + PREFIX <= end) {
                in.seek(pos);
                in.readFully(prefix);
                String start = new String(prefix, StandardCharsets.US_ASCII);
                long at = Long.parseLong(start.substring(0, 13));
                int id = Integer.parseInt(start.substring(14, 24));
                int length = Integer.parseInt(start.substring(25, 32));
                if (pos + PREFIX + length > end) break; // cut short
                rows.add(new Row(at, id, pos + PREFIX, length));
                pos += PREFIX + length + 1;
            }
            return new Index(until, rows);
        } catch (IOException | RuntimeException e) {
            return EMPTY;
        }
    }

    /** The JSON of {@code rows}, into {@code out} (a damaged one is left out). Under LOCK. */
    private static void read(Context context, List<Row> rows, List<JSONObject> out) {
        if (rows.isEmpty()) return;
        try (RandomAccessFile in = new RandomAccessFile(file(context), "r")) {
            for (Row row : rows) {
                byte[] json = new byte[row.length];
                in.seek(row.offset);
                in.readFully(json);
                try {
                    out.add(new JSONObject(new String(json, StandardCharsets.UTF_8)));
                } catch (JSONException ignored) {
                    // damaged: left out
                }
            }
        } catch (IOException ignored) {
            // gone meanwhile: what was read stays
        }
    }

    /** "key:time;…" in the preferences, without what is more than KEEP_MS away from now. */
    private static Map<String, Long> stamps(Context context, String key, long now) {
        Map<String, Long> out = new HashMap<>();
        for (String part : prefs(context).getString(key, "").split(";")) {
            int colon = part.lastIndexOf(':');
            if (colon <= 0) continue;
            try {
                long time = Long.parseLong(part.substring(colon + 1));
                if (Math.abs(now - time) < KEEP_MS) out.put(part.substring(0, colon), time);
            } catch (NumberFormatException ignored) {
                // damaged: dropped
            }
        }
        return out;
    }

    private static void putStamps(Context context, String key, Map<String, Long> stamps) {
        StringBuilder value = new StringBuilder();
        for (Map.Entry<String, Long> e : stamps.entrySet()) {
            if (value.length() > 0) value.append(';');
            value.append(e.getKey()).append(':').append(e.getValue());
        }
        prefs(context).edit().putString(key, value.toString()).apply();
    }

    private static File file(Context context) {
        return new File(context.getFilesDir(), FILE);
    }

    /* ─────────────── alarms ─────────────── */

    private static void set(Context context, int requestCode, long at, String json) {
        AlarmManager alarms = alarms(context);
        PendingIntent intent = pending(context, requestCode, json);
        // without "Alarms & reminders" (Android 12, 12L) Android lets it come a few minutes late; it never opens that page itself
        if (Build.VERSION.SDK_INT >= 31 && !alarms.canScheduleExactAlarms()) {
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent);
            return;
        }
        try {
            alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent);
        } catch (SecurityException e) {
            // taken away just now
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent);
        }
    }

    private static PendingIntent pending(Context context, int requestCode, String json) {
        Intent intent = new Intent(context, ReminderAlarmReceiver.class).putExtra("rc", requestCode);
        if (json != null) intent.putExtra(ReminderActivity.EXTRA, json);
        return PendingIntent.getBroadcast(context, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static AlarmManager alarms(Context context) {
        return (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}

package app.tazkirah;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * A surah's recitation kept on the phone, for one reciter: every ayah's file, from the same servers the
 * player uses (src/lib/recitation.ts), in the app's own storage (files/recitation/<reciter>/sssaaa.mp3).
 * Each file is written under a temporary name and renamed only once it is whole and looks like audio, so
 * there is never half a file; an ayah already there is skipped, so a download stopped midway goes on from
 * there. A server that fails is passed over for the next. No network, a full disk, or no server that
 * gives the file stops it with that reason. One download at a time, on its own thread; what it reports
 * comes on the main thread. The player plays a downloaded file before any server (ListenQueue.sources).
 */
final class SurahDownloads {

    interface Listener {
        /** {reciter, surah, done, total, bytes, state: "running" | "done" | "cancelled" | "error", error?: "offline" | "space" | "server"}. */
        void onState(JSONObject state);
    }

    /** Stop before the disk is this full: the phone needs room of its own. */
    private static final long KEEP_FREE = 20L * 1024 * 1024;
    private static final int CONNECT_MS = 15_000;
    private static final int READ_MS = 30_000;
    /** The longest a download keeps the phone awake (it lets go when it ends). */
    private static final long AWAKE_MS = 30 * 60_000L;

    private static final ExecutorService worker = Executors.newSingleThreadExecutor();
    private static final Handler main = new Handler(Looper.getMainLooper());
    private static volatile Job job;

    private SurahDownloads() {}

    private static final class Job {
        final String reciter;
        final int surah;
        final int total;
        final List<String> servers;
        final int before;
        volatile boolean cancelled;
        volatile int done;
        volatile long bytes;

        Job(String reciter, int surah, int total, List<String> servers, int before) {
            this.reciter = reciter;
            this.surah = surah;
            this.total = total;
            this.servers = servers;
            this.before = before;
        }

        boolean is(String r, int s) {
            return reciter.equals(r) && surah == s;
        }
    }

    /** A reciter's folder name: only its id's own letters. */
    private static String folder(String reciter) {
        return reciter.replaceAll("[^a-z0-9_]", "");
    }

    static File dir(Context context, String reciter) {
        return new File(new File(context.getFilesDir(), "recitation"), folder(reciter));
    }

    static File file(Context context, String reciter, int surah, int ayah) {
        return new File(dir(context, reciter), String.format(Locale.ROOT, "%03d%03d.mp3", surah, ayah));
    }

    /** The ayah's downloaded file, or null. */
    static File local(Context context, String reciter, int surah, int ayah) {
        File f = file(context, reciter, surah, ayah);
        return f.isFile() && f.length() > 0 ? f : null;
    }

    /**
     * Starts downloading the surah's `total` ayahs (`before`: the ayahs before it in the Quran, for a
     * server that numbers them straight through). Null when it started (or is already going on); else the
     * other download that keeps it from starting, one at a time: {reciter, surah, done, total}.
     */
    static synchronized JSONObject start(Context context, String reciter, int surah, int total, int before, List<String> servers, Listener listener) {
        Job running = job;
        if (running != null) return running.is(reciter, surah) ? null : describe(running);
        Job j = new Job(reciter, surah, total, servers, before);
        job = j;
        Context app = context.getApplicationContext();
        worker.execute(() -> run(app, j, listener));
        return null;
    }

    private static JSONObject describe(Job j) {
        JSONObject o = new JSONObject();
        try {
            o.put("reciter", j.reciter);
            o.put("surah", j.surah);
            o.put("done", j.done);
            o.put("total", j.total);
        } catch (JSONException ignored) {
            // put never fails for these
        }
        return o;
    }

    static void cancel(String reciter, int surah) {
        Job j = job;
        if (j != null && j.is(reciter, surah)) j.cancelled = true;
    }

    /** Deletes the surah's files for the reciter (stopping its download first); how many went. */
    static int delete(Context context, String reciter, int surah) {
        cancel(reciter, surah);
        String prefix = String.format(Locale.ROOT, "%03d", surah);
        File[] files = dir(context, reciter).listFiles();
        int n = 0;
        if (files == null) return 0;
        for (File f : files) {
            String name = f.getName();
            if (name.startsWith(prefix) && name.length() >= 6 && (name.endsWith(".mp3") || name.endsWith(".part")) && f.delete()) n++;
        }
        return n;
    }

    /** {files, bytes, total, complete, running, done}: what is on the phone of the surah, and whether it is downloading. */
    static JSONObject status(Context context, String reciter, int surah, int total) {
        int files = 0;
        long bytes = 0;
        for (int a = 1; a <= total; a++) {
            File f = local(context, reciter, surah, a);
            if (f == null) continue;
            files++;
            bytes += f.length();
        }
        Job j = job;
        boolean running = j != null && j.is(reciter, surah);
        JSONObject o = new JSONObject();
        try {
            o.put("reciter", reciter);
            o.put("surah", surah);
            o.put("files", files);
            o.put("bytes", bytes);
            o.put("total", total);
            o.put("complete", files >= total && total > 0);
            o.put("running", running);
            o.put("done", running ? j.done : files);
        } catch (JSONException ignored) {
            // put never fails for these
        }
        return o;
    }

    private static void run(Context context, Job j, Listener listener) {
        PowerManager.WakeLock awake = null;
        try {
            PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            if (power != null) {
                awake = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tazkirah:download");
                awake.setReferenceCounted(false);
                awake.acquire(AWAKE_MS);
            }
        } catch (RuntimeException ignored) {
            // it downloads all the same while the phone is awake
        }
        String end = "done";
        String error = null;
        try {
            File folder = dir(context, j.reciter);
            if (!folder.isDirectory() && !folder.mkdirs()) {
                end = "error";
                error = "space";
                return;
            }
            long lastReport = 0;
            for (int a = 1; a <= j.total; a++) {
                if (j.cancelled) {
                    end = "cancelled";
                    return;
                }
                File target = file(context, j.reciter, j.surah, a);
                if (!(target.isFile() && target.length() > 0)) {
                    if (folder.getUsableSpace() < KEEP_FREE) {
                        end = "error";
                        error = "space";
                        return;
                    }
                    String failed = fetchAyah(context, j, a, target);
                    if ("cancelled".equals(failed)) {
                        end = "cancelled";
                        return;
                    }
                    if (failed != null) {
                        end = "error";
                        error = failed;
                        return;
                    }
                }
                j.done = a;
                j.bytes += target.length();
                long now = System.currentTimeMillis();
                if (now - lastReport > 400 || a == j.total) {
                    lastReport = now;
                    report(listener, j, "running", null);
                }
            }
        } finally {
            if (job == j) job = null;
            report(listener, j, end, error);
            try {
                if (awake != null && awake.isHeld()) awake.release();
            } catch (RuntimeException ignored) {
                // already released
            }
        }
    }

    /** One ayah from the first server that gives it whole; null when done, else why not ("offline", "space", "server", "cancelled"). */
    private static String fetchAyah(Context context, Job j, int ayah, File target) {
        File part = new File(target.getPath() + ".part");
        String why = "server";
        for (String template : j.servers) {
            if (j.cancelled) return "cancelled";
            if (!online(context)) return "offline";
            String url = template
                .replace("{sa}", String.format(Locale.ROOT, "%03d%03d", j.surah, ayah))
                .replace("{n}", String.valueOf(j.before + ayah));
            try {
                if (fetch(url, part, j)) {
                    if (!part.renameTo(target)) throw new IOException("rename");
                    return null;
                }
                if (j.cancelled) {
                    part.delete();
                    return "cancelled";
                }
            } catch (IOException e) {
                part.delete();
                if (noSpace(e) || target.getParentFile() != null && target.getParentFile().getUsableSpace() < KEEP_FREE / 4) return "space";
                why = online(context) ? "server" : "offline";
            }
        }
        part.delete();
        return why;
    }

    /** Writes the file at `url` to `part`; true when it is whole and audio, false when cancelled or not usable. */
    private static boolean fetch(String url, File part, Job j) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(CONNECT_MS);
        c.setReadTimeout(READ_MS);
        c.setInstanceFollowRedirects(true);
        try {
            if (c.getResponseCode() != HttpURLConnection.HTTP_OK) return false;
            String type = c.getContentType();
            if (type != null && type.toLowerCase(Locale.ROOT).startsWith("text/")) return false; // a portal's or server's page
            long expected = c.getContentLengthLong();
            long written = 0;
            byte[] head = new byte[4];
            int headLen = 0;
            try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(part)) {
                byte[] buf = new byte[32 * 1024];
                for (int n; (n = in.read(buf)) > 0; ) {
                    if (j.cancelled) return false;
                    for (int i = 0; i < n && headLen < head.length; i++) head[headLen++] = buf[i];
                    out.write(buf, 0, n);
                    written += n;
                }
            }
            boolean whole = written > 0 && (expected <= 0 || written == expected);
            if (whole && looksLikeMp3(head, headLen)) return true;
            part.delete();
            return false;
        } finally {
            c.disconnect();
        }
    }

    /** An ID3 tag or an MPEG audio frame at the start. */
    static boolean looksLikeMp3(byte[] head, int len) {
        if (len >= 3 && head[0] == 'I' && head[1] == 'D' && head[2] == '3') return true;
        return len >= 2 && (head[0] & 0xFF) == 0xFF && (head[1] & 0xE0) == 0xE0;
    }

    private static boolean noSpace(IOException e) {
        String m = e.getMessage();
        return m != null && (m.contains("ENOSPC") || m.toLowerCase(Locale.ROOT).contains("no space"));
    }

    @SuppressWarnings("deprecation")
    private static boolean online(Context context) {
        try {
            ConnectivityManager cm = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return true;
            NetworkInfo info = cm.getActiveNetworkInfo();
            return info != null && info.isConnected();
        } catch (RuntimeException e) {
            return true; // can't tell: try
        }
    }

    private static void report(Listener listener, Job j, String state, String error) {
        JSONObject o = new JSONObject();
        try {
            o.put("reciter", j.reciter);
            o.put("surah", j.surah);
            o.put("done", j.done);
            o.put("total", j.total);
            o.put("bytes", j.bytes);
            o.put("state", state);
            if (error != null) o.put("error", error);
        } catch (JSONException ignored) {
            // put never fails for these
        }
        main.post(() -> listener.onState(o));
    }
}

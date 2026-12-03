package app.tazkirah;

import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.zip.GZIPInputStream;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The Quran reader's listening, as the app hands it over (src/lib/listen-plan.ts nativePlan): a surah
 * from one ayah to its end, each ayah recited `repeat` times, its meaning read after it ("অর্থসহ"), and
 * at the end stop, start again, or go on to the next surah, in the order of {@link ListenWalk} (the same as
 * listen-plan.ts nextStep and skipStep). The meaning comes from the app's bundled data
 * (assets/public/data/quran/N.jsonz, the translation the reader shows) through the speech rules the app
 * gives (src/lib/speech.ts), so the next surah's is read without the page. Main thread only, apart
 * from {@link #loadMeanings}, which runs off it.
 */
final class ListenQueue extends ListenWalk {

    final int token;
    // the reciter and the translation can change while it plays (options), from the next step
    String reciter;
    String by;
    List<String> servers;
    final String[] names;
    String translation;
    /** The speech rules (src/lib/speech.ts); null: none usable, so no meaning is read. */
    private final SpeechRules rules;

    /** The meaning's pace (০.৮× or ১×); how it goes on otherwise is ListenWalk's. */
    float rate;

    /** The current surah's meanings as they are read (null until loaded, or if they can't be), and in which translation. */
    private String[] meanings;
    private int meaningsOf;
    private String meaningsIn;

    private ListenQueue(JSONObject plan) throws JSONException {
        super(countsOf(plan));
        token = plan.getInt("token");
        reciter = plan.optString("reciter", "alafasy");
        by = plan.optString("by", "");
        servers = strings(plan.getJSONArray("servers"));
        JSONArray n = plan.optJSONArray("names");
        names = new String[counts.length];
        for (int i = 0; i < names.length; i++) names[i] = n == null ? "" : n.optString(i, "");
        translation = cleanField(plan.optString("translation", "zakaria"));
        // a rule that doesn't read here makes no reading at all: never unfiltered text
        rules = SpeechRules.from(plan.optJSONArray("rules"));
        surah = clamp(plan.getInt("surah"), 1, counts.length);
        int total = counts[surah - 1];
        to = clamp(plan.optInt("to", total), 1, total);
        from = clamp(plan.optInt("from", 1), 1, to);
        ayah = clamp(plan.optInt("start", from), from, to);
        rep = 1;
        meaningPart = false;
        options(plan);
    }

    private static int[] countsOf(JSONObject plan) throws JSONException {
        JSONArray c = plan.getJSONArray("counts");
        int[] out = new int[c.length()];
        for (int i = 0; i < out.length; i++) out[i] = c.getInt(i);
        return out;
    }

    /** A plan from the app, or null if it can't be read (or a speech rule doesn't compile). */
    static ListenQueue parse(String json) {
        try {
            ListenQueue q = new ListenQueue(new JSONObject(json));
            return q.servers.isEmpty() || q.counts.length == 0 ? null : q;
        } catch (JSONException | IllegalArgumentException e) {
            return null;
        }
    }

    /**
     * Changes how it goes on (repeat, after, meaning, rate), the translation whose meaning is read, and the reciter
     * with its servers and name: whichever the object has, from the next step. A new translation's meanings are
     * read in again ({@link #meaningsReady} is false until they are).
     */
    void options(JSONObject o) {
        if (o.has("translation")) translation = cleanField(o.optString("translation", translation));
        JSONArray s = o.optJSONArray("servers");
        if (o.has("reciter") && s != null) {
            try {
                List<String> list = strings(s);
                if (!list.isEmpty()) {
                    servers = list;
                    reciter = o.optString("reciter", reciter);
                    by = o.optString("by", by);
                }
            } catch (JSONException ignored) {
                // not a list of addresses: the reciter stays
            }
        }
        if (o.has("repeat")) {
            int r = o.optInt("repeat", 1);
            repeat = r == 3 || r == 5 ? r : 1;
        }
        if (o.has("after")) {
            String a = o.optString("after", "stop");
            after = "again".equals(a) || "next".equals(a) ? a : "stop";
        }
        if (o.has("meaning")) meaning = o.optBoolean("meaning", false);
        if (o.has("rate")) rate = o.optDouble("rate", 1) == 0.8 ? 0.8f : 1f;
        if (after == null) after = "stop";
        if (repeat == 0) repeat = 1;
        if (rate == 0f) rate = 1f;
        // fewer repeats now than the one being played: its meaning or the next ayah comes next
        if (rep > repeat) rep = repeat;
    }

    /** The ayah's recording: the downloaded file first (SurahDownloads), then each server. */
    List<String> sources(Context context) {
        List<String> out = new ArrayList<>();
        File local = SurahDownloads.local(context, reciter, surah, ayah);
        if (local != null) out.add(local.getAbsolutePath());
        for (String t : servers) out.add(fill(t, surah, ayah));
        return out;
    }

    /** A server template filled for an ayah (src/lib/recitation.ts fillServer). */
    String fill(String template, int s, int a) {
        int before = 0;
        for (int i = 0; i < s - 1 && i < counts.length; i++) before += counts[i];
        return template
            .replace("{sa}", String.format(Locale.ROOT, "%03d%03d", s, a))
            .replace("{n}", String.valueOf(before + a));
    }

    /** Whether the current surah's meanings, in the translation chosen now, are loaded (or known to be missing). */
    boolean meaningsReady() {
        return meaningsOf == surah && translation.equals(meaningsIn);
    }

    /** The meaning of the current ayah as read aloud; null if there is none to read. */
    String meaningNow() {
        if (!meaningsReady() || meanings == null || ayah < 1 || ayah > meanings.length) return null;
        String text = meanings[ayah - 1];
        return text == null || text.isEmpty() ? null : text;
    }

    /** Takes in what {@link #loadMeanings} read for surah `of` in translation `in` (dropped if another was chosen meanwhile). */
    void setMeanings(int of, String in, String[] texts) {
        if (!in.equals(translation)) return;
        meaningsOf = of;
        meaningsIn = in;
        meanings = texts;
    }

    /**
     * The surah's meanings in translation `in`, as the voice reads them (the speech rules applied), from the
     * bundled data; null if there are none. Off the main thread: it reads and inflates a file.
     */
    String[] loadMeanings(Context context, int of, String in) {
        if (rules == null) return null; // no rules: nothing may be read
        try (InputStream stream = new GZIPInputStream(context.getAssets().open("public/data/quran/" + of + ".jsonz"))) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            for (int n; (n = stream.read(buf)) > 0; ) bytes.write(buf, 0, n);
            JSONArray list = new JSONObject(new String(bytes.toByteArray(), StandardCharsets.UTF_8)).getJSONArray(in);
            String[] out = new String[list.length()];
            for (int i = 0; i < out.length; i++) out[i] = rules.apply(list.optString(i, ""));
            return out;
        } catch (IOException | JSONException | RuntimeException e) {
            return null;
        }
    }

    /** The surah's name for the notification. */
    String surahName() {
        String name = surah >= 1 && surah <= names.length ? names[surah - 1] : "";
        return name.isEmpty() ? "সূরা " + Bn.number(surah) : "সূরা " + name;
    }

    JSONObject state(String playState) {
        JSONObject o = new JSONObject();
        try {
            o.put("token", token);
            o.put("surah", surah);
            o.put("ayah", ayah);
            o.put("rep", rep);
            o.put("part", meaningPart ? "meaning" : "recite");
            o.put("state", playState);
            o.put("from", from);
            o.put("repeat", repeat);
            o.put("after", after);
            o.put("meaning", meaning);
            o.put("rate", (double) rate);
            o.put("reciter", reciter);
        } catch (JSONException ignored) {
            // put never fails for these
        }
        return o;
    }

    private static List<String> strings(JSONArray a) throws JSONException {
        List<String> out = new ArrayList<>();
        for (int i = 0; i < a.length(); i++) {
            String s = a.getString(i);
            if (s.startsWith("https://")) out.add(s);
        }
        return out;
    }

    /** Only a field the bundled data has. */
    private static String cleanField(String t) {
        return "taisirul".equals(t) || "muhiuddin".equals(t) ? t : "zakaria";
    }

    private static int clamp(int v, int lo, int hi) {
        return Math.max(lo, Math.min(hi, v));
    }
}

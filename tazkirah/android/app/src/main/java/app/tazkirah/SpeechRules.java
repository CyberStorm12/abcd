package app.tazkirah;

import android.content.Context;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;

/**
 * What the phone's Bengali voice may read of a text on screen: the app's speech rules (src/lib/speech.ts
 * SPEECH_RULES — patterns in the syntax JavaScript and Java share, applied in order), which leave out
 * Arabic script (the Arabic is only ever a human recitation), footnote and reference marks, the editions'
 * bracket and the honorific marks that would need a guess, and spell out the Prophet's ﷺ. The app hands
 * them over with the sound settings (RecitationPlugin.prefs) for the reminders' reading, and with each
 * listening plan (ListenQueue). Until it has, any Arabic is still left out.
 */
final class SpeechRules {

    /** The rules as the app gave them (JSON), in ReminderAlarmReceiver.sound. */
    static final String KEY = "speechRules";
    /** Until the app has handed its rules over: Arabic script, whatever else is read. */
    private static final Pattern ARABIC = Pattern.compile("[\\u0600-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFF]+");
    private static final Pattern SPACES = Pattern.compile("[ \\t\\n\\r\\u00A0]{2,}");

    private final List<Pattern> patterns;
    private final List<String> replacements;

    private SpeechRules(List<Pattern> patterns, List<String> replacements) {
        this.patterns = patterns;
        this.replacements = replacements;
    }

    /** [[pattern, replacement], …], or null if any of it can't be read (then none of it is used). */
    static SpeechRules from(JSONArray rules) {
        if (rules == null || rules.length() == 0) return null;
        List<Pattern> p = new ArrayList<>();
        List<String> r = new ArrayList<>();
        try {
            for (int i = 0; i < rules.length(); i++) {
                JSONArray rule = rules.getJSONArray(i);
                p.add(Pattern.compile(rule.getString(0)));
                r.add(rule.getString(1));
            }
        } catch (JSONException | IllegalArgumentException e) {
            return null;
        }
        return new SpeechRules(p, r);
    }

    /** The text as read aloud; "" when no Bengali is left. */
    String apply(String text) {
        String out = Normalizer.normalize(text == null ? "" : text, Normalizer.Form.NFC);
        for (int i = 0; i < patterns.size(); i++) out = patterns.get(i).matcher(out).replaceAll(replacements.get(i));
        return bengaliOrEmpty(out.trim());
    }

    /* ─────────────── the reminders' reading ─────────────── */

    private static String savedJson;
    private static SpeechRules saved;

    /** Keeps the app's rules for the reminders' reading (only if every one of them reads here). */
    static void save(Context context, JSONArray rules) {
        if (from(rules) == null) return;
        ReminderAlarmReceiver.sound(context).edit().putString(KEY, rules.toString()).apply();
    }

    /** A reminder's text as the voice reads it, through the rules the app gave; null when nothing is left to read. */
    static String forReminder(Context context, String text) {
        String json = ReminderAlarmReceiver.sound(context).getString(KEY, null);
        if (json != null && !json.equals(savedJson)) {
            savedJson = json;
            try {
                saved = from(new JSONArray(json));
            } catch (JSONException e) {
                saved = null;
            }
        }
        String out = saved != null ? saved.apply(text) : bengaliOrEmpty(SPACES.matcher(ARABIC.matcher(text).replaceAll(" ")).replaceAll(" ").trim());
        return out.isEmpty() ? null : out;
    }

    private static String bengaliOrEmpty(String s) {
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch >= 'ঀ' && ch <= '৿') return s;
        }
        return "";
    }
}

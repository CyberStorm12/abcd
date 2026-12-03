package app.tazkirah;

import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Voice control's plain rules (VoicePlugin): what the phone's voice may say of an answer, how loud the person
 * sounds on the sheet's meter, how sure the recognizer was, and whether a language can be heard without the
 * internet. Plain Java, so tests/voice-java.test.ts can run it without Android.
 */
final class VoiceText {

    /** Arabic script: Arabic, its supplement, its extended-A block, and both presentation-form blocks (ﷺ among them). */
    private static final Pattern ARABIC = Pattern.compile(
        "[\\x{0600}-\\x{06FF}\\x{0750}-\\x{077F}\\x{08A0}-\\x{08FF}\\x{FB50}-\\x{FDFF}\\x{FE70}-\\x{FEFF}]");
    private static final Pattern SPACES = Pattern.compile("[ \\t\\x{00A0}]+");
    private static final Pattern AROUND_BREAK = Pattern.compile(" ?\\n ?");
    /** The recognizer's loudness (rmsdB) runs from about this when quiet... */
    private static final float QUIET_DB = -2f;
    /** ...to about this when loud. */
    private static final float LOUD_DB = 10f;

    private VoiceText() {}

    /**
     * The answer without any Arabic script, for the phone's voice: it never reads Arabic (recitation comes only
     * from the qaris' own recordings). The answers are written without it; this is the last guard. The spaces
     * left behind close up, so "নবী ﷺ বলেছেন" is said as "নবী বলেছেন".
     */
    static String withoutArabic(String text) {
        if (text == null) return "";
        String s = ARABIC.matcher(text).replaceAll("");
        s = SPACES.matcher(s).replaceAll(" ");
        return AROUND_BREAK.matcher(s).replaceAll("\n").trim();
    }

    /** How loud the person sounds, 0 (quiet) to 1 (loud), from the recognizer's rmsdB; to two places, for the meter. */
    static double level(float rmsdB) {
        if (Float.isNaN(rmsdB)) return 0;
        double v = (rmsdB - QUIET_DB) / (LOUD_DB - QUIET_DB);
        return Math.round(Math.max(0, Math.min(1, v)) * 100) / 100.0;
    }

    /** How sure the recognizer was of version {@code i}, 0 to 1; null when it didn't say (no scores, or a negative one). */
    static Double confidence(float[] scores, int i) {
        if (scores == null || i < 0 || i >= scores.length) return null;
        float c = scores[i];
        if (Float.isNaN(c) || c < 0) return null;
        return Math.round(Math.min(1f, c) * 1000) / 1000.0;
    }

    /**
     * Whether the phone can hear {@code tag} without the internet, from the languages its on-device recognizer
     * lists: "installed" it can now; "available" once a language pack is downloaded (or while it downloads);
     * "none" it can't. A pack for the tag's own language and country counts first, then one for its language
     * alone ("bn-IN" for "bn-BD"): a Bangladesh pack still to download is offered before an Indian one on the phone.
     */
    static String offline(String tag, List<String> installed, List<String> pending, List<String> supported) {
        Locale want = locale(tag);
        if (want == null) return "none";
        for (boolean exact : new boolean[] {true, false}) {
            if (has(installed, want, exact)) return "installed";
            if (has(pending, want, exact) || has(supported, want, exact)) return "available";
        }
        return "none";
    }

    /** Whether the list has {@code want}'s language, and (when {@code exact}) its country too. */
    private static boolean has(List<String> list, Locale want, boolean exact) {
        if (list == null) return false;
        for (String tag : list) {
            Locale l = locale(tag);
            if (l == null || !l.getLanguage().equals(want.getLanguage())) continue;
            if (!exact || l.getCountry().equals(want.getCountry())) return true;
        }
        return false;
    }

    /** A language tag as a locale ("bn-BD", also written "bn_BD"); null when it names no language. */
    private static Locale locale(String tag) {
        if (tag == null) return null;
        Locale l = Locale.forLanguageTag(tag.trim().replace('_', '-'));
        return l.getLanguage().isEmpty() ? null : l;
    }
}

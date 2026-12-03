package app.tazkirah;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;

/**
 * For tests/voice-java.test.ts: runs voice control's plain rules (VoiceText) on cases from stdin, one a line, tab-
 * separated, and prints one line for each:
 *   arabic                              → the BMP characters withoutArabic takes out, as "first-last" ranges in hex
 *   strip <base64>                      → withoutArabic of the text, in base64
 *   level <float>                       → level, or "NaN" read as such
 *   confidence <floats|none> <i>        → confidence of version i ("null" when not told); floats comma-separated
 *   offline <tag> <installed> <pending> <supported>  → installed|available|none; each list comma-separated
 */
public final class VoiceParity {
    public static void main(String[] args) throws Exception {
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        StringBuilder out = new StringBuilder();
        for (String line; (line = in.readLine()) != null; ) {
            if (line.isEmpty()) continue;
            String[] f = line.split("\t", -1);
            switch (f[0]) {
                case "arabic":
                    out.append(arabic());
                    break;
                case "strip":
                    String text = new String(Base64.getDecoder().decode(f[1]), StandardCharsets.UTF_8);
                    out.append(Base64.getEncoder().encodeToString(VoiceText.withoutArabic(text).getBytes(StandardCharsets.UTF_8)));
                    break;
                case "level":
                    out.append(VoiceText.level(Float.parseFloat(f[1])));
                    break;
                case "confidence":
                    out.append(VoiceText.confidence(floats(f[1]), Integer.parseInt(f[2])));
                    break;
                case "offline":
                    out.append(VoiceText.offline(f[1], list(f[2]), list(f[3]), list(f[4])));
                    break;
                default:
                    throw new IllegalArgumentException(f[0]);
            }
            out.append('\n');
        }
        System.out.print(out);
    }

    /** The BMP characters taken out between two letters ("a" + c + "b" says "ab"), surrogates aside. */
    private static String arabic() {
        StringBuilder ranges = new StringBuilder();
        int start = -1;
        for (int c = 0; c <= 0x10000; c++) {
            boolean out = c < 0x10000 && !Character.isSurrogate((char) c)
                && "ab".equals(VoiceText.withoutArabic("a" + (char) c + "b"));
            if (out && start < 0) start = c;
            if (!out && start >= 0) {
                if (ranges.length() > 0) ranges.append(' ');
                ranges.append(String.format("%04X-%04X", start, c - 1));
                start = -1;
            }
        }
        return ranges.toString();
    }

    private static float[] floats(String csv) {
        if ("none".equals(csv)) return null;
        if (csv.isEmpty()) return new float[0];
        String[] parts = csv.split(",");
        float[] out = new float[parts.length];
        for (int i = 0; i < parts.length; i++) out[i] = Float.parseFloat(parts[i]);
        return out;
    }

    private static List<String> list(String csv) {
        List<String> out = new ArrayList<>();
        if (!csv.isEmpty()) for (String s : csv.split(",")) out.add(s);
        return out;
    }
}

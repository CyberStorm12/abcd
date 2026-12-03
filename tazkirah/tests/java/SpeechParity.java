import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.regex.Pattern;

/**
 * For tests/speech-java.test.ts: the speech rules (src/lib/speech.ts SPEECH_RULES) through Java's regular
 * expressions, exactly as the phone's SpeechRules.apply runs them: NFC, each rule in order, trimmed, "" when no
 * Bengali is left. In (stdin, base64 lines): the number of rules, each rule's pattern and replacement, then the
 * texts. Out: each text's result, base64, one a line.
 */
public final class SpeechParity {
    public static void main(String[] args) throws Exception {
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        Base64.Decoder dec = Base64.getDecoder();
        Base64.Encoder enc = Base64.getEncoder();
        int n = Integer.parseInt(in.readLine().trim());
        List<Pattern> patterns = new ArrayList<>();
        List<String> replacements = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            patterns.add(Pattern.compile(new String(dec.decode(in.readLine().trim()), StandardCharsets.UTF_8)));
            replacements.add(new String(dec.decode(in.readLine().trim()), StandardCharsets.UTF_8));
        }
        StringBuilder out = new StringBuilder();
        for (String line; (line = in.readLine()) != null; ) {
            if (line.isEmpty()) continue;
            String s = Normalizer.normalize(new String(dec.decode(line.trim()), StandardCharsets.UTF_8), Normalizer.Form.NFC);
            for (int i = 0; i < n; i++) s = patterns.get(i).matcher(s).replaceAll(replacements.get(i));
            s = s.trim();
            boolean bengali = false;
            for (int i = 0; i < s.length() && !bengali; i++) bengali = s.charAt(i) >= 'ঀ' && s.charAt(i) <= '৿';
            out.append(enc.encodeToString((bengali ? s : "").getBytes(StandardCharsets.UTF_8))).append('\n');
        }
        System.out.print(out);
    }
}

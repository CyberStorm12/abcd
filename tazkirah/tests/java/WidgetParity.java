package app.tazkirah;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Base64;

/**
 * For tests/widget.test.ts: the widget's face (WidgetFace.at, what the phone draws) at given moments. In (stdin):
 * the handed text in base64 on the first line, then one moment (epoch ms) a line. Out: each face as
 * ready, name, time, wait, note, the dates joined by " | " and the spoken line, split by tabs, in base64, one a line.
 */
public final class WidgetParity {
    public static void main(String[] args) throws Exception {
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        String text = new String(Base64.getDecoder().decode(in.readLine().trim()), StandardCharsets.UTF_8);
        Base64.Encoder enc = Base64.getEncoder();
        StringBuilder out = new StringBuilder();
        for (String line; (line = in.readLine()) != null; ) {
            if (line.trim().isEmpty()) continue;
            WidgetFace f = WidgetFace.at(text, Long.parseLong(line.trim()));
            String row = (f.ready ? "1" : "0") + "\t" + f.name + "\t" + f.time + "\t" + f.wait + "\t" + f.note + "\t"
                + String.join(" | ", f.dates) + "\t" + f.spoken;
            out.append(enc.encodeToString(row.getBytes(StandardCharsets.UTF_8))).append('\n');
        }
        System.out.print(out);
    }
}

package app.tazkirah;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;

/**
 * For tests/listen-walk-java.test.ts: runs the phone's ListenWalk on scenarios from stdin and prints where it
 * goes. Line 1: the ayahs per surah. Then one scenario a line: "surah from to ayah repeat after meaning ops",
 * ops a string of "n" (next), "+" (পরেরটি) and "-" (আগেরটি). Out: one line a scenario, each step
 * "surah:ayah:rep:r|m" or "end", space-separated.
 */
public final class WalkParity {
    public static void main(String[] args) throws Exception {
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        String[] c = in.readLine().trim().split(" ");
        int[] counts = new int[c.length];
        for (int i = 0; i < c.length; i++) counts[i] = Integer.parseInt(c[i]);
        StringBuilder out = new StringBuilder();
        for (String line; (line = in.readLine()) != null; ) {
            if (line.isEmpty()) continue;
            String[] f = line.split(" ");
            ListenWalk w = new ListenWalk(counts);
            w.surah = Integer.parseInt(f[0]);
            w.from = Integer.parseInt(f[1]);
            w.to = Integer.parseInt(f[2]);
            w.ayah = Integer.parseInt(f[3]);
            w.repeat = Integer.parseInt(f[4]);
            w.after = f[5];
            w.meaning = "1".equals(f[6]);
            StringBuilder steps = new StringBuilder();
            for (char op : (f.length > 7 ? f[7] : "").toCharArray()) {
                boolean on = op == 'n' ? w.next() : w.skip(op == '+' ? 1 : -1);
                if (steps.length() > 0) steps.append(' ');
                if (!on) {
                    steps.append("end");
                    break;
                }
                steps.append(w.surah).append(':').append(w.ayah).append(':').append(w.rep).append(':').append(w.meaningPart ? 'm' : 'r');
            }
            out.append(steps).append('\n');
        }
        System.out.print(out);
    }
}

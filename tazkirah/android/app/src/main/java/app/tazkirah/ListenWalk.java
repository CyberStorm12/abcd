package app.tazkirah;

/**
 * The order the reader's listening plays in, with nothing of Android in it, so the app's tests can run it beside
 * src/lib/listen-plan.ts (nextStep, skipStep), which it follows step for step (tests/listen-walk-java.test.ts):
 * a surah from one ayah to another, each ayah recited `repeat` times, its meaning read after it when `meaning`,
 * and at the end stop, start the selection again ("again"), or go on to the next surah ("next"). ListenQueue
 * is this with what the phone needs to play it.
 */
class ListenWalk {

    /** Ayahs per surah. */
    final int[] counts;

    // the selection
    int surah;
    int from;
    int to;
    // where it is: the ayah, its recitation's time (1…repeat), or its meaning
    int ayah;
    int rep = 1;
    boolean meaningPart;
    // how it goes on (changed while it plays)
    int repeat = 1;
    String after = "stop";
    boolean meaning;

    ListenWalk(int[] counts) {
        this.counts = counts;
    }

    /** The step after this one (listen-plan.ts nextStep); false: it's over. */
    boolean next() {
        if (!meaningPart && rep < repeat) {
            rep++;
            return true;
        }
        if (!meaningPart && meaning) {
            meaningPart = true;
            return true;
        }
        return advance();
    }

    /** "পরেরটি" (1) or "আগেরটি" (−1): the next or the previous ayah from its start (listen-plan.ts skipStep); false: it's over. */
    boolean skip(int dir) {
        if (dir > 0) return advance();
        ayah = Math.max(1, ayah - 1);
        if (ayah < from) from = ayah;
        rep = 1;
        meaningPart = false;
        return true;
    }

    private boolean advance() {
        rep = 1;
        meaningPart = false;
        if (ayah < to) {
            ayah++;
            return true;
        }
        if ("again".equals(after)) {
            ayah = from;
            return true;
        }
        if ("next".equals(after) && to == counts[surah - 1] && surah < counts.length) {
            surah++;
            from = 1;
            to = counts[surah - 1];
            ayah = 1;
            return true;
        }
        return false;
    }
}

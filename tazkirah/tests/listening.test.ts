/**
 * Listening: the order of play (listen-plan.ts, which the phone's RecitationService/ListenQueue follows too),
 * the reciters (recitation.ts), the reader's live store (quran-reader.tsx: a row re-renders only for its own
 * part), "শুনুন"'s sentences (speak.ts), and the full-screen reminder's text size handed to the phone.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_LISTEN, firstStep, listenPrefs, nativePlan, nextStep, selectionFrom, skipStep, type ListenPrefs, type Selection, type Step } from "@/lib/listen-plan";
import { fillServer, RECITER_IDS, RECITERS, recitationOf, recitationUrls, reciterOf } from "@/lib/recitation";
import { SPEECH_RULES } from "@/lib/speech";
import { pickVoice, sentences } from "@/lib/speak";
import { liveStore, rowState } from "@/components/quran-reader";
import { textScaleOf } from "@/lib/phone-care";
import { AYAH_COUNTS } from "@/content/surah-names";

const prefs = (p: Partial<ListenPrefs> = {}): ListenPrefs => ({ ...DEFAULT_LISTEN, ...p });

/** Every step from the start until it ends (or `max` steps), as "surah:ayah·rep" or "surah:ayah·m". */
function walk(sel: Selection, start: number, p: ListenPrefs, max = 40): string[] {
  const out: string[] = [];
  let step: Step | null = firstStep(sel, start);
  let s = sel;
  while (step && out.length < max) {
    out.push(`${step.surah}:${step.ayah}${step.part === "meaning" ? "·m" : `·${step.rep}`}`);
    const next = nextStep(step, s, p);
    step = next?.step ?? null;
    if (next) s = next.sel;
  }
  return out;
}

test("saved listening choices are read with defaults, never as anything unknown", () => {
  assert.deepEqual(listenPrefs(undefined), DEFAULT_LISTEN);
  assert.deepEqual(listenPrefs({ repeat: 3, after: "next", meaning: true, rate: 0.8 }), { repeat: 3, after: "next", meaning: true, rate: 0.8 });
  assert.deepEqual(listenPrefs({ repeat: 4, after: "loop", meaning: "yes", rate: 0.5 }), DEFAULT_LISTEN);
  assert.deepEqual(listenPrefs("x"), DEFAULT_LISTEN);
});

test("each ayah as many times as chosen, its meaning after the last time, then the next ayah", () => {
  const sel = selectionFrom(112, 1); // al-Ikhlas, 4 ayahs
  assert.deepEqual(sel, { surah: 112, from: 1, to: 4 });
  assert.deepEqual(walk(sel, 3, prefs()), ["112:3·1", "112:4·1"]);
  assert.deepEqual(walk(sel, 3, prefs({ repeat: 3 })), ["112:3·1", "112:3·2", "112:3·3", "112:4·1", "112:4·2", "112:4·3"]);
  assert.deepEqual(walk(sel, 3, prefs({ repeat: 3, meaning: true })), ["112:3·1", "112:3·2", "112:3·3", "112:3·m", "112:4·1", "112:4·2", "112:4·3", "112:4·m"]);
});

test("at the surah's end: stop, start the selection again, or go on to the next surah (and stop after the last)", () => {
  const sel = selectionFrom(112, 3);
  assert.deepEqual(walk(sel, 3, prefs({ after: "again" }), 6), ["112:3·1", "112:4·1", "112:3·1", "112:4·1", "112:3·1", "112:4·1"]);
  assert.deepEqual(walk(sel, 3, prefs({ after: "next" }), 8), ["112:3·1", "112:4·1", "113:1·1", "113:2·1", "113:3·1", "113:4·1", "113:5·1", "114:1·1"]);
  // the last surah's end: over
  assert.deepEqual(walk(selectionFrom(114, 5), 5, prefs({ after: "next" })), ["114:5·1", "114:6·1"]);
  // a selection that doesn't end with its surah never goes on
  assert.equal(nextStep(firstStep({ surah: 112, from: 1, to: 2 }, 2), { surah: 112, from: 1, to: 2 }, prefs({ after: "next" })), null);
  // going on, the selection becomes the whole next surah
  const on = nextStep(firstStep(sel, 4), sel, prefs({ after: "next" }));
  assert.deepEqual(on?.sel, { surah: 113, from: 1, to: AYAH_COUNTS[112] });
});

test("পরেরটি and আগেরটি start an ayah from its first time, within the surah", () => {
  const sel = selectionFrom(2, 10);
  const mid: Step = { surah: 2, ayah: 10, rep: 2, part: "recite" };
  assert.deepEqual(skipStep(mid, sel, 1, prefs({ repeat: 3 }))?.step, { surah: 2, ayah: 11, rep: 1, part: "recite" });
  const back = skipStep(mid, sel, -1, prefs());
  assert.deepEqual(back?.step, { surah: 2, ayah: 9, rep: 1, part: "recite" });
  assert.equal(back?.sel.from, 9); // the selection grows back to it
  assert.equal(skipStep({ surah: 2, ayah: 1, rep: 1, part: "recite" }, selectionFrom(2, 1), -1, prefs())?.step.ayah, 1);
  assert.equal(skipStep({ surah: 2, ayah: 286, rep: 1, part: "meaning" }, selectionFrom(2, 1), 1, prefs()), null);
});

test("the plan the app hands the phone: the reciter's servers as templates, the counts, the speech rules", () => {
  const plan = nativePlan({ token: 7, reciter: "husary_muallim", surah: 2, start: 300, prefs: prefs({ repeat: 5, meaning: true, rate: 0.8 }), translation: "taisirul" });
  assert.equal(plan.start, 286); // clamped into the surah
  assert.equal(plan.from, 286);
  assert.equal(plan.to, 286);
  assert.deepEqual(plan.servers, RECITERS.husary_muallim.servers);
  assert.equal(plan.counts.length, 114);
  assert.equal(plan.names.length, 114);
  assert.equal(plan.rules, SPEECH_RULES);
  assert.equal(plan.translation, "taisirul");
  assert.equal(plan.by, "মাহমুদ খলিল আল-হুসারি");
  assert.ok(JSON.parse(JSON.stringify(plan)).rules.length > 10, "the rules survive the trip as JSON");
});

test("reciters: Alafasy by default and for reminders; the teaching recitations from their checked servers", () => {
  assert.equal(reciterOf(undefined), "alafasy");
  assert.equal(reciterOf("minshawi_teacher"), "minshawi_teacher");
  assert.equal(reciterOf("__proto__"), "alafasy");
  assert.deepEqual(RECITER_IDS, ["alafasy", "husary_muallim", "minshawi_teacher"]);
  assert.deepEqual(recitationUrls(2, 255), [
    "https://everyayah.com/data/Alafasy_128kbps/002255.mp3",
    "https://cdn.islamic.network/quran/audio/128/ar.alafasy/262.mp3",
    "https://verses.quran.com/Alafasy/mp3/002255.mp3",
    "https://mirrors.quranicaudio.com/everyayah/Alafasy_128kbps/002255.mp3",
  ]);
  assert.deepEqual(recitationUrls(1, 1, "husary_muallim"), [
    "https://everyayah.com/data/Husary_Muallim_128kbps/001001.mp3",
    "https://mirrors.quranicaudio.com/everyayah/Husary_Muallim_128kbps/001001.mp3",
  ]);
  assert.deepEqual(recitationUrls(114, 6, "minshawi_teacher"), ["https://everyayah.com/data/Minshawy_Teacher_128kbps/114006.mp3"]);
  assert.equal(fillServer("https://x/{n}.mp3", 114, 6), "https://x/6236.mp3");
  // a reminder recites Alafasy whatever the reader plays
  assert.match(recitationOf("q:74:42-43")[0][0], /Alafasy/);
  for (const id of RECITER_IDS) for (const t of RECITERS[id].servers) assert.match(t, /^https:\/\/[^{}]+(\{sa\}|\{n\})\.mp3$/, t);
});

test("the reader's live store: a row reads only its own part, so a change re-renders only the rows it concerns", () => {
  const live = liveStore();
  let calls = 0;
  const off = live.subscribe(() => calls++);
  live.set({ surah: 2, ayah: 5, loading: true });
  assert.equal(calls, 1);
  live.set({ surah: 2, ayah: 5 }); // nothing changed: nobody hears
  assert.equal(calls, 1);
  assert.equal(rowState(live.get(), 2, 5), 2);
  assert.equal(rowState(live.get(), 2, 6), 0);
  assert.equal(rowState(live.get(), 3, 5), 0); // the same ayah of another surah
  live.set({ loading: false, paused: true });
  assert.equal(rowState(live.get(), 2, 5), 3);
  live.set({ paused: false });
  assert.equal(rowState(live.get(), 2, 5), 1);
  // a bookmark elsewhere leaves this row's picks equal (useSyncExternalStore then skips its render)
  const before = [rowState(live.get(), 2, 7), live.get().marks.has("q:2:7")];
  live.set({ marks: new Set(["q:2:9"]) });
  assert.deepEqual([rowState(live.get(), 2, 7), live.get().marks.has("q:2:7")], before);
  off();
  live.set({ ayah: null });
  assert.equal(calls, 4);
});

test("শুনুন reads sentence by sentence, as the phone's voice splits them", () => {
  assert.deepEqual(sentences("তিনি বললেন। তারা শুনল? হ্যাঁ!’ শেষ"), ["তিনি বললেন।", "তারা শুনল?", "হ্যাঁ!’", "শেষ"]);
  assert.deepEqual(sentences("এক।\nদুই"), ["এক।", "দুই"]);
  const long = sentences(`${"শব্দ ".repeat(200)}।`);
  assert.ok(long.length > 1 && long.every((s) => s.length <= 300));
  assert.equal(long.join(" ").replace(/\s+/g, " "), `${"শব্দ ".repeat(200)}।`.replace(/\s+/g, " ").trim());
  // the browser's best Bengali voice: Bangladesh, then one on the device
  assert.equal(pickVoice([{ lang: "bn-IN" }, { lang: "bn-BD", localService: false }, { lang: "bn-BD", localService: true }]), 2);
  assert.equal(pickVoice([]), -1);
});

test("the full-screen reminder's text size goes to the phone within what the app offers", () => {
  assert.equal(textScaleOf(1.3), 1.3);
  assert.equal(textScaleOf(3), 1.6);
  assert.equal(textScaleOf(0.5), 0.9);
  assert.equal(textScaleOf(Number.NaN), 1);
  assert.equal(textScaleOf("1.2"), 1);
});

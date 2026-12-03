/**
 * The dua pages' data (src/content/generated/duas.json) against its lists (src/content/duas/*.ts) and the
 * corpus: every piece verbatim, every hadith sound, every time and count in the hadith's own words.
 * Needs data/corpus.db.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildDuas, DUA_LISTS, QURAN_AYAHS_MAX, QURAN_AYAHS_MIN, TRANSLIT, type DuaLists } from "../scripts/data/duas-check";
import type { Duas, DuaQuran } from "@/content/duas-types";
import type { HadithDuaSource } from "@/content/duas/sources";
import { resolveRef } from "@/server/corpus";
import { adhkarTimeOfDay, BUZZ_LONG, BUZZ_SHORT, BUZZ_STEP, claimLabel, counterBuzz, counterGoal, stepLine, timesLabel } from "@/lib/duas";

const built = buildDuas();
const strip = (d: Duas) => ({ ...d, generatedAt: "" });

test("every dua, adhkar card and Quranic supplication verifies against the corpus", () => {
  assert.deepEqual(built.errors, []);
});

test("the generated duas.json is the lists as they now are (run: npx tsx scripts/data/duas.ts)", () => {
  const file: Duas = JSON.parse(readFileSync("src/content/generated/duas.json", "utf8"));
  assert.deepEqual(strip(file), strip(JSON.parse(JSON.stringify(built.duas))));
});

test("the Quranic supplications: 40–60 whole ayahs, each in the bundled Quran, none twice", () => {
  assert.ok(built.quranAyahs >= QURAN_AYAHS_MIN && built.quranAyahs <= QURAN_AYAHS_MAX, `${built.quranAyahs} ayahs`);
  assert.equal(built.duas.quran.length, DUA_LISTS.quran.length);
  const seen = new Set<string>();
  let n = 0;
  for (const q of built.duas.quran) {
    const p = q.passages[0];
    const r = resolveRef(p.ref);
    assert.ok(r && r.kind === "quran", p.ref);
    assert.deepEqual(p.ayahs.map((a) => a.ar), r.ayahs.map((a) => a.ar.normalize("NFC")));
    for (const a of p.ayahs) {
      assert.ok(!seen.has(`${p.surah}:${a.n}`), `${p.surah}:${a.n} twice`);
      seen.add(`${p.surah}:${a.n}`);
      assert.ok(a.zakaria && a.taisirul && a.muhiuddin, `${p.surah}:${a.n} has every translation`);
    }
    n += p.ayahs.length;
  }
  assert.equal(n, built.quranAyahs);
  for (const q of DUA_LISTS.quran) assert.ok(q.why.trim().length > 10, `${q.ref} gives its reason`);
});

test("সকাল-সন্ধ্যার আমল: its sections in order, Ayat al-Kursi placed at bedtime only", () => {
  assert.deepEqual(
    built.duas.adhkar.map((s) => s.title),
    ["হিফাজতের দোয়া", "তিন কুল", "আয়াতুল কুরসি", "বাকারার শেষ দুই আয়াত", "সকাল-সন্ধ্যার দোয়া", "ঘুমের আগের আমল"],
  );
  const kursi = built.duas.adhkar.find((s) => s.id === "kursi")!.items[0] as DuaQuran;
  assert.equal(kursi.passages[0].ref, "q:2:255");
  assert.deepEqual(kursi.sources.map((s) => s.times), [["bedtime"]]);
  const qul = built.duas.adhkar.find((s) => s.id === "qul")!.items[0] as DuaQuran;
  assert.deepEqual(qul.passages.map((p) => p.surah), [112, 113, 114]);
  assert.equal(qul.count, 3);
  // every Quran card is placed by a hadith, and every hadith card names its times
  for (const s of built.duas.adhkar) {
    for (const it of s.items) {
      if (it.kind === "quran") assert.ok(it.sources.length > 0, it.id);
      else assert.ok(it.times.length > 0 && it.label, it.id);
    }
  }
});

test("no card shows a count its hadith doesn't give", () => {
  const sources = [...DUA_LISTS.occasions, ...DUA_LISTS.adhkar].flatMap((g) => g.items);
  for (const s of built.duas.occasions.flatMap((g) => g.items)) {
    const src = sources.find((x) => x.id === s.id) as HadithDuaSource;
    assert.equal(s.count, src.count ?? null, s.id);
  }
  // Abu Dawud 5045: the grader accepts it without its "three times", so no count is shown
  const qini = built.duas.occasions.flatMap((g) => g.items).find((x) => x.ref === "abudawud:5045")!;
  assert.equal(qini.count, null);
});

/** One occasion item of the real list, changed. */
function withItem(change: Partial<HadithDuaSource>): DuaLists {
  const base = DUA_LISTS.occasions[0].items[0];
  return { occasions: [{ id: "t", title: "পরীক্ষা", items: [{ ...base, id: "t1", ...change }] }], adhkar: [], quran: DUA_LISTS.quran };
}
const errorsOf = (lists: DuaLists) => buildDuas(lists).errors.join("\n");

test("a substring that is not verbatim fails", () => {
  assert.match(errorsOf(withItem({ ar: "اللَّهُمَّ أَنْتَ السَّلاَمُ وَمِنْكَ" + "ُ" })), /not in the record's Arabic/);
  assert.match(errorsOf(withItem({ bn: "হে আল্লাহ! তুমিই শান্তিময় এবং তোমার কাছ থেকে শান্তি আসে।" })), /not in the record's Bengali/);
  assert.match(errorsOf(withItem({ note: "তিনবার ইস্তিগফার করতেন" })), /note .* not in the record's Bengali/);
});

test("a missing record, a weak one, and Arabic sounded out in Bengali letters fail", () => {
  assert.match(errorsOf(withItem({ ref: "muslim:99999" })), /not found in corpus/);
  assert.match(errorsOf(withItem({ ref: "abudawud:3" })), /graded "daif"/);
  assert.match(errorsOf(withItem({ bn: "আল্ল-হুম্মা আনতাস্ সালা-মু" })), /sounds out Arabic/);
});

test("a count, a time or an occasion the hadith's words don't give fails", () => {
  // muslim:591: "three times" is about the istighfar; the Bengali piece given here has no count
  assert.match(errorsOf(withItem({ count: 3, whenBn: "হে আল্লাহ! তুমিই শান্তিময়" })), /count 3 is not in the record's Bengali/);
  assert.match(errorsOf(withItem({ count: 7, whenBn: "সালাত শেষ করে তিনবার ইসতিগফার করতেন" })), /count 7 is not in the record's Arabic/);
  assert.match(errorsOf(withItem({ on: "rain" })), /does not name the occasion "rain"/);
  const lists: DuaLists = {
    occasions: [],
    adhkar: [{ id: "t", title: "পরীক্ষা", items: [{ id: "t2", ref: "bukhari:6312", times: ["morning"], whenAr: "إِذَا أَوَى إِلَى فِرَاشِهِ قَالَ", whenBn: "যখন বিছানায় আশ্রয় গ্রহণ করতে যেতেন", ar: "بِاسْمِكَ أَمُوتُ وَأَحْيَا", bn: "আপনারই নাম নিয়ে মরি আর আপনার নাম নিয়েই বাঁচি" }] }],
    quran: DUA_LISTS.quran,
  };
  assert.match(errorsOf(lists), /does not name "morning"/);
  // a dhikr's steps: each count in the hadith's words (Bukhari 3705, with Bengali pieces that sound nothing out)
  const sleep: HadithDuaSource = {
    id: "t3",
    ref: "bukhari:3705",
    label: "পরীক্ষা",
    on: "sleep",
    instruction: true,
    whenAr: "إِذَا أَخَذْتُمَا مَضَاجِعَكُمَا",
    whenBn: "তোমরা যখন ঘুমানোর উদ্দেশে বিছানায় যাবে তখন চৌত্রিশ বার",
    ar: "تُكَبِّرَا أَرْبَعًا وَثَلاَثِينَ، وَتُسَبِّحَا ثَلاَثًا وَثَلاَثِينَ، وَتَحْمَدَا ثَلاَثَةً وَثَلاَثِينَ",
    bn: ["তেত্রিশবার", "এটা খাদিম অপেক্ষা অনেক উত্তম।"],
  };
  const stepped = (steps: number[], change: Partial<HadithDuaSource> = {}): DuaLists => ({
    occasions: [{ id: "t", title: "পরীক্ষা", items: [{ ...sleep, steps, ...change }] }],
    adhkar: [],
    quran: DUA_LISTS.quran,
  });
  assert.equal(errorsOf(stepped([34, 33, 33])), "");
  assert.match(errorsOf(stepped([34, 33, 10])), /step 10 is not in the record's Arabic/);
  // its Bengali as the corpus gives it writes the dhikr's words in Bengali letters: the card is held back
  const asGiven = "তখন চৌত্রিশ বার ‘‘আল্লাহ্ আকবার’’ তেত্রিশবার ‘‘সুবহানাল্লাহ’’ তেত্রিশবার ‘‘আল হামদুলিল্লাহ’’ পড়ে নিবে।";
  assert.match(errorsOf(stepped([34, 33, 33], { bn: asGiven })), /sounds out Arabic in Bengali letters \("আকবার"\)/);
});

test("the tasbih after salah is counted 33 + 33 + 33 + 1, the last one completing the hundred as Muslim 597 says", () => {
  const card = built.duas.occasions.flatMap((g) => g.items).find((x) => x.id === "tasbih-salah")!;
  assert.equal(card.ref, "muslim:597a");
  assert.deepEqual(card.steps, [33, 33, 33, 1]);
  assert.equal(card.target, null);
  assert.equal(counterGoal(null, card.steps), 100);
  assert.deepEqual([33, 66, 99, 100].map((n) => counterBuzz(n, null, card.steps)), [BUZZ_STEP, BUZZ_STEP, BUZZ_STEP, BUZZ_LONG]);
  assert.equal(counterBuzz(50, null, card.steps), 0);
  assert.deepEqual(stepLine(34, card.steps), { text: "প্রথমটি শেষ · এবার ৩৩-এর ১", ended: false });
  assert.deepEqual(stepLine(99, card.steps), { text: "তৃতীয়টি শেষ", ended: true });
  assert.deepEqual(stepLine(100, card.steps), { text: "সব শেষ", ended: true });
  // a last one is allowed only where the record's own words complete a hundred, in its Arabic and its Bengali
  const source = DUA_LISTS.occasions.flatMap((g) => g.items).find((x) => x.id === "tasbih-salah")!;
  const only = (change: Partial<HadithDuaSource>): DuaLists => ({ occasions: [{ id: "t", title: "পরীক্ষা", items: [{ ...source, id: "t4", ...change }] }], adhkar: [], quran: DUA_LISTS.quran });
  assert.equal(errorsOf(only({})), "");
  assert.match(errorsOf(only({ whenAr: "مَنْ سَبَّحَ اللَّهَ فِي دُبُرِ كُلِّ صَلاَةٍ ثَلاَثًا وَثَلاَثِينَ" })), /step 1 — no words known/);
  assert.match(errorsOf(only({ whenBn: "যে ব্যক্তি প্রত্যেক ওয়াক্ত সালাতের শেষে তেত্রিশবার আল্লাহর তাসবীহ বা পবিত্রতা বর্ণনা করবে" })), /step 1 — no words known/);
  assert.match(errorsOf(only({ steps: [33, 33, 34, 1] })), /step 34 is not in the record's Arabic/);
  assert.match(errorsOf(only({ steps: [33, 33, 1] })), /step 1 — no words known/);
});

test("a dhikr's words written in Bengali letters are caught, the meaning is not", () => {
  for (const said of ["‘‘আল্লাহ্ আকবার’’", "‘‘সুবহানাল্লাহ’’", "‘আল্হামদু লিল্লাহ’", "‘‘আল হামদুলিল্লাহ’’", "লা ইলাহা ইল্লাল্লাহ", "আস্তাগফিরুল্লাহ", "লা হাওলা ওয়ালা কুওয়াতা ইল্লা বিল্লাহ"]) {
    assert.ok(TRANSLIT.test(said), said);
  }
  for (const meaning of ["আল্লাহ মহান", "আল্লাহ পবিত্র", "সকল প্রশংসা আল্লাহর", "আল্লাহ ছাড়া কোনো ইলাহ নেই", "আমি আল্লাহর কাছে ক্ষমা চাই"]) {
    assert.ok(!TRANSLIT.test(meaning), meaning);
  }
  // nothing listed now carries one
  for (const it of built.duas.occasions.flatMap((g) => g.items)) for (const t of [...it.bn, it.note ?? ""]) assert.ok(!TRANSLIT.test(t), it.id);
  assert.ok(!DUA_LISTS.occasions.flatMap((g) => g.items).some((x) => x.ref === "bukhari:3705"), "held for the alim's review (README)");
  assert.ok(!DUA_LISTS.adhkar.flatMap((g) => g.items).some((x) => "ref" in x && x.ref === "bukhari:3705"));
});

test("the three meanings with the source's typing slips show them corrected (errata.ts)", () => {
  const meaning = (id: string) => built.duas.occasions.flatMap((g) => g.items).find((x) => x.id === id)!.bn.join(" ");
  assert.match(meaning("adhan"), /^হে আল্লাহ্! এ পরিপূর্ণ আহবান/);
  assert.match(meaning("masjid-leave"), /অনুগ্রহপ্রার্থী$/);
  assert.match(meaning("travel-start"), /সন্তুষ্টি বিধানকারী কাজের/);
  const all = JSON.stringify(built.duas);
  for (const slip of ["আল্লাহ্-এ পরিপূর্ণ", "অনুগ্রহপ্রার্থ)", "অনুগ্রহপ্রার্থ\"", "বিধানকার কাজের"]) assert.ok(!all.includes(slip), slip);
});

test("a Quranic supplication list outside 40–60 ayahs, or with a repeated ayah, fails", () => {
  assert.match(errorsOf({ occasions: [], adhkar: [], quran: DUA_LISTS.quran.slice(0, 5) }), /ayahs in all/);
  assert.match(errorsOf({ occasions: [], adhkar: [], quran: [...DUA_LISTS.quran, { ref: "2:201", why: "listed again on purpose" }] }), /listed again/);
  assert.match(errorsOf({ occasions: [], adhkar: [], quran: [...DUA_LISTS.quran.slice(1), { ref: "2:255", why: "not a supplication" }] }), /no supplication/);
});

test("labels of times and counts", () => {
  assert.equal(timesLabel(["evening", "morning"]), "সকালে ও সন্ধ্যায়");
  assert.equal(timesLabel(["bedtime", "morning", "evening"]), "সকালে, সন্ধ্যায় ও ঘুমানোর আগে");
  assert.equal(timesLabel(["night"]), "রাতে");
  assert.equal(claimLabel(["morning", "evening"], 3), "সকালে ও সন্ধ্যায় · ৩ বার");
  assert.equal(claimLabel(["bedtime"], undefined), "ঘুমানোর আগে");
});

test("the home's link to the morning and evening amal follows the place's clock", () => {
  const at = (iso: string) => new Date(iso);
  // Dhaka is UTC+6
  assert.equal(adhkarTimeOfDay(at("2026-03-01T23:30:00Z"), "Asia/Dhaka"), "morning"); // 05:30
  assert.equal(adhkarTimeOfDay(at("2026-03-02T04:59:00Z"), "Asia/Dhaka"), "morning"); // 10:59
  assert.equal(adhkarTimeOfDay(at("2026-03-02T05:00:00Z"), "Asia/Dhaka"), null); // 11:00
  assert.equal(adhkarTimeOfDay(at("2026-03-02T11:00:00Z"), "Asia/Dhaka"), "evening"); // 17:00
  assert.equal(adhkarTimeOfDay(at("2026-03-02T15:00:00Z"), "Asia/Dhaka"), null); // 21:00
  assert.equal(adhkarTimeOfDay(at("2026-03-01T21:59:00Z"), "Asia/Dhaka"), null); // 03:59
  // the same moment elsewhere is another time of day
  assert.equal(adhkarTimeOfDay(at("2026-03-02T11:00:00Z"), "Europe/London"), null); // 11:00
  assert.equal(adhkarTimeOfDay(at("2026-07-01T06:30:00Z"), "Europe/London"), "morning"); // 07:30 BST
});

test("the counter buzzes short at each 33 and long at the card's own count", () => {
  assert.equal(counterBuzz(1, 3), 0);
  assert.equal(counterBuzz(3, 3), BUZZ_LONG);
  assert.equal(counterBuzz(33, null), BUZZ_SHORT);
  assert.equal(counterBuzz(66, 100), BUZZ_SHORT);
  assert.equal(counterBuzz(99, 100), BUZZ_SHORT);
  assert.equal(counterBuzz(100, 100), BUZZ_LONG);
  assert.equal(counterBuzz(101, 100), 0);
  assert.equal(counterBuzz(132, 100), BUZZ_SHORT);
  assert.equal(counterBuzz(0, 3), 0);
  assert.equal(counterGoal(3), 3);
  assert.equal(counterGoal(null), null);
});

test("a dhikr counted in steps (34, 33, 33) buzzes at the end of each, never at 33", () => {
  const steps = [34, 33, 33];
  assert.equal(counterBuzz(33, null, steps), 0);
  assert.equal(counterBuzz(34, null, steps), BUZZ_STEP);
  assert.equal(counterBuzz(66, null, steps), 0);
  assert.equal(counterBuzz(67, null, steps), BUZZ_STEP);
  assert.equal(counterBuzz(99, null, steps), 0);
  assert.equal(counterBuzz(100, null, steps), BUZZ_LONG);
  assert.equal(counterBuzz(133, null, steps), 0);
  assert.equal(counterGoal(null, steps), 100);
  // a step's end is felt more than the 33's beat, the whole count most
  assert.ok(BUZZ_SHORT < BUZZ_STEP && BUZZ_STEP >= 150 && BUZZ_STEP < BUZZ_LONG);
});

test("a dhikr counted in steps shows which step and how far into it, and says when one ends", () => {
  const steps = [34, 33, 33];
  assert.equal(stepLine(0, steps), null);
  assert.deepEqual(stepLine(17, steps), { text: "৩৪-এর ১৭", ended: false });
  assert.deepEqual(stepLine(34, steps), { text: "প্রথমটি শেষ", ended: true });
  assert.deepEqual(stepLine(35, steps), { text: "প্রথমটি শেষ · এবার ৩৩-এর ১", ended: false });
  assert.deepEqual(stepLine(51, steps), { text: "প্রথমটি শেষ · এবার ৩৩-এর ১৭", ended: false });
  assert.deepEqual(stepLine(67, steps), { text: "দ্বিতীয়টি শেষ", ended: true });
  assert.deepEqual(stepLine(72, steps), { text: "দ্বিতীয়টি শেষ · এবার ৩৩-এর ৫", ended: false });
  assert.deepEqual(stepLine(100, steps), { text: "সব শেষ", ended: true });
  assert.deepEqual(stepLine(101, steps), { text: "সব শেষ", ended: false });
  // a step ends exactly where the buzz is
  for (let n = 1; n <= 110; n++) assert.equal(stepLine(n, steps)!.ended, counterBuzz(n, null, steps) > 0, `at ${n}`);
  // a count without steps: just the number
  assert.equal(stepLine(5, null), null);
  assert.equal(stepLine(5, []), null);
});

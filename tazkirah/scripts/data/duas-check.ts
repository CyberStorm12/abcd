/**
 * Builds and checks the dua pages' data (দোয়া ও যিকির, সকাল-সন্ধ্যার আমল, কুরআনের দোয়া) from the lists in
 * src/content/duas/*.ts. Used by scripts/data/duas.ts (which writes src/content/generated/duas.json) and by
 * tests/duas-content.test.ts, so `npm test` fails on any of these:
 *
 *  - a record that is missing, or a number the source merged into another;
 *  - a hadith not graded sahih or hasan, or graded weak by as many scholars as sound (the reminders' rule,
 *    scripts/data/reminders.ts), or whose Arabic does not give the words as the Prophet's ﷺ;
 *  - a piece of Arabic that is not an exact substring of the record's Arabic, or of Bengali that is not an
 *    exact substring of the record's Bengali as reminders show it (corrected by scripts/data/errata.ts,
 *    without the source's spelling glosses); Bengali written in Arabic letters, or Arabic sounded out in
 *    Bengali letters ("আল্ল-হুম্মা …");
 *  - an occasion, a time (morning, evening, bedtime, night) or a count (a dhikr's steps too) the record's own
 *    words don't name, in the Arabic and (for times and counts) in the Bengali;
 *  - a Quran reference that is not whole ayahs of the bundled Quran, a Quranic supplication list outside
 *    40–60 ayahs, an ayah listed twice, or a passage with no supplication in it.
 */
import { resolveRef } from "@/server/corpus";
import { citeBn } from "@/lib/citation";
import { hasArabic, normalizeArabic } from "@/lib/arabic";
import { realGrades } from "@/lib/grades";
import { AYAH_COUNTS } from "@/content/surah-names";
import { claimLabel, timesLabel } from "@/lib/duas";
import type { DuaGrade, DuaHadith, DuaPassage, DuaQuran, DuaSection, DuaSource, DuaTime, Duas } from "@/content/duas-types";
import type { ClaimSource, DuaOccasion, GroupSource, HadithDuaSource, Pieces, QuranDuaSource, QuranListSource } from "@/content/duas/sources";
import { OCCASIONS } from "@/content/duas/occasions";
import { ADHKAR } from "@/content/duas/adhkar";
import { QURAN_DUAS } from "@/content/duas/quran";
import { applyBnErrata, repairBnMarks } from "./errata";

export type DuaLists = {
  occasions: GroupSource<HadithDuaSource>[];
  adhkar: GroupSource<HadithDuaSource | QuranDuaSource>[];
  quran: QuranListSource[];
};

export const DUA_LISTS: DuaLists = { occasions: OCCASIONS, adhkar: ADHKAR, quran: QURAN_DUAS };

/** The Quranic supplications: how many ayahs in all. */
export const QURAN_AYAHS_MIN = 40;
export const QURAN_AYAHS_MAX = 60;

const nfc = (s: string) => s.normalize("NFC");
const list = (p: Pieces | undefined): string[] => (p === undefined ? [] : Array.isArray(p) ? p : [p]).map(nfc);

// ── as scripts/data/reminders.ts shows a record's Bengali ──
const WEAK = /da.?if|weak/i;
const SEVERE = /very\s*da.?if|mawdu|fabricat|munkar|ba+til/i;
const GLOSS = / ?\((?:[\u{980}-\u{9E5}\u{9F0}-\u{9FF}\u{200C}\u{200D}]+\/)+[\u{980}-\u{9E5}\u{9F0}-\u{9FF}\u{200C}\u{200D}]+\)/gu;
const ODD_CHAR = /[^\s\u{980}-\u{9FF}\u{964}\u{965}\u{20}-\u{7E}\u{A0}\u{AB}\u{BB}\u{2000}-\u{206F}\u{600}-\u{6FF}\u{750}-\u{77F}\u{8A0}-\u{8FF}\u{FB50}-\u{FDFF}\u{FE70}-\u{FEFF}]/gu;
/** The Arabic gives the words as the Prophet's ﷺ, or tells what he was asked (normalised text). */
const PROPHET = /رسول الله|النبي|للنبي|نبي الله|نبيكم|اب[اوي] القاسم|خليلي/;

/**
 * Arabic sounded out in Bengali letters, as some translations put it before the meaning; and a dhikr's own
 * words written so, as translations give them for the words to say (‘‘আল্লাহ্ আকবার’’, which reads "Allah
 * Akbar"; ‘‘সুবহানাল্লাহ’’, ‘আল্হামদু লিল্লাহ’, লা ইলাহা ইল্লাল্লাহ, আস্তাগফিরুল্লাহ, লা হাওলা … কুওয়াতা).
 */
export const TRANSLIT =
  /ল্ল-হ|লা-ই|হুম্মা|আউযু|ইন্নী|শাইয়িন|শারীকা|ওয়াহদাহু|সুবহা-|লিল্লা-|আকবার|সুব্?হা-?না-?ল্ল|দু ?-?লিল্লা|লা ইলা-?হা|ইল্লাল্লা|তাগফিরুল্লা|কুওয়াতা|(?:^|[\s"“‘(])(?:ওয়া|ওয়াল|মিন|মিনাল|বিকা|আনতা|আন্তা)(?=[\s,।]|$)/u;
/** A piece of Arabic is the record's words only: no quote marks, braces, direction marks or Bengali. */
const NOT_ARABIC_TEXT = /["“”{}‎‏ঀ-৿]/;

/** The record's words for a time (normalised Arabic) and its Bengali's. */
const TIME_WORDS: Record<DuaTime, [RegExp, RegExp]> = {
  morning: [/صبح|صباح|غدا/, /সকাল|ভোর|প্রভাত/],
  evening: [/مسي|مسا|عشي/, /সন্ধ্যা|বিকাল|বিকেল/],
  bedtime: [/فراش|مضجع|مضاجع|يرقد|ينام|اوي/, /বিছানা|শয্যা|ঘুম|শয়ন|শোয়া|নিদ্রা/],
  night: [/ليل/, /রাত/],
};

/** A count in the record's words (normalised Arabic) and its Bengali's. */
const NUMBER_WORDS: Record<number, [RegExp, RegExp]> = {
  3: [/ثلاث/, /তিন|৩/],
  7: [/سبع/, /সাত|৭/],
  10: [/عشر/, /দশ|১০/],
  33: [/ثلاث[اه]? ?و ?ثلاثين/, /তেত্রিশ|৩৩/],
  34: [/اربع[اه]? ?و ?ثلاثين/, /চৌত্রিশ|৩৪/],
  100: [/ماي[هة]|مائ|مي[هة]|مئ/, /একশ|শত|১০০/],
};

/**
 * Steps whose last, a single one, completes a hundred in the record's own words: «تَمَامَ الْمِائَةِ» and
 * «শততম পূর্ণ» (Muslim 597: three 33s, then one to complete the hundred).
 */
function completesHundred(steps: readonly number[], ar: string[], bn: string[]): boolean {
  return (
    steps.reduce((a, b) => a + b, 0) === 100 &&
    /تمام ال(?:ماي[هة]|مائ[هة]|مي[هة]|مئ[هة])/.test(normalizeArabic(ar.join(" "))) &&
    /শততম পূর্ণ/.test(bn.join(" "))
  );
}

/** The record's words for an occasion (normalised Arabic of `whenAr` and the dua). */
const OCCASION_WORDS: Record<DuaOccasion, RegExp> = {
  "after-salah": /صلا|دبر/,
  sleep: /فراش|مضجع|مضاجع|يرقد|ينام|اوي/,
  wake: /قام|استيقظ/,
  "home-leave": /خرج.*بيت/,
  "masjid-enter": /دخل.*المسجد/,
  "masjid-leave": /خرج/,
  eating: /اكل|طعام|مايد/,
  iftar: /افطر/,
  "toilet-enter": /الخلا/,
  "toilet-leave": /الغايط|الخلا/,
  travel: /سفر/,
  "travel-return": /رجع|قفل/,
  "travel-stop": /نزل منزلا/,
  distress: /كرب|الهم|الحزن|مصيب/,
  wudu: /توضا|وضو/,
  adhan: /الندا|اذان|موذن/,
  istighfar: /استغفار/,
  anger: /احمر وجهه|غضب/,
  rain: /المطر/,
};

/** A Quran passage listed as a supplication says so: its Lord addressed, a call, a plea for refuge. */
const SUPPLICATION = /رب|اللهم|نادي|دعا|اعوذ/;

type Record_ = { ar: string; bn: string; grade: DuaGrade; citation: string };

export function buildDuas(lists: DuaLists = DUA_LISTS): { duas: Duas; errors: string[]; quranAyahs: number } {
  const errors: string[] = [];
  const ids = new Set<string>();
  const records = new Map<string, Record_ | null>();

  function textProblems(where: string, text: string) {
    if (/\d{3,5};|&#?\w+;/.test(text)) errors.push(`${where}: encoding debris (an HTML entity)`);
    const odd = [...new Set(text.match(ODD_CHAR) ?? [])];
    if (odd.length) errors.push(`${where}: characters of another script: ${odd.map((c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase()}`).join(" ")}`);
  }

  /** A Bengali source text as reminders show it (key as in BN_ERRATA). */
  function shownBn(where: string, key: string, text: string | null): string {
    let out = repairBnMarks(nfc(text ?? ""));
    try {
      out = applyBnErrata(key, out);
    } catch (err) {
      errors.push(`${where}: ${(err as Error).message} (scripts/data/errata.ts)`);
    }
    out = out.replace(GLOSS, "");
    textProblems(where, out);
    return out;
  }

  /** A hadith record, checked once: found, its own number, sound, the Prophet's ﷺ words. */
  function hadith(where: string, ref: string): Record_ | null {
    if (records.has(ref)) return records.get(ref)!;
    let r: ReturnType<typeof resolveRef> = null;
    try {
      r = resolveRef(ref);
    } catch {
      errors.push(`${where}: "${ref}" is not a reference`);
    }
    if (!r || r.kind !== "hadith") {
      if (r?.kind === "quran") errors.push(`${where}: ${ref} is not a hadith`);
      else errors.push(`${where}: ${ref} not found in corpus`);
      records.set(ref, null);
      return null;
    }
    const h = r.hadith;
    const collection = ref.split(":")[0];
    let ok = true;
    if (h.alias) {
      errors.push(`${where}: ${ref} is a number the source merged into ${collection}:${h.ref}; cite that number`);
      ok = false;
    }
    const graded = realGrades(h.grades);
    if (!(h.grade_class === "sahih" || h.grade_class === "hasan")) {
      errors.push(`${where}: ${ref} is graded "${h.grade_class}" (${h.grades.map((g) => `${g.name}: ${g.grade}`).join("; ")})`);
      ok = false;
    } else if (graded.length) {
      const severe = graded.filter((g) => SEVERE.test(g.grade));
      const weak = graded.filter((g) => WEAK.test(g.grade) || SEVERE.test(g.grade)).length;
      if (severe.length || weak >= graded.length - weak) {
        errors.push(`${where}: ${ref} is graded weak by as many scholars as sound (${graded.map((g) => `${g.name}: ${g.grade}`).join("; ")})`);
        ok = false;
      }
    }
    if (!PROPHET.test(normalizeArabic(h.ar ?? ""))) {
      errors.push(`${where}: ${ref}'s Arabic does not give these as the Prophet's ﷺ words`);
      ok = false;
    }
    if (!h.bn) {
      errors.push(`${where}: ${ref} has no Bengali translation`);
      ok = false;
    }
    const rec: Record_ | null = ok
      ? { ar: nfc(h.ar ?? ""), bn: shownBn(where, `${collection}:${h.ref}`, h.bn), grade: { class: h.grade_class, by: h.grades }, citation: citeBn(ref) }
      : null;
    records.set(ref, rec);
    return rec;
  }

  function arPieces(where: string, what: string, pieces: string[], rec: Record_) {
    for (const p of pieces) {
      if (!p.trim()) errors.push(`${where}: an empty ${what} piece`);
      else if (NOT_ARABIC_TEXT.test(p)) errors.push(`${where}: ${what} "${p.slice(0, 40)}…" holds quote marks, braces, direction marks or Bengali`);
      else if (!rec.ar.includes(p)) errors.push(`${where}: ${what} "${p.slice(0, 40)}…" is not in the record's Arabic`);
    }
  }

  function bnPieces(where: string, what: string, pieces: string[], rec: Record_) {
    for (const p of pieces) {
      if (!p.trim()) errors.push(`${where}: an empty ${what} piece`);
      else if (!rec.bn.includes(p)) errors.push(`${where}: ${what} "${p.slice(0, 40)}…" is not in the record's Bengali as shown (corrected, without glosses)`);
      if (hasArabic(p)) errors.push(`${where}: ${what} "${p.slice(0, 40)}…" holds Arabic letters`);
      const t = TRANSLIT.exec(p);
      if (t) errors.push(`${where}: ${what} sounds out Arabic in Bengali letters ("${t[0].trim()}")`);
    }
  }

  function checkTimes(where: string, times: DuaTime[], whenAr: string[], whenBn: string[]) {
    if (!times.length) errors.push(`${where}: no time named`);
    if (new Set(times).size !== times.length) errors.push(`${where}: a time named twice`);
    const ar = normalizeArabic(whenAr.join(" "));
    const bnText = whenBn.join(" ");
    for (const t of times) {
      const words = TIME_WORDS[t];
      if (!words) errors.push(`${where}: unknown time "${t}"`);
      else {
        if (!words[0].test(ar)) errors.push(`${where}: the record's Arabic (whenAr) does not name "${t}"`);
        if (!words[1].test(bnText)) errors.push(`${where}: the record's Bengali (whenBn) does not name "${t}"`);
      }
    }
  }

  function checkNumber(where: string, what: string, n: number, whenAr: string[], whenBn: string[]) {
    const words = NUMBER_WORDS[n];
    if (!Number.isInteger(n) || n < 1) errors.push(`${where}: ${what} ${n} is not a count`);
    else if (!words) errors.push(`${where}: ${what} ${n} — no words known for it in scripts/data/duas-check.ts`);
    else {
      if (!whenAr.length || !words[0].test(normalizeArabic(whenAr.join(" ")))) errors.push(`${where}: ${what} ${n} is not in the record's Arabic (whenAr)`);
      if (!whenBn.length || !words[1].test(whenBn.join(" "))) errors.push(`${where}: ${what} ${n} is not in the record's Bengali (whenBn)`);
    }
  }

  function newId(where: string, id: string) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) errors.push(`${where}: id "${id}" is not lower-case words joined by "-"`);
    if (ids.has(id)) errors.push(`${where}: id "${id}" is used twice`);
    ids.add(id);
  }

  function hadithItem(group: string, src: HadithDuaSource, page: "occasions" | "adhkar"): DuaHadith | null {
    const where = `${page}/${group}/${src.id} (${src.ref})`;
    newId(where, src.id);
    const rec = hadith(where, src.ref);
    const ar = list(src.ar);
    const bnList = list(src.bn);
    const whenAr = list(src.whenAr);
    const whenBn = list(src.whenBn);
    const note = src.note === undefined ? null : nfc(src.note);
    if (!ar.length) errors.push(`${where}: no Arabic`);
    if (!bnList.length) errors.push(`${where}: no Bengali meaning`);
    if (page === "occasions") {
      if (!src.label?.trim()) errors.push(`${where}: no label`);
      if (!src.on) errors.push(`${where}: no occasion ("on")`);
      if (src.times) errors.push(`${where}: times belong to the adhkar page`);
    } else {
      if (!src.times) errors.push(`${where}: no times`);
      if (src.on || src.label) errors.push(`${where}: an occasion or label belongs to the occasion list`);
    }
    if (!rec) return null;
    arPieces(where, "ar", ar, rec);
    arPieces(where, "whenAr", whenAr, rec);
    bnPieces(where, "bn", bnList, rec);
    bnPieces(where, "whenBn", whenBn, rec);
    if (note !== null) bnPieces(where, "note", [note], rec);
    if (src.on) {
      const words = OCCASION_WORDS[src.on];
      if (!words) errors.push(`${where}: unknown occasion "${src.on}"`);
      else if (!words.test(normalizeArabic([...whenAr, ...ar].join(" ")))) errors.push(`${where}: the record's Arabic (whenAr and the dua) does not name the occasion "${src.on}"`);
    }
    if (src.times) checkTimes(where, src.times, whenAr, whenBn);
    if (src.count !== undefined) checkNumber(where, "count", src.count, whenAr, whenBn);
    if (src.target !== undefined) {
      checkNumber(where, "target", src.target, whenAr, whenBn);
      if (src.count !== undefined) errors.push(`${where}: a count and a target both`);
    }
    if (src.steps !== undefined) {
      // each dhikr's own count, in the words of the dua's Arabic and Bengali (or of whenAr, whenBn)
      if (src.steps.length < 2) errors.push(`${where}: steps are two counts or more`);
      const steps = src.steps;
      steps.forEach((n, i) => {
        // a last one that completes a hundred is in the words as that (Muslim 597: «وَقَالَ تَمَامَ الْمِائَةِ»)
        if (i === steps.length - 1 && n === 1 && completesHundred(steps, [...whenAr, ...ar], [...whenBn, ...bnList])) return;
        checkNumber(where, "step", n, [...whenAr, ...ar], [...whenBn, ...bnList]);
      });
      if (src.count !== undefined || src.target !== undefined) errors.push(`${where}: steps with a count or a target`);
    }
    return {
      kind: "hadith",
      id: src.id,
      ref: src.ref,
      citation: rec.citation,
      grade: rec.grade,
      label: page === "occasions" ? nfc(src.label ?? "") : timesLabel(src.times ?? []),
      count: src.count ?? null,
      target: src.target ?? null,
      steps: src.steps ?? null,
      ar,
      bn: bnList,
      note,
      instruction: src.instruction === true,
      times: src.times ?? [],
    };
  }

  /** "112", "2:255", "2:285-286" → whole ayahs of the bundled Quran, in each translation as the reader shows it. */
  function passage(where: string, spec: string): DuaPassage | null {
    const m = /^(\d{1,3})(?::(\d{1,3})(?:-(\d{1,3}))?)?$/.exec(spec);
    const surah = m ? Number(m[1]) : 0;
    if (!m || surah < 1 || surah > 114) {
      errors.push(`${where}: "${spec}" is not a surah or ayah reference`);
      return null;
    }
    const from = m[2] ? Number(m[2]) : 1;
    const to = m[3] ? Number(m[3]) : m[2] ? from : AYAH_COUNTS[surah - 1];
    if (to < from) {
      errors.push(`${where}: "${spec}" runs backwards`);
      return null;
    }
    const ref = from === to ? `q:${surah}:${from}` : `q:${surah}:${from}-${to}`;
    const r = resolveRef(ref);
    if (!r || r.kind !== "quran") {
      errors.push(`${where}: ${ref} is not in the bundled Quran`);
      return null;
    }
    const ayahs = r.ayahs.map((a) => {
      const of = (tr: string, text: string) => shownBn(`${where} (${tr} ${a.surah}:${a.ayah})`, `${tr}:${a.surah}:${a.ayah}`, text);
      return { n: a.ayah, ar: nfc(a.ar), zakaria: of("zakaria", a.bn_zakaria), taisirul: of("taisirul", a.bn_taisirul), muhiuddin: of("muhiuddin", a.bn_muhiuddin) };
    });
    return { ref, surah, from, to, citation: citeBn(ref), ayahs };
  }

  function claim(where: string, c: ClaimSource): DuaSource | null {
    const w = `${where} ← ${c.ref}`;
    const rec = hadith(w, c.ref);
    if (!rec) return null;
    const whenAr = list(c.whenAr);
    const whenBn = list(c.whenBn);
    const note = c.note === undefined ? null : nfc(c.note);
    arPieces(w, "whenAr", whenAr, rec);
    bnPieces(w, "whenBn", whenBn, rec);
    if (note !== null) bnPieces(w, "note", [note], rec);
    checkTimes(w, c.times, whenAr, whenBn);
    if (c.count !== undefined) checkNumber(w, "count", c.count, whenAr, whenBn);
    return { ref: c.ref, citation: rec.citation, grade: rec.grade, times: c.times, label: claimLabel(c.times, c.count), count: c.count ?? null, note };
  }

  function quranItem(where: string, id: string, title: string | null, specs: string[], claims: ClaimSource[]): DuaQuran {
    newId(where, id);
    if (!specs.length) errors.push(`${where}: no passage`);
    const passages = specs.map((s) => passage(where, s)).filter((p): p is DuaPassage => p !== null);
    const sources = claims.map((c) => claim(where, c)).filter((s): s is DuaSource => s !== null);
    const counts = new Set(sources.map((s) => s.count));
    return { kind: "quran", id, title, passages, sources, count: counts.size === 1 ? [...counts][0] : null };
  }

  function groups<S, T>(page: string, gs: GroupSource<S>[], item: (group: string, s: S) => T | null): DuaSection<T>[] {
    const seen = new Set<string>();
    return gs.map((g) => {
      if (seen.has(g.id)) errors.push(`${page}: section "${g.id}" twice`);
      seen.add(g.id);
      if (!g.title.trim()) errors.push(`${page}/${g.id}: no title`);
      if (!g.items.length) errors.push(`${page}/${g.id}: no items`);
      return { id: g.id, title: nfc(g.title), items: g.items.map((s) => item(g.id, s)).filter((x): x is T => x !== null) };
    });
  }

  const occasions = groups("occasions", lists.occasions, (g, s: HadithDuaSource) => hadithItem(g, s, "occasions"));
  const adhkar = groups("adhkar", lists.adhkar, (g, s: HadithDuaSource | QuranDuaSource): DuaHadith | DuaQuran | null => {
    if ("quran" in s) {
      const where = `adhkar/${g}/${s.id}`;
      if (!s.claims.length) errors.push(`${where}: no hadith places it`);
      return quranItem(where, s.id, s.title ? nfc(s.title) : null, s.quran, s.claims);
    }
    return hadithItem(g, s, "adhkar");
  });

  // ── the Quranic supplications ──
  const quran: DuaQuran[] = [];
  const seenAyahs = new Map<string, string>();
  let quranAyahs = 0;
  for (const q of lists.quran) {
    const where = `quran/${q.ref}`;
    if (!q.why?.trim()) errors.push(`${where}: give the reason it was chosen ("why")`);
    const id = `q-${q.ref.replace(/[:]/g, "-")}`;
    const item = quranItem(where, id, null, [q.ref], []);
    const p = item.passages[0];
    if (!p) continue;
    for (const a of p.ayahs) {
      const key = `${p.surah}:${a.n}`;
      if (seenAyahs.has(key)) errors.push(`${where}: ayah ${key} is listed again (also in ${seenAyahs.get(key)})`);
      seenAyahs.set(key, q.ref);
    }
    if (!SUPPLICATION.test(normalizeArabic(p.ayahs.map((a) => a.ar).join(" ")))) errors.push(`${where}: no supplication in these ayahs`);
    quranAyahs += p.ayahs.length;
    quran.push(item);
  }
  if (quranAyahs < QURAN_AYAHS_MIN || quranAyahs > QURAN_AYAHS_MAX) {
    errors.push(`quran: ${quranAyahs} ayahs in all (keep ${QURAN_AYAHS_MIN}–${QURAN_AYAHS_MAX})`);
  }

  return { duas: { generatedAt: new Date().toISOString(), occasions, adhkar, quran }, errors, quranAyahs };
}

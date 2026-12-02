/**
 * Validates the deed catalog against the corpus and writes the reminder library to
 * src/content/generated/library.json.
 *
 * The library holds the corpus text as reminders show it: with the reviewed corrections and mark
 * repairs of scripts/data/errata.ts, and without the source site's spelling glosses
 * ("সালাত (নামায/নামাজ)"), which the lock screen and the read-aloud would otherwise carry.
 *
 * Fails the build if any passage:
 *   - does not exist in the corpus, or cites a number the source merged into another record,
 *   - is a hadith not graded sahih/hasan, graded weak by as many scholars as sound (or very
 *     weak / fabricated by any), or has no Bengali translation,
 *   - has an excerpt that is not an exact substring of the Bengali text as shown
 *     (hadith always need one: it is what the lock screen shows),
 *   - is a hadith whose Arabic does not give the words as the Prophet's ﷺ, and whose excerpt
 *     does not name who is speaking (a companion's words must not read as the Prophet's),
 *   - shows broken Bengali in any translation: signs out of order, encoding debris, another script,
 *   - repeats inside its deed: the same ref, another lettered chain of the same
 *     hadith (muslim:82a / muslim:82b) or an overlapping Quran range,
 *   - is tagged for an occasion its deed has no reminders for (deeds.ts Deed.occasions); and a
 *     deed fails when one of its occasions has no passage of its own,
 *   - (full run) shows the same text as a passage of another deed, so someone who
 *     picks several deeds never gets the same quote twice.
 * Hadith whose Arabic text largely matches another listed hadith are reported
 * for a human look (same narration in two collections), without failing.
 *
 *   npm run data:reminders                     write the library + short report
 *   REPORT=full npm run data:reminders         print every text for human review
 *   DEEDS=salah,jamaah npx tsx scripts/data/reminders.ts   check only these deeds, write nothing
 *
 * Passages come from src/content/passages/<deed>.json (references only).
 *   npx tsx scripts/data/reminders.ts --check  check everything, write nothing
 */
import { writeFileSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DEEDS, type Passage } from "@/content/deeds";
import { resolveRef } from "@/server/corpus";
import { citeBn } from "@/lib/citation";
import { normalizeArabic, toArabicDigits } from "@/lib/arabic";
import { realGrades } from "@/lib/grades";
import type { LibraryPassage, Library } from "@/content/library-types";
import { applyBnErrata, repairBnMarks } from "./errata";

const MIN_EXCERPT = 20;
const MAX_EXCERPT = 320;
/** Quran passages longer than this need an excerpt for the lock screen. */
const LONG_QURAN = 450;
const SIMILAR = 0.6;
const WEAK = /da.?if|weak/i;
const SEVERE = /very\s*da.?if|mawdu|fabricat|munkar|ba+til/i;

const errors: string[] = [];
const notes: string[] = [];
const library: Library = { generatedAt: new Date().toISOString(), deeds: {} };
const full = process.env.REPORT === "full";
const nfc = (s: string) => s.normalize("NFC");

/** The source site's one-word spelling glosses in hadith text: "সালাত (নামায/নামাজ)", "ক্বিবলা (কিবলা/কেবলা)হমুখী". */
const GLOSS = / ?\((?:[\u{980}-\u{9E5}\u{9F0}-\u{9FF}\u{200C}\u{200D}]+\/)+[\u{980}-\u{9E5}\u{9F0}-\u{9FF}\u{200C}\u{200D}]+\)/gu;
/** Characters shown Bengali may hold: Bengali, danda, Latin and general punctuation (joiners, bidi marks), Arabic (quoted duas). */
const ODD_CHAR = /[^\s\u{980}-\u{9FF}\u{964}\u{965}\u{20}-\u{7E}\u{A0}\u{AB}\u{BB}\u{2000}-\u{206F}\u{600}-\u{6FF}\u{750}-\u{77F}\u{8A0}-\u{8FF}\u{FB50}-\u{FDFF}\u{FE70}-\u{FEFF}]/gu;

function textProblems(text: string): string[] {
  const out: string[] = [];
  if (/\d{3,5};|&#?\w+;/.test(text)) out.push("encoding debris (an HTML entity)");
  const odd = [...new Set(text.match(ODD_CHAR) ?? [])];
  if (odd.length) out.push(`characters of another script: ${odd.map((c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`).join(" ")}`);
  const order = /\S*[\u{9BE}-\u{9CC}\u{9D7}][\u{9BE}-\u{9CD}\u{9D7}]\S*/u.exec(text);
  if (order) out.push(`signs out of order in "${order[0]}"`);
  const start = /(?:^|[\s(\[‘’“”"'\-–—])([\u{981}-\u{983}\u{9BC}\u{9BE}-\u{9CD}\u{9D7}]\S*)/u.exec(text);
  if (start) out.push(`a word starts with a vowel sign: "${start[1]}"`);
  return out;
}

/** A Bengali source text as reminders show it (key as in BN_ERRATA), checked for broken text. */
function shownBn(where: string, key: string, text: string | null): string {
  let out = repairBnMarks(nfc(text ?? ""));
  try {
    out = applyBnErrata(key, out);
  } catch (err) {
    errors.push(`${where}: ${(err as Error).message} (scripts/data/errata.ts)`);
  }
  out = out.replace(GLOSS, "");
  for (const problem of textProblems(out)) errors.push(`${where}: ${problem}`);
  return out;
}

function checkExcerpt(where: string, excerpt: string, shown: string, source: string) {
  if (shown.includes(nfc(excerpt))) return;
  const old = nfc(source).includes(nfc(excerpt));
  errors.push(`${where} excerpt is not verbatim${old ? " — write it as the reminder shows it: corrected (scripts/data/errata.ts), without glosses" : ""}`);
}

/** The Arabic gives the words as the Prophet's ﷺ, or tells what he was asked (normalised text). */
const PROPHET = /رسول الله|النبي|للنبي|نبي الله|نبيكم|اب[اوي] القاسم|خليلي/;
/** An excerpt that names who is speaking: a companion's or a successor's honorific. */
const SPEAKER_NAMED = /\((?:রাঃ|রাযিঃ|রাযি\.|রা\.|রাহঃ|রহঃ|রহ\.)\)/;
/** Reviewed: the Arabic gives only the chain, and the text is the Prophet's ﷺ words. */
const PROPHETS_WORDS = new Set(["muslim:1370b"]); // a chain of muslim:1370a

const only = process.env.DEEDS ? new Set(process.env.DEEDS.split(",")) : null;
const checkOnly = process.argv.includes("--check");
if (only) for (const id of only) if (!DEEDS.some((d) => d.id === id)) errors.push(`unknown deed "${id}"`);

/** Passages of a deed: content/passages/<deed>.json (and <deed>.<part>.json, if split). */
const PASSAGES_DIR = path.resolve(process.env.PASSAGES_DIR ?? "src/content/passages");
const passageFiles = readdirSync(PASSAGES_DIR).filter((f) => f.endsWith(".json")).sort();
for (const f of passageFiles) {
  const id = f.replace(/\.json$/, "").split(".")[0];
  if (!DEEDS.some((d) => d.id === id)) errors.push(`content/passages/${f}: no deed "${id}"`);
}
function passagesOf(deedId: string): Passage[] {
  const out: Passage[] = [];
  for (const f of passageFiles.filter((f) => f.replace(/\.json$/, "").split(".")[0] === deedId)) {
    try {
      const list = JSON.parse(readFileSync(path.join(PASSAGES_DIR, f), "utf8"));
      if (!Array.isArray(list)) throw new Error("not an array");
      for (const p of list) {
        const ok =
          p && typeof p.ref === "string" && ["warning", "virtue", "guidance"].includes(p.tone) &&
          (p.excerpt === undefined || typeof p.excerpt === "string") &&
          (p.prayers === undefined || (Array.isArray(p.prayers) && p.prayers.length > 0)) &&
          (p.occasions === undefined || (Array.isArray(p.occasions) && p.occasions.length > 0 && p.occasions.every((o: unknown) => typeof o === "string"))) &&
          Object.keys(p).every((k) => ["ref", "tone", "excerpt", "prayers", "occasions"].includes(k));
        if (ok) out.push(p);
        else errors.push(`content/passages/${f}: malformed entry ${JSON.stringify(p).slice(0, 120)}`);
      }
    } catch (err) {
      errors.push(`content/passages/${f}: ${(err as Error).message}`);
    }
  }
  return out;
}

const ayahKeys = (ref: string) => {
  const m = /^q:(\d+):(\d+)(?:-(\d+))?$/.exec(ref);
  if (!m) return [];
  const [s, a, b] = [Number(m[1]), Number(m[2]), Number(m[3] ?? m[2])];
  return Array.from({ length: b - a + 1 }, (_, i) => `${s}:${a + i}`);
};
/** muslim:82a and muslim:82b are two chains of one hadith. */
const hadithBase = (ref: string) => /^([a-z]+):(\d+)/.exec(ref)?.slice(1, 3).join(":") ?? ref;
/** Word 4-grams of the latter part of the Arabic text, where the wording (not the chain) is. */
function matnGrams(ar: string) {
  const w = normalizeArabic(ar).split(" ").filter(Boolean);
  const out = new Set<string>();
  for (let i = Math.floor(w.length * 0.4); i + 4 <= w.length; i++) out.add(w.slice(i, i + 4).join(" "));
  return out;
}
function overlap(a: Set<string>, b: Set<string>) {
  const [s, l] = a.size < b.size ? [a, b] : [b, a];
  if (s.size < 6) return 0;
  let k = 0;
  for (const g of s) if (l.has(g)) k++;
  return k / s.size;
}

type Shown = { deed: string; ref: string; ayahs: string[]; base: string | null; excerpt: string | null; grams: Set<string> | null };
const shown: Shown[] = [];

for (const deed of DEEDS) {
  if (only && !only.has(deed.id)) continue;
  const out: LibraryPassage[] = [];
  if (full) console.log(`\n══════ ${deed.id} — ${deed.title}`);
  const mine: Shown[] = [];
  const sc = deed.schedule;
  for (const p of passagesOf(deed.id)) {
    const where = `${deed.id}: ${p.ref}`;
    const r = resolveRef(p.ref);
    if (!r) {
      errors.push(`${where} not found in corpus`);
      continue;
    }
    if (p.prayers?.length) {
      if (sc.type !== "prayer") errors.push(`${where} has prayer tags, but ${deed.id} is not reminded at prayer times`);
      else for (const pr of p.prayers) if (!sc.prayers.includes(pr)) errors.push(`${where} is tagged ${pr}, which ${deed.id} is never reminded at`);
    }
    for (const o of p.occasions ?? []) {
      if (!deed.occasions?.includes(o)) errors.push(`${where} is tagged "${o}", which ${deed.id} has no reminders for`);
    }
    if (p.occasions && p.occasions.length !== new Set(p.occasions).size) errors.push(`${where} names an occasion twice`);
    if (p.excerpt !== undefined && (p.excerpt.length < MIN_EXCERPT || p.excerpt.length > MAX_EXCERPT)) {
      errors.push(`${where} excerpt is ${p.excerpt.length} characters (keep it ${MIN_EXCERPT}–${MAX_EXCERPT})`);
    }
    let item: LibraryPassage;
    let me: Shown;
    if (r.kind === "quran") {
      const bnAyahs = r.ayahs.map((a) => {
        const of = (tr: string, label: string, text: string) => shownBn(`${where} (${label} ${a.surah}:${a.ayah})`, `${tr}:${a.surah}:${a.ayah}`, text);
        return {
          n: a.ayah,
          ar: a.ar,
          bn: of("zakaria", "Zakaria", a.bn_zakaria),
          bnTaisirul: of("taisirul", "Taisirul", a.bn_taisirul),
          bnMuhiuddin: of("muhiuddin", "Muhiuddin", a.bn_muhiuddin),
          en: a.en_sahih,
        };
      });
      const bnText = bnAyahs.map((a) => a.bn).join(" ");
      if (p.excerpt) checkExcerpt(where, p.excerpt, bnText, r.ayahs.map((a) => a.bn_zakaria).join(" "));
      else if (bnText.length > LONG_QURAN) errors.push(`${where} is ${bnText.length} characters; give it an excerpt`);
      item = {
        ref: p.ref,
        kind: "quran",
        tone: p.tone,
        prayers: p.prayers,
        occasions: p.occasions,
        citation: citeBn(p.ref),
        ar: r.ayahs.map((a) => `${a.ar} ۝${toArabicDigits(a.ayah)}`).join(" "),
        bn: bnText,
        bnAyahs,
        en: r.ayahs.map((a) => a.en_sahih).join(" "),
        excerpt: p.excerpt ? nfc(p.excerpt) : null,
        grade: null,
      };
      me = { deed: deed.id, ref: p.ref, ayahs: ayahKeys(p.ref), base: null, excerpt: p.excerpt ?? null, grams: null };
    } else {
      const h = r.hadith;
      const collection = p.ref.split(":")[0];
      if (h.alias) errors.push(`${where} is a number the source merged into ${collection}:${h.ref}; cite that number`);
      const graded = realGrades(h.grades);
      if (!(h.grade_class === "sahih" || h.grade_class === "hasan")) {
        errors.push(`${where} is graded "${h.grade_class}" (${h.grades.map((g) => `${g.name}: ${g.grade}`).join("; ")})`);
      } else if (graded.length) {
        // a reminder presents it as a sound narration: the scholars who grade it sound must outnumber
        // those who grade it weak, and none may call it very weak, fabricated or munkar ("-" is no grading)
        const severe = graded.filter((g) => SEVERE.test(g.grade));
        const weak = graded.filter((g) => WEAK.test(g.grade) || SEVERE.test(g.grade)).length;
        if (severe.length || weak >= graded.length - weak) {
          errors.push(`${where} is graded weak by as many scholars as sound (${graded.map((g) => `${g.name}: ${g.grade}`).join("; ")}) — not used`);
        }
      }
      if (!h.bn) errors.push(`${where} has no Bengali translation`);
      const bn = shownBn(where, `${collection}:${h.ref}`, h.bn);
      if (!p.excerpt) errors.push(`${where} needs an excerpt (the sentence the notification shows)`);
      else {
        checkExcerpt(where, p.excerpt, bn, h.bn ?? "");
        if (!PROPHET.test(normalizeArabic(h.ar ?? "")) && !SPEAKER_NAMED.test(p.excerpt) && !PROPHETS_WORDS.has(p.ref)) {
          errors.push(`${where}: the Arabic does not give these as the Prophet's ﷺ words; start the excerpt where the speaker is named ("… (রাঃ) …")`);
        }
      }
      item = {
        ref: p.ref,
        kind: "hadith",
        tone: p.tone,
        prayers: p.prayers,
        occasions: p.occasions,
        citation: citeBn(p.ref),
        ar: h.ar ?? "",
        bn,
        en: h.en ?? "",
        excerpt: p.excerpt ? nfc(p.excerpt) : null,
        grade: { class: h.grade_class, by: h.grades },
      };
      me = { deed: deed.id, ref: p.ref, ayahs: [], base: hadithBase(p.ref), excerpt: p.excerpt ?? null, grams: matnGrams(h.ar ?? "") };
    }

    // the same text twice in one deed
    for (const o of mine) {
      if (o.ref === me.ref) errors.push(`${where} is listed twice`);
      else if (me.base && o.base === me.base) errors.push(`${where} is another chain of ${o.ref} (same hadith number)`);
      else if (me.ayahs.some((a) => o.ayahs.includes(a))) errors.push(`${where} overlaps ${o.ref}`);
      else if (me.grams && o.grams) {
        const sim = overlap(me.grams, o.grams);
        if (sim >= SIMILAR) notes.push(`${where} may be the same narration as ${o.ref} (${Math.round(sim * 100)}% of the Arabic wording matches)`);
      }
    }
    mine.push(me);
    out.push(item);
    if (full) {
      console.log(`\n■ ${p.ref} [${p.tone}${item.grade ? ", " + item.grade.class : ""}${p.prayers ? ", " + p.prayers.join("/") : ""}${p.occasions ? ", " + p.occasions.join("/") : ""}] ${item.citation}`);
      console.log(`  ${item.excerpt ? "EXCERPT: " + item.excerpt + "\n  FULL: " : ""}${item.bn}`);
    }
  }
  shown.push(...mine);
  // an occasion's reminders bring its own passages: each needs at least one
  for (const o of deed.occasions ?? []) {
    if (!out.some((x) => x.occasions?.includes(o))) errors.push(`${deed.id}: no passage is tagged "${o}", which ${deed.id} has reminders for`);
  }
  library.deeds[deed.id] = out;
  const count = (t: string) => out.filter((x) => x.tone === t).length;
  if (!full) console.log(`${deed.id.padEnd(16)} ${String(out.length).padStart(3)} passages (${count("warning")} warning, ${count("virtue")} virtue, ${count("guidance")} guidance)`);
}

// the same text in two deeds (only meaningful when every deed is checked)
if (!only) {
  for (let i = 0; i < shown.length; i++) {
    for (let j = i + 1; j < shown.length; j++) {
      const a = shown[i];
      const b = shown[j];
      if (a.deed === b.deed) continue;
      const pair = `${a.deed}: ${a.ref} / ${b.deed}: ${b.ref}`;
      if (a.ayahs.some((x) => b.ayahs.includes(x))) errors.push(`${pair} — the same ayah in two deeds`);
      else if (a.base && a.base === b.base) {
        const ea = a.excerpt ?? "";
        const eb = b.excerpt ?? "";
        if (!ea || !eb || ea.includes(eb) || eb.includes(ea)) errors.push(`${pair} — the same hadith text in two deeds`);
      } else if (a.grams && b.grams) {
        const sim = overlap(a.grams, b.grams);
        if (sim >= SIMILAR) notes.push(`${pair} may be the same narration (${Math.round(sim * 100)}% of the Arabic wording matches)`);
      }
    }
  }
}

if (notes.length) console.log(`\n! ${notes.length} to look at (not errors):\n  ` + notes.join("\n  "));
if (errors.length) {
  console.error(`\n✗ ${errors.length} problem(s):\n  ` + errors.join("\n  "));
  process.exit(1);
}
if (checkOnly || only) {
  console.log(`\n✓ All checked passages verified${only ? ` (${[...only].join(", ")})` : ""}. Nothing written.`);
  process.exit(0);
}
const dest = path.resolve("src/content/generated/library.json");
mkdirSync(path.dirname(dest), { recursive: true });
writeFileSync(dest, JSON.stringify(library, null, 1));
console.log(`\n✓ All passages verified. Wrote ${path.relative(process.cwd(), dest)}`);

import { test } from "node:test";
import assert from "node:assert/strict";
import { corpus } from "@/server/corpus";
import {
  TOPICS,
  excerptRange,
  foldBn,
  matchText,
  queryTerms,
  snippet,
  splitQuery,
  variantsFor,
  type Script,
} from "@/lib/search-shared";

const N = (s: string) => s.normalize("NFC");
const VIRAMA = "\u09CD";
const ZWNJ = "\u200C";
const finds = (q: string, text: string, script: Script = "bn") => matchText(N(text), queryTerms(q, script), script) !== null;
const isLetter = (ch: string | undefined) => !!ch && /[\p{L}\p{M}]/u.test(ch);

test("the virama + zero-width non-joiner the translations use is folded away, and highlights map back", () => {
  assert.equal(foldBn(`আল্লাহ${VIRAMA}${ZWNJ}র`), "আল্লাহর");
  assert.deepEqual(
    splitQuery(`আল্লাহ${VIRAMA}${ZWNJ}র পথে`, "bn").map((w) => w.word),
    ["আল্লাহর", "পথে"],
  );
  const text = `যারা আল্লাহ${VIRAMA}${ZWNJ}র পথে ব্যয় করে`;
  const m = matchText(text, queryTerms("আল্লাহর পথে", "bn"), "bn");
  assert.ok(m);
  assert.deepEqual(
    m.hits.map(([a, b]) => text.slice(a, b)),
    [`আল্লাহ${VIRAMA}${ZWNJ}র`, "পথে"],
  );
});

test("an inflected word takes its stem's spellings", () => {
  assert.ok(variantsFor("নামাজের").includes("সালাত"));
  assert.ok(variantsFor(N("রোজার")).includes(N("সিয়াম")));
  assert.ok(variantsFor(N("দোয়ার")).includes("দুআ"));
  assert.ok(variantsFor("তাওবার").includes("তওবা"));
  assert.ok(variantsFor("নামাজেই").includes("সালাত"));
  assert.deepEqual(variantsFor("কবরী"), ["কবরী"], "only known stems are cut");
  assert.ok(finds("নামাজের ফজিলত", "সালাতের ফযীলত সম্পর্কে"));
  assert.ok(finds("নামাজ ছেড়ে দেওয়া", "সালাত ছেড়ে দেয়া"));
  assert.ok(finds("কবরের আজাব", "কবরের আযাব থেকে"));
  assert.ok(finds("prayers", "the prayer of the night"));
});

test("hyphens, apostrophes and possessives in a query", () => {
  assert.equal(queryTerms("দু'আ", "bn").length, 1);
  assert.ok(finds("দু’আ", "দু‘আ করলেন"));
  assert.ok(finds("মু'মিন", "মু’মিনদের জন্য"));
  assert.deepEqual(
    splitQuery("prophet's prayer", "en").map((w) => w.word),
    ["prophet", "prayer"],
  );
  assert.deepEqual(splitQuery("? । ... -", "bn"), []);
});

test("a known word with only the particle ও or ই takes the word's spellings", () => {
  assert.ok(variantsFor(N("নামাজও")).includes(N("সালাত")));
  assert.ok(variantsFor(N("রোজাও")).includes(N("সিয়াম")));
  assert.ok(variantsFor(N("নামাজই")).includes(N("নামায")));
  assert.ok(finds("নামাজও", "তোমরা সালাত কায়েম কর"));
});

test("symbols split words: a pasted ellipsis, an asterisk, an ampersand", () => {
  assert.deepEqual(splitQuery("*", "en"), []);
  assert.deepEqual(splitQuery(N("…"), "bn"), []);
  assert.deepEqual(queryTerms(N("নামাজ…"), "bn"), queryTerms(N("নামাজ"), "bn"));
  assert.deepEqual(splitQuery("prayer & fasting", "en").map((w) => w.word), ["prayer", "fasting"]);
  // the joiners stay inside a word, and so do hyphens and apostrophes
  assert.equal(splitQuery(N(`আল্লাহ${VIRAMA}${ZWNJ}র পথে`), "bn").length, 2);
  assert.equal(splitQuery(N("দু'আ"), "bn").length, 1);
});

test("short words match whole words and their endings, not other words", () => {
  const no = (q: string, ...texts: string[]) => texts.forEach((t) => assert.equal(finds(q, t), false, `"${q}" should not find "${t}"`));
  const yes = (q: string, ...texts: string[]) => texts.forEach((t) => assert.ok(finds(q, t), `"${q}" should find "${t}"`));
  no("সুদ", "তাদের পরিবার", "সুদৃঢ় প্রাসাদ", "সুদূর পথ", "সুদক্ষ জাদুকর", "সুদর্শন যুবক", "রিবাত");
  yes("সুদ", "সুদ খায়", "সুদের কারবার", "সুদখোর", "আল্লাহ সূদকে নিশ্চিহ্ন করেন", "সুদদাতা");
  no("কবর", "আলোকবর্তিকা", "আল্লাহু আকবর");
  yes("কবর", "কবরে", "কবরের আযাব", "কবরস্থানে গেলেন", "কবরবাসীদের");
  no("দান", "প্রতিদান দেবেন", "প্রদান করা", "ময়দানে", "দানা", "দানব");
  yes("দান", "দানশীল", "দানের সওয়াব", "দানকারী", "সাদাকাহ");
  no("হজ", "হজরত", "তাহাজ্জুদ", "আলী ইবনু হজর");
  yes("হজ", "হজের সময়", "হজ্জ পালন", "হজে গেলেন");
  no("দোয়া", "দোয়াত ও কলম");
  yes("দোয়া", "দোয়া কবুল", "দু‘আ করলেন", "দু’আর", "দুআ");
  no("মা", "মারা গেলেন", "মানুষ");
  yes("মা", "মা বললেন", "মায়ের পায়ের নিচে", "মাকে");
  no("নামাজ", "আমলনামায়", "রিসালাত");
  no("fasting", "steadfast", "breakfast", "fasten the belt", "faster than");
  yes("fasting", "the fast of Ramadan", "he fasted", "fasts", "Fasting");
  no("mother", "his father said");
  yes("parents", "his father said", "her mother", "the parents");
});

test("numbers are whole words too, and an empty spelling matches nothing", () => {
  assert.ok(finds("২৫৫", "আয়াত ২৫৫ পড়ো"));
  assert.equal(finds("২৫৫", "হাদিস ১২৫৫"), false);
  assert.equal(matchText("কিছু লেখা", [[""]], "bn"), null);
  assert.equal(matchText("কিছু লেখা", [], "bn"), null);
});

test("Arabic still matches inside words (و، ب، ل attach to the next word)", () => {
  assert.ok(finds("الصلاة", "واقيموا الصلاه", "ar"));
  assert.ok(finds("الصلاة", "والصلاه خير", "ar"));
  assert.equal(finds("في", "فيه", "ar"), false);
});

test("a word repeated many times doesn't hide a later one", () => {
  const text = N(`${"তিনি বললেন, ".repeat(80)}তারপর সালাত আদায় করলেন।`);
  const m = matchText(text, queryTerms("তিনি বললেন নামাজ", "bn"), "bn");
  assert.ok(m);
  assert.ok(m.hits.some(([a, b]) => text.slice(a, b).startsWith("সালাত")));
  assert.ok(text.slice(m.focus[0], m.focus[1]).includes("সালাত"), "the excerpt shows where all the words are");
});

test("the closest group of words is the excerpt's focus and scores higher", () => {
  const far = N(`নামাজ ${"এবং ".repeat(80)}ছেড়ে`);
  const near = N(`কেউ নামাজ ছেড়ে দিলে`);
  const terms = queryTerms("নামাজ ছেড়ে", "bn");
  const a = matchText(far, terms, "bn")!;
  const b = matchText(near, terms, "bn")!;
  assert.ok(b.score > a.score);
  assert.equal(near.slice(b.focus[0], b.focus[1]), "নামাজ ছেড়ে");
});

test("excerpts start and end between letter clusters", () => {
  const word = N("স্ত্রী");
  const text = `${word.repeat(60)} নামাজ ${word.repeat(60)}`;
  const m = matchText(text, queryTerms("নামাজ", "bn"), "bn")!;
  const [s, e] = excerptRange(text, m.focus);
  assert.ok(s > 0 && e < text.length);
  assert.ok(text.slice(s).startsWith(word) && text.slice(e).startsWith(word));
  const segs = snippet(text, m);
  assert.equal(segs[0].text, "…");
  assert.ok(!/^\p{M}/u.test(segs[1].text));
  assert.ok(segs.some((x) => x.hit && x.text === "নামাজ"));
  assert.ok(segs[segs.length - 1].text.endsWith("…"));
});

// ── on the real texts (the app searches these same translations) ──

const ayahs = corpus().prepare(`SELECT surah, ayah, bn_zakaria, bn_taisirul FROM ayah`).all() as {
  surah: number;
  ayah: number;
  bn_zakaria: string;
  bn_taisirul: string;
}[];
function quran(q: string) {
  const terms = queryTerms(q, "bn");
  const out: { key: string; score: number; text: string; hits: [number, number][] }[] = [];
  for (const a of ayahs) {
    for (const text of [a.bn_zakaria, a.bn_taisirul]) {
      const m = text && matchText(text, terms, "bn");
      if (m) {
        out.push({ key: `${a.surah}:${a.ayah}`, score: m.score, text, hits: m.hits });
        break;
      }
    }
  }
  return out.sort((x, y) => y.score - x.score);
}
const hadith = (c: string, ref: string) =>
  corpus().prepare(`SELECT bn, en, ar_plain FROM hadith WHERE collection = ? AND ref = ?`).get(c, ref) as {
    bn: string | null;
    en: string | null;
    ar_plain: string | null;
  };

test("every topic's top results are whole-word hits", () => {
  for (const t of TOPICS) {
    for (const r of quran(t).slice(0, 10)) {
      for (const [a] of r.hits) assert.ok(!isLetter(r.text[a - 1]), `${t}: ${r.key} hit inside a word`);
    }
  }
});

test("সুদ finds the ayahs on usury, 2:276 (spelled সূদ) among them", () => {
  const keys = quran("সুদ").map((r) => r.key);
  for (const k of ["2:275", "2:276", "2:278", "3:130"]) assert.ok(keys.includes(k), k);
  for (const k of ["4:35", "34:13", "46:26"]) assert.ok(!keys.includes(k), `${k} (পরিবার, সুদৃঢ়)`);
  assert.ok(!quran("কবর").some((r) => r.key === "6:91"), "আলোকবর্তিকা is not কবর");
});

test("a three-word query still finds a long hadith (Bukhari 3887)", () => {
  assert.ok(matchText(hadith("bukhari", "3887").bn!, queryTerms("তিনি বললেন নামাজ", "bn"), "bn"));
});

test("hadith are found by their Arabic and English text", () => {
  const h = hadith("bukhari", "1");
  assert.ok(matchText(h.ar_plain!, queryTerms("إنما الأعمال بالنيات", "ar"), "ar"));
  assert.ok(matchText(h.en!, queryTerms("deeds depends upon the intentions", "en"), "en"));
});

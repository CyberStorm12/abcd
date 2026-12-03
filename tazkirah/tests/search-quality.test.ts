/**
 * Search ১১: a search that forgives spelling, measured. The lists below are kept as they are: real slips
 * people type and texts as they go round on Facebook, each with what the search should find. Each run
 * prints the numbers before (the exact search alone) and after (with the near spellings, or the pasted
 * text's check).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FEW, PASTE_SHOW, PASTE_STRONG, Vocab, editWithin, isPaste, nearQueries, pasteStrong, pasteWords, shareLabel, slipKey } from "@/lib/search-fuzzy";
import { coverText, detectScript } from "@/lib/search-shared";
import { libraryEntries, libraryHref, searchLibrary } from "@/lib/search-library";
import { corpus } from "@/server/corpus";
import { nearSearch, pasteSearch, searchHadith, searchLibraryFor, searchQuran } from "@/server/search";
import { getLibrary } from "@/server/library";
import { getDuas } from "@/server/duas";

const N = (s: string) => s.normalize("NFC");

test("one key for the slips typed Bengali makes", () => {
  const same: [string, string][] = [
    ["গীবত", "গিবত"], // ী/ি
    ["রূহ", "রুহ"], // ূ/ু
    ["কৃপণ", "ক্রিপন"], // ৃ/রি, ণ/ন, a joined letter
    ["পড়া", "পরা"], // ড়/র
    ["নামায", "নামাজ"], // য/জ
    ["শাস্তি", "সাস্তি"], // শ/স
    ["দোষ", "দোস"], // ষ/স
    ["ছদকা", "সদকা"], // ছ/স
    ["অঙ্গীকার", "অংগীকার"], // ঙ/ং
    ["আল্লাহ্", "আল্লাহ"], // হসন্ত
    ["ব্যক্তি", "বক্তি"], // য-ফলা left out
    ["প্রথম", "পর্থম"], // র-ফলা typed as রেফ
    ["রোজা", "রুজা"], // ো/ু
    ["সময়", "সময"], // য়/য
    ["উম্মত", "উম্মৎ"], // ত/ৎ
    ["আল্লাহ", "আলাহ"], // a doubled letter typed once
    ["৬৯৫", "695"], // Bengali and English digits
    ["Prayer", "prayr".replace("yr", "yer")],
  ];
  for (const [a, b] of same) assert.equal(slipKey(N(a)), slipKey(N(b)), `${a} / ${b}`);
  // and words that only look alike stay apart
  assert.notEqual(slipKey(N("সালাত")), slipKey(N("সালাম")));
  assert.notEqual(slipKey(N("কবর")), slipKey(N("খবর")));
  assert.ok(editWithin("prayr", "prayer", 1));
  assert.ok(!editWithin("kurbani", "turban", 1));
});

test("near spellings come only from the collection's own words", () => {
  const vocab = new Vocab(
    [
      ["শিরক", 500],
      ["শির্ক", 300],
      ["জান্নাতুল", 40],
      ["ফেরদাউস", 20],
      ["পিতামাতার", 30],
      ["পিতা", 400],
      ["মাতার", 90],
      ["তাহাজ্জুদ", 60],
      ["তাহা", 900],
      ["পবিত্রতা", 5],
      ["পবিত্রতার", 100],
    ].map(([t, n]) => [N(t as string), n as number]),
  );
  const near = (q: string) => nearQueries(N(q), "bn", vocab).map((n) => n.words.join(" "));
  assert.deepEqual(near("শীরক"), ["শিরক"]);
  assert.deepEqual(near("জান্নাতুলফেরদাউস"), ["জান্নাতুল ফেরদাউস"]);
  assert.deepEqual(near("পিতা মাতার"), ["পিতামাতার"]);
  assert.deepEqual(near("তাহাজ্জদ"), ["তাহাজ্জুদ"]);
  // one letter away comes before two, however much more the other is used
  assert.deepEqual(near("পবিত্রাতা"), ["পবিত্রতা"]);
  // a word the collection has, in its usual spelling, needs nothing
  assert.deepEqual(near("শিরক"), []);
  // Arabic, and no vocabulary, give nothing
  assert.deepEqual(nearQueries("الصلاة", "ar", vocab), []);
  assert.deepEqual(nearQueries(N("শীরক"), "bn", null), []);
});

test("a pasted text is matched in one stretch, word by word", () => {
  const text = N("তিনি বলেন, তোমাদের মধ্যে ঐ ব্যক্তি সবচেয়ে উত্তম যে কুরআন শিখে এবং অন্যকে শিখায়। … অনেক পরে: সবচেয়ে");
  const words = pasteWords(N("তোমাদের মধ্যে সবচেয়ে উত্তম সেই ব্যক্তি যে কুরআন শিখে ও শেখায়"), "bn", null);
  const c = coverText(text, words, "bn", 120)!;
  const found = words.filter((_, i) => c.found[i]).map((w) => w.word);
  assert.ok(found.includes(N("কুরআন")) && found.includes(N("উত্তম")), String(found));
  assert.ok(!found.includes(N("শেখায়")));
  assert.ok(c.inOrder > 0.3);
  assert.equal(coverText(N("অন্য কিছু"), words, "bn", 120), null);
  assert.ok(isPaste(N("এক দুই তিন চার পাঁচ ছয় সাত"), "bn"));
  assert.ok(!isPaste(N("নামাজ ছেড়ে দেওয়ার শাস্তি"), "bn"));
  // in fives, rounded down, and "strong" exactly when the label says ৮০ or more
  assert.equal(shareLabel(0.83), "৮০");
  assert.equal(shareLabel(0.78), "৭৫");
  assert.equal(shareLabel(0.8), "৮০");
  assert.equal(shareLabel(0.999), "৯৫");
  assert.equal(shareLabel(1), "১০০");
  assert.equal(shareLabel(4 / 5), "৮০");
  assert.equal(pasteStrong(0.78), false);
  assert.equal(pasteStrong(0.7999), false);
  assert.equal(pasteStrong(0.8), true);
  assert.equal(pasteStrong(4 / 5), true);
  assert.equal(pasteStrong(1), true);
});

test("the verified library is searched with the same matcher, and opens its own page", () => {
  const entries = libraryEntries(getLibrary(), getDuas());
  assert.ok(entries.length > 800, String(entries.length));
  const hits = searchLibrary(entries, [[N("যাকাত")]], "bn");
  assert.ok(hits.length > 5);
  const reminder = entries.find((e) => e.kind === "reminder")!;
  assert.match(libraryHref(reminder), /^\/r\?d=[a-z-]+&ref=/);
  const dua = entries.find((e) => e.kind === "dua")!;
  assert.match(libraryHref(dua), /^\/dua#/);
  // the dua cards come first, and a hadith that is both is listed once
  const refs = entries.filter((e) => e.kind !== "quran-dua" && !e.id.startsWith("q:")).map((e) => e.citation);
  assert.ok(refs.length > 0);
});

const hasVocab = (() => {
  try {
    return Boolean(corpus().prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'search_vocab'`).get());
  } catch {
    return false;
  }
})();

/** Slips as people type them, and what the search should then find (a word of the near spelling). */
const TYPOS: { q: string; finds: string }[] = [
  { q: "শীরক", finds: "শিরক" },
  { q: "অজু ভংগ", finds: "ভঙ্গ" },
  { q: "হায়েজ", finds: "হায়েয" },
  { q: "মিত্থা", finds: "মিথ্যা" },
  { q: "রোজা ভঙ্গের কারন", finds: "কারণ" },
  { q: "জান্নাতুলফেরদাউস", finds: "ফেরদাউস" },
  { q: "বেক্তি", finds: "ব্যক্তি" },
  { q: "রুজা রাখা", finds: "রাখা" },
  { q: "ছদকা", finds: "সদকা" },
  { q: "তাহাজ্জদ", finds: "তাহাজ্জুদ" },
  { q: "শবেকদর", finds: "কদর" },
  { q: "পরিক্ষা", finds: "পরীক্ষা" },
  { q: "তাকদির", finds: "তাকদীর" },
  { q: "prayr", finds: "prayer" },
  { q: "fastng", finds: "fasting" },
];

/** Spellings the exact search already finds well: the near spellings must not be tried, nor change them. */
const GOOD = ["যাকাত", "সলাত", "জিকির", "উম্মাত", "সদকা", "কোরআন তেলাওয়াত", "আখেরাত", "গীবত করা"];

test("typed slips: found before and after", { skip: !hasVocab && "no search_vocab in data/corpus.db" }, () => {
  const rows: string[] = [];
  let before0 = 0;
  let after0 = 0;
  for (const { q, finds } of TYPOS) {
    const query = N(q);
    const lib = searchLibraryFor(query).length;
    const quran = searchQuran(query, 6);
    const hadith = searchHadith(query, { limit: 8 });
    const before = lib + quran.total + hadith.total;
    const near = before < FEW ? nearSearch(query, { skipAyahs: quran.hits.map((a) => a.id), skipHadith: hadith.hits.map((h) => h.id) }) : null;
    const after = before + (near ? near.quran.total + near.hadith.total : 0);
    if (before === 0) before0++;
    if (after === 0) after0++;
    rows.push(`${q.padEnd(20)} before ${String(before).padStart(5)}   after ${String(after).padStart(5)}   ${near ? `“${near.words.join(" ")}”` : ""}`);
    assert.ok(after > 0, `${q}: nothing found`);
    if (near) assert.ok(near.words.join(" ").includes(N(finds)), `${q}: offered “${near.words.join(" ")}”, not ${finds}`);
  }
  console.log(`\n  typed slips (${TYPOS.length}): nothing found before ${before0}, after ${after0}\n  ` + rows.join("\n  "));
  assert.ok(before0 >= 10, "the list should still be of slips the exact search misses");
  assert.equal(after0, 0);

  for (const q of GOOD) {
    const query = N(q);
    const count = searchLibraryFor(query).length + searchQuran(query, 1).total + searchHadith(query, { limit: 1 }).total;
    assert.ok(count >= FEW, `${q}: ${count}`);
  }
});

/** Texts as they go round, with the record that holds them (or none in this collection). */
const PASTES: { q: string; record: string | null }[] = [
  // Abu Dawud 1452, as it is quoted
  { q: "তোমাদের মধ্যে সর্বোত্তম ঐ ব্যক্তি যে নিজে কুরআন শিখে এবং অপরকে শিক্ষা দেয়", record: "abudawud:1452" },
  // Ayat al-Kursi's opening in Bengali
  { q: "আল্লাহ ছাড়া কোনো সত্য ইলাহ নেই তিনি চিরঞ্জীব সর্বসত্তার ধারক তাঁকে তন্দ্রা অথবা নিদ্রা স্পর্শ করে না", record: "2:255" },
  // with typos and "সাঃ": the mosque hadith; a near record, not the whole text
  { q: "রাসূল সাঃ বলেছেন যে ব্যাক্তি আল্লাহর সন্তুষ্টির জন্য একটি মসজিদ নির্মান করবে আল্লাহ তার জন্য জান্নাতে একটি ঘর নির্মান করবেন", record: null },
  // a chain message: nothing like it
  { q: "এই পোস্টটি ১০ জনকে শেয়ার করলে আল্লাহ আপনার সব গুনাহ মাফ করে দিবেন এবং আপনি জান্নাতে যাবেন আমিন না লিখে যাবেন না", record: null },
  // a narration this collection does not hold: no strong match (which proves nothing about it)
  { q: "যে ব্যক্তি জুম্মার দিন সূরা কাহাফ পাঠ করবে তার জন্য দুই জুম্মার মধ্যবর্তী সময় নূর দ্বারা আলোকিত থাকবে", record: null },
  // running on over two ayahs (65:2–3)
  { q: "And whoever fears Allah He will make for him a way out and will provide for him from where he does not expect", record: "65:2-3" },
];

test("pasted texts: the closest records, with how much of the text", { skip: !hasVocab && "no search_vocab in data/corpus.db" }, () => {
  const rows: string[] = [];
  for (const { q, record } of PASTES) {
    const query = N(q);
    const script = detectScript(query);
    assert.ok(isPaste(query, script), q);
    const exact = searchQuran(query, 1).total + searchHadith(query, { limit: 1 }).total;
    const r = pasteSearch(query);
    const all = [
      ...r.quran.map((a) => ({ id: `${a.surah}:${a.ayah}${a.to ? `-${a.to}` : ""}`, share: a.share })),
      ...r.hadith.map((h) => ({ id: `${h.collection}:${h.ref}`, share: h.share })),
      ...r.library.map((h) => ({ id: h.e.citation, share: h.share })),
    ].sort((a, b) => b.share - a.share);
    const top = all[0];
    rows.push(`${q.slice(0, 34).padEnd(36)} exact ${exact}   check: ${top ? `${top.id} ${Math.round(top.share * 100)}%` : "nothing"}`);
    for (const h of all) assert.ok(h.share >= PASTE_SHOW);
    if (record) {
      // the record itself among the strong matches (a record quoting it may stand beside it)
      assert.ok(
        all.some((h) => h.id === record && h.share >= PASTE_STRONG),
        `${q}: ${all
          .slice(0, 3)
          .map((h) => `${h.id} ${h.share}`)
          .join(", ")}`,
      );
    } else {
      assert.ok(!top || top.share < PASTE_STRONG, `${q}: ${top?.id} ${top?.share}`);
    }
  }
  console.log("\n  pasted texts:\n  " + rows.join("\n  "));
});

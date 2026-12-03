/**
 * The speech-only filter (src/lib/speech.ts): what the phone's Bengali voice reads of a text on screen.
 * Checked on the records the review named (`npm run ref -- bukhari:340 bukhari:2014 bukhari:2017 bukhari:1503`).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { hasArabic, SKIPPED_HONORIFICS, speakable, SPEECH_RULES, speechOf, SPELLING_GLOSSES, SPOKEN_HONORIFICS, spokenCitation } from "@/lib/speech";
import { resolveRef } from "@/server/corpus";

function hadithBn(key: string): string {
  const r = resolveRef(key);
  assert.ok(r && r.kind === "hadith" && r.hadith.bn, key);
  return r.hadith.bn;
}

/** The Bengali words of a text, in order. */
const words = (s: string) => s.match(/[ঀ-৿‌‍’‘']+/g) ?? [];

/** Every word read is one of the text's own, in the same order (the filter only leaves out; honorifics aside). */
function onlyLeavesOut(original: string, spoken: string) {
  const expansions = new Set(SPOKEN_HONORIFICS.flatMap(([, s]) => s.split(" ")));
  const src = words(original);
  let i = 0;
  for (const w of words(spoken)) {
    if (expansions.has(w)) continue;
    while (i < src.length && !src[i].includes(w)) i++;
    assert.ok(i < src.length, `"${w}" is not in the text, or out of order`);
    i++;
  }
}

test("bukhari:340 — Arabic inside the Bengali, a footnote mark, the editions' bracket and the companions' marks are not read", () => {
  const text = hadithBn("bukhari:340");
  assert.ok(hasArabic(text), "the record does hold Arabic");
  const s = speakable(text);
  assert.equal(hasArabic(s), false);
  assert.doesNotMatch(s, /৩৩৮|আ\.প্র|ই\.ফা|\(রাঃ\)|\(রহঃ\)/);
  assert.match(s, /^ইব্‌নু ‘আবদুর রহমান ইব্‌নু আব্‌যা তাঁর পিতা হতে থেকে বর্ণিতঃ/);
  assert.match(s, /ফুঁ দেয়ার বর্ণনা এর স্থলে বলেছেন। উভয়ই সমার্থক।$/);
  assert.match(s, /‘উমর-এর নিকট/); // "(রাঃ)-এর" leaves the name and its ending together
  onlyLeavesOut(text, s);
});

test("bukhari:2014, 2017, 1503 — the Arabic chapter heading at the start and the hadith's own number are skipped", () => {
  const t2014 = hadithBn("bukhari:2014");
  const s2014 = speakable(t2014);
  assert.equal(hasArabic(s2014), false);
  assert.match(s2014, /^আর মহান আল্লাহর বাণীঃ ‘‘নিশ্চয়ই আমি নাযিল করেছি/);
  assert.doesNotMatch(s2014, /২০১৪|১৮৭১|\(৩৫\)|প্রকাশনী|ফাউন্ডেশন|ক্বদর\]ঃ/);
  assert.match(s2014, /করাননি। আবূ হুরাইরাহ্ হতে বর্ণিত যে, নবী সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম বলেছেনঃ/);
  onlyLeavesOut(t2014, s2014);

  const t2017 = hadithBn("bukhari:2017");
  const s2017 = speakable(t2017);
  assert.equal(
    s2017,
    "এ প্রসঙ্গে ‘উবাদাহ হতে রিওয়ায়াত রয়েছে। ‘আয়িশাহ্ হতে বর্ণিত। আল্লাহর রাসূল সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম বলেছেনঃ তোমরা রমাযানের শেষ দশকের বেজোড় রাতে লাইলাতুল কদরের অনুসন্ধান কর।",
  );

  const t1503 = hadithBn("bukhari:1503");
  const s1503 = speakable(t1503);
  assert.equal(hasArabic(s1503), false);
  assert.match(s1503, /^আবুল ‘আলীয়া ‘আত্বা ও ইবনু সীরীন-এর অভিমত হলো সদাকাতুল ফিত্র আদায় করা ফারয। ইবনু ‘উমার হতে বর্ণিত।/);
  assert.match(s1503, /বের হবার পূর্বেই তা আদায় করার নির্দেশ দিয়েছেন।$/);
  onlyLeavesOut(t1503, s1503);
});

test("footnote marks and cross-references go; numbers that are words stay", () => {
  assert.equal(speakable("তিনি বললেন।[1] সহীহ।"), "তিনি বললেন। সহীহ।");
  assert.equal(speakable("ঘর [‌১] জন্য সর্বপ্রথম [১।] ঘর"), "ঘর জন্য সর্বপ্রথম ঘর");
  assert.equal(speakable("অনুসন্ধান কর। (২০১৯, ২০২০, মুসলিম ১৩/৪০, হাঃ ১১৬৯, আহমাদ ২৪৩৪৬)"), "অনুসন্ধান কর।");
  assert.equal(speakable("অবতীর্ণ করলেন, ‘‘তিনি বিনষ্ট করবেন না।’’ (সূরা বাকারাঃ ১৪৩)।"), "অবতীর্ণ করলেন, ‘‘তিনি বিনষ্ট করবেন না।’’।");
  assert.equal(speakable("প্রেরণ করেছিলাম।’’ (সূরাহ্ আন-নিসা ৪/১৬৩) ১. ‘আলক্বামাহ হতে বর্ণিত।"), "প্রেরণ করেছিলাম।’’ ‘আলক্বামাহ হতে বর্ণিত।");
  assert.equal(speakable("সালাত (নামায/নামাজ) আদায় কর"), "সালাত আদায় কর");
  // a number that is part of what is said
  assert.equal(speakable("তিনি (৩ বার) বললেন, ১. রৌপ্যের পাত্র, ২. স্বর্ণের আংটি।"), "তিনি (৩ বার) বললেন, ১. রৌপ্যের পাত্র, ২. স্বর্ণের আংটি।");
  // the dots that shorten a chain are a pause
  assert.equal(speakable("উসমান ইবনু আবূ শাইবাহ (রহঃ) ... জাবির (রাযিঃ) বলেন"), "উসমান ইবনু আবূ শাইবাহ, জাবির বলেন");
  assert.equal(speakable("… তিনি বলেন …"), "তিনি বলেন");
  // plain prose is read as it is
  const plain = "আল্লাহ, তিনি ছাড়া কোনো সত্য ইলাহ নেই। তিনি চিরঞ্জীব, সর্বসত্তার ধারক।";
  assert.equal(speakable(plain), plain);
});

test("only the Prophet's ﷺ marks are spelled out; the marks that differ by person are left out, never guessed", () => {
  assert.equal(speakable("রাসূল (সাঃ)-এর কথা"), "রাসূল সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম-এর কথা");
  assert.equal(speakable("নবী ﷺ বলেছেন"), "নবী সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম বলেছেন");
  assert.equal(speakable("মুহাম্মাদ (সা.) সম্পর্কে"), "মুহাম্মাদ সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম সম্পর্কে");
  for (const m of SKIPPED_HONORIFICS) assert.equal(speakable(`আবূ হুরাইরাহ ${m} হতে বর্ণিত`), "আবূ হুরাইরাহ হতে বর্ণিত", m);
  assert.equal(speakable("মারইয়াম (আঃ)-কে"), "মারইয়াম-কে");
  assert.equal(speakable("আয়িশাহ ( রাঃ ) বলেন"), "আয়িশাহ বলেন");
  // the corpus's other ways of writing them (muslim:61, bukhari:87, bukhari:1662, bukhari:2720)
  assert.equal(speakable("আবূ যার (রযিঃ) বলেন"), "আবূ যার বলেন");
  assert.equal(speakable("নবী (সঃ) আমাদের বলেছিলেন"), "নবী সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম আমাদের বলেছিলেন");
  assert.equal(speakable("আল্লাহর রাসূল (স)-এর সুন্নাত"), "আল্লাহর রাসূল সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম-এর সুন্নাত");
  assert.equal(speakable("আল্লাহর রাসূল (সা) খায়বার"), "আল্লাহর রাসূল সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম খায়বার");
  // three letters' names in brackets are no honorific (abudawud:4317)
  assert.equal(speakable("শু‘বাহ (রহঃ) সূত্রে (কাফ), (ফা), (রা), এভাবে উল্লেখ রয়েছে।"), "শু‘বাহ সূত্রে কাফ, ফা, রা, এভাবে উল্লেখ রয়েছে।");
  // no reading of রাঃ/রহঃ/আঃ is ever produced: the gendered forms aren't in the file
  for (const rule of SPEECH_RULES) assert.doesNotMatch(rule[1], /আনহু|আনহা|আনহুম|রহমাতুল্লাহি|আলাইহিস/);
  // the lists stay reviewable: every form the corpus writes, and nothing else
  assert.ok(SPOKEN_HONORIFICS.length <= 8 && SKIPPED_HONORIFICS.length <= 40);
});

test("a word right after a mark or a reference stays a word of its own; a mark before -এর stays with its name", () => {
  assert.equal(speakable("‘উমার (রাঃ)একদিন নিজ গৃহে"), "‘উমার একদিন নিজ গৃহে");
  assert.equal(speakable("শাক্বীক (রহঃ)বলেন"), "শাক্বীক বলেন");
  assert.equal(speakable("যঈফ, মিশকাত (২২০)যঈফা"), "যঈফ, মিশকাত যঈফা");
  assert.equal(speakable("তিনি বললেন[১]তারপর"), "তিনি বললেন তারপর");
  assert.equal(speakable("মূসা (‘আ)-এর নিকট"), "মূসা-এর নিকট");
  for (const [key, glued] of [
    ["bukhari:3864", "‘উমারএকদিন"],
    ["bukhari:347", "শাক্বীকবলেন"],
    ["tirmidhi:2647", "মিশকাতযঈফা"],
  ]) assert.ok(!speakable(hadithBn(key)).includes(glued), key);
});

test("a ﷺ written inside Arabic goes with the Arabic; after a name in Bengali it is spelled out", () => {
  for (const key of ["bukhari:349", "bukhari:775"]) {
    const s = speakable(hadithBn(key));
    assert.equal(hasArabic(s), false, key);
    assert.doesNotMatch(s, /^সাল্লাল্লাহু/, key);
  }
  assert.equal(speakable("قَالَ النَّبِيُّ ﷺ بِالصَّلاَةِ নবী ﷺ বলেছেন"), "নবী সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম বলেছেন");
});

test("only the source's spelling glosses are left out: a bracket of the translator's own words is read, its slashes as pauses", () => {
  assert.match(speakable(hadithBn("bukhari:510")), /চল্লিশ \(দিন, মাস, বছর\) দাঁড়িয়ে থাকা/);
  assert.match(speakable(hadithBn("muslim:1075a")), /হাদিয়াহ \(হাদিয়া, উপহার\)/);
  for (const g of SPELLING_GLOSSES) assert.equal(speakable(`সালাত (${g}) আদায় কর`), "সালাত আদায় কর", g);
  assert.equal(speakable("সূরা ইসরা/বনী ইসরাঈল"), "সূরা ইসরা, বনী ইসরাঈল");
});

test("what শুনুন reads: the words, then the citation, an ayah's numbers said as an ayah", () => {
  assert.equal(spokenCitation("সূরা আল-বাকারা ২:২৫৫"), "সূরা আল-বাকারা, আয়াত ২৫৫");
  assert.equal(spokenCitation("— সূরা আল-মুযযাম্মিল ৭৩:১৯–২০"), "সূরা আল-মুযযাম্মিল, আয়াত ১৯ থেকে ২০");
  assert.equal(spokenCitation("সহীহ বুখারী ২০১৪"), "সহীহ বুখারী ২০১৪");
  assert.equal(speechOf("তিনি বললেন", "সহীহ মুসলিম ৮২ক"), "তিনি বললেন।\nসহীহ মুসলিম ৮২ক।");
  assert.equal(speechOf("তিনি বললেন?"), "তিনি বললেন?");
  // nothing Bengali left (an Arabic-only text): nothing to read
  assert.equal(speechOf("قَالَ رَسُولُ اللَّهِ", "সহীহ বুখারী ১"), "");
});

test("no Arabic reaches the voice across a sample of the corpus, and nothing is read that isn't on screen", () => {
  for (const key of ["bukhari:1", "bukhari:8", "bukhari:907", "bukhari:2637", "bukhari:4477", "muslim:82a", "abudawud:4680", "tirmidhi:2536", "nasai:1", "ibnmajah:1"]) {
    const text = hadithBn(key);
    const s = speakable(text);
    assert.equal(hasArabic(s), false, key);
    assert.doesNotMatch(s, /⁣/, key);
    assert.ok(/[ঀ-৿]/.test(s), key);
    onlyLeavesOut(text, s);
  }
});

test("the rules use only what JavaScript and Java read alike (the phone's player applies them too)", () => {
  for (const [pattern, replacement] of SPEECH_RULES) {
    assert.doesNotThrow(() => new RegExp(pattern, "g"), pattern);
    // \s \d \w \b \p differ between the two; lookbehind and named groups are left out; "." outside a class too
    assert.doesNotMatch(pattern.replace(/\\\\/g, ""), /\\[sdwbpSDWBP]|\(\?<|\(\?P/, pattern);
    let inClass = false;
    for (let i = 0; i < pattern.length; i++) {
      const c = pattern[i];
      if (c === "\\") {
        i++;
        continue;
      }
      if (inClass) {
        assert.notEqual(c, "[", `an unescaped "[" in a class (Java reads it as a union): ${pattern}`);
        assert.ok(!(c === "&" && pattern[i + 1] === "&"), `"&&" in a class: ${pattern}`);
        if (c === "]") inClass = false;
      } else if (c === "[") inClass = true;
      else assert.notEqual(c, ".", `an unescaped "." outside a class: ${pattern}`);
    }
    // a replacement holds no backslash, and "$" only before a group's number
    assert.doesNotMatch(replacement, /\\|\$(?!\d)/, replacement);
  }
});

/** Every Bengali text the voice may be given: each hadith's Bengali, each ayah in the three translations. */
function corpusTexts(): [string, string][] {
  const db = new Database("data/corpus.db", { readonly: true });
  const out: [string, string][] = [];
  for (const h of db.prepare("SELECT collection, ref, bn FROM hadith WHERE bn IS NOT NULL AND bn != ''").all() as { collection: string; ref: string; bn: string }[])
    out.push([`${h.collection}:${h.ref}`, h.bn]);
  for (const a of db.prepare("SELECT surah, ayah, bn_zakaria, bn_taisirul, bn_muhiuddin FROM ayah").all() as Record<string, string | number>[])
    for (const k of ["bn_zakaria", "bn_taisirul", "bn_muhiuddin"]) if (a[k]) out.push([`q:${a.surah}:${a.ayah}:${k}`, String(a[k])]);
  db.close();
  return out;
}

test("across the whole corpus: no Arabic, no honorific mark, and no bracket of the translator's slashed words is lost", () => {
  // abbreviation-shaped brackets that are no honorific ("(অর্থঃ)", "(পৃঃ)": a page, "(হাঃ)": a hadith, "(ক্রমশঃ)": a word)
  const NOT_HONORIFIC = new Set(["(অর্থঃ)", "(পৃঃ)", "(হাঃ)", "(ক্রমশঃ)"]);
  const abbreviation = /\(\s*[‘'’]?[\u0980-\u09E5]{1,5}\s*[ঃ.:]\s*\)/g;
  const bare = /\(\s*‘?(?:রা|রাযি|রযি|র|রহ|আ|সা|স|ছা)\s*\)/;
  const glosses = new Set(SPELLING_GLOSSES.map((g) => g.normalize("NFC")));
  const slashed = /\(((?:[\u0980-\u09E5\u09F0-\u09FF\u200C\u200D]+\/)+[\u0980-\u09E5\u09F0-\u09FF\u200C\u200D]+)\)/g;
  let n = 0;
  for (const [key, text] of corpusTexts()) {
    const s = speakable(text);
    n++;
    assert.equal(hasArabic(s), false, key);
    for (const m of s.matchAll(abbreviation)) assert.ok(NOT_HONORIFIC.has(m[0].replace(/\s+/g, "")), `${key}: ${m[0]}`);
    assert.doesNotMatch(s, bare, key);
    // the translator's own glosses are read, with a pause for each slash
    for (const m of text.normalize("NFC").matchAll(slashed)) {
      if (glosses.has(m[1])) continue;
      assert.ok(s.includes(`(${m[1].split("/").join(", ")})`), `${key}: ${m[0]}`);
    }
  }
  assert.ok(n > 50_000, String(n));
});

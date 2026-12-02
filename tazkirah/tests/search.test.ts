import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFtsQuery, buildNearQuery, parseJump, searchHadith, searchQuran } from "@/server/search";
import { corpus, resolveRef } from "@/server/corpus";
import { AYAH_COUNTS } from "@/lib/search-shared";

const ayahKeys = (q: string, limit = 1000) => searchQuran(q, limit).hits.map((h) => `${h.surah}:${h.ayah}`);

test("queries are escaped and widened with spelling variants", () => {
  assert.equal(buildFtsQuery('"; DROP', "en"), '"drop"*');
  const q = buildFtsQuery("নামাজ", "bn")!;
  for (const v of ["নামাজ", "নামায", "সালাত"]) assert.ok(q.includes(`"${v}"*`), q);
  assert.equal(buildFtsQuery("   ", "bn"), null);
  assert.equal(buildFtsQuery("? । ...", "bn"), null);
  // an inflected word also takes its stem's spellings
  assert.ok(buildFtsQuery("নামাজের", "bn")!.includes('"সালাত"*'));
  // "parents" finds mother and father; "mother" finds only mothers
  assert.equal(buildFtsQuery("mother", "en"), '"mother"*');
  assert.ok(buildFtsQuery("parents", "en")!.includes('"father"*'));
  // a short word is expanded to the index's own words for it
  const sud = buildFtsQuery("সুদ", "bn", (f) => (f === "সুদ" ? ["সুদ", "সুদের"] : []))!;
  assert.ok(sud.includes('"সুদের"') && !sud.includes('"সুদ"*'), sud);
  assert.equal(buildNearQuery("নামাজ", "bn"), null);
  assert.ok(buildNearQuery("নামাজের ফজিলত", "bn")!.startsWith('NEAR("নামাজ"* "ফজিলত"*, 8)'));
});

test("direct jumps", () => {
  assert.equal(parseJump("২:২৫৫")?.href, "/quran/2#255");
  assert.equal(parseJump("bukhari 527")?.href, "/hadith/bukhari/527");
  assert.equal(parseJump("বুখারী ৫২৭")?.href, "/hadith/bukhari/527");
  assert.equal(parseJump("muslim 82a")?.href, "/hadith/muslim/82a");
  assert.equal(parseJump("সহীহ মুসলিম ৮২ক")?.href, "/hadith/muslim/82a");
  assert.equal(parseJump("নামাজ"), null);
});

test("ayah counts used for jumps match the corpus", () => {
  const rows = corpus().prepare(`SELECT id, ayah_count FROM surah ORDER BY id`).all() as { id: number; ayah_count: number }[];
  assert.deepEqual(
    rows.map((r) => r.ayah_count),
    AYAH_COUNTS,
  );
});

test("Quran search returns every ayah it counts, closest words first", () => {
  for (const q of ["গীবত মাংস", "মিথ্যা কথা", "ধৈর্য সালাত", "পিতামাতা সদ্ব্যবহার", "সুদ আগুন"]) {
    const r = searchQuran(q, 1000);
    assert.equal(r.hits.length, r.total, q);
  }
  assert.ok(ayahKeys("গীবত মাংস").includes("49:12"));
  for (const k of ["31:17", "52:48", "2:153"]) assert.ok(ayahKeys("ধৈর্য সালাত").includes(k), k);
  assert.deepEqual(ayahKeys("ধৈর্য সালাত").slice(0, 2).sort(), ["2:153", "2:45"], "“ধৈর্য ও সালাত” side by side comes first");
  for (const k of ["4:36", "2:83", "31:14", "46:15"]) assert.ok(ayahKeys("পিতামাতা সদ্ব্যবহার").includes(k), k);
});

test("inflected Bengali words find their passages", () => {
  assert.ok(searchHadith("নামাজের").total > 1000);
  assert.ok(searchQuran("রোজার").total > 0);
  assert.ok(searchHadith("রোজার").total > 1000);
  assert.ok(searchHadith("নামাজের ফজিলত").total > 0);
  const muslim = searchHadith("নামাজ ছেড়ে দেওয়া", { collection: "muslim" }).hits.map((h) => h.ref);
  assert.ok(muslim.includes("82a"), `${muslim}`);
  // typed with the virama + zero-width non-joiner the translations use, or without it
  assert.equal(searchQuran("আল্লাহ\u09CD\u200Cর পথে").total, searchQuran("আল্লাহর পথে").total);
});

test("words the sources write with an apostrophe are found with their endings, as in the app", () => {
  const refs = (q: string, c: string) => searchHadith(q, { collection: c, limit: 2000 }).hits.map((h) => h.ref);
  assert.ok(refs("জুমা", "bukhari").includes("616"), "জুমু‘আর দিন");
  assert.ok(refs("দোয়া", "bukhari").includes("351"), "দু‘আয়");
  assert.ok(refs("কাবা", "bukhari").includes("398"), "কা‘বায়");
});

test("short topic words don't match other words that start the same", () => {
  const sud = ayahKeys("সুদ");
  for (const k of ["2:275", "2:276", "3:130"]) assert.ok(sud.includes(k), k);
  for (const k of ["70:6", "38:20", "78:12", "10:79"]) assert.ok(!sud.includes(k), `${k} (সুদূর, সুদৃঢ়, সুদক্ষ)`);
  assert.ok(searchHadith("সুদ").total < 400);
  const fasting = searchQuran("fasting", 100).hits.map((h) => h.text);
  assert.ok(fasting.length > 0 && fasting.every((t) => !/steadfast/i.test(t) || /\bfast(ing|ed|s)?\b/i.test(t)));
});

test("a repeated query parameter doesn't break the search page", async () => {
  const { default: SearchPage } = await import("@/app/search/page");
  const page = await SearchPage({ searchParams: Promise.resolve({ q: ["নামাজ", "রোজা"], tab: ["quran", "x"], page: ["2"], sahih: ["1", "1"] }) });
  assert.ok(page);
});

test("Bengali, English and Arabic search all hit the corpus", () => {
  assert.ok(searchQuran("সালাত নষ্ট").hits.some((h) => h.surah === 19 && h.ayah === 59));
  assert.ok(searchQuran("أضاعوا الصلاة").hits.some((h) => h.surah === 19 && h.ayah === 59));
  assert.ok(searchHadith("polytheism unbelief negligence prayer", { collection: "muslim" }).total > 0);
  const accepted = searchHadith("নামাজ", { acceptedOnly: true });
  assert.ok(accepted.total > 100 && accepted.hits.every((h) => h.grade_class === "sahih" || h.grade_class === "hasan"));
});

test("corpus resolves the canonical references used in reminders", () => {
  const m = resolveRef("muslim:82a");
  assert.ok(m?.kind === "hadith" && m.hadith.bn?.includes("সালাত ছেড়ে দেয়া"));
  const t = resolveRef("tirmidhi:2621");
  assert.ok(t?.kind === "hadith" && t.hadith.grade_class === "sahih");
  const q = resolveRef("q:74:42-43");
  assert.ok(q?.kind === "quran" && q.ayahs.length === 2);
  assert.equal(resolveRef("bukhari:999999"), null);
});

test("words that occur together rank above scattered matches", () => {
  const top = searchHadith("নামাজ ছেড়ে", { collection: "muslim", limit: 5 }).hits.map((h) => h.ref);
  assert.ok(top.includes("82a") || top.includes("82b"), `Muslim 82 (abandoning salat) should rank high: ${top}`);
});

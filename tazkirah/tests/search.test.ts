import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFtsQuery, parseJump, searchHadith, searchQuran } from "@/server/search";
import { resolveRef } from "@/server/corpus";

test("queries are escaped and widened with spelling variants", () => {
  assert.equal(buildFtsQuery('"; DROP', "en"), '"drop"*');
  const q = buildFtsQuery("নামাজ", "bn")!;
  for (const v of ["নামাজ", "নামায", "সালাত"]) assert.ok(q.includes(`"${v}"*`), q);
  assert.equal(buildFtsQuery("   ", "bn"), null);
});

test("direct jumps", () => {
  assert.equal(parseJump("২:২৫৫")?.href, "/quran/2#255");
  assert.equal(parseJump("bukhari 527")?.href, "/hadith/bukhari/527");
  assert.equal(parseJump("বুখারী ৫২৭")?.href, "/hadith/bukhari/527");
  assert.equal(parseJump("muslim 82a")?.href, "/hadith/muslim/82a");
  assert.equal(parseJump("নামাজ"), null);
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

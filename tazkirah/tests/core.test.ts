import { test } from "node:test";
import assert from "node:assert/strict";
import { citationNumber, parseRef } from "@/lib/refs";
import { normalizeArabic } from "@/lib/arabic";
import { bnHadithNumber, citeBn } from "@/lib/citation";
import { zonedTime, ymdIn, addDays, weekday } from "@/lib/time";
import { classifyGrade, summarizeGrades } from "@/lib/grades";
import { sanitizeSettings } from "@/lib/settings";

test("citation numbers follow sunnah.com style", () => {
  assert.equal(citationNumber(527), "527");
  assert.equal(citationNumber(774.2), "774b");
  assert.equal(citationNumber(1390.3), "1390c");
  assert.equal(citationNumber("82.01"), "82a");
  assert.equal(citationNumber("35.02"), "35b");
  assert.equal(citationNumber("2588"), "2588");
  assert.equal(bnHadithNumber("82a"), "৮২ক");
  assert.equal(citeBn("muslim:82a"), "সহীহ মুসলিম ৮২ক");
  assert.equal(citeBn("q:17:23-24"), "সূরা আল-ইসরা ১৭:২৩–২৪");
});

test("reference keys parse and reject junk", () => {
  assert.deepEqual(parseRef("q:2:255"), { kind: "quran", surah: 2, from: 255, to: 255 });
  assert.deepEqual(parseRef("bukhari:774b"), { kind: "hadith", collection: "bukhari", number: "774b" });
  assert.throws(() => parseRef("bukhari:../../x"));
});

test("Uthmani/Imlaei Quran text and hadith Arabic normalise to the same words", () => {
  assert.equal(normalizeArabic("ٱلصَّلَوٰةَ"), normalizeArabic("الصَّلاَةَ")); // Uthmani vs standard spelling
  assert.equal(normalizeArabic("ٱلزَّكَوٰةَ"), "الزكاه");
  assert.equal(normalizeArabic("الرَّحْمَٰنِ"), "الرحمن");
  assert.equal(normalizeArabic("إِلَٰهَ"), normalizeArabic("إِلَهَ"));
  assert.equal(normalizeArabic("يَحْيَى"), "يحيي");
});

test("wall-clock times convert correctly across zones and DST", () => {
  assert.equal(zonedTime({ y: 2026, m: 11, d: 30 }, "20:30", "Asia/Dhaka").toISOString(), "2026-11-30T14:30:00.000Z");
  // New York switches to DST on 2027-03-14
  assert.equal(zonedTime({ y: 2027, m: 3, d: 13 }, "20:30", "America/New_York").toISOString(), "2027-03-14T01:30:00.000Z");
  assert.equal(zonedTime({ y: 2027, m: 3, d: 15 }, "20:30", "America/New_York").toISOString(), "2027-03-16T00:30:00.000Z");
  assert.deepEqual(ymdIn(new Date("2026-11-30T19:00:00Z"), "Asia/Dhaka"), { y: 2026, m: 12, d: 1 });
  assert.deepEqual(addDays({ y: 2026, m: 12, d: 31 }, 1), { y: 2027, m: 1, d: 1 });
  assert.equal(weekday({ y: 2026, m: 12, d: 4 }), 5); // Friday
});

test("grades: weak or fabricated never counts as acceptable", () => {
  assert.equal(classifyGrade("Hasan Sahih"), "hasan");
  assert.equal(classifyGrade("Sahih Isnaad"), "sahih");
  assert.equal(classifyGrade("Daif"), "daif");
  assert.equal(classifyGrade("Very Daif"), "daif");
  assert.equal(classifyGrade("Mawdu"), "daif");
  assert.equal(classifyGrade("Sahih Maqtu"), "mauquf");
  assert.equal(summarizeGrades([{ name: "Zubair Ali Zai", grade: "Sahih" }, { name: "Al-Albani", grade: "Daif" }]), "daif");
  assert.equal(summarizeGrades([], true), "sahih");
});

test("settings from clients are sanitised", () => {
  const s = sanitizeSettings({
    deeds: ["salah", 5, "x".repeat(200)],
    times: { quran: "25:99", parents: "19:00" },
    place: { lat: 23.8, lng: 90.4, label: "ঢাকা", tz: "Not/AZone" },
    tone: "evil",
    hijriAdjust: 9,
  });
  assert.deepEqual(s.deeds, ["salah", "x".repeat(32)]);
  assert.deepEqual(s.times, { parents: "19:00" });
  assert.equal(s.place, null);
  assert.equal(s.tone, "warning");
  assert.equal(s.hijriAdjust, 2);
});

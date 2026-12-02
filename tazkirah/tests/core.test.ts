import { test } from "node:test";
import assert from "node:assert/strict";
import { citationNumber, parseRef } from "@/lib/refs";
import { normalizeArabic, quoteExcerpt } from "@/lib/arabic";
import { bnHadithNumber, citeBn, parseHadithNumber } from "@/lib/citation";
import { zonedTime, ymdIn, addDays, weekday } from "@/lib/time";
import { classifyGrade, gradeBn, gradeDisagreement, graderBn, summarizeGrades } from "@/lib/grades";
import { sanitizeSettings } from "@/lib/settings";
import { chainPrefix } from "@/components/passage";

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

test("grades: batil and mursal are weak, '-' is no grading, the majority and severe gradings count", () => {
  assert.equal(classifyGrade("Batil"), "daif");
  assert.equal(classifyGrade("Mursal"), "daif");
  assert.equal(classifyGrade("Sahih Isnaad Mursal"), "daif"); // malik 146: never "মাওকূফ/মাকতূ"
  assert.equal(classifyGrade("Mauquf Sahih"), "mauquf");
  // nasai 105: Abu Ghuddah "-", Zubair Ali Zai sahih
  assert.equal(summarizeGrades([{ name: "Abu Ghuddah", grade: "-" }, { name: "Zubair Ali Zai", grade: "Sahih" }]), "sahih");
  // abudawud 3314: Al-Albani sahih, two others da'if
  const abudawud3314 = [
    { name: "Al-Albani", grade: "Sahih" },
    { name: "Shuaib Al Arnaut", grade: "Daif" },
    { name: "Zubair Ali Zai", grade: "Daif" },
  ];
  assert.equal(summarizeGrades(abudawud3314), "daif");
  // one dissent against two sound gradings keeps Al-Albani's verdict
  assert.equal(summarizeGrades([{ name: "Al-Albani", grade: "Hasan" }, { name: "Ahmad Muhammad Shakir", grade: "Sahih" }, { name: "Zubair Ali Zai", grade: "Daif" }]), "hasan");
  // any very weak / fabricated / munkar / batil grading rules it out
  assert.equal(summarizeGrades([{ name: "Al-Albani", grade: "Sahih" }, { name: "Zubair Ali Zai", grade: "Sahih" }, { name: "Muhammad Fouad Abd al-Baqi", grade: "Batil" }]), "daif");
  assert.equal(summarizeGrades([{ name: "Abu Ghuddah", grade: "-" }]), "unknown");
  assert.equal(gradeDisagreement(abudawud3314), "উপরের মুহাদ্দিসদের বেশির ভাগ একে যঈফ বলেছেন।");
  assert.equal(gradeDisagreement([{ name: "Al-Albani", grade: "Sahih" }]), null);
});

test("grades read in Bengali, with Bengali digits", () => {
  assert.equal(gradeBn("Sahih - Agreed Upon"), "সহীহ - মুত্তাফাকুন আলাইহি");
  assert.equal(gradeBn("Sahih Bukhari (7284، 7285) Sahih Muslim (20)"), "সহীহ বুখারী (৭২৮৪, ৭২৮৫) সহীহ মুসলিম (২০)");
  assert.equal(gradeBn("Sahih Muslim (274 After  421)"), "সহীহ মুসলিম (২৭৪, ৪২১-এর পরে)");
  assert.equal(gradeBn("Sahih - Bukhari And Muslim"), "সহীহ - বুখারী ও মুসলিম");
  assert.equal(gradeBn("Batil"), "বাতিল");
  for (const g of ["Sahih Bukhari (1891 Mukhtasar) Sahih Muslim (11)", "Sahih  Witness Sahih Muslim (843/ 312)", "Sahih Bukhari (6178) Sahih Muslim (Through Last 1735)", "Isnaad Malool", "Mauquf Sahih Lighairihi"]) {
    assert.doesNotMatch(gradeBn(g), /[A-Za-z0-9]/, g);
  }
  assert.equal(graderBn("Salim al-Hilali"), "সালিম আল-হিলালী");
});

test("hadith numbers: all 26 chain letters, and numbers typed in Bengali", () => {
  assert.equal(bnHadithNumber("1211u"), "১২১১প");
  assert.equal(bnHadithNumber("1211z"), "১২১১য");
  assert.equal(bnHadithNumber("82t"), "৮২ন");
  assert.equal(parseHadithNumber("৮২ক"), "82a");
  assert.equal(parseHadithNumber(" 82 A "), "82a");
  assert.equal(parseHadithNumber("০৫২৭"), "527");
  assert.equal(parseHadithNumber("১২১১প"), "1211u");
  assert.equal(parseHadithNumber("১২১১য"), "1211z");
  assert.equal(parseHadithNumber("82aa"), null);
  assert.equal(parseHadithNumber("বুখারী"), null);
  for (const l of "abcdefghijklmnopqrstuvwxyz") assert.equal(parseHadithNumber(bnHadithNumber(`7${l}`)), `7${l}`);
});

test("the chain is dimmed only when the text before the dots is a bare chain", () => {
  // muslim: "narrator (rahimahullah) ... Companion" — the chain
  assert.equal(chainPrefix("কুতায়বা ইবনু সাঈদ (রহঃ) ... আবূ হুরায়রা (রাঃ) থেকে বর্ণিত।"), "কুতায়বা ইবনু সাঈদ (রহঃ) ... ");
  // bukhari 865: the Prophet's words come first, the dots elide a later chain
  const b865 = "ইবনু ‘উমার (রাযি.) হতে বর্ণিত। নবী সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম বলেছেনঃ যদি তোমাদের স্ত্রীরা রাতের বেলা মসজিদে আসতে চায় তাহলে তাদের অনুমতি দিবে। শু‘বাহ (রহ.)..... ‘আমাশ (রহ.) হতে হাদীস বর্ণনায় ইবনু ‘উমার (রাযি.)-এর অনুসরণ করেছেন।";
  assert.equal(chainPrefix(b865), null);
  assert.equal(chainPrefix("কোন বিন্দু নেই এমন লেখা"), null);
});

test("the Arabic excerpt shows the quoted words, not the chain", () => {
  const ayah = normalizeArabic("وَأَقِمِ الصَّلَاةَ طَرَفَيِ النَّهَارِ وَزُلَفًا مِّنَ اللَّيْلِ ۚ إِنَّ الْحَسَنَاتِ يُذْهِبْنَ السَّيِّئَاتِ");
  const chain = Array.from({ length: 40 }, () => "أَخْبَرَنَا فُلَانٌ عَنْ فُلَانٍ").join(" ");
  const hadith = `${chain} قَالَ ثُمَّ قَرَأَ # وَأَقِمِ الصَّلاةَ طَرَفَيِ النَّهَارِ وَزُلَفًا مِنَ اللَّيْلِ # وَذَكَرَ الْحَدِيثَ`;
  const ex = quoteExcerpt(hadith, ayah, 120);
  assert.ok(ex.startsWith("… ") && ex.includes("وَأَقِمِ الصَّلاةَ طَرَفَيِ النَّهَارِ"), ex);
  assert.ok(ex.length <= 124, ex);
  // no four-word match: the end of the text, where the wording is
  const tail = quoteExcerpt(hadith, normalizeArabic("قُلْ هُوَ اللَّهُ أَحَدٌ اللَّهُ الصَّمَدُ"), 120);
  assert.ok(tail.startsWith("… ") && tail.endsWith("وَذَكَرَ الْحَدِيثَ") && tail.length <= 122, tail);
});

test("settings from clients are sanitised", () => {
  const s = sanitizeSettings({
    deeds: ["salah", 5, "x".repeat(200), "constructor", "__proto__", "salah"],
    times: { quran: "25:99", parents: "19:00" },
    place: { lat: 23.8, lng: 90.4, label: "ঢাকা", tz: "Not/AZone" },
    tone: "evil",
    hijriAdjust: 9,
  });
  assert.deepEqual(s.deeds, ["salah"]); // only real deeds, once each
  assert.deepEqual(s.times, { parents: "19:00" });
  assert.equal(s.place, null);
  assert.equal(s.tone, "warning");
  assert.equal(s.hijriAdjust, 2);
});

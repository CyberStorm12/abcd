import { test } from "node:test";
import assert from "node:assert/strict";
import { parseJump } from "@/lib/search-shared";
import { COLLECTIONS } from "@/content/collections";

const N = (s: string) => s.normalize("NFC");
function jumps(q: string, href: string, label?: string) {
  const j = parseJump(q);
  assert.equal(j?.href, href, q);
  if (label) assert.equal(N(j!.label), N(label), q);
}

test("ayah jumps show the surah's name in Bengali digits", () => {
  jumps("২:২৫৫", "/quran/2#255", "সূরা আল-বাকারা ২:২৫৫");
  jumps("2:255", "/quran/2#255", "সূরা আল-বাকারা ২:২৫৫");
  jumps("সূরা আল-বাকারা ২:২৫৫", "/quran/2#255", "সূরা আল-বাকারা ২:২৫৫");
  jumps("সূরা ২, আয়াত ২৫৫", "/quran/2#255", "সূরা আল-বাকারা ২:২৫৫");
  jumps("surah 2 ayah 255", "/quran/2#255");
  jumps("সূরা আল-কালাম ৬৮:৪২–৪৩", "/quran/68#42", "সূরা আল-কালাম ৬৮:৪২–৪৩");
  jumps("সূরা ৩৬", "/quran/36", "সূরা ইয়াসীন (৩৬)");
  jumps("surah 36", "/quran/36", "সূরা ইয়াসীন (৩৬)");
});

test("a surah named in words: its own number opens it, any other number is one of its ayahs", () => {
  jumps("সূরা ইয়াসীন ৩৬", "/quran/36", "সূরা ইয়াসীন (৩৬)");
  jumps("সূরা নং ৩৬", "/quran/36");
  jumps("সূরা বাকারা, আয়াত ৪৫", "/quran/2#45", "সূরা আল-বাকারা ২:৪৫");
  jumps("সুরা নিসা ৩৬", "/quran/4#36");
  jumps("সূরা ফাতিহা ৫", "/quran/1#5");
  jumps("সূরা হুজুরাত ১২", "/quran/49#12", "সূরা আল-হুজুরাত ৪৯:১২");
  jumps("সূরা কাহফ ১০", "/quran/18#10");
  // a name not known, or an ayah the named surah doesn't have: no jump, never a wrong one
  for (const q of ["সূরা আল-ইমরান ১০৪", "surah mulk 1", "সূরা ফাতিহা ৮", "সূরা কলম ৫০০"]) assert.equal(parseJump(q), null, q);
});

test("a surah's own name without the word সূরা jumps the same way, and a book's name still wins", () => {
  jumps("বাকারা ২৫৫", "/quran/2#255", "সূরা আল-বাকারা ২:২৫৫");
  jumps("আল-বাকারা ২৫৫", "/quran/2#255");
  jumps("বাকারা আয়াত ২৫৫", "/quran/2#255");
  jumps("কাহফ ১০", "/quran/18#10");
  jumps("নূর ৩৫", "/quran/24#35");
  jumps("ইয়াসীন ৩৬", "/quran/36", "সূরা ইয়াসীন (৩৬)");
  jumps("বুখারী ৫২৭", "/hadith/bukhari/527");
  // an ayah the surah doesn't have, a hadith-style number, a name that isn't a surah's, or no number: no jump
  for (const q of ["ফাতিহা ৮", "বাকারা ৮২ক", "বাকারাহ ২৫৫", "কাহফ", "আয়াত ২৫৫", "আল ২৫৫"]) assert.equal(parseJump(q), null, q);
});

test("an ayah the surah doesn't have opens the surah", () => {
  jumps("১১৪:৭", "/quran/114", "সূরা আন-নাস (১১৪)");
  jumps("2:0", "/quran/2", "সূরা আল-বাকারা (২)");
  jumps("2:999", "/quran/2");
  jumps("১১৪:৬", "/quran/114#6");
  assert.equal(parseJump("115:1"), null);
  assert.equal(parseJump("সূরা ১১৫"), null);
});

test("hadith jumps take the app's own citations and common spellings", () => {
  jumps("সহীহ মুসলিম ৮২ক", "/hadith/muslim/82a", "সহীহ মুসলিম ৮২ক");
  jumps("মুসলিম ৮২ক", "/hadith/muslim/82a");
  jumps("মুসলিম ৮২খ", "/hadith/muslim/82b");
  jumps("muslim 82 a", "/hadith/muslim/82a");
  jumps("muslim 82a", "/hadith/muslim/82a");
  jumps("মুসলিম ১২১১প", "/hadith/muslim/1211u");
  jumps("বুখারী ৫২৭", "/hadith/bukhari/527", "সহীহ বুখারী ৫২৭");
  for (const q of ["বুখারি ৫২৭", "বোখারী ৫২৭", "বুখারী শরীফ ৫২৭", "বুখারী-৫২৭", "বুখারী হাদিস ৫২৭", "বুখারী হাদিস নং ৫২৭", "সহীহ বুখারী, হাদিস ৫২৭", "sahih bukhari 527", "bukhari:527"])
    jumps(q, "/hadith/bukhari/527");
  for (const q of ["তিরমিজি ২৬২১", "তিরমিযি ২৬২১", "তিরমিজী ২৬২১", "তিরমিযী ২৬২১", "tirmizi 2621"]) jumps(q, "/hadith/tirmidhi/2621");
  for (const q of ["আবূ দাউদ ৪", "আবূ দাঊদ ৪", "আবু দাউদ ৪", "abu daud 4", "abu dawood 4"]) jumps(q, "/hadith/abudawud/4");
  for (const q of ["নাসাই ১০৫", "নাসায়ী ১০৫", "নাসাঈ ১০৫"]) jumps(q, "/hadith/nasai/105");
  for (const q of ["ইবনু মাজাহ ৪", "ইবনে মাজাহ ৪", "ibn majah 4", "ibn maja 4"]) jumps(q, "/hadith/ibnmajah/4");
  for (const q of ["আহমদ ৫", "আহমাদ ৫"]) jumps(q, "/hadith/ahmad/5");
  jumps("হাদীসে কুদসী (৪০) ৩", "/hadith/qudsi/3");
  jumps("শামায়েলে তিরমিযী ৫", "/hadith/shamail/5");
});

test("every book is found by its own names", () => {
  for (const c of COLLECTIONS) {
    for (const name of [c.slug, c.short, c.bn, c.en]) jumps(`${name} 7`, `/hadith/${c.slug}/7`);
  }
});

test("no jump when the book is unclear or there is no number", () => {
  for (const q of ["সুনান ৪", "আরবাঈন ১", "নামাজ", "নামাজ ৫", "বুখারী ০", "বুখারী", "bukhari 527 528", "১০ ২০", "#527", ""])
    assert.equal(parseJump(q), null, q);
});

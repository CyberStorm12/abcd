/**
 * Numbers as voice control hears them (src/lib/voice/numbers.ts): Bengali and ASCII digits, Bengali words from
 * শূন্য to নিরানব্বই with their irregular forms, শো and হাজার, ordinals, English words, and where a number stands
 * among the words heard. Also the spelling folds and the days, para and surah readings built on them.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { heardWords, foldWord } from "@/lib/voice/normalize";
import { numbersIn, parseNumber, readNumberAt } from "@/lib/voice/numbers";
import { daysSaid, paraSaid } from "@/lib/voice/slots";
import { findSurah } from "@/lib/voice/surahs";

const keys = (text: string) => heardWords(text).words.map((w) => w.key);

test("digits, Bengali and ASCII", () => {
  const cases: [string, number][] = [
    ["০", 0],
    ["৩০", 30],
    ["30", 30],
    ["২৫৫", 255],
    ["১২২৫", 1225],
    ["1225", 1225],
  ];
  for (const [said, n] of cases) assert.equal(parseNumber(said), n, said);
});

test("Bengali number words, the irregular ones too", () => {
  const cases: [string, number][] = [
    ["শূন্য", 0],
    ["এক", 1],
    ["দুই", 2],
    ["দু", 2],
    ["তিন", 3],
    ["চার", 4],
    ["পাঁচ", 5],
    ["ছয়", 6],
    ["সাত", 7],
    ["আট", 8],
    ["নয়", 9],
    ["দশ", 10],
    ["এগারো", 11],
    ["বারো", 12],
    ["উনিশ", 19],
    ["বিশ", 20],
    ["একুশ", 21],
    ["পঁচিশ", 25],
    ["ঊনত্রিশ", 29],
    ["উনত্রিশ", 29],
    ["ত্রিশ", 30],
    ["তিরিশ", 30],
    ["পঁয়ত্রিশ", 35],
    ["চল্লিশ", 40],
    ["পঞ্চাশ", 50],
    ["পঞ্চান্ন", 55],
    ["ষাট", 60],
    ["চৌষট্টি", 64],
    ["সত্তর", 70],
    ["আশি", 80],
    ["ছিয়াশি", 86],
    ["সাতাশি", 87],
    ["নব্বই", 90],
    ["আটানব্বই", 98],
    ["নিরানব্বই", 99],
  ];
  for (const [said, n] of cases) assert.equal(parseNumber(said), n, said);
});

test("শো and হাজার, দেড় and আড়াই", () => {
  const cases: [string, number][] = [
    ["একশো", 100],
    ["একশ", 100],
    ["একশত", 100],
    ["একশো দশ", 110],
    ["দুশো", 200],
    ["তিনশো", 300],
    ["দুইশো পঞ্চান্ন", 255],
    ["দেড়শো", 150],
    ["আড়াইশো", 250],
    ["সাড়ে তিনশো", 350],
    ["এক হাজার", 1000],
    ["এক হাজার দুইশো পঁচিশ", 1225],
  ];
  for (const [said, n] of cases) assert.equal(parseNumber(said), n, said);
});

test("ordinals and counted things", () => {
  const cases: [string, number][] = [
    ["প্রথম", 1],
    ["দ্বিতীয়", 2],
    ["তৃতীয়", 3],
    ["চতুর্থ", 4],
    ["পঞ্চম", 5],
    ["ষষ্ঠ", 6],
    ["দশম", 10],
    ["১ম", 1],
    ["২য়", 2],
    ["৩০তম", 30],
    ["ত্রিশতম", 30],
    ["একটা", 1],
    ["দুইটা", 2],
    ["দুটো", 2],
    ["তিনটা", 3],
  ];
  for (const [said, n] of cases) assert.equal(parseNumber(said), n, said);
});

test("English number words", () => {
  const cases: [string, number][] = [
    ["one", 1],
    ["twelve", 12],
    ["twenty five", 25],
    ["twenty-five", 25],
    ["sixty", 60],
    ["ninety nine", 99],
    ["one hundred", 100],
    ["a hundred", 100],
    ["one hundred and ten", 110],
    ["two hundred fifty five", 255],
    ["two thousand", 2000],
    ["first", 1],
    ["third", 3],
    ["5th", 5],
    ["thirtieth", 30],
  ];
  for (const [said, n] of cases) assert.equal(parseNumber(said), n, said);
});

test("words that are no number", () => {
  // "একটু" reads like "এক" with a classifier, "আছি" folds like "আশি": neither is a number
  for (const said of ["", "সূরা", "নামাজ", "হাজার", "thousand", "আসর", "একটু", "আছি"]) assert.equal(parseNumber(said), null, said);
});

test("where a number stands among the words", () => {
  assert.deepEqual(numbersIn(keys("বাকারা ২৫৫ খোলো")), [{ value: 255, start: 1, end: 2, ordinal: false }]);
  const n = numbersIn(keys("সূরা বাকারার দুইশো পঞ্চান্ন নম্বর আয়াত"));
  assert.equal(n.length, 1);
  assert.equal(n[0].value, 255);
  assert.equal(n[0].start, 2);
  assert.equal(readNumberAt(keys("তিন দিন রিমাইন্ডার বন্ধ"), 0)?.value, 3);
  assert.equal(readNumberAt(keys("তিন দিন রিমাইন্ডার বন্ধ"), 1), null);
});

test("spelling folds: one key for the ways a word is written", () => {
  const same = (a: string, b: string) => assert.equal(foldWord(a), foldWord(b), `${a} ~ ${b}`);
  same("ইয়াসিন", "ইয়াসীন");
  same("ইয়াসিন", "ইয়াছিন");
  same("পড়েছি", "পরেছি");
  same("নামাজ", "নামায");
  same("কুরআন", "কোরআন");
  same("যোহর", "জোহর");
  assert.notEqual(foldWord("আসর"), foldWord("আসার"));
});

test("days said, as a count or as 'for today'", () => {
  const days = (text: string) => daysSaid(heardWords(text).words);
  assert.equal(days("তিন দিন")?.value, 3);
  assert.equal(days("দুদিন রিমাইন্ডার বন্ধ")?.value, 2);
  assert.equal(days("এক সপ্তাহ")?.value, 7);
  assert.equal(days("দুই সপ্তাহের জন্য")?.value, 14);
  assert.equal(days("এক মাস")?.value, 30);
  assert.equal(days("for a week")?.value, 7);
  assert.equal(days("for 3 days")?.value, 3);
  const today = days("আজকের জন্য রিমাইন্ডার বন্ধ");
  assert.equal(today?.value, 1);
  assert.equal(today?.today, true);
  assert.equal(days("কাল পর্যন্ত")?.value, 2);
  // "আজ থেকে" says when, not how long
  assert.equal(days("আজ থেকে খতম শুরু করো"), null);
  assert.equal(days("রিমাইন্ডার বন্ধ রাখো"), null);
});

test("para said, by number or by name", () => {
  const para = (text: string) => paraSaid(heardWords(text).words)?.value ?? null;
  assert.equal(para("৩০ নম্বর পারা"), 30);
  assert.equal(para("পারা ১৫"), 15);
  assert.equal(para("আমপারা"), 30);
  assert.equal(para("শেষ পারা"), 30);
  assert.equal(para("প্রথম পারা"), 1);
  assert.equal(para("juz amma"), 30);
  assert.equal(para("৩১ নম্বর পারা"), null);
});

test("surahs by name, by number, and with an ayah past the surah's end", () => {
  const surah = (text: string, quranWord = true) => {
    const hit = findSurah(heardWords(text).words, quranWord);
    return hit && { surah: hit.surah, ayah: hit.ayah, options: hit.options };
  };
  assert.deepEqual(surah("সূরা কাহফ"), { surah: 18, ayah: null, options: [18] });
  assert.deepEqual(surah("সূরা ৩৬"), { surah: 36, ayah: null, options: [36] });
  assert.deepEqual(surah("৩৬ নম্বর সূরা"), { surah: 36, ayah: null, options: [36] });
  assert.deepEqual(surah("বাকারা ২৫৫"), { surah: 2, ayah: 255, options: [2] });
  assert.deepEqual(surah("2:255"), { surah: 2, ayah: 255, options: [2] });
  // আল-ফাতিহার ৭ আয়াত: ৮ নেই, তাই সূরাটি শুরু থেকে খোলে
  assert.deepEqual(surah("সূরা ফাতিহা ৮ নম্বর আয়াত"), { surah: 1, ayah: null, options: [1] });
  assert.deepEqual(surah("কাফ")?.options, [18, 50]);
  // the word আয়াত is no surah's name, nor is a prayer's name without সূরা
  assert.equal(surah("আয়াত ২০"), null);
  assert.equal(surah("আসর কখন", false), null);
  assert.equal(surah("সূরা আসর")?.surah, 103);
});

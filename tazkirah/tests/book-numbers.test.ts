import { test } from "node:test";
import assert from "node:assert/strict";
import { checkBookNumbers, parseBookNumbers } from "../scripts/data/book-numbers";
import { bookNumbersLine, bookQueryLabel, lookupBookIndex, parseBookQuery, type BookIndex } from "@/lib/book-numbers";
import { bookNumbersOf, corpus, findByBookNumber } from "@/server/corpus";

const N = (s: string) => s.normalize("NFC");
const nums = (text: string) => parseBookNumbers(N(text)).map((m) => [m.edition, m.nums, m.part]);

test("the printed books' numbers are read from the brackets the sources end with", () => {
  // bukhari:739, muslim:596a, bukhari:1, bukhari:298 as the corpus writes them
  assert.deepEqual(nums("… বর্ণনা করেছেন।* (আধুনিক প্রকাশনীঃ ৬৯৫, ইসলামিক ফাউন্ডেশনঃ)"), [["ap", [695], null]]);
  assert.deepEqual(nums("… পাঠ করা। (ইসলামী ফাউন্ডেশন ১২২৫, ইসলামীক সেন্টার)"), [["if", [1225], null]]);
  assert.deepEqual(nums("… আহমাদ ১৬৮) ( আধুনিক প্রকাশনী- ১, ইসলামিক ফাউন্ডেশন)"), [["ap", [1], null]]);
  assert.deepEqual(nums("… আহমাদ ২৬৫৮৭) (আ.প্র. ২৮৯, ই.ফা)"), [["ap", [289], null]]);
  // both books, with the part of the printed hadith (bukhari:4, bukhari:485)
  assert.deepEqual(nums("(আধুনিক প্রকাশনীঃ ৩ শেষাংশ, ইসলামিক ফাউন্ডেশনঃ ৩ শেষাংশ)"), [
    ["ap", [3], "শেষাংশ"],
    ["if", [3], "শেষাংশ"],
  ]);
  assert.deepEqual(nums("(আধুনিক প্রকাশনীঃ৪৬২ দ্বিতীয় অংশ, ইসলামিক ফাউন্ডেশনঃ ৪৬৮ দ্বিতীয় অংশ)"), [
    ["ap", [462], "দ্বিতীয় অংশ"],
    ["if", [468], "দ্বিতীয় অংশ"],
  ]);
  // a range, whole or with the shared digits left out (bukhari:2022, bukhari:1953)
  assert.deepEqual(nums("(আধুনিক প্রকাশনীঃ ১৮৭৯-১৮৮০, ইসলামিক ফাউন্ডেশনঃ)"), [["ap", [1879, 1880], null]]);
  assert.deepEqual(nums("(আধুনিক প্রকাশনীঃ ১৮১৩-১৪, ইসলামিক ফাউন্ডেশনঃ)"), [["ap", [1813, 1814], null]]);
  // a volume before the number (muslim:223, muslim:1979a), English digits
  assert.deepEqual(nums("(ইসলামিক ফাউন্ডেশনঃ ২য় খণ্ড, ৪২৫; ইসলামিক সেন্টারঃ)"), [["if", [425], null]]);
  assert.deepEqual(nums("(ইসলামিক ফাউন্ডেশন ৬ষ্ঠ খণ্ড-৪৯৬৪, ইসলামিক সেন্টার ৪৯৭১)"), [["if", [4964], null]]);
  assert.deepEqual(nums("(Islamic) (ইসলামিক ফাউন্ডেশন 1225, ইসলামিক সেন্টার)"), [["if", [1225], null]]);
});

test("nothing is read where the bracket gives no hadith number", () => {
  // "নাই", an empty label, chapter and page numbers
  assert.deepEqual(nums("(আধুনিক প্রকাশনীঃ নাই, ইসলামিক ফাউন্ডেশনঃ নাই) (২৩৭০, মুসলিম ৩২/৯ হাঃ)"), []);
  assert.deepEqual(nums("(ইসলামিক ফাউন্ডেশনঃ)"), []);
  assert.deepEqual(nums("(আধুনিক প্রকাশনীঃ অনুচ্ছেদ ৫৯, ইসলামিক ফাউন্ডেশনঃ)"), []);
  assert.deepEqual(nums("(আধুনিক প্রকাশনীঃ অনুচ্ছেদ পৃঃ ৪৯, ইসলামিক ফাউন্ডেশনঃ)"), []);
  assert.deepEqual(nums("(আধুনিক প্রকাশনীঃ ১০০, ইসলামিক ফাউন্ডেশনঃ ১৭২ অনুচ্ছেদ)"), [["ap", [100], null]]);
  // the Islamic Centre's numbers are not the Foundation's
  assert.deepEqual(nums("(ইসলামিক ফাউন্ডেশন ৪৯৬৪, ইসলামিক সেন্টার ৪৯৭১)"), [["if", [4964], null]]);
});

test("a number far out of line with its neighbours is dropped, never corrected", () => {
  const rows = [100, 101, 102, 103, 104, 1050, 106, 107, 108, 109].map((n, i) => ({
    ref: String(i + 1),
    mentions: [{ edition: "ap" as const, nums: [n], part: null }],
  }));
  const { kept, dropped } = checkBookNumbers(rows, "bukhari");
  assert.deepEqual(
    dropped.map((d) => [d.ref, d.num]),
    [["6", 1050]],
  );
  assert.equal(kept.length, 9);
  assert.ok(!kept.some((k) => k.num === 1050 || k.num === 105));
});

test("book-number queries: the collection, the book and the number", () => {
  const q = (s: string) => parseBookQuery(s);
  assert.deepEqual(q("বুখারী আধুনিক ৬৯৫"), { collection: "bukhari", edition: "ap", num: 695 });
  assert.deepEqual(q("বুখারি আধুনিক প্রকাশনী ৬৯৫"), { collection: "bukhari", edition: "ap", num: 695 });
  assert.deepEqual(q("বুখারী আ.প্র. ৬৯৫"), { collection: "bukhari", edition: "ap", num: 695 });
  assert.deepEqual(q("bukhari ap 695"), { collection: "bukhari", edition: "ap", num: 695 });
  assert.deepEqual(q("বুখারী শরীফ আধুনিক প্রকাশনী হাদিস নং ৬৯৫"), { collection: "bukhari", edition: "ap", num: 695 });
  assert.deepEqual(q("মুসলিম ইফা ১২২৫"), { collection: "muslim", edition: "if", num: 1225 });
  assert.deepEqual(q("মুসলিম শরীফ ইফাবা ১২২৫"), { collection: "muslim", edition: "if", num: 1225 });
  assert.deepEqual(q("সহীহ মুসলিম, ইসলামী ফাউন্ডেশন, হাদিস নং ১২২৫"), { collection: "muslim", edition: "if", num: 1225 });
  assert.deepEqual(q("মুসলিম (ইসলামিক ফাউন্ডেশন) 1225"), { collection: "muslim", edition: "if", num: 1225 });
  assert.deepEqual(q("Muslim IF 1225"), { collection: "muslim", edition: "if", num: 1225 });
  // the book alone: every collection that has it
  assert.deepEqual(q("আধুনিক ৬৯৫"), { collection: null, edition: "ap", num: 695 });
  assert.deepEqual(q("ইফা ১২২৫"), { collection: null, edition: "if", num: 1225 });
  // not book numbers: the app's own numbering, plain words, a Latin "if" without a book's name
  for (const s of ["বুখারী ৬৯৫", "নামাজ ১২", "what if 5", "if 5", "IF 1225", "আধুনিক যুগ", "বুখারী আধুনিক", "মুসলিম ইফা ১২২৫ নামাজ"]) assert.equal(q(s), null, s);
  assert.equal(bookQueryLabel({ collection: "bukhari", edition: "ap", num: 695 }, "সহীহ বুখারী"), "সহীহ বুখারী, আধুনিক প্রকাশনী ৬৯৫");
});

test("the app's lookup files and the hadith page's line", () => {
  const index: Partial<Record<"bukhari" | "muslim", BookIndex>> = {
    bukhari: { ap: { "695": ["739"], "462": ["484|প্রথমাংশ", "485|দ্বিতীয় অংশ"] } },
    muslim: { if: { "1225": ["596a"] } },
  };
  assert.deepEqual(lookupBookIndex(index, { collection: "bukhari", edition: "ap", num: 695 }), [{ collection: "bukhari", ref: "739", part: null }]);
  assert.deepEqual(lookupBookIndex(index, { collection: null, edition: "if", num: 1225 }), [{ collection: "muslim", ref: "596a", part: null }]);
  assert.deepEqual(
    lookupBookIndex(index, { collection: "bukhari", edition: "ap", num: 462 }).map((h) => h.part),
    ["প্রথমাংশ", "দ্বিতীয় অংশ"],
  );
  assert.deepEqual(lookupBookIndex(index, { collection: "muslim", edition: "ap", num: 695 }), []);
  assert.equal(bookNumbersLine([{ e: "ap", n: 695 }]), "আধুনিক প্রকাশনী ৬৯৫");
  assert.equal(
    bookNumbersLine([
      { e: "if", n: 3, p: "শেষাংশ" },
      { e: "ap", n: 3, p: "শেষাংশ" },
    ]),
    "আধুনিক প্রকাশনী ৩ (শেষাংশ) · ইসলামিক ফাউন্ডেশন ৩ (শেষাংশ)",
  );
  assert.equal(
    bookNumbersLine([
      { e: "ap", n: 1813 },
      { e: "ap", n: 1814 },
      { e: "ap", n: 1815 },
    ]),
    "আধুনিক প্রকাশনী ১৮১৩–১৮১৫",
  );
  assert.equal(bookNumbersLine([]), null);
  assert.equal(bookNumbersLine(undefined), null);
});

test("the corpus maps the printed numbers to its records", { skip: !hasBooks() }, () => {
  assert.deepEqual(findByBookNumber({ collection: "bukhari", edition: "ap", num: 695 }), [{ collection: "bukhari", ref: "739", part: null }]);
  assert.deepEqual(findByBookNumber({ collection: "muslim", edition: "if", num: 1225 })?.map((h) => h.ref), ["596a"]);
  assert.deepEqual(findByBookNumber({ collection: "muslim", edition: "if", num: 149 })?.map((h) => h.ref), ["82a"]);
  // one printed hadith over several records, each listed once, in the book's order
  const split = findByBookNumber({ collection: "bukhari", edition: "ap", num: 462 })!;
  assert.deepEqual(
    split.map((h) => h.ref),
    ["484", "485", "486", "487", "488", "489", "490", "491", "492"],
  );
  assert.equal(split[0].part, "প্রথমাংশ");
  assert.deepEqual(findByBookNumber({ collection: "bukhari", edition: "ap", num: 99999 }), []);
  // a book named without the collection: Muslim's Foundation number, and Bukhari's where its text gives one
  assert.ok(findByBookNumber({ collection: null, edition: "if", num: 1225 })!.some((h) => h.collection === "muslim" && h.ref === "596a"));
  assert.deepEqual(bookNumbersOf("bukhari", "739"), [{ e: "ap", n: 695 }]);
  assert.deepEqual(bookNumbersOf("bukhari", "4"), [
    { e: "ap", n: 3, p: "শেষাংশ" },
    { e: "if", n: 3, p: "শেষাংশ" },
  ]);
  // how much the sources give: nearly all of Bukhari in আধুনিক প্রকাশনী, of Muslim in ইসলামিক ফাউন্ডেশন
  const count = (c: string, e: string) =>
    (corpus().prepare(`SELECT COUNT(DISTINCT ref) n FROM hadith_book WHERE collection = ? AND edition = ?`).get(c, e) as { n: number }).n;
  assert.ok(count("bukhari", "ap") > 6900, String(count("bukhari", "ap")));
  assert.ok(count("muslim", "if") > 7000, String(count("muslim", "if")));
  assert.ok(count("bukhari", "if") > 200 && count("bukhari", "if") < 400, String(count("bukhari", "if")));
});

function hasBooks(): boolean {
  try {
    return Boolean(corpus().prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'hadith_book'`).get());
  } catch {
    return false;
  }
}

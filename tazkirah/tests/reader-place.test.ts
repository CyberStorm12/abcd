import { test } from "node:test";
import assert from "node:assert/strict";
import { ayahCopyText, hashAyah, readingIndex, shownTranslation, shownTranslator, takeReadIntent, willRead } from "@/components/quran-reader";
import { bookmarkList, isAyah } from "@/components/quran-index";

/** Ayahs per surah: the real counts of the first two, 50 for the rest (enough for these checks). */
const COUNTS = Array.from({ length: 114 }, (_, i) => (i === 0 ? 7 : i === 1 ? 286 : 50));

test("the copied ayah carries the translation shown and a Bengali citation", () => {
  const text = ayahCopyText("ٱللَّهُ لَآ إِلَٰهَ إِلَّا هُوَ", "আল্লাহ, তিনি ছাড়া কোনো সত্য ইলাহ নেই।", 2, 255);
  assert.equal(text, "ٱللَّهُ لَآ إِلَٰهَ إِلَّا هُوَ\n\nআল্লাহ, তিনি ছাড়া কোনো সত্য ইলাহ নেই।\n— সূরা আল-বাকারা ২:২৫৫");
  assert.doesNotMatch(text, /[0-9]/);
});

test("the translation shown is the chosen one once loaded, Zakaria's until then", () => {
  const zakaria = "যাকারিয়া ২";
  const alt = { taisirul: ["তাইসীরুল ১", "তাইসীরুল ২"], muhiuddin: [] as string[] };
  assert.equal(shownTranslation(alt, "zakaria", 2, zakaria), zakaria);
  assert.equal(shownTranslation(alt, "taisirul", 2, zakaria), "তাইসীরুল ২");
  assert.equal(shownTranslation({}, "taisirul", 2, zakaria), zakaria); // not loaded yet
  assert.equal(shownTranslation(alt, "muhiuddin", 2, zakaria), zakaria); // that ayah missing
  // the credit names what is on screen, not merely the setting
  assert.equal(shownTranslator({}, "taisirul"), "zakaria");
  assert.equal(shownTranslator(alt, "taisirul"), "taisirul");
  assert.equal(shownTranslator(alt, "zakaria"), "zakaria");
});

test("only an ayah of the surah counts as a link's #ayah", () => {
  assert.equal(hashAyah("#142", 286), 142);
  assert.equal(hashAyah("#1", 7), 1);
  assert.equal(hashAyah("#7", 7), 7);
  for (const bad of ["", "#", "#0", "#8", "#abc", "#1a", "#-1", "#0142", "142"]) assert.equal(hashAyah(bad, 7), null, bad);
});

test("the ayah being read is the first one still below the reading line", () => {
  const bottoms = [100, 200, 300, 400];
  const at = (line: number) => readingIndex(bottoms.length, (i) => bottoms[i], line);
  assert.equal(at(0), 0);
  assert.equal(at(99), 0);
  assert.equal(at(100), 1); // a bottom edge exactly on the line is done
  assert.equal(at(150), 1);
  assert.equal(at(399), 3);
  assert.equal(at(400), 3); // past the end: the last ayah
  assert.equal(at(5000), 3);
  assert.equal(readingIndex(1, () => 10, 50), 0);
});

test("after a jump the target ayah is the one read, even a pixel off either way", () => {
  // a jump puts the target's top at the reading top (scroll padding); the ayah before ends right there
  const top = 65;
  const line = top + 32;
  for (const drift of [-1, -0.5, 0, 0.5, 1]) {
    const bottoms = [top + drift - 400, top + drift, top + drift + 300, top + drift + 700];
    assert.equal(readingIndex(bottoms.length, (i) => bottoms[i], line), 2, `drift ${drift}`);
  }
});

test("only the links meant for reading move the reading place", () => {
  assert.equal(takeReadIntent(2), false); // a search, reminder or other link
  willRead(2);
  assert.equal(takeReadIntent(2), true);
  assert.equal(takeReadIntent(2), false); // used once
  willRead(2);
  assert.equal(takeReadIntent(3), false); // another surah opened
  assert.equal(takeReadIntent(2), false);
  willRead(5);
  assert.equal(takeReadIntent(5, Date.now() + 20_000), true); // a slow page load still counts
  willRead(5);
  assert.equal(takeReadIntent(5, Date.now() + 31_000), false); // too old to be this opening
});

test("bookmarks list newest first, once each, and only real ayahs", () => {
  const keys = ["q:2:255", "q:1:1", "bad", 5, "q:2:255", "q:115:1", "q:2:287", "q:0:1", "q:1:7", "q:36:5"];
  assert.deepEqual(
    bookmarkList(keys, COUNTS).map((m) => m.key),
    ["q:36:5", "q:1:7", "q:2:255", "q:1:1"],
  );
  assert.deepEqual(bookmarkList(["q:2:255"], COUNTS), [{ key: "q:2:255", surah: 2, ayah: 255 }]);
  assert.deepEqual(bookmarkList(undefined, COUNTS), []);
  assert.deepEqual(bookmarkList(null, COUNTS), []);
  assert.deepEqual(bookmarkList([], COUNTS), []);
});

test("a saved reading place must be a real ayah", () => {
  assert.equal(isAyah({ surah: 2, ayah: 286 }, COUNTS), true);
  assert.equal(isAyah({ surah: 114, ayah: 1 }, COUNTS), true);
  assert.equal(isAyah({ surah: 2, ayah: 287 }, COUNTS), false);
  assert.equal(isAyah({ surah: 0, ayah: 1 }, COUNTS), false);
  assert.equal(isAyah({ surah: 115, ayah: 1 }, COUNTS), false);
  assert.equal(isAyah({ surah: "2", ayah: 1 }, COUNTS), false);
  assert.equal(isAyah({ surah: 2.5, ayah: 1 }, COUNTS), false);
  assert.equal(isAyah(null, COUNTS), false);
  assert.equal(isAyah(undefined, COUNTS), false);
});

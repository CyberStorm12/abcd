import { test } from "node:test";
import assert from "node:assert/strict";
import { pictureAllowed, shareCitation, shareText } from "@/lib/share-text";
import { MAX_PAGES, citationLines, fitScale } from "@/lib/share-image";
import { TRANSLATIONS } from "@/lib/settings";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import generated from "@/content/generated/duas.json";
import type { Duas } from "@/content/duas-types";
import { AdhkarIndex, DuaIndex, QuranDuaIndex } from "@/components/duas";

test("a hadith goes out with its grade; one a grader rules out, with that grader's words and no picture", () => {
  assert.equal(shareCitation({ citation: "সহীহ বুখারী ৭৩৯", grade: "sahih" }), "— সহীহ বুখারী ৭৩৯ (সহীহ)");
  const graded = [
    { name: "Al-Albani", grade: "Mawdu" },
    { name: "Zubair Ali Zai", grade: "Isnaad Da'if" },
  ];
  const cite = shareCitation({ citation: "সুনান ইবনে মাজাহ ১", grade: "daif", grades: graded });
  assert.equal(cite, "— সুনান ইবনে মাজাহ ১ (যঈফ; আলবানী: মাওযূ)");
  assert.equal(pictureAllowed({ grades: graded }), false);
  for (const severe of ["Very Da'if", "Munkar", "Batil", "Fabricated"]) {
    assert.equal(pictureAllowed({ grades: [{ name: "Al-Albani", grade: severe }] }), false, severe);
  }
  // weak, but not ruled out: the picture with its grade, as the page shows it
  assert.equal(pictureAllowed({ grades: [{ name: "Al-Albani", grade: "Da'if" }] }), true);
  assert.equal(shareCitation({ citation: "সুনান আবু দাউদ ২", grade: "daif", grades: [{ name: "Al-Albani", grade: "Da'if" }] }), "— সুনান আবু দাউদ ২ (যঈফ)");
  assert.equal(pictureAllowed({}), true);
  // the copy button's text is the share's: the grade is never left out
  assert.equal(
    shareText({ text: "লেখা", citation: "সুনান ইবনে মাজাহ ১", grade: "daif", grades: graded }),
    "লেখা\n\n— সুনান ইবনে মাজাহ ১ (যঈফ; আলবানী: মাওযূ)",
  );
});

test("an ayah goes out with the translation shown, by its name", () => {
  const t = TRANSLATIONS.taisirul.label;
  assert.equal(shareCitation({ citation: "সূরা আল-বাকারা ২:২৫৫", translation: t }), `— সূরা আল-বাকারা ২:২৫৫ (অনুবাদ: ${t})`);
  assert.equal(
    shareText({ ar: "ٱللَّهُ", text: "আল্লাহ", citation: "সূরা আল-বাকারা ২:২৫৫", quran: true, translation: TRANSLATIONS.zakaria.label }),
    `ٱللَّهُ\n\nআল্লাহ\n\n— সূরা আল-বাকারা ২:২৫৫ (অনুবাদ: ${TRANSLATIONS.zakaria.label})`,
  );
});

test("a picture's text size: one picture a little smaller, else split at the largest size, never the smallest", () => {
  // fits whole
  assert.equal(fitScale(() => 1), 1);
  // one picture at 0.9
  assert.equal(fitScale((s) => (s > 0.9 ? 2 : 1)), 0.9);
  // too long for one picture at any size we allow: two pictures at full size, not two at the smallest
  assert.equal(fitScale((s) => (s >= 0.8 ? 2 : 1)), 1);
  // four pictures at full size, three a little smaller
  assert.equal(fitScale((s) => (s === 1 ? MAX_PAGES + 1 : MAX_PAGES)), 0.95);
  // never below 0.85 (the Bengali at 34 px of 1080), even for one picture: beyond, the text as text
  const asked: number[] = [];
  assert.equal(
    fitScale((s) => {
      asked.push(s);
      return s < 0.85 ? 1 : MAX_PAGES + 1;
    }),
    null,
  );
  assert.ok(Math.min(...asked) >= 0.85, String(asked));
});

test("every share button on the dua pages names its own dua (TalkBack reads the name, not the card)", () => {
  const duas = generated as unknown as Duas;
  const names = (el: ReactElement) => {
    const html = renderToStaticMarkup(el);
    const named = [...html.matchAll(/aria-haspopup="dialog" aria-label="([^"]*)"/g)].map((m) => m[1]);
    // no share button left with only the sheet's own name
    assert.equal(named.length, html.split("শেয়ার</button>").length - 1);
    return named;
  };
  const pages: [string, string[]][] = [
    ["/dua", names(createElement(DuaIndex, { sections: duas.occasions }))],
    ["/adhkar", names(createElement(AdhkarIndex, { sections: duas.adhkar }))],
    ["/dua/quran", names(createElement(QuranDuaIndex, { items: duas.quran }))],
  ];
  for (const [page, n] of pages) {
    assert.ok(n.length >= 10, page);
    assert.deepEqual(n.filter((x, i) => n.indexOf(x) !== i), [], `${page}: two buttons with one name`);
  }
  // two duas from one hadith: the occasion tells them apart
  const dua = pages[0][1];
  assert.ok(dua.includes("ঘুমানোর সময় (সহীহ বুখারী ৬৩১২) শেয়ার"), dua.join(" / "));
  assert.ok(dua.includes("ঘুম থেকে জেগে (সহীহ বুখারী ৬৩১২) শেয়ার"));
  assert.ok(pages[2][1].includes("সূরা আল-বাকারা ২:২০১ শেয়ার"));
});

test("a long citation goes on more lines at the picture's foot: never cut, never under 30px", () => {
  // Tiro Bangla (the .display face) advances about 0.42 em a letter here (measured in Chromium)
  const measure = (t: string, px: number) => t.length * px * 0.42;
  const width = 864;
  assert.deepEqual(citationLines("— সুনান আবু দাউদ ৫০৮৮ (সহীহ)", width, measure), { size: 38, lines: ["— সুনান আবু দাউদ ৫০৮৮ (সহীহ)"] });
  const ayah = citationLines(`— সূরা আল-বাকারা ২:১২৭–১২৮ (অনুবাদ: ${TRANSLATIONS.zakaria.label})`, width, measure);
  assert.equal(ayah.lines.length, 1);
  assert.ok(ayah.size >= 30 && ayah.size < 38, String(ayah.size));
  // three surahs and the translation's name: 1133 px at the old 24 px floor, past the card's edge
  const three = `— সূরা আল-ইখলাস ১১২:১–৪, সূরা আল-ফালাক ১১৩:১–৫, সূরা আন-নাস ১১৪:১–৬ (অনুবাদ: ${TRANSLATIONS.zakaria.label})`;
  const long = citationLines(three, width, measure);
  assert.equal(long.size, 30);
  assert.ok(long.lines.length >= 2, JSON.stringify(long.lines));
  for (const l of long.lines) assert.ok(measure(l, 30) <= width, l);
  assert.equal(long.lines.join(" "), three);
});

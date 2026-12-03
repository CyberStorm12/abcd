import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NearSection, PasteIntro, RowList, pasteList, type Row } from "@/components/search-parts";
import { PASTE_MAX, pasteStrong, shareLabel } from "@/lib/search-fuzzy";

const row = (key: string, share: number | undefined, extra: Partial<Row> = {}): Row => ({
  key,
  href: `/x/${key}`,
  title: key,
  segs: [{ text: "…", hit: false }],
  share,
  ...extra,
});
const html = (rows: Row[]) => renderToStaticMarkup(createElement(RowList, { rows, script: "bn" }));

test("a pasted text's partial match still shows the record's grade, as the record's", () => {
  const weak = html([row("আবু দাউদ ১২", 0.55, { grade: "daif", missing: ["এক"] })]);
  assert.match(weak, /এই হাদিসের মান: <span[^>]*>যঈফ</);
  assert.match(weak, /প্রায় ৫৫% শব্দ/);
  // the words not in it are listed only for a record that holds (nearly) all of the text
  assert.doesNotMatch(weak, /এখানে নেই/);
  const strong = html([row("বুখারী ১", 0.9, { grade: "sahih", missing: ["এক"] })]);
  assert.match(strong, /বুখারী ১<\/span><span[^>]*>সহীহ</);
  assert.doesNotMatch(strong, /এই হাদিসের মান/);
  assert.match(strong, /এখানে নেই: এক/);
  // a search's own row (no share): the grade beside the title, as before
  assert.match(html([row("তিরমিযী ৫", undefined, { grade: "daif" })]), /তিরমিযী ৫<\/span><span[^>]*>যঈফ</);
});

test("a pasted text's records are one list, the most of it first; at the same shown share the verified library first", () => {
  const lib = [row("lib-85", 0.85), row("lib-60", 0.6)];
  const quran = [row("q-86", 0.86), row("q-95", 0.97)];
  const hadith = [row("h-92", 0.92), row("h-89", 0.89), row("h-41", 0.41)];
  assert.deepEqual(
    pasteList(lib, quran, hadith).map((r) => r.key),
    // 95 | 90 | 85 85 85 (library, Quran, hadith) | 60 | 40
    ["q-95", "h-92", "lib-85", "q-86", "h-89", "lib-60", "h-41"],
  );
  assert.deepEqual(pasteList([], [], []), []);
});

test("the note above a pasted text's list never contradicts the rows' percentages", () => {
  for (const share of [0.41, 0.6, 0.75, 0.78, 0.7999, 0.8, 0.83, 0.999, 1]) {
    const label = Number(shareLabel(share).replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d))));
    const intro = renderToStaticMarkup(createElement(PasteIntro, { strong: pasteStrong(share), any: true, long: false }));
    // "not (nearly) all of it in one place" exactly when the best row shows under ৮০
    assert.equal(/৮০% বা বেশি শব্দ\) কোনো একটি পাঠে এক জায়গায় পাওয়া যায়নি/.test(intro), label < 80, `${share} → ${label}`);
    assert.ok(label <= Math.round(share * 100), `${share} → ${label}: never more than it holds`);
  }
  const none = renderToStaticMarkup(createElement(PasteIntro, { strong: false, any: false, long: false }));
  assert.match(none, /এই অ্যাপের সংগ্রহে লেখাটি পাওয়া যায়নি/);
  assert.doesNotMatch(none, /লেখাটি লম্বা/);
});

test("a text as long as the box takes: only its start is checked, and the page says so", () => {
  const intro = renderToStaticMarkup(createElement(PasteIntro, { strong: true, any: true, long: true }));
  assert.match(intro, /লেখাটি লম্বা, তাই শুধু প্রথম ৬০০ অক্ষর মেলানো হলো/);
  // the web's search is a GET form: the longest Bengali query stays well inside an 8 KB request line
  const url = `/search?${new URLSearchParams({ q: "ক্ষ".repeat(PASTE_MAX / 3), tab: "hadith", sahih: "1" })}`;
  assert.ok(url.length < 7 * 1024, String(url.length));
});

test("near spellings in the empty lists' place: no rule above them, and room under the spelling chip", () => {
  const near = (first: boolean) =>
    renderToStaticMarkup(createElement(NearSection, { typed: "নামায", words: "নামাজ", searchHref: "/search?q=x", exactNone: true, first, children: null }));
  assert.doesNotMatch(near(true), /border-t/);
  assert.match(near(false), /border-t/);
  assert.match(near(true), /class="chip mt-3 mb-2"/);
});

test("the 'more' control keeps 8px from the row above it and from the rows it opens", () => {
  const rows = ["এক", "দুই", "তিন"].map((k) => row(k, undefined));
  const out = renderToStaticMarkup(createElement(RowList, { rows, script: "bn", show: 2, more: "আরও মিল" }));
  assert.match(out, /<details class="group mt-2"><summary[^>]*><span[^>]*>আরও মিল \(১টি\)/);
  assert.match(out, /<\/summary><ul class="mt-2 divide-y/);
  // all rows shown: no control at all
  assert.doesNotMatch(renderToStaticMarkup(createElement(RowList, { rows, script: "bn" })), /<details/);
});

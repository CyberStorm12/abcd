"use client";

/**
 * A passage as a picture to share (search ৯): a calm card in the app's light colours, the Arabic and the
 * Bengali in the app's own typefaces (loaded before anything is drawn, so the letters join as on the page),
 * the citation with the grade at the bottom (on more lines when long: citationLines) and a small "তাযকিরাহ".
 * Nothing else: no link, no words of ours.
 * A long text is set a little smaller to fit one picture (fitScale); longer still, it goes on in a second
 * and third picture at the largest size that fits them (each with the citation), and past MAX_PAGES even
 * at the smallest size there is no picture: the text is shared as text. Nothing is ever cut off.
 */
import { bn } from "./bn";
import { shareCitation, type SharePassage } from "./share";

const W = 1080;
/** Square at least; at most 9:16, a phone's screen. */
const MIN_H = 1080;
const MAX_H = 1920;
const PAD = 84;
export const MAX_PAGES = 3;
/** The scales tried, largest first: down to the Bengali at 34 px of 1080 (the Arabic at 49), never smaller. */
const SCALES = [1, 0.95, 0.9, 0.85];

/**
 * The scale to draw at, from how many pictures the text takes at a scale: one picture if a little smaller
 * makes it fit; else the largest scale at which it takes MAX_PAGES at most (a split text is not set
 * smaller for it); null when even the smallest needs more: the text is shared as text.
 */
export function fitScale(pagesAt: (s: number) => number): number | null {
  for (const s of SCALES) if (pagesAt(s) === 1) return s;
  for (const s of SCALES) if (pagesAt(s) <= MAX_PAGES) return s;
  return null;
}

/** globals.css :root (the light theme), whatever theme the page is in. */
const C = { paper: "#f3ede2", leaf: "#fbf8f1", rule: "#ddd3c1", ink: "#1e1b15", ink3: "#544d41", green: "#1d4f3e" };

type Fonts = { quran: string; arabic: string; text: string; display: string };

/** The page's own typefaces (next/font names them; layout.tsx), as .ar-quran, .ar-hadith, .bn-text and .display set them. */
function fonts(): Fonts {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, usual: string) => css.getPropertyValue(name).trim() || usual;
  const amiri = v("--font-amiri", `"Amiri"`);
  const serif = v("--font-serif-bn", `"Noto Serif Bengali"`);
  return {
    quran: `${v("--font-amiri-quran", `"Amiri Quran"`)}, ${amiri}, serif`,
    arabic: `${amiri}, serif`,
    // the Bengali, or the English where there is none; an Arabic phrase or ﷺ inside it in the Arabic typeface
    text: `${serif}, ${amiri}, serif`,
    display: `${v("--font-tiro", `"Tiro Bangla"`)}, ${serif}, serif`,
  };
}

/**
 * Loads each typeface for the very letters it will draw (next/font splits them by script into parts that
 * come only when wanted), at most 4 seconds; a part that failed to come (a dropped connection on the web)
 * is asked for once more.
 */
async function loadFonts(f: Fonts, p: SharePassage): Promise<void> {
  if (!document.fonts?.load) return;
  const letters = (s: string) => Array.from(new Set(s)).join("");
  const wanted: [string, string][] = [];
  if (p.ar) wanted.push([`48px ${p.quran ? f.quran : f.arabic}`, letters(p.ar)]);
  if (p.text) wanted.push([`40px ${f.text}`, letters(p.text)]);
  wanted.push([`36px ${f.display}`, letters(`${shareCitation(p)} তাযকিরাহ ০১২৩৪৫৬৭৮৯/`)]);
  const all = async () => (await Promise.all(wanted.map(([font, text]) => document.fonts.load(font, text).then(() => true, () => false)))).every(Boolean);
  const until = Date.now() + 4000;
  const capped = (job: Promise<boolean>) => Promise.race([job, new Promise<null>((r) => setTimeout(() => r(null), Math.max(0, until - Date.now())))]);
  if ((await capped(all())) === false) {
    await new Promise((r) => setTimeout(r, 300));
    await capped(all());
  }
}

type Line = { text: string; font: string; size: number; lh: number; rtl: boolean; color: string; gapBefore: number };

/** A word longer than the line is broken between letter clusters (never inside one). */
function breakLong(ctx: CanvasRenderingContext2D, word: string, max: number): string[] {
  const parts: string[] = [];
  let cur = "";
  for (const ch of Array.from(word)) {
    const joins = /\p{M}/u.test(ch) || cur.endsWith("্") || ch === "‌" || ch === "‍";
    if (cur && !joins && ctx.measureText(cur + ch).width > max) {
      parts.push(cur);
      cur = ch;
    } else cur += ch;
  }
  if (cur) parts.push(cur);
  return parts;
}

/** The lines of a text at a size, broken between words. */
function wrap(ctx: CanvasRenderingContext2D, text: string, font: string, size: number, max: number): string[] {
  ctx.font = `${size}px ${font}`;
  const out: string[] = [];
  for (const para of text.split(/\n+/)) {
    let line = "";
    for (const w of para.split(/\s+/).filter(Boolean)) {
      const pieces = ctx.measureText(w).width > max ? breakLong(ctx, w, max) : [w];
      for (const piece of pieces) {
        const next = line ? `${line} ${piece}` : piece;
        if (line && ctx.measureText(next).width > max) {
          out.push(line);
          line = piece;
        } else line = next;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

/** The text's lines at scale `s` (1 the largest). */
function layout(ctx: CanvasRenderingContext2D, p: SharePassage, f: Fonts, s: number): Line[] {
  const max = W - PAD * 2 - 48;
  const lines: Line[] = [];
  if (p.ar) {
    const size = Math.round(58 * s);
    wrap(ctx, p.ar, p.quran ? f.quran : f.arabic, size, max).forEach((t) =>
      lines.push({ text: t, font: p.quran ? f.quran : f.arabic, size, lh: Math.round(size * 1.95), rtl: true, color: C.ink, gapBefore: 0 }),
    );
  }
  if (p.text) {
    const font = f.text;
    const size = Math.round(40 * s);
    wrap(ctx, p.text, font, size, max).forEach((t, i) =>
      lines.push({ text: t, font, size, lh: Math.round(size * 1.75), rtl: false, color: C.ink, gapBefore: i === 0 && p.ar ? Math.round(36 * s) : 0 }),
    );
  }
  return lines;
}

const FOOT = 190; // the citation (one line), the rule above it and the mark
/** The citation's own room: the card's text width. */
const CITE_W = W - PAD * 2 - 48;

/**
 * The footer's citation: on one line from 38 px down to 30; longer (several surahs and the translation's
 * name), on as many lines at 30 px as it takes, broken between words. Never cut, never smaller.
 */
export function citationLines(cite: string, width: number, measure: (text: string, size: number) => number): { size: number; lines: string[] } {
  for (let size = 38; size >= 30; size--) if (measure(cite, size) <= width) return { size, lines: [cite] };
  const size = 30;
  const lines: string[] = [];
  let line = "";
  for (const w of cite.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${w}` : w;
    if (line && measure(next, size) > width) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return { size, lines };
}

type Foot = { size: number; lines: string[]; lh: number; height: number };

function footOf(ctx: CanvasRenderingContext2D, p: SharePassage, f: Fonts): Foot {
  const { size, lines } = citationLines(shareCitation(p), CITE_W, (text, px) => {
    ctx.font = `${px}px ${f.display}`;
    return ctx.measureText(text).width;
  });
  const lh = Math.round(size * 1.5);
  return { size, lines, lh, height: FOOT + (lines.length - 1) * lh };
}

/** The lines' pages: one if they fit, else as many as needed, each as full as it can be. */
function paginate(lines: Line[], room: number): Line[][] {
  const pages: Line[][] = [[]];
  let used = 0;
  for (const l of lines) {
    const h = l.lh + l.gapBefore;
    if (used + h > room && pages[pages.length - 1].length) {
      pages.push([]);
      used = 0;
    }
    pages[pages.length - 1].push(l);
    used += pages[pages.length - 1].length === 1 ? l.lh : h;
  }
  return pages;
}

function draw(page: Line[], foot: Foot, f: Fonts, index: number, count: number): HTMLCanvasElement {
  const content = page.reduce((h, l, i) => h + l.lh + (i ? l.gapBefore : 0), 0);
  const H = Math.min(MAX_H, Math.max(MIN_H, PAD * 2 + 48 + content + foot.height));
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, W, H);
  // the card
  const r = 36;
  const x0 = PAD / 2;
  const y0 = PAD / 2;
  const w = W - PAD;
  const h = H - PAD;
  ctx.beginPath();
  ctx.moveTo(x0 + r, y0);
  ctx.arcTo(x0 + w, y0, x0 + w, y0 + h, r);
  ctx.arcTo(x0 + w, y0 + h, x0, y0 + h, r);
  ctx.arcTo(x0, y0 + h, x0, y0, r);
  ctx.arcTo(x0, y0, x0 + w, y0, r);
  ctx.closePath();
  ctx.fillStyle = C.leaf;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = C.rule;
  ctx.stroke();

  // the text, in the middle of the room above the footer
  const left = PAD + 24;
  const right = W - PAD - 24;
  const room = H - PAD * 2 - 48 - foot.height;
  let y = PAD + 24 + Math.max(0, (room - content) / 2);
  page.forEach((l, i) => {
    if (i) y += l.gapBefore;
    ctx.font = `${l.size}px ${l.font}`;
    ctx.fillStyle = l.color;
    ctx.textBaseline = "middle";
    ctx.direction = l.rtl ? "rtl" : "ltr";
    ctx.textAlign = l.rtl ? "right" : "left";
    ctx.fillText(l.text, l.rtl ? right : left, y + l.lh / 2);
    y += l.lh;
  });

  // the footer: a rule, the citation with the grade, the mark (and which picture of how many)
  const fy = H - PAD - foot.height + 24;
  ctx.direction = "ltr";
  ctx.fillStyle = C.rule;
  ctx.fillRect(left, fy, right - left, 3);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = C.green;
  ctx.font = `${foot.size}px ${f.display}`;
  foot.lines.forEach((line, i) => ctx.fillText(line, left, fy + 70 + i * foot.lh));
  const mark = fy + 140 + (foot.lines.length - 1) * foot.lh;
  ctx.fillStyle = C.ink3;
  ctx.font = `28px ${f.display}`;
  ctx.textAlign = "right";
  ctx.fillText("তাযকিরাহ", right, mark);
  if (count > 1) {
    ctx.textAlign = "left";
    ctx.fillText(`${bn(index + 1)}/${bn(count)}`, left, mark);
  }
  return canvas;
}

const toBlob = (c: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => {
    if (c.toBlob) c.toBlob((b) => (b ? resolve(b) : reject(new Error("no image"))), "image/png");
    else {
      // an old WebView without toBlob
      const bin = atob(c.toDataURL("image/png").split(",")[1]);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      resolve(new Blob([bytes], { type: "image/png" }));
    }
  });

/**
 * The passage's pictures (one, or up to MAX_PAGES for a long text), or null when it is too long for
 * them: the text is then shared as text.
 */
export async function passageImages(p: SharePassage): Promise<Blob[] | null> {
  const f = fonts();
  await loadFonts(f, p);
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return null;
  const foot = footOf(ctx, p, f);
  const room = MAX_H - PAD * 2 - 48 - foot.height;
  const at = new Map<number, Line[][]>();
  const pagesOf = (s: number) => at.get(s) ?? at.set(s, paginate(layout(ctx, p, f, s), room)).get(s)!;
  const s = fitScale((x) => pagesOf(x).length);
  if (s === null) return null;
  const pages = pagesOf(s);
  return Promise.all(pages.map((page, i) => toBlob(draw(page, foot, f, i, pages.length))));
}

import { test } from "node:test";
import assert from "node:assert/strict";
import type { AppState } from "@/lib/store";
import type { VoiceErrorCode } from "@/lib/voice-native";
import type { Intent, PlanContext, Understood, VoiceLang } from "@/lib/voice/types";

// the Android app's build: voice control is the app's only
process.env.NEXT_PUBLIC_TARGET = "android";

const PLACE = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
const NOW = new Date("2026-12-03T08:55:00Z"); // 2:55 pm in Dhaka

const CODES: VoiceErrorCode[] = ["no-match", "no-speech", "network", "server", "language", "permission", "busy", "audio", "unavailable", "client"];

async function load() {
  const logic = await import("@/components/voice/sheet-logic");
  const { SHEET_WORDS } = await import("@/components/voice/sheet-words");
  const { planFor } = await import("@/lib/voice/plan");
  const { understand } = await import("@/lib/voice/understand");
  const { filled } = await import("@/lib/store");
  const { DEFAULT_SETTINGS } = await import("@/lib/settings");
  const { hasArabic } = await import("@/lib/speech");
  const app = (over: Partial<AppState> = {}): AppState => filled({ onboarded: true, ...over, settings: { ...DEFAULT_SETTINGS, place: PLACE, method: "karachi", madhab: "hanafi" } });
  const ctx = (over: Partial<PlanContext> = {}): PlanContext => ({ lang: "bn", now: NOW, app: app(), page: "home", reader: null, listening: null, pending: null, ...over });
  const asked = (intent: Intent): Understood => ({ kind: "intent", intent, heard: "" });
  return { ...logic, SHEET_WORDS, planFor, understand, ctx, asked, hasArabic };
}

test("each way a listening can end offers what the person can do about it", async () => {
  const { errorWays } = await load();
  // no internet: again, type instead, and the language for hearing it offline only where the phone can get it
  assert.deepEqual(errorWays("network", "available"), { again: true, typeSearch: true, download: true, settings: false });
  for (const o of ["installed", "none", "unknown", null] as const) assert.equal(errorWays("network", o).download, false);
  for (const c of ["no-speech", "no-match", "busy", "audio"] as const) assert.deepEqual(errorWays(c, null), { again: true, typeSearch: false, download: false, settings: false });
  assert.deepEqual(errorWays("permission", null), { again: false, typeSearch: false, download: false, settings: true });
  for (const c of ["language", "server", "client"] as const) assert.deepEqual(errorWays(c, "available"), { again: true, typeSearch: true, download: false, settings: false });
  assert.deepEqual(errorWays("unavailable", null), { again: false, typeSearch: true, download: false, settings: false });
});

test("the sheet's words: every line in both languages, the privacy line as written, and no Arabic", async () => {
  const { SHEET_WORDS, hasArabic } = await load();
  // read before the phone asks for the microphone: the words go to Google, never to a server of the app's
  assert.equal(SHEET_WORDS.bn.intro, "মাইক চাপলে তবেই শোনে, কয়েক সেকেন্ড। যতটুকু বলেন, শুধু সেটুকু লেখায় রূপ দিতে Google-এর কাছে যায়। অ্যাপ আপনার কণ্ঠ রাখে না, নিজের কোনো সার্ভারে পাঠায় না।");
  assert.equal(SHEET_WORDS.en.intro, "It listens only when you press the mic, for a few seconds. Only what you say goes to Google to be turned into text. The app doesn't keep your voice or send it to any server of its own.");
  assert.equal(SHEET_WORDS.bn.choiceHint("৩ দিন"), "বোতাম চাপুন, অথবা “আবার বলুন” চেপে বলুন, যেমন “৩ দিন”।");
  assert.equal(SHEET_WORDS.bn.noVoice, "এই ফোনে বাংলা কণ্ঠ নেই, তাই উত্তর শুধু পর্দায় দেখাচ্ছে।");
  assert.equal(SHEET_WORDS.bn.introYes, "ঠিক আছে, শুরু করুন");
  assert.equal(SHEET_WORDS.bn.listening, "শুনছি… বলুন");
  assert.equal(SHEET_WORDS.en.listening, "Listening… speak now");
  assert.equal(SHEET_WORDS.bn.errors.network, "ইন্টারনেট নেই। ভয়েস বুঝতে ইন্টারনেট লাগে।");
  assert.equal(SHEET_WORDS.bn.download, "ইন্টারনেট ছাড়া চালাতে ভাষাটা নামিয়ে নিন");
  assert.equal(SHEET_WORDS.bn.errors["no-speech"], "কিছু শুনতে পাইনি। আবার বলুন।");
  assert.equal(SHEET_WORDS.bn.errors.busy, "মাইক এখন অন্য কাজে ব্যস্ত। একটু পরে আবার চেষ্টা করুন।");
  assert.equal(SHEET_WORDS.bn.openSettings, "সেটিংস খুলুন");
  assert.equal(SHEET_WORDS.bn.undo, "ফিরিয়ে নিন");
  assert.equal(SHEET_WORDS.bn.heard("পরের নামাজ কখন"), "শুনেছি: “পরের নামাজ কখন”");
  for (const lang of ["bn", "en"] as VoiceLang[]) {
    const w = SHEET_WORDS[lang];
    for (const c of CODES) assert.ok(w.errors[c]?.trim(), `${lang} ${c}`);
    const lines = Object.values(w).flatMap((v) => (typeof v === "string" ? [v] : Array.isArray(v) ? v : typeof v === "function" ? [v("x")] : Object.values(v)));
    for (const l of lines) {
      assert.ok(l.trim(), `${lang}: an empty line`);
      assert.equal(hasArabic(l), false, l);
    }
  }
  // the English sheet speaks English only
  for (const l of [SHEET_WORDS.en.intro, SHEET_WORDS.en.listening, SHEET_WORDS.en.errors.network]) assert.doesNotMatch(l, /[ঀ-৿]/);
});

test("the examples the sheet shows are understood as what they say", async () => {
  const { SHEET_WORDS, understand } = await load();
  const meant: Intent[] = [{ id: "prayer.next" }, { id: "quran.open", surah: 18, ayah: null }, { id: "dua.adhkar", time: "morning" }, { id: "qibla" }];
  for (const lang of ["bn", "en"] as VoiceLang[]) {
    SHEET_WORDS[lang].examples.forEach((say, i) => {
      const u = understand([{ text: say, confidence: 0.9 }], { lang, page: "home", surah: null, pending: false });
      assert.equal(u.kind, "intent", `${lang}: ${say}`);
      if (u.kind === "intent") assert.deepEqual(u.intent, meant[i], `${lang}: ${say}`);
    });
  }
});

test("only an answer that opens a page closes the sheet by itself; answers, changes, questions and choices stay", async () => {
  const { closesBySelf, planFor, ctx, asked } = await load();
  const c = ctx({ app: ctx().app });
  const closes = (u: Understood) => closesBySelf(u, planFor(u, c));
  // a page opened: the qibla page, a surah, a para, the duas, a hadith by its number, the search for what was said
  assert.equal(closes(asked({ id: "open", page: "qibla" })), true);
  assert.equal(closes(asked({ id: "quran.open", surah: 18, ayah: null })), true);
  assert.equal(closes(asked({ id: "quran.para", para: 30 })), true);
  assert.equal(closes(asked({ id: "dua.kursi" })), true);
  assert.equal(closes(asked({ id: "hadith.number", query: "বুখারী ১" })), true);
  assert.equal(closes({ kind: "search", query: "ধৈর্য", heard: "ধৈর্য" }), true);
  // an answer stays to be read
  assert.equal(closes(asked({ id: "prayer.next" })), false);
  assert.equal(closes(asked({ id: "date.today" })), false);
  // a change stays for its ফিরিয়ে নিন, a surah played too (it opens its page)
  assert.equal(closes(asked({ id: "theme", theme: "dark" })), false);
  assert.equal(closes(asked({ id: "quran.listen", surah: 36, ayah: null })), false);
  // a question, a choice, nothing understood, a question of rulings, help, and what isn't done by voice
  assert.equal(closes(asked({ id: "khatm.start", days: 30 })), false);
  assert.equal(closes({ kind: "choose", options: [{ id: "quran.open", surah: 18, ayah: null }, { id: "quran.open", surah: 50, ayah: null }], heard: "কাফ" }), false);
  assert.equal(closes({ kind: "none", heard: "হুম" }), false);
  assert.equal(closes({ kind: "religious", topic: "নামাজ", heard: "নামাজ কিভাবে পড়তে হয়" }), false);
  assert.equal(closes(asked({ id: "help" })), false);
  assert.equal(closes(asked({ id: "never", what: "erase" })), false);
  // an "open" that found nothing to open stays with its line
  assert.equal(closesBySelf(asked({ id: "quran.open", surah: 200, ayah: null }), { say: "নেই" }), false);
});

test("the answer's line: what is said, or its note when nothing is said over the recitation", async () => {
  const { shownLines, planFor, ctx, asked } = await load();
  assert.deepEqual(shownLines({ say: "আসর ৩টা ৩৫ মিনিটে।", note: "আরও কিছু" }), { line: "আসর ৩টা ৩৫ মিনিটে।", note: "আরও কিছু" });
  assert.deepEqual(shownLines({ say: "হয়ে গেছে।" }), { line: "হয়ে গেছে।", note: null });
  assert.deepEqual(shownLines({ say: "", note: "তিলাওয়াত আবার চলছে।" }), { line: "তিলাওয়াত আবার চলছে।", note: null });
  // "আবার চালাও" over a paused recitation says nothing, and shows its line
  const resume = planFor(asked({ id: "quran.resume" }), ctx({ listening: { surah: 36, ayah: 4, state: "paused" } }));
  assert.equal(resume.say, "");
  assert.ok(shownLines(resume).line.length > 0);
  assert.equal(resume.effect?.kind, "listen");
});

test("the player and the reader as voice control is told of them", async () => {
  const { listeningOf, readerOf, afterEffect } = await load();
  assert.equal(listeningOf(null), null);
  assert.deepEqual(listeningOf({ surah: 36, ayah: 4, state: "playing" }), { surah: 36, ayah: 4, state: "playing" });
  assert.deepEqual(listeningOf({ surah: 36, ayah: 4, state: "loading" }), { surah: 36, ayah: 4, state: "playing" });
  // held a moment for a reminder's sound: it goes on by itself, so "থামো" pauses it
  assert.deepEqual(listeningOf({ surah: 36, ayah: 4, state: "held" }), { surah: 36, ayah: 4, state: "playing" });
  assert.deepEqual(listeningOf({ surah: 36, ayah: 4, state: "paused" }), { surah: 36, ayah: 4, state: "paused" });
  for (const st of ["ended", "stopped", "error", "offline"]) assert.equal(listeningOf({ surah: 36, ayah: 4, state: st }), null);

  assert.equal(readerOf(null), null);
  const r = { surah: 2, ayah: () => 255, state: () => "paused" as const, play: () => {}, toggle: () => {}, stop: () => {}, mark: () => {} };
  assert.deepEqual(readerOf(r), { surah: 2, ayah: 255, state: "paused" });

  // kept for the next request while the voice still holds the recitation still
  const w = { reader: { surah: 2, ayah: 255, state: "playing" as const }, listening: { surah: 2, ayah: 255, state: "playing" as const } };
  assert.deepEqual(afterEffect(w, { kind: "listen", action: "pause" }), {
    reader: { surah: 2, ayah: 255, state: "paused" },
    listening: { surah: 2, ayah: 255, state: "paused" },
  });
  assert.deepEqual(afterEffect(w, { kind: "listen", action: "stop" }), { reader: { surah: 2, ayah: 255, state: "idle" }, listening: null });
  const idle = { reader: { surah: 2, ayah: 1, state: "idle" as const }, listening: null };
  assert.deepEqual(afterEffect(idle, { kind: "listen", action: "resume" }), idle);
  assert.equal(afterEffect(w, { kind: "theme", theme: "dark" }), w);
});

test("where the mic is, and the widget's link to open the sheet listening", async () => {
  const { pageAt, asksVoice, withoutVoice, samePage } = await load();
  assert.equal(pageAt("/", false), "home");
  assert.equal(pageAt("/search/", false), "search");
  assert.equal(pageAt("/search", false), "search");
  assert.equal(pageAt("/quran/36/", false), "quran");
  assert.equal(pageAt("/quran/", false), "other");
  assert.equal(pageAt("/amal/", false), "other");
  assert.equal(pageAt("/anything/", true), "quran");

  assert.equal(asksVoice("?voice=1"), true);
  assert.equal(asksVoice("?voice=0"), false);
  assert.equal(asksVoice(""), false);
  assert.equal(withoutVoice("/", "?voice=1", ""), "/");
  assert.equal(withoutVoice("/", "?a=2&voice=1", "#x"), "/?a=2#x");

  assert.equal(samePage("/quran/36/#5", "/quran/36"), true);
  assert.equal(samePage("/quran/36/", "/quran/36/"), true);
  assert.equal(samePage("/quran/36/", "/quran/18/"), false);
  assert.equal(samePage("/search/?q=x", "/search/"), true);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import type { Settings } from "@/lib/settings";
import type { AppState } from "@/lib/store";
import type { Intent, Plan, VoiceLang } from "@/lib/voice/types";

// the Android app's build (lib/target.ts reads this when first imported): its static export links each page with
// a trailing slash ("/amal/#location"), and only the phone has the Fajr and sehri alarms
process.env.NEXT_PUBLIC_TARGET = "android";

const PLACE = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
const NOW = new Date("2026-12-03T08:55:00Z"); // 2:55 pm in Dhaka, Thursday 3 December 2026

async function load() {
  const { IS_APP } = await import("@/lib/target");
  const { DEFAULT_SETTINGS } = await import("@/lib/settings");
  const { filled } = await import("@/lib/store");
  const { planFor } = await import("@/lib/voice/plan");
  const hrefs = await import("@/lib/voice/plan-hrefs");
  const links = await import("@/lib/hrefs");
  const { KHATM_HREF } = await import("@/lib/khatm");
  const { VOICE_PAGES } = await import("@/lib/voice/types");
  const settings: Settings = { ...DEFAULT_SETTINGS, place: PLACE, method: "karachi", madhab: "hanafi", hijriAdjust: -1 };
  const state = (over: Partial<AppState> = {}, s: Partial<Settings> = {}) => filled({ onboarded: true, ...over, settings: { ...settings, ...s } });
  const plan = (intent: Intent, app: AppState = state(), lang: VoiceLang = "bn"): Plan =>
    planFor({ kind: "intent", intent, heard: "" }, { lang, now: NOW, app, page: "home", reader: null, listening: null, pending: null });
  return { IS_APP, filled, DEFAULT_SETTINGS, planFor, hrefs, links, KHATM_HREF, VOICE_PAGES, state, plan };
}

test("in the app, every page a voice answer opens is linked as the app's static export has it", async () => {
  const { IS_APP, filled, DEFAULT_SETTINGS, hrefs, links, KHATM_HREF, VOICE_PAGES, state, plan } = await load();
  assert.equal(IS_APP, true);

  // no place: the area settings, in both languages
  const noPlace = filled({ onboarded: true, settings: { ...DEFAULT_SETTINGS, place: null } });
  for (const lang of ["bn", "en"] as const) assert.equal(plan({ id: "prayer.next" }, noPlace, lang).href, "/amal/#location");

  assert.equal(plan({ id: "help" }).href, "/voice/");
  assert.equal(plan({ id: "search", query: "ধৈর্য" }).href, `/search/?q=${encodeURIComponent("ধৈর্য")}`);
  assert.equal(plan({ id: "search", query: "" }).href, "/search/");
  assert.equal(plan({ id: "dua.counter" }).href, "/dua/?count=1#salah");
  assert.equal(plan({ id: "dua.kursi" }).href, "/adhkar/#kursi");
  assert.equal(plan({ id: "dua.qul" }).href, "/adhkar/#qul");
  assert.equal(plan({ id: "dua.occasion", occasion: "masjid" }).href, "/dua/#masjid-enter");
  assert.equal(plan({ id: "dua.adhkar", time: "morning" }).href?.startsWith("/adhkar/"), true);

  // the Quran: lib/hrefs.ts builds these links, and the app's form is the one with the slash
  const listen = plan({ id: "quran.listen", surah: 36, ayah: null });
  assert.equal(listen.href, "/quran/36/");
  assert.equal(listen.href, links.quranHref(36));
  assert.equal(plan({ id: "quran.open", surah: 2, ayah: 255 }).href, "/quran/2/#255");
  assert.equal(plan({ id: "quran.open", surah: 18, ayah: null }).href, "/quran/18/");
  assert.equal(plan({ id: "quran.continue" }, state({ lastRead: { surah: 18, ayah: 45 } })).href, "/quran/18/#45");
  assert.equal(plan({ id: "quran.para", para: 30 }).href, "/quran/78/"); // a para that starts a surah opens the surah
  assert.equal(plan({ id: "quran.para", para: 3 }).href, "/quran/2/#253");

  // a hadith by its number opens the app's hadith page, and is said by its collection and number
  const bukhari = plan({ id: "hadith.number", query: "বুখারী ১" });
  assert.equal(bukhari.href, "/hadith/view/?c=bukhari&r=1");
  assert.equal(bukhari.href, links.hadithHref("bukhari", "1"));
  assert.equal(/১/.test(bukhari.say), true);
  assert.equal(/[0-9]/.test(bukhari.say), false);

  assert.equal(plan({ id: "qibla" }).href, "/qibla/");
  assert.equal(plan({ id: "bookmarks" }, state({ bookmarks: ["q:2:255"] })).href, "/quran/#bookmarks-h");
  assert.equal(plan({ id: "bookmarks" }).href, "/quran/");
  assert.equal(plan({ id: "khatm.today" }).href, "/quran/khatm/");
  assert.equal(KHATM_HREF, "/quran/khatm/");
  assert.equal(plan({ id: "never", what: "erase" }).href, "/amal/#backup");
  assert.equal(plan({ id: "never", what: "restore" }).href, "/amal/#backup");
  assert.equal(plan({ id: "never", what: "qadaTotals" }).href, "/amal/#qada");
  assert.equal(plan({ id: "never", what: "madhab" }).href, "/amal/#location");
  assert.equal(plan({ id: "never", what: "share" }).href, undefined);
  assert.equal(plan({ id: "qada.madeUp", kind: "fajr" }).href, "/amal/#qada");
  assert.equal(plan({ id: "reminder.set", deed: "no-such-deed", on: true }).href, "/amal/#deeds");

  // every page that can be opened by name: its path with the slash, its section after it
  const marked = state({ bookmarks: ["q:2:255"] }); // the Quran page lists bookmarks once there is one
  for (const page of VOICE_PAGES) {
    const href = plan({ id: "open", page }, marked).href ?? "";
    assert.equal(href, hrefs.PAGE_HREF[page]);
    if (href === "/") continue;
    assert.match(href, /^\/[a-z/]+\/(?:[?#].*)?$/, `${page}: ${href}`);
  }
});

test("in the app, pausing only the prayer reminders says that the sehri alarm still rings", async () => {
  const { state, plan } = await load();
  const alarm = { sehri: { on: true } } as AppState["alarm"];
  const salah = plan({ id: "reminders.pause", days: 3, scope: "salah" }, state({ alarm }));
  // the voice ask has only হ্যাঁ and না: the way to pause the alarm too is said, not a choice that isn't there
  assert.match(salah.ask?.note ?? "", /সাহরির অ্যালার্ম চালু থাকবে। সেটাও বন্ধ করতে বলুন “সব রিমাইন্ডার বন্ধ রাখো”।/);
  assert.match(plan({ id: "reminders.pause", days: 3, scope: "salah" }, state({ alarm }), "en").ask?.note ?? "", /The sehri alarm stays on\. To pause it too, say “pause all reminders”\./);
  // a pause of all of them stops the sehri alarm too, and with the alarm off there is nothing to say
  assert.doesNotMatch(plan({ id: "reminders.pause", days: 3, scope: "all" }, state({ alarm })).ask?.note ?? "", /সাহরি/);
  assert.doesNotMatch(plan({ id: "reminders.pause", days: 3, scope: "salah" }).ask?.note ?? "", /সাহরি/);
  // the note is only shown: what is said stays the question
  assert.doesNotMatch(salah.say, /সাহরি/);
  assert.equal(salah.say, salah.ask?.question);
});

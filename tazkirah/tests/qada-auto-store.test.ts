import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, PRAYERS } from "@/lib/settings";
import type { AppState } from "@/lib/store";
import { dayTimes, timeSettings } from "@/lib/prayer";
import { parseYmd } from "@/lib/time";

// store.ts reads localStorage when the state is first asked for: a map stands in for it
const saved = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => void saved.set(k, String(v)),
    removeItem: (k: string) => void saved.delete(k),
  },
});
// the website's calls to its server, kept to see what they carry
const posted: { url: string; body: unknown }[] = [];
Object.assign(globalThis, {
  fetch: async (url: string, init?: { body?: string }) => {
    posted.push({ url, body: init?.body ? JSON.parse(init.body) : null });
    return new Response("{}", { status: 200 });
  },
});

const KEY = "tazkirah:v1";
const dhaka = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
const SINCE = Date.parse("2026-11-20T00:00:00Z");
const D = "2026-12-02";
const MIN = 60_000;
const settings = { ...DEFAULT_SETTINGS, deeds: ["salah"], place: dhaka };
const fajr = (day: string, side: 1 | -1 = 1) => new Date(dayTimes(timeSettings(settings, dhaka), parseYmd(day)).fajr.getTime() + side * MIN);
const stored = () => JSON.parse(saved.get(KEY) ?? "{}") as AppState;

/** A state as the version before the automatic count saved it: the counter on, with typed numbers. */
function old(): AppState {
  return {
    id: "00000000-0000-4000-8000-000000000000",
    onboarded: true,
    setup: 2,
    settings,
    email: null,
    emailStatus: "none",
    push: true,
    tracks: { "2026-11-30": [], "2026-12-01": ["fajr"] },
    bookmarks: [],
    lastRead: null,
    theme: "system",
    overlay: true,
    recite: false,
    speak: false,
    qada: { on: true, left: { fajr: 3 }, log: {}, estimate: false },
    migrated: 1,
  };
}

test("loading an older state: the counter's count on from this first run, saved, nothing from before", async () => {
  saved.set(KEY, JSON.stringify(old()));
  const before = Date.now();
  const { getAppState } = await import("@/lib/store");
  const s = getAppState();
  const after = Date.now();
  assert.equal(s.migrated, 2);
  assert.equal(s.qada?.auto, true);
  assert.ok(s.qada?.since !== null && s.qada!.since! >= before && s.qada!.since! <= after);
  assert.deepEqual(s.qada?.left, { fajr: 3 });
  assert.deepEqual([s.qada?.settled, s.qada?.added, s.qada?.pending], [null, {}, []]);
  assert.equal(stored().qada?.since, s.qada?.since, "saved, so it doesn't move on the next load");
  assert.equal(s.settings, getAppState().settings);
});

test("in front: the day noted, the day over settled once, saved; again, nothing; another tab's change is started from", async () => {
  const { getAppState, update, qadaFront, toggleTrack, takeBackQada, putBackQada, answerQada, setQadaSwitch } = await import("@/lib/store");
  update(() => ({
    ...old(),
    migrated: 2,
    tracks: { [D]: ["fajr"] },
    qada: { on: true, left: { fajr: 2 }, log: {}, estimate: false, auto: true, since: SINCE, settled: "2026-12-01", added: {}, pending: [] },
    openedDays: [D],
  }));
  posted.length = 0;
  // before Fajr: only noted (2 December is still the prayer day, and already in the record)
  const early = getAppState();
  qadaFront(fajr("2026-12-03", -1));
  assert.equal(getAppState(), early, "nothing to write");
  qadaFront(fajr("2026-12-03"));
  const s = getAppState();
  assert.deepEqual(s.qada?.left, { fajr: 2, dhuhr: 1, asr: 1, maghrib: 1, isha: 1 });
  assert.deepEqual(s.qada?.added, { [D]: ["dhuhr", "asr", "maghrib", "isha"] });
  assert.equal(s.qada?.settled, D);
  assert.deepEqual(s.openedDays, [D, "2026-12-03"]);
  assert.deepEqual(stored().qada, s.qada, "saved");
  // the same again, a minute later: nothing written
  qadaFront(new Date(fajr("2026-12-03").getTime() + MIN));
  assert.equal(getAppState(), s);
  // another tab took Asr back meanwhile; this one still holds the state from before
  const other = { ...s, qada: { ...s.qada!, left: { fajr: 2, dhuhr: 1, maghrib: 1, isha: 1 }, added: { [D]: ["dhuhr", "maghrib", "isha"] as const } } };
  saved.set(KEY, JSON.stringify(other));
  qadaFront(new Date(fajr("2026-12-03").getTime() + 2 * MIN));
  assert.deepEqual(getAppState().qada?.left, other.qada.left, "started from what is stored: Asr not added again");
  assert.deepEqual(getAppState().qada?.added, other.qada.added);

  // a tick given later (the week strip, a reminder's "আদায় করেছি") takes Dhuhr back; taken away again, it is added again
  await toggleTrack(D, "dhuhr");
  assert.deepEqual(getAppState().qada?.left, { fajr: 2, maghrib: 1, isha: 1 });
  assert.deepEqual(getAppState().qada?.added, { [D]: ["maghrib", "isha"] });
  await toggleTrack(D, "dhuhr");
  assert.deepEqual(getAppState().qada?.left, { fajr: 2, dhuhr: 1, maghrib: 1, isha: 1 });
  assert.deepEqual(getAppState().qada?.added, { [D]: ["dhuhr", "maghrib", "isha"] });
  // Fajr was ticked on the day: its tick taken away now adds it too
  await toggleTrack(D, "fajr");
  assert.equal(getAppState().qada?.left.fajr, 3);
  await toggleTrack(D, "fajr");
  assert.equal(getAppState().qada?.left.fajr, 2);
  takeBackQada(D, "dhuhr");
  // "বাদ দিন" and "ফেরান"
  takeBackQada(D, "isha");
  assert.deepEqual(getAppState().qada?.left, { fajr: 2, maghrib: 1 });
  assert.deepEqual(getAppState().qada?.added, { [D]: ["maghrib"] });
  assert.deepEqual(getAppState().tracks[D], ["fajr"], "no tick is given");
  putBackQada(D, "isha");
  assert.deepEqual(getAppState().qada?.left, { fajr: 2, maghrib: 1, isha: 1 });

  // away for two days: 3 December (opened) is added, 4 and 5 December asked about, once
  qadaFront(fajr("2026-12-06"));
  const away = getAppState();
  assert.deepEqual(away.qada?.added?.["2026-12-03"], PRAYERS);
  assert.deepEqual(away.qada?.pending, [{ from: "2026-12-04", until: "2026-12-05" }]);
  answerQada(false, fajr("2026-12-06"));
  assert.deepEqual(getAppState().qada?.pending, []);
  assert.deepEqual(getAppState().qada?.left, away.qada?.left, "nothing added");
  qadaFront(new Date(fajr("2026-12-06").getTime() + MIN));
  assert.deepEqual(getAppState().qada?.pending, [], "not asked again");

  // the switch off: nothing more; on again: from then
  setQadaSwitch({ auto: false }, fajr("2026-12-06"));
  const off = getAppState();
  qadaFront(fajr("2026-12-08"));
  assert.equal(getAppState(), off);
  const on = new Date(fajr("2026-12-08").getTime() + 3600_000);
  setQadaSwitch({ auto: true }, on);
  assert.equal(getAppState().qada?.since, on.getTime());
  assert.deepEqual(getAppState().openedDays?.slice(-1), ["2026-12-08"]);
  qadaFront(fajr("2026-12-09"));
  assert.deepEqual(Object.keys(getAppState().qada?.added ?? {}).filter((d) => d > "2026-12-03"), ["2026-12-08"], "6 and 7 December were before");

  // none of it was ever sent: the server only ever hears of a tick
  for (const p of posted) {
    assert.equal(p.url, "/api/track");
    assert.ok(!JSON.stringify(p.body).includes("qada") && !JSON.stringify(p.body).includes("openedDays"));
  }
  // and the saved state stays small: the review list holds days, the record 40 at most
  assert.ok((getAppState().openedDays?.length ?? 0) <= 40);
});

test("the question answered and taken back with 'ফেরান' through the store; 'বাদ দিন' says whether the count went down", async () => {
  const { getAppState, update, qadaFront, answerQada, unanswerQada, takeBackQada, putBackQada } = await import("@/lib/store");
  update(() => ({
    ...old(),
    migrated: 2,
    tracks: {},
    qada: { on: true, left: {}, log: {}, estimate: false, auto: true, since: SINCE, settled: "2026-12-01", added: {}, pending: [] },
    openedDays: ["2026-12-01"],
  }));
  const now = fajr("2026-12-03");
  qadaFront(now);
  const asked = getAppState();
  assert.deepEqual(asked.qada?.pending, [{ from: D, until: D }]);
  const answer = answerQada(true, now);
  assert.ok(answer);
  assert.deepEqual(getAppState().qada?.added?.[D], PRAYERS);
  assert.deepEqual(getAppState().openedDays, ["2026-12-01", D, "2026-12-03"]);
  assert.equal(answerQada(true, now), null, "nothing waits any more");
  unanswerQada(answer, now);
  assert.deepEqual(getAppState().qada, asked.qada, "as before the answer");
  assert.deepEqual(getAppState().openedDays, asked.openedDays);
  assert.deepEqual(stored().qada, asked.qada, "saved");
  // "বাদ দিন" with one left: down, and "ফেরান" up again; made up to none in between: none stays none
  answerQada(true, now);
  assert.equal(takeBackQada(D, "asr"), true);
  putBackQada(D, "asr", true);
  assert.equal(getAppState().qada?.left.asr, 1);
  update((s) => ({ ...s, qada: { ...s.qada!, left: { ...s.qada!.left, asr: 0 } } }));
  assert.equal(takeBackQada(D, "asr"), false);
  putBackQada(D, "asr", false);
  assert.equal(getAppState().qada?.left.asr ?? 0, 0);
  assert.deepEqual(getAppState().qada?.added?.[D], PRAYERS, "back on the list");
});
